/**
 * Run with: node seed.js
 * Populates the plans collection (matching the client's original pricing)
 * and generates a batch of placeholder vouchers per plan so the full
 * purchase flow can be tested end to end before real Omada-generated
 * voucher codes are imported via the admin Restock flow.
 */
require("dotenv").config();
const connectDB = require("./config/db");
const Plan = require("./models/Plan");
const Voucher = require("./models/Voucher");

const PLANS = [
  { label: "2GB — ₦520 (7 days)", dataAmount: "2GB", price: 520, validityDays: 7, routerProfile: "2GB-7D" },
  { label: "6GB — ₦1,050 (7 days)", dataAmount: "6GB", price: 1050, validityDays: 7, routerProfile: "6GB-7D" },
  { label: "13GB — ₦2,100 (7 days)", dataAmount: "13GB", price: 2100, validityDays: 7, routerProfile: "13GB-7D" },
  { label: "25GB — ₦3,700 (7 days)", dataAmount: "25GB", price: 3700, validityDays: 7, routerProfile: "25GB-7D" },
  { label: "40GB — ₦5,300 (30 days)", dataAmount: "40GB", price: 5300, validityDays: 30, routerProfile: "40GB-30D" },
  { label: "90GB — ₦10,400 (30 days)", dataAmount: "90GB", price: 10400, validityDays: 30, routerProfile: "90GB-30D" },
  { label: "200GB — ₦21,000 (30 days)", dataAmount: "200GB", price: 21000, validityDays: 30, routerProfile: "200GB-30D" },
  { label: "400GB — ₦36,000 (30 days)", dataAmount: "400GB", price: 36000, validityDays: 30, routerProfile: "400GB-30D" },
];

function randomVoucherCode() {
  return Math.floor(100000 + Math.random() * 900000).toString(); // 6-digit code, like the demo
}

async function seed() {
  await connectDB();

  for (let i = 0; i < PLANS.length; i++) {
    const planData = { ...PLANS[i], sortOrder: i, active: true };
    const plan = await Plan.findOneAndUpdate(
      { dataAmount: planData.dataAmount, validityDays: planData.validityDays },
      planData,
      { upsert: true, new: true }
    );

    // Only add sample vouchers if this plan has none yet, so re-running the
    // seed script doesn't keep piling on duplicates.
    const existingCount = await Voucher.countDocuments({ plan: plan._id });
    if (existingCount === 0) {
      const sampleVouchers = Array.from({ length: 20 }, () => ({
        plan: plan._id,
        code: randomVoucherCode(),
        status: "available",
      }));
      await Voucher.insertMany(sampleVouchers);
      console.log(`Seeded 20 vouchers for ${plan.label}`);
    }
  }

  console.log("✅ Seed complete");
  process.exit(0);
}

seed().catch((err) => {
  console.error("❌ Seed failed:", err);
  process.exit(1);
});
