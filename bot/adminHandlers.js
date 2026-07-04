const { Markup } = require("telegraf");

const Admin = require("../models/Admin");
const Plan = require("../models/Plan");
const { getTodaysSales, getStockLevels, getRevenueSummary } = require("../utils/adminReports");
const { restockPlan } = require("../utils/restockService");

const ADMIN_MENU_BUTTONS = Markup.inlineKeyboard([
  [Markup.button.callback("💰 Today's Sales", "admin_sales")],
  [Markup.button.callback("📦 Stock Levels", "admin_stock")],
  [Markup.button.callback("📊 Revenue Summary", "admin_revenue")],
  [Markup.button.callback("➕ Restock", "admin_restock")],
]);

const BACK_TO_ADMIN_MENU = Markup.inlineKeyboard([
  [Markup.button.callback("⬅️ Admin Menu", "admin_menu")],
]);

/** Looks up whether a chat ID belongs to an active admin. Returns the admin doc or null. */
async function getAdmin(chatId) {
  return Admin.findOne({ telegramChatId: String(chatId), active: true });
}

function registerAdminHandlers(bot) {
  // ---------- /admin entry point ----------
  bot.command("admin", async (ctx) => {
    const admin = await getAdmin(ctx.chat.id);
    if (!admin) {
      // Deliberately vague — don't reveal that /admin exists as a concept
      // to non-admins.
      return ctx.reply("Unknown command. Send /help to see what I can do.");
    }
    await ctx.reply(`🔐 Admin Panel\nWelcome ${admin.name}! What would you like to check?`, ADMIN_MENU_BUTTONS);
  });

  bot.action("admin_menu", async (ctx) => {
    await ctx.answerCbQuery();
    const admin = await getAdmin(ctx.chat.id);
    if (!admin) return;
    await ctx.reply("🔐 Admin Panel", ADMIN_MENU_BUTTONS);
  });

  // ---------- Today's Sales ----------
  bot.action("admin_sales", async (ctx) => {
    await ctx.answerCbQuery();
    const admin = await getAdmin(ctx.chat.id);
    if (!admin) return;

    const orders = await getTodaysSales();

    if (!orders.length) {
      return ctx.reply("💰 Today's Sales\n\nNo sales yet today.", BACK_TO_ADMIN_MENU);
    }

    const lines = orders.map(
      (o) =>
        `• ${o.telegramUsername ? "@" + o.telegramUsername : o.telegramChatId} — ${o.plan.dataAmount} — ₦${o.amount} — ${o.createdAt.toLocaleTimeString("en-NG", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit" })}`
    );

    await ctx.reply(
      `💰 Today's Sales\n\nTotal: ${orders.length} sale${orders.length === 1 ? "" : "s"}\n\n${lines.join("\n")}`,
      BACK_TO_ADMIN_MENU
    );
  });

  // ---------- Stock Levels ----------
  bot.action("admin_stock", async (ctx) => {
    await ctx.answerCbQuery();
    const admin = await getAdmin(ctx.chat.id);
    if (!admin) return;

    const stock = await getStockLevels();
    const lines = stock.map(
      ({ plan, remaining }) => `• ${plan.dataAmount}: ${remaining} left${remaining === 0 ? " ⚠️" : ""}`
    );

    await ctx.reply(`📦 Stock Levels\n\n${lines.join("\n")}`, BACK_TO_ADMIN_MENU);
  });

  // ---------- Revenue Summary ----------
  bot.action("admin_revenue", async (ctx) => {
    await ctx.answerCbQuery();
    const admin = await getAdmin(ctx.chat.id);
    if (!admin) return;

    const summary = await getRevenueSummary();

    if (!summary.salesCount) {
      return ctx.reply("📊 Revenue Summary\n\nNo revenue yet today.", BACK_TO_ADMIN_MENU);
    }

    const breakdownLines = [...summary.breakdown.entries()].map(
      ([label, entry]) => `• ${label}: ₦${entry.revenue} (${entry.count}x)`
    );

    await ctx.reply(
      `📊 Revenue Summary\n\n` +
        `Today: ₦${summary.total} (${summary.salesCount} sales)\n` +
        `Top Plan: ${summary.topPlan} (${summary.topPlanCount}x)\n\n` +
        `Breakdown by plan:\n${breakdownLines.join("\n")}`,
      BACK_TO_ADMIN_MENU
    );
  });

  // ---------- Restock flow ----------
  bot.action("admin_restock", async (ctx) => {
    await ctx.answerCbQuery();
    const admin = await getAdmin(ctx.chat.id);
    if (!admin) return;

    const plans = await Plan.find({ active: true }).sort({ sortOrder: 1 });
    const buttons = plans.map((p) => [Markup.button.callback(p.label, `restock_pick_${p._id}`)]);

    await ctx.reply("➕ Restock — which plan?", Markup.inlineKeyboard(buttons));
  });

  bot.action(/restock_pick_(.+)/, async (ctx) => {
    await ctx.answerCbQuery();
    const admin = await getAdmin(ctx.chat.id);
    if (!admin) return;

    const planId = ctx.match[1];
    const plan = await Plan.findById(planId);
    if (!plan) return ctx.reply("That plan no longer exists.");

    admin.awaitingRestockPlan = plan._id;
    await admin.save();

    await ctx.reply(
      `Send the voucher codes for ${plan.label} now.\n\n` +
        `Paste one per line (or comma-separated) — as many as you like in one message.`
    );
  });

  // Catches the admin's next plain-text message ONLY if they're mid-restock.
  // Registered with bot.on("text", ...) — must come after all bot.command()
  // and bot.action() registrations so it doesn't swallow other input.
  bot.on("text", async (ctx, next) => {
    const admin = await getAdmin(ctx.chat.id);
    if (!admin || !admin.awaitingRestockPlan) {
      return next(); // Not an admin restock reply — let other handlers process it
    }

    const planId = admin.awaitingRestockPlan;
    admin.awaitingRestockPlan = null;
    await admin.save();

    const plan = await Plan.findById(planId);
    const result = await restockPlan(planId, ctx.message.text);

    await ctx.reply(
      `✅ Restocked ${plan.label}\n\n` +
        `Added: ${result.added}\n` +
        `Skipped (duplicates): ${result.skipped}\n` +
        `Total submitted: ${result.total}`,
      BACK_TO_ADMIN_MENU
    );
  });

  // ---------- Admin management (superadmin only) ----------
  bot.command("addadmin", async (ctx) => {
    const requester = await getAdmin(ctx.chat.id);
    if (!requester || requester.role !== "superadmin") {
      return ctx.reply("Unknown command. Send /help to see what I can do.");
    }

    // Usage: /addadmin <telegramChatId> <name>
    const parts = ctx.message.text.split(" ").slice(1);
    const [chatId, ...nameParts] = parts;

    if (!chatId || !nameParts.length) {
      return ctx.reply("Usage: /addadmin <telegram_chat_id> <name>");
    }

    await Admin.findOneAndUpdate(
      { telegramChatId: chatId },
      { telegramChatId: chatId, name: nameParts.join(" "), role: "admin", active: true },
      { upsert: true }
    );

    await ctx.reply(`✅ Added ${nameParts.join(" ")} as an admin.`);
  });

  bot.command("removeadmin", async (ctx) => {
    const requester = await getAdmin(ctx.chat.id);
    if (!requester || requester.role !== "superadmin") {
      return ctx.reply("Unknown command. Send /help to see what I can do.");
    }

    const chatId = ctx.message.text.split(" ")[1];
    if (!chatId) return ctx.reply("Usage: /removeadmin <telegram_chat_id>");

    await Admin.findOneAndUpdate({ telegramChatId: chatId }, { active: false });
    await ctx.reply("✅ Admin access revoked.");
  });
}

module.exports = registerAdminHandlers;
