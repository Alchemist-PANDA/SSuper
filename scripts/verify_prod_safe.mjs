import { readFile } from "node:fs/promises";

const PROD_URL = "https://ai-super-sales-agent-x-production.city-science-academy-digital-campus.workers.dev";

async function main() {
  console.log("=== Non-Disruptive Production Verification ===");
  console.log(`Target: ${PROD_URL}`);

  // 1. Verify frontend HTML loads updated assets
  const htmlRes = await fetch(`${PROD_URL}/admin`);
  if (!htmlRes.ok) throw new Error(`/admin returned ${htmlRes.status}`);
  const html = await htmlRes.text();
  if (!html.includes("index-CqRH-n42.js")) {
    throw new Error("Production HTML does not reference latest bundle index-CqRH-n42.js!");
  }
  console.log("1. PASS: /admin serves latest frontend bundle (index-CqRH-n42.js)");

  const crmHtmlRes = await fetch(`${PROD_URL}/crm`);
  if (!crmHtmlRes.ok) throw new Error(`/crm returned ${crmHtmlRes.status}`);
  console.log("2. PASS: /crm returns 200 OK");

  // 2. Verify unauthenticated auth-check
  const authCheckRes = await fetch(`${PROD_URL}/api/admin/auth-check`);
  const authCheck = await authCheckRes.json();
  if (authCheck.authenticated !== false) {
    throw new Error(`Expected unauthenticated, got ${JSON.stringify(authCheck)}`);
  }
  console.log("3. PASS: /api/admin/auth-check returns authenticated: false");

  // 3. Verify /api/crm/me fails closed without session
  const crmMeRes = await fetch(`${PROD_URL}/api/crm/me`);
  if (crmMeRes.status !== 401) {
    throw new Error(`Expected 401 on unauthenticated /api/crm/me, got ${crmMeRes.status}`);
  }
  console.log("4. PASS: /api/crm/me fails closed (401) when unauthenticated");

  // 4. Verify invalid email+password login fails with 401
  const badLoginRes = await fetch(`${PROD_URL}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "nonexistent@nexus.local", password: "WrongPassword123!" }),
  });
  if (badLoginRes.status !== 401) {
    throw new Error(`Expected 401 on invalid admin email login, got ${badLoginRes.status}`);
  }
  console.log("5. PASS: Invalid admin email+password login rejected with 401");

  // 4b. Verify unauthenticated setup-owner is rejected (401) even when ownerCount === 0
  const setupRes = await fetch(`${PROD_URL}/api/admin/setup-owner`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "hijack@evil.example", password: "EvilPassword123!" }),
  });
  if (setupRes.status !== 401) {
    throw new Error(`Expected 401 on unauthenticated /api/admin/setup-owner, got ${setupRes.status}`);
  }
  console.log("5b. PASS: Unauthenticated /api/admin/setup-owner rejected with 401");

  // 4c. Verify public forgot-password never leaks resetToken
  const forgotRes = await fetch(`${PROD_URL}/api/crm/forgot-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "nonexistent@nexus.local" }),
  });
  const forgotJson = await forgotRes.json();
  if (forgotRes.status !== 200 || forgotJson.resetToken !== undefined) {
    throw new Error("forgot-password leaked resetToken or failed");
  }
  console.log("5c. PASS: Public /api/crm/forgot-password returns uniform response without resetToken");

  // 5. Verify rotated ADMIN_TOKEN grants server-side access and businesses are intact
  const prodToken = (await readFile(".production_admin_token", "utf8")).trim();
  const overviewRes = await fetch(`${PROD_URL}/api/admin/overview`, {
    headers: {
      "Authorization": `Bearer ${prodToken}`,
      "X-Apex-Admin-CSRF": "1",
    },
  });
  if (!overviewRes.ok) {
    throw new Error(`Rotated ADMIN_TOKEN failed on production overview: ${overviewRes.status}`);
  }
  const overview = await overviewRes.json();
  console.log(`6. PASS: Production overview intact. Total businesses: ${overview.totalBusinesses}, Active: ${overview.activeBusinesses}`);

  console.log("=== ALL PRODUCTION SAFETY CHECKS PASSED ===");
}

main().catch((err) => {
  console.error("Production verification failed:", err);
  process.exit(1);
});
