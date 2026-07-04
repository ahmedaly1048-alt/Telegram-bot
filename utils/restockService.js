const Voucher = require("../models/Voucher");

/**
 * Parses a raw pasted block of voucher codes (one per line, or comma/space
 * separated) and inserts them as available stock for the given plan.
 * Duplicate codes (already in the DB) are skipped rather than causing the
 * whole batch to fail, since MongoDB enforces a unique index on `code`.
 */
async function restockPlan(planId, rawText) {
  const codes = rawText
    .split(/[\n,]+/)
    .map((c) => c.trim())
    .filter(Boolean);

  if (!codes.length) {
    return { added: 0, skipped: 0, total: 0 };
  }

  const existing = await Voucher.find({ code: { $in: codes } }).select("code");
  const existingSet = new Set(existing.map((v) => v.code));

  const newCodes = codes.filter((c) => !existingSet.has(c));

  if (newCodes.length) {
    await Voucher.insertMany(
      newCodes.map((code) => ({ plan: planId, code, status: "available" }))
    );
  }

  return {
    added: newCodes.length,
    skipped: codes.length - newCodes.length,
    total: codes.length,
  };
}

module.exports = { restockPlan };
