const mongoose = require("mongoose");

const adminSchema = new mongoose.Schema(
  {
    telegramChatId: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    // "superadmin" can add/remove other admins; "admin" can only view panels + restock
    role: { type: String, enum: ["admin", "superadmin"], default: "admin" },
    active: { type: Boolean, default: true },
    // Set when an admin has tapped "Restock" and picked a plan — the bot's
    // next text message from this chat is treated as pasted voucher codes
    // for that plan, rather than a normal message.
    awaitingRestockPlan: { type: mongoose.Schema.Types.ObjectId, ref: "Plan", default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Admin", adminSchema);
