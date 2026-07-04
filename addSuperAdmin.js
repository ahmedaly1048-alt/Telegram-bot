/**
 * Run with: node addSuperAdmin.js <telegram_chat_id> <name>
 *
 * Creates the very first superadmin. Needed because /addadmin (in the bot
 * itself) requires you to already BE a superadmin — this script breaks
 * that chicken-and-egg problem for initial setup.
 *
 * To find your Telegram chat ID: message @userinfobot on Telegram and it
 * will reply with your numeric ID.
 */
require("dotenv").config();
const connectDB = require("./config/db");
const Admin = require("./models/Admin");

async function run() {
  const [, , chatId, ...nameParts] = process.argv;

  if (!chatId || !nameParts.length) {
    console.error("Usage: node addSuperAdmin.js <telegram_chat_id> <name>");
    process.exit(1);
  }

  await connectDB();

  const admin = await Admin.findOneAndUpdate(
    { telegramChatId: chatId },
    { telegramChatId: chatId, name: nameParts.join(" "), role: "superadmin", active: true },
    { upsert: true, new: true }
  );

  console.log(`✅ ${admin.name} is now a superadmin (chat ID: ${admin.telegramChatId})`);
  process.exit(0);
}

run().catch((err) => {
  console.error("❌ Failed:", err);
  process.exit(1);
});
