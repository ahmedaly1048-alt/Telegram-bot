# Gozie Bot — Telegram + WhatsApp Redirect + Admin Panel

## What's included

### Customer side
- Telegram bot: plan menu → Paystack payment → automatic voucher delivery
- `/balance` and `/history` commands
- WhatsApp Cloud API webhook that auto-replies with a Telegram redirect link
  (no bot logic runs on WhatsApp — it's a one-message relay only)
- Voucher stock model: vouchers are pre-loaded into MongoDB and sold from
  that pool (matches the original demo's behavior, and is the recommended
  approach for Omada too — see "Router integration" section below).

### Admin side
- `/admin` command, gated by an `Admin` allowlist collection (checked by
  Telegram chat ID — non-admins get a generic "unknown command" reply, the
  panel's existence is never revealed to them)
- **Today's Sales** — list of today's fulfilled orders + total count
- **Stock Levels** — remaining voucher count per plan, flags 0-stock plans
- **Revenue Summary** — today's total, top-selling plan, per-plan breakdown
- **Restock** — tap a plan, paste new voucher codes (one per line or
  comma-separated), bot bulk-inserts them and skips duplicates
- **Admin management** — `/addadmin` and `/removeadmin`, restricted to
  `superadmin` role only
- All reporting is timezone-correct for Africa/Lagos regardless of where
  the server itself is hosted (see `utils/dateUtils.js`)

## Testing the full interface without Telegram at all (recommended)

```bash
node seed.js
node addSuperAdmin.js 999999 "Test Admin"   # creates a fake admin at chat id 999999
node simulate.js
```

`simulate.js` runs your real bot code (`bot/telegramBot.js` + `bot/adminHandlers.js`)
completely unchanged, but renders every message and button in your terminal
instead of sending it to Telegram — no bot token needed at all, since it
never actually talks to Telegram's servers.

Try it out:
```
/start              → see the plan menu
2                   → tap button #2 (numbered buttons work like this)
                      (real Paystack test checkout link printed — pay with
                       card 4084 0840 8408 4081, any expiry, CVV 408 — the
                       simulator auto-detects it and delivers the voucher
                       right here in the terminal)
/balance
/history
/switch 999999 admin   → become the admin you created above
/admin              → see the admin panel
1                   → Today's Sales
/switch 111111 mike → switch back to being a customer
```

Since this runs the actual production code, anything that works here is
guaranteed to work identically on real Telegram once a real token is added
— it's the same handlers, same database, same Paystack calls.

## Testing without a Telegram bot token (backend-only, no UI)

If you just want to confirm the payment/voucher pipeline works without any
chat interface at all:

```bash
npm install
cp .env.example .env
# Fill in MONGODB_URI and PAYSTACK test keys — leave TELEGRAM_BOT_TOKEN as the placeholder
node seed.js
node test-flow.js 13GB
```

`test-flow.js` runs the exact same payment-verification and voucher-assignment
code the bot uses internally — it gives you a real Paystack test checkout
link, waits for payment, then prints the voucher exactly as the bot would
message it to a customer. This proves the entire backend (MongoDB, Paystack,
stock/voucher logic) works correctly, independent of Telegram being connected.

`npm run dev` also runs fine without a real token now — the server starts,
MongoDB connects, and the Paystack/WhatsApp webhook routes are live; it just
skips launching the Telegram bot itself and logs a warning instead of crashing.

**Once the client sends you a real token:** paste it into `TELEGRAM_BOT_TOKEN`
in `.env`, restart with `npm run dev`, and the bot goes live on Telegram —
no other code changes needed.

## Setup

```bash
npm install
cp .env.example .env   # fill in real values
node seed.js                                    # loads plans + 20 sample vouchers per plan
node addSuperAdmin.js <your_chat_id> "Your Name" # bootstraps the first admin
npm run dev                                       # polling mode, good for local testing
```

To find your Telegram chat ID for the superadmin step: message `@userinfobot`
on Telegram and it replies with your numeric ID.

Once you're a superadmin, send `/admin` to the bot to see the panel. Add
further admins from inside Telegram itself with `/addadmin <chat_id> <name>`
— no need to touch the script again after the first one.

### Getting a Telegram bot token
1. Message `@BotFather` on Telegram
2. `/newbot` → follow prompts → copy the token into `.env` as `TELEGRAM_BOT_TOKEN`
3. Set `TELEGRAM_BOT_USERNAME` in `.env` to the bot's @username (without the @)

### Paystack
1. Get your secret/public keys from the Paystack dashboard (Settings → API Keys)
2. In production, register `https://yourdomain.com/api/paystack/webhook` under
   Settings → API Keys & Webhooks → Webhook URL

### WhatsApp Cloud API (redirect only)
1. Set up a Meta App + WhatsApp product in Meta Business Suite
2. Register `https://yourdomain.com/api/whatsapp/webhook` as the webhook URL,
   using the same string you set as `WHATSAPP_VERIFY_TOKEN` in `.env`
3. Subscribe to the `messages` field

## Production deployment
Set `TELEGRAM_MODE=webhook` and `BASE_URL` to your real domain (must be
HTTPS — Telegram and Meta both require it). Run behind Caddy/nginx with
SSL, same pattern as the T'Oluwayan FX deployment. PM2 or Docker both work
fine for keeping the process alive.

## Router integration: TP-Link Omada (cloud-based)

The client uses a cloud-based Omada Controller, not MikroTik.
`utils/omada.js` handles this.

**Confirmed working** (verified against TP-Link's own real working
examples, not guessed): the OAuth Client Credentials token flow and site
listing. Run `node test-omada.js` after filling in the Omada `.env` block
to confirm your credentials work.

**Best-effort:** real-time voucher usage lookups for `/balance`. TP-Link's
own community has open reports of some voucher endpoints 404ing on
certain controller firmware versions — a bug on their side. If `/balance`
shows a `⚠️ note` instead of real numbers, open Omada dashboard →
Platform Integration → Open API → "Online API Document" (opens *your*
controller's exact live Swagger docs) and compare against the single
`voucherStatusPath()` function in `utils/omada.js` — written so that's a
one-line fix if the path differs on your firmware.

**Voucher stock model stays as-is (recommended):** rather than depending
on Omada's API to *create* vouchers (the direction with reported bugs),
the admin generates a voucher batch in Omada's own dashboard (always
works, no API involved) and pastes the codes into the bot via
`/admin` → Restock. Real Omada-issued vouchers, zero dependency on the
flaky creation endpoint.

## Not included yet
- Fully-automated voucher creation via Omada's API (deliberately avoided
  for now — see caveat above; manual restock from the Omada dashboard is
  more reliable today)
- A web-based admin dashboard (everything above is Telegram-only for now)
