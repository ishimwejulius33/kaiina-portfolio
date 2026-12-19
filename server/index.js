import "dotenv/config";
import cookieParser from "cookie-parser";
import crypto from "node:crypto";
import express from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import mongoose from "mongoose";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AdminSession, PortfolioContact, PortfolioWork } from "./models.js";

const app = express();
const port = Number(process.env.PORT) || 3001;
const adminPassword = process.env.ADMIN_PASSWORD;
const sessionCookie = "kaiina_admin_session";
const sessionDurationMs = 8 * 60 * 60 * 1000;
const isProduction = process.env.NODE_ENV === "production";
const maxWorkImageSize = 4 * 1024 * 1024;
const supportedImageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
let connectionPromise;

class BadRequestError extends Error {}

export async function connectToDatabase() {
  const mongoUri = process.env.MONGO_URL || process.env["MONGO-URL"] || process.env.MONGO_DB;
  if (!mongoUri) {
    throw new Error("MongoDB is not configured. Set MONGO_URL in the deployment environment.");
  }
  if (mongoose.connection.readyState === 1) return;
  if (!connectionPromise) {
    connectionPromise = mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 }).then(() => undefined);
  }
  try {
    await connectionPromise;
  } finally {
    connectionPromise = undefined;
  }
}

app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "20kb" }));
app.use(cookieParser());

const workImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxWorkImageSize, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (!supportedImageTypes.has(file.mimetype)) {
      callback(new BadRequestError("Choose a JPEG, PNG, WebP, or GIF image."));
      return;
    }
    callback(null, true);
  },
}).single("image");

const asyncRoute = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function toClientDocument(document) {
  const { _id, __v, image_file_id, ...fields } = document;
  return { ...fields, id: String(_id) };
}

function toClientWorkDocument(document) {
  const { _id, image_file_id } = document;
  const imageId = image_file_id ? String(image_file_id) : null;
  return {
    ...toClientDocument(document),
    image_url: imageId ? `/api/works/${_id}/image?v=${imageId}` : null,
  };
}

function getWorkImageBucket() {
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "portfolio_work_images" });
}

async function removeWorkImage(bucket, fileId, message) {
  if (!fileId) return;
  try {
    await bucket.delete(fileId);
  } catch (error) {
    console.error(message, error?.name || "MongoDB error");
  }
}

function textValue(value, label, maxLength, required = true) {
  if (typeof value !== "string") {
    if (!required && (value === null || value === undefined || value === "")) return "";
    throw new BadRequestError(`${label} must be text.`);
  }
  const text = value.trim();
  if (required && !text) throw new BadRequestError(`${label} is required.`);
  if (text.length > maxLength) throw new BadRequestError(`${label} must be at most ${maxLength} characters.`);
  return text;
}

function safeUrl(value, allowContactProtocols = false) {
  if (value === null || value === undefined || value === "") return null;
  const text = textValue(value, "URL", 500);
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new BadRequestError("Enter a valid URL.");
  }
  const protocols = allowContactProtocols
    ? ["http:", "https:", "tel:", "mailto:"]
    : ["http:", "https:"];
  if (!protocols.includes(url.protocol) || url.username || url.password) {
    throw new BadRequestError("This URL protocol is not allowed.");
  }
  return url.href;
}

function getWorkPayload(body) {
  return {
    title: textValue(body?.title, "Title", 100),
    description: textValue(body?.description ?? "", "Description", 500, false),
    video_url: safeUrl(body?.video_url),
  };
}

function getContactPayload(body) {
  return {
    platform: textValue(body?.platform, "Platform", 40),
    label: textValue(body?.label, "Label", 80),
    url: safeUrl(body?.url, true),
  };
}

async function findValidSession(req) {
  const token = req.cookies[sessionCookie];
  if (typeof token !== "string" || token.length > 100) return null;
  return AdminSession.findOne({
    token_hash: hashToken(token),
    expires_at: { $gt: new Date() },
  });
}

const requireAdmin = asyncRoute(async (req, res, next) => {
  if (!(await findValidSession(req))) {
    res.status(401).json({ error: "Sign in to manage portfolio content." });
    return;
  }
  next();
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many sign-in attempts. Try again in 15 minutes." },
});

app.get(
  "/api/health",
  (_req, res) => res.status(mongoose.connection.readyState === 1 ? 200 : 503).json({
    status: mongoose.connection.readyState === 1 ? "ok" : "database-unavailable",
  }),
);

app.get(
  "/api/content",
  asyncRoute(async (_req, res) => {
    const [works, contacts] = await Promise.all([
      PortfolioWork.find().sort({ sort_order: 1, created_at: 1 }).lean(),
      PortfolioContact.find().sort({ sort_order: 1, created_at: 1 }).lean(),
    ]);
    res.json({
      works: works.map(toClientWorkDocument),
      contacts: contacts.map(toClientDocument),
    });
  }),
);

app.get(
  "/api/works/:id/image",
  asyncRoute(async (req, res, next) => {
    const work = await PortfolioWork.findById(req.params.id).select("image_file_id").lean();
    if (!work?.image_file_id) {
      res.status(404).json({ error: "Work image not found." });
      return;
    }

    const bucket = getWorkImageBucket();
    const file = await bucket.find({ _id: work.image_file_id }).next();
    if (!file) {
      res.status(404).json({ error: "Work image not found." });
      return;
    }

    res.set({
      "Cache-Control": "public, max-age=31536000, immutable",
      "Content-Type": file.metadata?.contentType || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
    });
    const download = bucket.openDownloadStream(file._id);
    download.on("error", (error) => {
      if (res.headersSent) {
        res.destroy(error);
      } else {
        next(error);
      }
    });
    download.pipe(res);
  }),
);

app.post(
  "/api/auth/login",
  loginLimiter,
  asyncRoute(async (req, res) => {
    if (!adminPassword) {
      res.status(503).json({ error: "Admin sign-in is not configured. Set ADMIN_PASSWORD in the server .env file." });
      return;
    }
    if (typeof req.body?.password !== "string" || !safeEqual(req.body.password, adminPassword)) {
      res.status(401).json({ error: "Incorrect password." });
      return;
    }

    const token = crypto.randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + sessionDurationMs);
    await AdminSession.create({ token_hash: hashToken(token), expires_at: expiresAt });
    res.cookie(sessionCookie, token, {
      httpOnly: true,
      sameSite: "strict",
      secure: isProduction,
      expires: expiresAt,
      path: "/",
    });
    res.json({ authenticated: true });
  }),
);

app.get(
  "/api/auth/session",
  asyncRoute(async (req, res) => {
    res.json({ authenticated: Boolean(await findValidSession(req)) });
  }),
);

app.post(
  "/api/auth/logout",
  asyncRoute(async (req, res) => {
    const token = req.cookies[sessionCookie];
    if (typeof token === "string" && token.length <= 100) {
      await AdminSession.deleteOne({ token_hash: hashToken(token) });
    }
    res.clearCookie(sessionCookie, { httpOnly: true, sameSite: "strict", secure: isProduction, path: "/" });
    res.json({ authenticated: false });
  }),
);

app.post(
  "/api/admin/works",
  requireAdmin,
  asyncRoute(async (req, res) => {
    const payload = getWorkPayload(req.body);
    const highestOrder = await PortfolioWork.findOne().sort({ sort_order: -1 }).select("sort_order").lean();
    const work = await PortfolioWork.create({
      ...payload,
      sort_order: (highestOrder?.sort_order ?? 0) + 1,
    });
    res.status(201).json({ work: toClientWorkDocument(work.toObject()) });
  }),
);

app.post(
  "/api/admin/works/:id/image",
  requireAdmin,
  workImageUpload,
  asyncRoute(async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: "Choose an image to upload." });
      return;
    }

    const work = await PortfolioWork.findById(req.params.id).select("image_file_id").lean();
    if (!work) {
      res.status(404).json({ error: "Work item not found." });
      return;
    }

    const bucket = getWorkImageBucket();
    const newImageId = await new Promise((resolve, reject) => {
      const upload = bucket.openUploadStream("portfolio-work-image", {
        metadata: { contentType: req.file.mimetype },
      });
      upload.once("error", reject);
      upload.once("finish", () => resolve(upload.id));
      upload.end(req.file.buffer);
    });

    let updatedWork;
    try {
      updatedWork = await PortfolioWork.findByIdAndUpdate(
        req.params.id,
        { image_file_id: newImageId },
        { new: true, runValidators: true },
      ).lean();
    } catch (error) {
      await removeWorkImage(bucket, newImageId, "Could not clean up an unused work image:");
      throw error;
    }

    if (!updatedWork) {
      await removeWorkImage(bucket, newImageId, "Could not clean up an unused work image:");
      res.status(404).json({ error: "Work item not found." });
      return;
    }

    if (work.image_file_id) {
      await removeWorkImage(bucket, work.image_file_id, "Could not remove the previous work image:");
    }
    res.json({ work: toClientWorkDocument(updatedWork) });
  }),
);

app.put(
  "/api/admin/works/:id",
  requireAdmin,
  asyncRoute(async (req, res) => {
    const work = await PortfolioWork.findByIdAndUpdate(
      req.params.id,
      getWorkPayload(req.body),
      { new: true, runValidators: true },
    ).lean();
    if (!work) {
      res.status(404).json({ error: "Work item not found." });
      return;
    }
    res.json({ work: toClientWorkDocument(work) });
  }),
);

app.delete(
  "/api/admin/works/:id",
  requireAdmin,
  asyncRoute(async (req, res) => {
    const work = await PortfolioWork.findByIdAndDelete(req.params.id).lean();
    if (!work) {
      res.status(404).json({ error: "Work item not found." });
      return;
    }
    if (work.image_file_id) {
      await removeWorkImage(getWorkImageBucket(), work.image_file_id, "Could not remove the deleted work image:");
    }
    res.json({ deleted: true });
  }),
);

app.post(
  "/api/admin/contacts",
  requireAdmin,
  asyncRoute(async (req, res) => {
    const payload = getContactPayload(req.body);
    const highestOrder = await PortfolioContact.findOne().sort({ sort_order: -1 }).select("sort_order").lean();
    const contact = await PortfolioContact.create({
      ...payload,
      sort_order: (highestOrder?.sort_order ?? 0) + 1,
    });
    res.status(201).json({ contact: toClientDocument(contact.toObject()) });
  }),
);

app.put(
  "/api/admin/contacts/:id",
  requireAdmin,
  asyncRoute(async (req, res) => {
    const contact = await PortfolioContact.findByIdAndUpdate(
      req.params.id,
      getContactPayload(req.body),
      { new: true, runValidators: true },
    ).lean();
    if (!contact) {
      res.status(404).json({ error: "Contact link not found." });
      return;
    }
    res.json({ contact: toClientDocument(contact) });
  }),
);

app.delete(
  "/api/admin/contacts/:id",
  requireAdmin,
  asyncRoute(async (req, res) => {
    const contact = await PortfolioContact.findByIdAndDelete(req.params.id).lean();
    if (!contact) {
      res.status(404).json({ error: "Contact link not found." });
      return;
    }
    res.json({ deleted: true });
  }),
);

app.use("/api", (_req, res) => res.status(404).json({ error: "API route not found." }));

if (isProduction) {
  const root = path.dirname(fileURLToPath(import.meta.url));
  const distPath = path.resolve(root, "..", "dist");
  app.use(express.static(distPath));
  app.get("/{*path}", (_req, res) => res.sendFile(path.join(distPath, "index.html")));
}

app.use((error, _req, res, _next) => {
  if (error?.type === "entity.parse.failed") {
    res.status(400).json({ error: "Request body must contain valid JSON." });
    return;
  }
  if (error?.type === "entity.too.large") {
    res.status(413).json({ error: "Request body is too large." });
    return;
  }
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      res.status(413).json({ error: "Work images must be 4 MB or smaller." });
      return;
    }
    res.status(400).json({ error: "Invalid image upload." });
    return;
  }
  if (error instanceof BadRequestError) {
    res.status(400).json({ error: error.message });
    return;
  }
  if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) {
    res.status(400).json({ error: error.message });
    return;
  }
  console.error("API request failed:", error?.name || "UnknownError");
  res.status(500).json({ error: "The request could not be completed." });
});

export { app };

async function start() {
  await connectToDatabase();
  app.listen(port, isProduction ? "0.0.0.0" : "127.0.0.1", () => {
    console.log(`Kaiina API listening on http://127.0.0.1:${port}`);
    if (!adminPassword) console.warn("Admin sign-in is disabled until ADMIN_PASSWORD is set in .env.");
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  start().catch((error) => {
    console.error("Could not start the API:", error?.name || "MongoDB connection error");
    process.exitCode = 1;
  });
}
