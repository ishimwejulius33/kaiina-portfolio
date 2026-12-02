import "dotenv/config";
import mongoose from "mongoose";
import { PortfolioContact, PortfolioWork } from "./models.js";

const defaultWorks = [
  {
    title: "Video Production",
    description: "From the first idea through the final cut, every detail serves the story.",
    sort_order: 1,
  },
  {
    title: "Cinematography",
    description: "Intentional framing and light that make each moment feel memorable.",
    sort_order: 2,
  },
  {
    title: "Creative Direction",
    description: "A clear creative vision that brings the message and visuals together.",
    sort_order: 3,
  },
];

const defaultContacts = [
  {
    platform: "WhatsApp",
    label: "Chat on WhatsApp",
    url: "https://wa.me/250798882402",
    sort_order: 1,
  },
  {
    platform: "Phone",
    label: "Call +250798882402",
    url: "tel:+250798882402",
    sort_order: 2,
  },
];

async function seed() {
  const mongoUri = process.env.MONGO_URL || process.env["MONGO-URL"] || process.env.MONGO_DB;
  if (!mongoUri) throw new Error("Add the cluster URI to MONGO_URL in .env.");

  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  const [workCount, contactCount] = await Promise.all([
    PortfolioWork.countDocuments(),
    PortfolioContact.countDocuments(),
  ]);
  if (workCount === 0) await PortfolioWork.insertMany(defaultWorks);
  if (contactCount === 0) await PortfolioContact.insertMany(defaultContacts);
  console.log(`Portfolio defaults ready (works: ${workCount || defaultWorks.length}, contacts: ${contactCount || defaultContacts.length}).`);
}

seed()
  .catch((error) => {
    console.error("Could not seed MongoDB:", error?.name || "Database error");
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
