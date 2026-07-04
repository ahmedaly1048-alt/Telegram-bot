const mongoose = require("mongoose");

const voucherSchema = new mongoose.Schema(
  {
    plan: { type: mongoose.Schema.Types.ObjectId, ref: "Plan", required: true },
    code: { type: String, required: true, unique: true },
    status: {
      type: String,
      enum: ["available", "sold"],
      default: "available",
    },
    soldTo: { type: String, default: null }, // Telegram chat ID of buyer
    order: { type: mongoose.Schema.Types.ObjectId, ref: "Order", default: null },
    soldAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Speeds up "find one available voucher for this plan" queries
voucherSchema.index({ plan: 1, status: 1 });

module.exports = mongoose.model("Voucher", voucherSchema);
