const axios = require("axios");

/**
 * Omada Open API integration (Client Credentials mode).
 *
 * CONFIRMED / HIGH CONFIDENCE (verified against TP-Link's own working
 * examples in their community forum, not guessed):
 *   - Token endpoint: POST {baseUrl}/openapi/authorize/token?grant_type=client_credentials
 *     Body: { omadacId, client_id, client_secret }
 *     Returns: { errorCode: 0, result: { accessToken, expiresIn, ... } }
 *   - All subsequent calls: Authorization: Bearer <accessToken>
 *
 * BEST-EFFORT / NEEDS VERIFICATION against the client's actual controller:
 *   - Voucher status/usage lookups. TP-Link's own community has multiple
 *     open reports of "Path not found" bugs on some voucher endpoints
 *     depending on controller firmware version — this is a real,
 *     acknowledged issue on TP-Link's side, not something fixable from
 *     our end. getVoucherUsage() below is written defensively: if the
 *     endpoint shape doesn't match this exact controller/firmware, it
 *     logs the raw error and falls back to safe placeholder data rather
 *     than crashing the bot.
 *
 * HOW TO VERIFY / FIX if getVoucherUsage() doesn't work first try:
 *   1. In the Omada dashboard, go to Settings > Platform Integration > Open API
 *   2. Click "Online API Document" (top-right) — this opens YOUR controller's
 *      exact live Swagger docs, which is more authoritative than anything
 *      found via general web search, since it matches your specific
 *      controller version/firmware exactly.
 *   3. Find the voucher/hotspot-client-status endpoint there, compare its
 *      path and field names against OMADA_VOUCHER_STATUS_PATH below, and
 *      adjust the one constant if it differs.
 */

let cachedToken = null;
let cachedTokenExpiry = 0;

function getBaseUrl() {
  return (process.env.OMADA_BASE_URL || "").replace(/\/$/, "");
}

// Adjust this one line if your controller's live Swagger doc shows a
// different path (see verification steps above) — kept as a single
// constant specifically so that fix is a one-line change, not a rewrite.
function voucherStatusPath(siteId, voucherCode) {
  return `/openapi/v1/${process.env.OMADA_OMADAC_ID}/sites/${siteId}/hotspot/vouchers?code=${voucherCode}`;
}

async function getAccessToken() {
  if (cachedToken && Date.now() < cachedTokenExpiry) {
    return cachedToken;
  }

  const url = `${getBaseUrl()}/openapi/authorize/token?grant_type=client_credentials`;

  const response = await axios.post(
    url,
    {
      omadacId: process.env.OMADA_OMADAC_ID,
      client_id: process.env.OMADA_CLIENT_ID,
      client_secret: process.env.OMADA_CLIENT_SECRET,
    },
    { headers: { "Content-Type": "application/json" } }
  );

  if (response.data.errorCode !== 0) {
    throw new Error(`Omada auth failed: ${response.data.msg || "unknown error"}`);
  }

  const { accessToken, expiresIn } = response.data.result;
  cachedToken = accessToken;
  // Refresh 60s before actual expiry as a safety margin.
  cachedTokenExpiry = Date.now() + (expiresIn - 60) * 1000;
  return cachedToken;
}

async function omadaRequest(method, path) {
  const token = await getAccessToken();
  const response = await axios({
    method,
    url: `${getBaseUrl()}${path}`,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
  });
  return response.data;
}

/**
 * Returns the list of sites visible to this API app — useful for a
 * one-time setup check to confirm your OMADA_SITE_ID is correct.
 */
async function getSites() {
  const data = await omadaRequest("GET", `/openapi/v1/${process.env.OMADA_OMADAC_ID}/sites`);
  if (data.errorCode !== 0) {
    throw new Error(`Omada getSites failed: ${data.msg}`);
  }
  return data.result?.data || data.result || [];
}

/**
 * Looks up real usage for a voucher code. Falls back to safe placeholder
 * data (rather than throwing) if the endpoint doesn't match this
 * controller's exact firmware — see the verification steps in the file
 * header comment. This keeps /balance working (with a clear "pending"
 * note) even before the exact endpoint shape is confirmed against the
 * client's live Swagger doc.
 */
async function getVoucherUsage(voucherCode) {
  const siteId = process.env.OMADA_SITE_ID;

  try {
    const data = await omadaRequest("GET", voucherStatusPath(siteId, voucherCode));

    if (data.errorCode !== 0) {
      console.warn(`⚠️ Omada voucher lookup returned an error for ${voucherCode}:`, data.msg);
      return fallbackUsage("Omada API returned an error — see server logs");
    }

    const voucher = Array.isArray(data.result?.data) ? data.result.data[0] : data.result;
    if (!voucher) {
      return fallbackUsage("Voucher not found on controller yet");
    }

    // Field names below are best-effort based on Omada's known voucher
    // model — confirm against your controller's live Swagger doc and
    // adjust if named differently on your firmware version.
    return {
      usedGB: voucher.usedTraffic ? (voucher.usedTraffic / 1e9).toFixed(2) : 0,
      remainingGB: voucher.remainingTraffic ? (voucher.remainingTraffic / 1e9).toFixed(2) : null,
      expiresAt: voucher.expirationTime ? new Date(voucher.expirationTime).toLocaleString() : "Not started yet",
    };
  } catch (err) {
    console.warn(`⚠️ Omada voucher lookup failed for ${voucherCode}:`, err.message);
    return fallbackUsage("Omada integration not fully verified yet — see utils/omada.js header comment");
  }
}

function fallbackUsage(note) {
  return { usedGB: 0, remainingGB: null, expiresAt: "Not started yet", note };
}

module.exports = { getAccessToken, getSites, getVoucherUsage };
