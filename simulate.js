/**
 * Run with: node simulate.js
 *
 * A terminal-based Telegram simulator. It runs your ACTUAL bot logic
 * (bot/telegramBot.js + bot/adminHandlers.js) completely unchanged — the
 * exact same code that will run in production — but intercepts every
 * outgoing Telegram API call and renders it in your terminal instead of
 * sending it to Telegram's real servers. This means:
 *
 *   - Works with ZERO Telegram bot token (no BotFather needed at all)
 *   - Lets you test the customer flow (plans, payment, vouchers, /balance,
 *     /history) AND the admin panel (/admin, sales, stock, revenue, restock)
 *   - Every message and button you see here is byte-for-byte what a real
 *     Telegram user would see, because it's the same handler code running
 *
 * How buttons work here: whenever the bot "sends" a message with inline
 * buttons, this simulator numbers them (like a menu). Type that number
 * to "tap" the button. Plain text you type is sent as a normal message.
 *
 * How real payment testing works here: when you select a paid plan, this
 * simulator prints a real Paystack test checkout link (same as
 * test-flow.js). Open it, pay with the test card below, and the
 * simulator automatically detects the payment in the background and
 * "delivers" your voucher right here in the terminal — exactly like the
 * real webhook would push it to a real Telegram chat.
 *
 * Paystack test card: 4084 0840 8408 4081 | any future expiry | CVV 408
 *
 * ---------------------------------------------------------------------
 * COMMANDS (type at the prompt):
 *   /start /balance /history /help /admin       -> sent as bot commands
 *   /addadmin <chatId> <name>                     -> (only works if you're a superadmin)
 *   /switch <chatId> [username]                   -> become a different simulated user
 *   /whoami                                        -> show current simulated chat id
 *   <number>                                        -> tap that numbered button
 *   <anything else>                                -> sent as a plain text message
 *   /exit                                           -> quit
 * ---------------------------------------------------------------------
 */
require("dotenv").config();
const readline = require("readline");
const connectDB = require("./config/db");
const bot = require("./bot/telegramBot");
const Order = require("./models/Order");
const { verifyTransaction } = require("./utils/paystack");
const { fulfillOrder } = require("./utils/orderService");
const { sendPaymentConfirmation, sendOutOfStockNotice } = require("./utils/notify");

// ---------- simulated "chat" state ----------

let currentChatId = "111111";
let currentUsername = "mike";
let updateCounter = 1;
let messageCounter = 1;
let lastButtonMap = {}; // { "1": callback_data, "2": callback_data, ... } for the most recent message with buttons

function fakeFrom() {
  return {
    id: Number(currentChatId),
    is_bot: false,
    first_name: currentUsername,
    username: currentUsername,
  };
}

// ---------- rendering: intercepts every outgoing Telegram API call ----------

function renderIncomingMessage(chatId, text, replyMarkup) {
  console.log(`\n┌─ 📩 Bot → chat ${chatId} ${"─".repeat(Math.max(1, 40 - String(chatId).length))}`);
  console.log(text.split("\n").map((line) => `│ ${line}`).join("\n"));

  lastButtonMap = {};
  if (replyMarkup && replyMarkup.inline_keyboard) {
    console.log("│");
    let i = 1;
    for (const row of replyMarkup.inline_keyboard) {
      for (const button of row) {
        if (button.url) {
          console.log(`│  🔗 ${button.text}  →  ${button.url}`);
        } else if (button.callback_data) {
          console.log(`│  [${i}] ${button.text}`);
          lastButtonMap[String(i)] = button.callback_data;
          i++;
        }
      }
    }
  }
  console.log(`└${"─".repeat(48)}`);
}

// Monkey-patch the single low-level method ALL Telegram API calls route
// through (confirmed in telegraf's source: every sendMessage/answerCbQuery/
// editMessageText/etc. call funnels through Telegram.prototype.callApi).
//
// IMPORTANT: this patches the PROTOTYPE, not just bot.telegram. Telegraf's
// handleUpdate() secretly constructs a brand-new Telegram client instance
// for every single update (`new Telegram(this.token, ...)`) rather than
// reusing bot.telegram — so patching only the bot.telegram instance would
// silently never take effect on real updates. Patching the prototype
// ensures every instance, including those fresh ones, uses our override.
const { Telegram } = require("telegraf");
Telegram.prototype.callApi = async function (method, payload) {
  switch (method) {
    case "getMe":
      return { id: 0, is_bot: true, first_name: "SimulatedBot", username: process.env.TELEGRAM_BOT_USERNAME || "SimulatedBot" };

    case "sendMessage":
      renderIncomingMessage(payload.chat_id, payload.text, payload.reply_markup);
      return { message_id: messageCounter++, chat: { id: payload.chat_id }, text: payload.text };

    case "answerCallbackQuery":
      return true; // Silent ack, matches real Telegram behavior (no visible message)

    case "editMessageText":
      renderIncomingMessage(payload.chat_id, payload.text, payload.reply_markup);
      return true;

    default:
      // Anything else (getMe, setWebhook, etc.) — just acknowledge quietly.
      return true;
  }
};

// ---------- feeding fake updates into the real bot handler ----------

// Surfaces any error from inside a handler (e.g. a bug in a command) loudly
// in the terminal, instead of it disappearing silently — exactly the kind
// of thing that made the original bug hard to spot.
bot.catch((err) => {
  console.error("\n❌ Error while processing that update:\n", err);
});

async function sendTextMessage(text) {
  const message = {
    message_id: messageCounter++,
    from: fakeFrom(),
    chat: { id: Number(currentChatId), type: "private" },
    date: Math.floor(Date.now() / 1000),
    text,
  };

  if (text.startsWith("/")) {
    const commandLength = text.split(" ")[0].length;
    message.entities = [
      {
        offset: 0,
        length: commandLength,
        type: "bot_command",
      },
    ];
  }

  try {
    await bot.handleUpdate({
      update_id: updateCounter++,
      message,
    });
  } catch (err) {
    console.error("\n❌ Error sending message:\n", err);
  }
}

async function tapButton(callbackData) {
  try {
    await bot.handleUpdate({
      update_id: updateCounter++,
      callback_query: {
        id: String(updateCounter),
        from: fakeFrom(),
        message: {
          message_id: messageCounter,
          chat: { id: Number(currentChatId), type: "private" },
          date: Math.floor(Date.now() / 1000),
          text: "",
        },
        chat_instance: "simulated",
        data: callbackData,
      },
    });
  } catch (err) {
    console.error("\n❌ Error handling button tap:\n", err);
  }
}

// ---------- background watcher: detects test payments automatically ----------
// Since this simulator doesn't run the Express webhook server, we poll
// Paystack directly here instead — same idea as test-flow.js, just running
// continuously in the background so payments made mid-session are caught
// without you needing to run a separate script.

async function pollPendingPayments() {
  const pendingOrders = await Order.find({ status: "pending" });
  for (const order of pendingOrders) {
    try {
      const result = await verifyTransaction(order.paystackReference);
      if (result.status !== "success") continue;

      const fulfillment = await fulfillOrder(order);
      if (!fulfillment) {
        await sendOutOfStockNotice(bot, order);
        continue;
      }
      const { plan, voucher } = fulfillment;
      await sendPaymentConfirmation(bot, order, plan, voucher);
    } catch {
      // Ignore transient verification errors — will retry next poll.
    }
  }
}

// ---------- REPL ----------

function printHelp() {
  console.log(`
Simulated Telegram chat — currently: @${currentUsername} (chat ${currentChatId})

  /start /balance /history /help /admin   Bot commands
  /switch <chatId> [username]             Become a different simulated user
  /whoami                                  Show current simulated chat id
  <number>                                 Tap that numbered button
  <anything else>                          Send as a plain text message
  /exit                                    Quit
`);
}

async function main() {
  await connectDB();
  console.log("✅ Simulator ready — this mimics the real Telegram interface, no bot token needed.");
  printHelp();

  setInterval(() => {
    pollPendingPayments().catch(() => {});
  }, 5000);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.setPrompt(`\n[${currentUsername}@${currentChatId}] > `);
  rl.prompt();

  rl.on("line", async (line) => {
    const input = line.trim();

    if (!input) return rl.prompt();

    if (input === "/exit") {
      rl.close();
      process.exit(0);
    }

    if (input === "/whoami") {
      console.log(`Current simulated chat: @${currentUsername} (${currentChatId})`);
      return rl.prompt();
    }

    if (input.startsWith("/switch")) {
      const parts = input.split(" ").slice(1);
      if (!parts[0]) {
        console.log("Usage: /switch <chatId> [username]");
        return rl.prompt();
      }
      currentChatId = parts[0];
      currentUsername = parts[1] || `user${currentChatId}`;
      lastButtonMap = {};
      console.log(`Switched to @${currentUsername} (chat ${currentChatId})`);
      rl.setPrompt(`\n[${currentUsername}@${currentChatId}] > `);
      return rl.prompt();
    }

    // A bare number taps the corresponding button from the last bot message.
    if (/^\d+$/.test(input) && lastButtonMap[input]) {
      await tapButton(lastButtonMap[input]);
      return rl.prompt();
    }

    // Everything else — commands like /start, /admin, or plain text
    // (e.g. pasting voucher codes during a restock flow) — goes through
    // as a normal message, exactly like real Telegram.
    await sendTextMessage(input);
    rl.prompt();
  });
}

main().catch((err) => {
  console.error("❌ Simulator failed to start:", err);
  process.exit(1);
});
