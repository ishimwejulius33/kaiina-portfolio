import { app, connectToDatabase } from "../server/index.js";

export default async function handler(req, res) {
  const route = req.query?.path;
  if (typeof route !== "string" || !route) {
    res.status(404).json({ error: "API route not found." });
    return;
  }

  const searchParams = new URL(req.url, "http://localhost").searchParams;
  searchParams.delete("path");
  const query = searchParams.toString();
  req.url = `/api/${route}${query ? `?${query}` : ""}`;

  try {
    await connectToDatabase();
  } catch (error) {
    console.error("Could not connect to MongoDB:", error?.name || "Database connection error");
    res.status(503).json({ error: "Portfolio database is unavailable. Check the MONGO_URL deployment setting." });
    return;
  }

  return app(req, res);
}
