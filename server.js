require("dotenv").config();
const express = require("express");
const connectDB = require("./config/db");
const bot = require("./bot/telegramBot");
const buildPaystackRoutes = require("./routes/paystackRoutes");
const whatsappRoutes = require("./routes/whatsappRoutes");

const app = express();

async function start() {
  await connectDB();

  // NOTE: Paystack's webhook route registers its OWN express.raw() parser
  // internally (see routes/paystackRoutes.js) — do NOT put a global
  // express.json() middleware before it, or signature verification breaks.
  app.use("/api/paystack", buildPaystackRoutes(bot));

  // WhatsApp routes parse JSON internally too, kept consistent for the same reason.
  app.use("/api/whatsapp", whatsappRoutes);

  // Simple health check for uptime monitoring / load balancer checks.
  app.get("/health", (req, res) => res.send("OK"));

  const PORT = process.env.PORT || 4000;
  app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));

  // --- Telegram bot launch ---
  // Wrapped so a missing/placeholder token (e.g. while waiting on the client
  // to supply a real one) doesn't crash the whole server — MongoDB, the
  // Paystack webhook, and the WhatsApp webhook all still run and can be
  // tested independently of Telegram being connected.
  const hasRealToken =
    process.env.TELEGRAM_BOT_TOKEN &&
    !process.env.TELEGRAM_BOT_TOKEN.includes("your-telegram-bot-token");

  if (!hasRealToken) {
    console.warn(
      "⚠️  TELEGRAM_BOT_TOKEN is missing or still a placeholder — Telegram bot NOT started.\n" +
        "   Everything else (DB, Paystack webhook, WhatsApp webhook, business logic) is running fine.\n" +
        "   Run `node test-flow.js` to test the purchase/voucher flow without a real Telegram connection."
    );
  } else if (process.env.TELEGRAM_MODE === "webhook") {
    const webhookPath = `/telegram/${process.env.TELEGRAM_BOT_TOKEN}`;
    app.use(bot.webhookCallback(webhookPath));
    await bot.telegram.setWebhook(`${process.env.BASE_URL}${webhookPath}`);
    console.log("🤖 Telegram bot running in webhook mode");
  } else {
    try {
      await bot.launch();
      console.log("🤖 Telegram bot running in polling mode (dev)");
    } catch (err) {
      console.error("❌ Telegram bot failed to start (token likely invalid):", err.message);
      console.warn("   Server continues running without the bot — see message above.");
    }
  }

  // Graceful shutdown
  process.once("SIGINT", () => hasRealToken && bot.stop("SIGINT"));
  process.once("SIGTERM", () => hasRealToken && bot.stop("SIGTERM"));
}

start().catch((err) => {
  console.error("❌ Failed to start server:", err);
  process.exit(1);
});
