const mongoose = require("mongoose");

const orderSchema = new mongoose.Schema(
  {
    telegramChatId: { type: String, required: true },
    telegramUsername: { type: String },
    plan: { type: mongoose.Schema.Types.ObjectId, ref: "Plan", required: true },
    amount: { type: Number, required: true },
    paystackReference: { type: String, required: true, unique: true },
    status: {
      type: String,
      enum: ["pending", "paid", "failed", "fulfilled"],
      default: "pending",
    },
    voucher: { type: mongoose.Schema.Types.ObjectId, ref: "Voucher", default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Order", orderSchema);
