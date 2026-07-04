/**
 * Shared message-building logic for post-payment notifications, used by
 * BOTH the real Paystack webhook controller and the terminal simulator
 * (simulate.js) — so what you see in the simulator is guaranteed to be
 * word-for-word identical to what a real Telegram customer would receive.
 */

async function sendPaymentConfirmation(bot, order, plan, voucher) {
  await bot.telegram.sendMessage(
    order.telegramChatId,
    `✅ Payment Confirmed!\n\n` +
      `🎫 Your voucher code: ${voucher.code}\n\n` +
      `📶 How to connect:\n` +
      `1. Connect to WiFi\n` +
      `2. Open your browser\n` +
      `3. Enter code: ${voucher.code}\n` +
      `4. Enjoy! 🚀\n\n` +
      `📦 Plan: ${plan.label}\n` +
      `💰 Paid: ₦${order.amount}`
  );
}

async function sendOutOfStockNotice(bot, order) {
  await bot.telegram.sendMessage(
    order.telegramChatId,
    "✅ Payment received, but we're temporarily out of stock for that plan. " +
      "Our team has been notified and will send your voucher shortly."
  );
}

module.exports = { sendPaymentConfirmation, sendOutOfStockNotice };
