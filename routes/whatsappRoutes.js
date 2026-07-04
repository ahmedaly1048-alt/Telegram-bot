const express = require("express");
const axios = require("axios");

const router = express.Router();

const WHATSAPP_API_URL = `https://graph.facebook.com/v20.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;

/**
 * GET /api/whatsapp/webhook
 * Meta's one-time webhook verification handshake when you register the URL
 * in the Meta App Dashboard.
 */
router.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

/**
 * POST /api/whatsapp/webhook
 * Fires on every inbound WhatsApp message. This bot does NOT run any menu
 * logic here — it only sends a single fixed redirect message pointing the
 * customer to Telegram, per the client's request.
 */
router.post("/webhook", express.json(), async (req, res) => {
  // Acknowledge immediately — Meta expects a fast 200.
  res.sendStatus(200);

  try {
    const entry = req.body.entry?.[0];
    const change = entry?.changes?.[0];
    const message = change?.value?.messages?.[0];

    if (!message) return; // Could be a status update (delivered/read), not a real message

    const fromNumber = message.from;
    const telegramLink = `https://t.me/${process.env.TELEGRAM_BOT_USERNAME}`;

    await axios.post(
      WHATSAPP_API_URL,
      {
        messaging_product: "whatsapp",
        to: fromNumber,
        type: "text",
        text: {
          body:
            `👋 Hey! We've moved to Telegram for instant, automated service.\n\n` +
            `Please continue here: ${telegramLink}`,
        },
      },
      {
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
          "Content-Type": "application/json",
        },
      }
    );
  } catch (err) {
    console.error("❌ Error sending WhatsApp redirect:", err.response?.data || err.message);
  }
});

module.exports = router;
