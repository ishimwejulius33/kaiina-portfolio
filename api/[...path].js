import { app, connectToDatabase } from "../server/index.js";

export default async function handler(req, res) {
  try {
    await connectToDatabase();
  } catch (error) {
    console.error("Could not connect to MongoDB:", error?.name || "Database connection error");
    res.status(503).json({ error: "Portfolio database is unavailable. Check the MONGO_URL deployment setting." });
    return;
  }

  return app(req, res);
}
