/**
 * Returns a Date representing midnight today in Africa/Lagos (WAT, UTC+1,
 * no DST), so "Today's Sales" always matches the client's local day
 * regardless of what timezone the server itself runs in.
 */
function getStartOfTodayLagos() {
  const now = new Date();
  const lagosDateStr = now.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" }); // "YYYY-MM-DD"
  return new Date(`${lagosDateStr}T00:00:00+01:00`);
}

module.exports = { getStartOfTodayLagos };
