const { Telegraf, Markup } = require("telegraf");
const crypto = require("crypto");

const Plan = require("../models/Plan");
const Order = require("../models/Order");
const Voucher = require("../models/Voucher");
const User = require("../models/User");
const { initializeTransaction } = require("../utils/paystack");
const { getVoucherUsage } = require("../utils/omada");

const bot = new Telegraf(process.env.TELEGRAM_BOT_TOKEN);

// ---------- helpers ----------

function generateReference() {
  return `GOZIE-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
}

async function upsertUser(ctx) {
  const chatId = String(ctx.chat.id);
  await User.findOneAndUpdate(
    { telegramChatId: chatId },
    {
      telegramChatId: chatId,
      telegramUsername: ctx.from.username || null,
      firstName: ctx.from.first_name || null,
    },
    { upsert: true, new: true }
  );
}

async function sendPlanMenu(ctx) {
  const plans = await Plan.find({ active: true }).sort({ sortOrder: 1 });

  if (!plans.length) {
    return ctx.reply("⚠️ No data plans are available right now. Please check back shortly.");
  }

  const buttons = plans.map((plan) => [
    Markup.button.callback(plan.label, `select_plan_${plan._id}`),
  ]);

  await ctx.reply(
    "👋 Welcome to Gozie!\n📶 Favour's Lodge Starlink\n\nSelect a data plan below 👇",
    Markup.inlineKeyboard(buttons)
  );
}

// ---------- commands ----------

bot.start(async (ctx) => {
  await upsertUser(ctx);
  await sendPlanMenu(ctx);
});

bot.command("balance", async (ctx) => {
  const chatId = String(ctx.chat.id);
  const voucher = await Voucher.findOne({ soldTo: chatId, status: "sold" }).sort({ soldAt: -1 });

  if (!voucher) {
    return ctx.reply("You don't have any active vouchers yet. Send /start to buy a plan.");
  }

  const usage = await getVoucherUsage(voucher.code);
  const noteLine = usage.note ? `\n\n⚠️ ${usage.note}` : "";
  await ctx.reply(
    `📊 Your Voucher\n\n` +
      `Code: ${voucher.code}\n` +
      `Used: ${usage.usedGB} GB\n` +
      `Remaining: ${usage.remainingGB ?? "—"} GB\n` +
      `Expires: ${usage.expiresAt}${noteLine}`
  );
});

bot.command("history", async (ctx) => {
  const chatId = String(ctx.chat.id);
  const orders = await Order.find({ telegramChatId: chatId, status: "fulfilled" })
    .populate("plan")
    .sort({ createdAt: -1 })
    .limit(10);

  if (!orders.length) {
    return ctx.reply("No purchase history yet. Send /start to buy your first plan.");
  }

  const lines = orders.map(
    (o) => `• ${o.plan.dataAmount} — ₦${o.amount} — ${o.createdAt.toLocaleString()}`
  );
  await ctx.reply(`🧾 Your Recent Purchases\n\n${lines.join("\n")}`);
});

bot.help((ctx) =>
  ctx.reply(
    "Here's what I can do:\n\n" +
      "/start — Buy a data plan\n" +
      "/balance — Check your current voucher usage\n" +
      "/history — View your recent purchases\n" +
      "/help — Show this menu"
  )
);

// ---------- plan selection → payment ----------

bot.action(/select_plan_(.+)/, async (ctx) => {
  await ctx.answerCbQuery();
  const planId = ctx.match[1];
  const plan = await Plan.findById(planId);

  if (!plan || !plan.active) {
    return ctx.reply("That plan is no longer available. Send /start to see current plans.");
  }

  // Check stock before even generating a payment link — no point charging
  // a customer for a plan we can't fulfill.
  const inStock = await Voucher.exists({ plan: plan._id, status: "available" });
  if (!inStock) {
    return ctx.reply(`⚠️ Sorry, ${plan.label} is temporarily out of stock. Please pick another plan.`);
  }

  const chatId = String(ctx.chat.id);
  const reference = generateReference();

  const order = await Order.create({
    telegramChatId: chatId,
    telegramUsername: ctx.from.username || null,
    plan: plan._id,
    amount: plan.price,
    paystackReference: reference,
    status: "pending",
  });

  // Paystack requires an email field even though this is a chat-based flow.
  // Must be a plausible-looking address — Paystack's validator rejects
  // non-standard TLDs like .local, even though no email is actually sent.
  const placeholderEmail = `telegram.${chatId}@example.com`;

  const transaction = await initializeTransaction({
    amount: plan.price,
    email: placeholderEmail,
    reference,
    metadata: { telegramChatId: chatId, planId: String(plan._id), orderId: String(order._id) },
  });

  await ctx.reply(
    `${plan.label}\n💰 Amount: ₦${plan.price}\n\n` +
      `Tap below to pay securely 👇\n` +
      `Your voucher code arrives automatically after payment ⚡`,
    Markup.inlineKeyboard([
      [Markup.button.url(`✅ Yes, Pay ₦${plan.price}`, transaction.authorization_url)],
      [Markup.button.callback("❌ Cancel — Back to Plans", "back_to_plans")],
    ])
  );
});

bot.action("back_to_plans", async (ctx) => {
  await ctx.answerCbQuery();
  await sendPlanMenu(ctx);
});

// ---------- admin panel (separate module, registered last) ----------
// Must be registered after all customer-facing handlers above since it
// attaches a bot.on("text", ...) listener that needs to fall through to
// `next()` for any chat that isn't an active admin.
const registerAdminHandlers = require("./adminHandlers");
registerAdminHandlers(bot);

module.exports = bot;
