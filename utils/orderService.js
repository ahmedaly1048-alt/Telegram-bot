const Voucher = require("../models/Voucher");
const Order = require("../models/Order");
const Plan = require("../models/Plan");

/**
 * Called once a Paystack payment is confirmed as successful.
 * Pulls one unused voucher from stock for the order's plan, marks it sold,
 * marks the order fulfilled, and returns everything the bot needs to
 * message the customer.
 *
 * Returns null if no stock is available (out-of-stock edge case) so the
 * caller can notify the customer/admin instead of crashing.
 */
async function fulfillOrder(order) {
  const plan = await Plan.findById(order.plan);

  const voucher = await Voucher.findOneAndUpdate(
    { plan: order.plan, status: "available" },
    {
      status: "sold",
      soldTo: order.telegramChatId,
      order: order._id,
      soldAt: new Date(),
    },
    { new: true, sort: { createdAt: 1 } } // oldest-added voucher goes out first
  );

  if (!voucher) {
    // Out of stock — mark order paid but not fulfilled so admin can see it
    // needs a manual restock + manual voucher delivery.
    order.status = "paid";
    await order.save();
    return null;
  }

  order.status = "fulfilled";
  order.voucher = voucher._id;
  await order.save();

  return { plan, voucher };
}

module.exports = { fulfillOrder };
