const mongoose = require("mongoose");

const planSchema = new mongoose.Schema(
  {
    // e.g. "13GB — ₦2,100 (7 days)"
    label: { type: String, required: true },
    dataAmount: { type: String, required: true }, // "13GB"
    price: { type: Number, required: true }, // amount in Naira, e.g. 2100
    validityDays: { type: Number, required: true }, // 7 or 30
    // Router-side profile/plan name this maps to on Omada (used for
    // matching voucher batches created in the Omada dashboard)
    routerProfile: { type: String, required: true },
    active: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Plan", planSchema);
