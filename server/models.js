import mongoose from "mongoose";

const workSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 100 },
  description: { type: String, default: "", trim: true, maxlength: 500 },
  video_url: { type: String, default: null, maxlength: 500 },
  image_file_id: { type: mongoose.Schema.Types.ObjectId, default: null },
  sort_order: { type: Number, required: true, default: 0 },
  created_at: { type: Date, required: true, default: Date.now },
});

const contactSchema = new mongoose.Schema({
  platform: { type: String, required: true, trim: true, maxlength: 40 },
  label: { type: String, required: true, trim: true, maxlength: 80 },
  url: { type: String, required: true, trim: true, maxlength: 500 },
  sort_order: { type: Number, required: true, default: 0 },
  created_at: { type: Date, required: true, default: Date.now },
});

const adminSessionSchema = new mongoose.Schema({
  token_hash: { type: String, required: true, unique: true },
  expires_at: { type: Date, required: true, expires: 0 },
});

export const PortfolioWork =
  mongoose.models.PortfolioWork || mongoose.model("PortfolioWork", workSchema);
export const PortfolioContact =
  mongoose.models.PortfolioContact || mongoose.model("PortfolioContact", contactSchema);
export const AdminSession =
  mongoose.models.AdminSession || mongoose.model("AdminSession", adminSessionSchema);
