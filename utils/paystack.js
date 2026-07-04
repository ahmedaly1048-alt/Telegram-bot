const axios = require("axios");
const crypto = require("crypto");

const PAYSTACK_BASE_URL = "https://api.paystack.co";

const paystackClient = axios.create({
  baseURL: PAYSTACK_BASE_URL,
  headers: {
    // .trim() guards against trailing whitespace/newlines that sometimes
    // sneak in when copy-pasting a key into .env (common on Windows) —
    // Paystack rejects a key with stray whitespace as invalid.
    Authorization: `Bearer ${(process.env.PAYSTACK_SECRET_KEY || "").trim()}`,
    "Content-Type": "application/json",
  },
});

/**
 * Initializes a Paystack transaction and returns the checkout URL + reference.
 * amount must be passed in Naira; Paystack expects kobo (amount * 100).
 */
async function initializeTransaction({ amount, email, reference, metadata }) {
  try {
    const response = await paystackClient.post("/transaction/initialize", {
      amount: Math.round(amount * 100),
      email, // Paystack requires an email even if you don't really use it — a placeholder is fine
      reference,
      metadata,
      callback_url: `${process.env.BASE_URL}/api/paystack/callback`,
    });

    return response.data.data; // { authorization_url, access_code, reference }
  } catch (err) {
    // Paystack's actual error message (e.g. "Invalid key") is much more
    // useful than axios's generic "Request failed with status code 400" —
    // surface it so config problems are obvious immediately.
    const paystackMessage = err.response?.data?.message;
    if (paystackMessage) {
      throw new Error(`Paystack rejected the request: ${paystackMessage}`);
    }
    throw err;
  }
}

/**
 * Verifies a transaction directly with Paystack (belt-and-suspenders check,
 * used in addition to webhook signature verification).
 */
async function verifyTransaction(reference) {
  const response = await paystackClient.get(`/transaction/verify/${reference}`);
  return response.data.data; // includes status: "success" | "failed" etc.
}

/**
 * Verifies that an incoming webhook actually came from Paystack by checking
 * the x-paystack-signature header against an HMAC SHA512 hash of the raw body.
 * NEVER trust a Paystack webhook payload without this check.
 */
function isValidPaystackSignature(rawBody, signatureHeader) {
  const hash = crypto
    .createHmac("sha512", (process.env.PAYSTACK_SECRET_KEY || "").trim())
    .update(rawBody)
    .digest("hex");
  return hash === signatureHeader;
}

module.exports = {
  initializeTransaction,
  verifyTransaction,
  isValidPaystackSignature,
};
