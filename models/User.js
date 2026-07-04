const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    telegramChatId: { type: String, required: true, unique: true },
    telegramUsername: { type: String },
    firstName: { type: String },
    // Simple in-memory-style session state for the current conversation step,
    // e.g. "awaiting_plan_selection" — kept in DB so it survives server restarts
    sessionState: { type: String, default: null },
    pendingPlan: { type: mongoose.Schema.Types.ObjectId, ref: "Plan", default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model("User", userSchema);
