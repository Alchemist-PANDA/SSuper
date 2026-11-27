import fs from "fs";

const STAGING_URL =
  "https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev";
const token = fs.readFileSync(".staging_admin_token", "utf-8").trim();

const CANONICAL_SLUGS = [
  "prod-realty-0696",
  "prod-dental-0696",
  "prod-saas-0696",
  "prod-solar-0696",
  "prod-legal-0696",
  "prod-fitness-0696",
  "prod-automotive-0696",
  "prod-ecommerce-0696",
  "prod-finance-0696",
  "prod-hospitality-0696",
];

async function runVerification() {
  console.log("=== VERIFYING CANONICAL 10 BUSINESSES ON LIVE STAGING ===\n");

  for (const slug of CANONICAL_SLUGS) {
    const res = await fetch(`${STAGING_URL}/api/b/${slug}/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (res.status !== 200) {
      console.error(`FAIL: ${slug} returned HTTP ${res.status}`);
      process.exit(1);
    }
    const data = await res.json();
    console.log(
      `✔ [${(data.businessSummary?.category || "biz").toUpperCase().padEnd(12)}] ${(data.businessSummary?.name || slug).padEnd(25)} (Slug: ${slug}) -> Active, Session Token Issued`,
    );
  }

  console.log("\n=== TESTING CONTROL CENTER ADMIN ACTIONS (SUSPEND & REACTIVATE) ===\n");

  // 1. Login to admin
  const loginRes = await fetch(`${STAGING_URL}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  const cookie = loginRes.headers.get("set-cookie").split(";")[0];
  console.log("Admin login status:", loginRes.status);

  // Test suspend on first canonical business: prod-realty-0696
  const targetSlug = "prod-realty-0696";
  console.log(`\nPausing ${targetSlug}...`);
  let statusRes = await fetch(`${STAGING_URL}/api/admin/businesses/${targetSlug}/status`, {
    method: "POST",
    headers: {
      Cookie: cookie,
      "Content-Type": "application/json",
      "X-Apex-Admin-CSRF": "1",
      Origin: STAGING_URL,
    },
    body: JSON.stringify({ status: "paused" }),
  });
  console.log("Suspend response status:", statusRes.status);

  // Verify session handshake returns 503 when paused
  let pubRes = await fetch(`${STAGING_URL}/api/b/${targetSlug}/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  console.log(`Session status is now: ${pubRes.status} (Expected: 503 Service Unavailable)`);
  if (pubRes.status !== 503) {
    throw new Error(`Expected 503 for paused business, got ${pubRes.status}`);
  }

  // Reactivate
  console.log(`\nReactivating ${targetSlug}...`);
  statusRes = await fetch(`${STAGING_URL}/api/admin/businesses/${targetSlug}/status`, {
    method: "POST",
    headers: {
      Cookie: cookie,
      "Content-Type": "application/json",
      "X-Apex-Admin-CSRF": "1",
      Origin: STAGING_URL,
    },
    body: JSON.stringify({ status: "active" }),
  });
  console.log("Reactivate response status:", statusRes.status);

  // Verify session handshake returns 200 when reactivated
  pubRes = await fetch(`${STAGING_URL}/api/b/${targetSlug}/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  console.log(`Session status is now: ${pubRes.status} (Expected: 200 OK)`);
  if (pubRes.status !== 200) {
    throw new Error(`Expected 200 for active business, got ${pubRes.status}`);
  }

  console.log(
    "\n✔ All 10 Canonical Businesses & Control Center Admin State Actions Verified on Staging!",
  );
}

runVerification().catch((err) => {
  console.error("Error during verification:", err);
  process.exit(1);
});
