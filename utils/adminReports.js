const Order = require("../models/Order");
const Voucher = require("../models/Voucher");
const Plan = require("../models/Plan");
const { getStartOfTodayLagos } = require("./dateUtils");

/**
 * Today's fulfilled orders — used for the "Today's Sales" admin panel.
 */
async function getTodaysSales() {
  const startOfDay = getStartOfTodayLagos();

  const orders = await Order.find({
    status: "fulfilled",
    createdAt: { $gte: startOfDay },
  })
    .populate("plan")
    .sort({ createdAt: -1 });

  return orders;
}

/**
 * Remaining voucher count per plan — used for "Stock Levels".
 * Includes plans with zero stock so low/out-of-stock plans are visible,
 * not just silently missing from the list.
 */
async function getStockLevels() {
  const plans = await Plan.find({ active: true }).sort({ sortOrder: 1 });

  const counts = await Voucher.aggregate([
    { $match: { status: "available" } },
    { $group: { _id: "$plan", count: { $sum: 1 } } },
  ]);

  const countMap = new Map(counts.map((c) => [String(c._id), c.count]));

  return plans.map((plan) => ({
    plan,
    remaining: countMap.get(String(plan._id)) || 0,
  }));
}

/**
 * Today's revenue total + top-selling plan + per-plan breakdown.
 */
async function getRevenueSummary() {
  const orders = await getTodaysSales();

  const total = orders.reduce((sum, o) => sum + o.amount, 0);

  const breakdown = new Map(); // planLabel -> { count, revenue }
  for (const order of orders) {
    const key = order.plan.label;
    const entry = breakdown.get(key) || { count: 0, revenue: 0 };
    entry.count += 1;
    entry.revenue += order.amount;
    breakdown.set(key, entry);
  }

  let topPlan = null;
  let topCount = 0;
  for (const [label, entry] of breakdown) {
    if (entry.count > topCount) {
      topCount = entry.count;
      topPlan = label;
    }
  }

  return {
    total,
    salesCount: orders.length,
    topPlan,
    topPlanCount: topCount,
    breakdown, // Map<label, {count, revenue}>
  };
}

module.exports = { getTodaysSales, getStockLevels, getRevenueSummary };
