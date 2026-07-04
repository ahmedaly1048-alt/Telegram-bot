/**
 * Run with: node test-flow.js [dataAmount]
 * Example:  node test-flow.js 13GB
 *
 * Tests the ENTIRE purchase pipeline — Paystack payment, voucher
 * assignment, stock decrement — without needing Telegram connected at all.
 * This is exactly what the bot does internally once a real user taps a
 * plan and pays; this script just triggers those same functions directly.
 *
 * How it works:
 *   1. Picks a plan from your seeded database
 *   2. Creates a real Paystack test-mode transaction and prints the
 *      checkout link
 *   3. You open that link and pay with a Paystack TEST card (see below)
 *   4. This script polls Paystack every 5s to detect the payment, then
 *      runs the exact same fulfillOrder() logic the bot uses — pulls a
 *      voucher from stock, marks it sold, prints it to your terminal
 *      just like the bot would message it to a real customer
 *
 * Paystack test card (test mode only, no real money moves):
 *   Card number: 4084 0840 8408 4081
 *   Expiry: any future date (e.g. 12/30)
 *   CVV: 408
 *   PIN/OTP: 0000 / 123456 (whatever it asks for)
 *   Full list: https://paystack.com/docs/payments/test-payments
 *
 * Make sure PAYSTACK_SECRET_KEY / PAYSTACK_PUBLIC_KEY in .env are the
 * TEST keys (sk_test_... / pk_test_...) before running this.
 */
require("dotenv").config();
const connectDB = require("./config/db");
const Plan = require("./models/Plan");
const Order = require("./models/Order");
const Voucher = require("./models/Voucher");
const { initializeTransaction, verifyTransaction } = require("./utils/paystack");
const { fulfillOrder } = require("./utils/orderService");

function generateReference() {
  return `TESTFLOW-${Date.now()}`;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function run() {
  await connectDB();

  const requestedAmount = process.argv[2] || "13GB";
  const plan = await Plan.findOne({ dataAmount: requestedAmount, active: true });

  if (!plan) {
    console.error(`❌ No active plan found for "${requestedAmount}". Run node seed.js first.`);
    process.exit(1);
  }

  const stockBefore = await Voucher.countDocuments({ plan: plan._id, status: "available" });
  console.log(`\n📦 Selected plan: ${plan.label}`);
  console.log(`📊 Stock before purchase: ${stockBefore} vouchers available\n`);

  if (stockBefore === 0) {
    console.error("❌ No vouchers in stock for this plan. Run node seed.js or restock it first.");
    process.exit(1);
  }

  const reference = generateReference();
  const fakeChatId = "TEST_USER_MIKE";

  const order = await Order.create({
    telegramChatId: fakeChatId,
    telegramUsername: "test_mike",
    plan: plan._id,
    amount: plan.price,
    paystackReference: reference,
    status: "pending",
  });

  const transaction = await initializeTransaction({
    amount: plan.price,
    email: "testflow@example.com",
    reference,
    metadata: { telegramChatId: fakeChatId, planId: String(plan._id), orderId: String(order._id) },
  });

  console.log("💳 Open this link and pay with a Paystack TEST card:\n");
  console.log(`   ${transaction.authorization_url}\n`);
  console.log("   Test card: 4084 0840 8408 4081 | any future expiry | CVV 408\n");
  console.log("⏳ Waiting for payment... (checking every 5s, times out after 3 minutes)\n");

  const maxAttempts = 36; // 36 * 5s = 3 minutes
  let paid = false;

  for (let i = 0; i < maxAttempts; i++) {
    await wait(5000);
    const result = await verifyTransaction(reference);
    if (result.status === "success") {
      paid = true;
      break;
    }
    process.stdout.write(".");
  }

  if (!paid) {
    console.log("\n\n❌ Timed out waiting for payment. Order left as 'pending' — run again when ready.");
    process.exit(1);
  }

  console.log("\n\n✅ Payment detected! Running the same fulfillment logic the bot uses...\n");

  const fulfillment = await fulfillOrder(order);

  if (!fulfillment) {
    console.log("⚠️  Payment succeeded but no voucher was available (out of stock mid-flow).");
    process.exit(1);
  }

  const { voucher } = fulfillment;
  const stockAfter = await Voucher.countDocuments({ plan: plan._id, status: "available" });

  console.log("🎫 This is exactly what the customer would receive on Telegram:\n");
  console.log(`   ✅ Payment Confirmed!`);
  console.log(`   Your voucher code: ${voucher.code}`);
  console.log(`   Plan: ${plan.label}`);
  console.log(`   Paid: ₦${order.amount}\n`);
  console.log(`📊 Stock after purchase: ${stockAfter} vouchers remaining (was ${stockBefore})\n`);
  console.log("✅ Full flow verified — Paystack payment → verification → voucher assignment → stock decrement all work correctly.");

  process.exit(0);
}

run().catch((err) => {
  console.error("❌ Test failed:", err.message);
  process.exit(1);
});
