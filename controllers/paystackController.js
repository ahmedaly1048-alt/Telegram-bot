const Order = require("../models/Order");
const { isValidPaystackSignature, verifyTransaction } = require("../utils/paystack");
const { fulfillOrder } = require("../utils/orderService");
const { sendPaymentConfirmation, sendOutOfStockNotice } = require("../utils/notify");

/**
 * Handles POST /api/paystack/webhook
 * Requires the raw request body (see routes/paystackRoutes.js) since the
 * signature is computed over the exact raw bytes Paystack sent.
 */
async function handlePaystackWebhook(req, res, bot) {
  const signature = req.headers["x-paystack-signature"];

  if (!signature || !isValidPaystackSignature(req.body, signature)) {
    console.warn("⚠️ Invalid Paystack webhook signature — ignoring request");
    return res.sendStatus(401);
  }

  // Acknowledge receipt immediately — Paystack retries if it doesn't get a
  // fast 200, so we respond first and process after.
  res.sendStatus(200);

  const event = JSON.parse(req.body.toString());

  if (event.event !== "charge.success") {
    return; // Ignore other event types for now
  }

  const reference = event.data.reference;

  try {
    // Double-check directly with Paystack rather than trusting the webhook
    // payload alone — cheap extra safety against spoofed/replayed events.
    const verified = await verifyTransaction(reference);
    if (verified.status !== "success") return;

    const order = await Order.findOne({ paystackReference: reference });
    if (!order) {
      console.warn(`⚠️ Webhook for unknown order reference: ${reference}`);
      return;
    }
    if (order.status === "fulfilled") {
      return; // Already processed — avoid double-fulfilling on duplicate webhooks
    }

    const result = await fulfillOrder(order);

    if (!result) {
      // Out of stock — let the customer know, and this is exactly the kind
      // of thing the admin panel's stock view should flag too.
      await sendOutOfStockNotice(bot, order);
      return;
    }

    const { plan, voucher } = result;

    await sendPaymentConfirmation(bot, order, plan, voucher);
  } catch (err) {
    console.error("❌ Error processing Paystack webhook:", err.message);
  }
}

module.exports = { handlePaystackWebhook };
