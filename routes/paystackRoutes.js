const express = require("express");
const { handlePaystackWebhook } = require("../controllers/paystackController");

function buildPaystackRoutes(bot) {
  const router = express.Router();

  // IMPORTANT: express.raw() here, NOT express.json() — Paystack's signature
  // is computed over the raw request body. If this route is parsed as JSON
  // first, signature verification will always fail.
  router.post(
    "/webhook",
    express.raw({ type: "application/json" }),
    (req, res) => handlePaystackWebhook(req, res, bot)
  );

  // Optional: browser redirect target after payment (Paystack's callback_url).
  // Not required for fulfillment (the webhook handles that) — this just
  // gives the customer a friendly "you can close this tab" page.
  router.get("/callback", (req, res) => {
    res.send(
      "<h2>Payment received ✅</h2><p>You can close this tab and return to Telegram — your voucher is on its way.</p>"
    );
  });

  return router;
}

module.exports = buildPaystackRoutes;
