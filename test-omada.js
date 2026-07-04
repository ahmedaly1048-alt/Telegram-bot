/**
 * Run with: node test-omada.js
 *
 * Verifies your Omada Open API credentials work at all, before relying on
 * them inside the bot. Tests only the two calls confirmed reliable
 * (authentication + site listing) — voucher usage lookups are tested
 * separately via the simulator/bot itself, since that endpoint's exact
 * shape may need a small adjustment per controller firmware (see the
 * header comment in utils/omada.js).
 */
require("dotenv").config();
const { getAccessToken, getSites } = require("./utils/omada");

async function run() {
  console.log("🔐 Requesting access token from Omada...");
  const token = await getAccessToken();
  console.log(`✅ Got access token: ${token.slice(0, 10)}...\n`);

  console.log("📍 Fetching sites visible to this app...");
  const sites = await getSites();

  if (!sites.length) {
    console.log("⚠️  No sites returned. Double-check the app's Site Privileges in the Omada dashboard.");
    process.exit(1);
  }

  console.log(`✅ Found ${sites.length} site(s):\n`);
  for (const site of sites) {
    console.log(`   • ${site.name || "(unnamed)"} — id: ${site.siteId || site.id}`);
  }

  console.log("\n👉 Copy the site id for Comfort Hostel into OMADA_SITE_ID in your .env");
  process.exit(0);
}

run().catch((err) => {
  console.error("\n❌ Omada check failed:", err.response?.data || err.message);
  console.error("\nDouble-check OMADA_BASE_URL, OMADA_OMADAC_ID, OMADA_CLIENT_ID, OMADA_CLIENT_SECRET in .env");
  process.exit(1);
});
