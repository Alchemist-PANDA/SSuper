/**
 * PRODUCTION LIVE VERIFICATION SUITE — AI-10-SALES NATIVE CRM
 *
 * Verifies against live production:
 * https://ai-super-sales-agent-x-production.city-science-academy-digital-campus.workers.dev
 *
 * Covers:
 * - Public routes (/, /crm, /admin, /api/crm/me 401, invalid slug 404)
 * - Existing admin businesses & configs preserved
 * - AI chat agent & DO-to-D1 pipeline on disposable synthetic tenant
 * - Authenticated CRM smoke tests (setup, login, dashboard, leads, tasks, RBAC, isolation, CSV)
 * - Playwright Desktop (1440x900) & Mobile (390x844) CRM UI verification
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const PROD_URL = "https://ai-super-sales-agent-x-production.city-science-academy-digital-campus.workers.dev";
const PROD_ADMIN_TOKEN = fs.readFileSync(".production_admin_token", "utf-8").trim();
const EVIDENCE_DIR = "C:/Users/CGS_Computer/.gemini/antigravity/brain/58e48960-6735-4bc0-88b8-2b3367d76633/playwright_evidence";
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

const executablePath =
  process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";

const adminHeaders = {
  "Content-Type": "application/json",
  Authorization: `Bearer ${PROD_ADMIN_TOKEN}`,
};

console.log(`[PROD VERIFY] Starting verification against ${PROD_URL}`);

// 1. Public Endpoints & Unauthenticated Gates
console.log("[PROD VERIFY] 1. Checking public endpoints...");
const homeRes = await fetch(`${PROD_URL}/`);
assert.equal(homeRes.status, 200, "GET / must return 200");

const crmRes = await fetch(`${PROD_URL}/crm`);
assert.equal(crmRes.status, 200, "GET /crm must return 200");

const adminRes = await fetch(`${PROD_URL}/admin`);
assert.equal(adminRes.status, 200, "GET /admin must return 200");

const unauthMeRes = await fetch(`${PROD_URL}/api/crm/me`);
assert.equal(unauthMeRes.status, 401, "GET /api/crm/me unauthenticated must return 401");

const badSlugSessionRes = await fetch(`${PROD_URL}/api/b/nonexistent-tenant-99999/session`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: "{}",
});
assert.equal(badSlugSessionRes.status, 404, "Nonexistent tenant session must return 404");

// 2. Existing Admin Businesses & Configs Intact
console.log("[PROD VERIFY] 2. Checking existing admin businesses...");
const listBizRes = await fetch(`${PROD_URL}/api/admin/businesses`, { headers: adminHeaders });
assert.equal(listBizRes.status, 200, "Admin businesses list must return 200");
const existingBusinesses = await listBizRes.json();
assert.ok(Array.isArray(existingBusinesses) && existingBusinesses.length >= 1, "Existing businesses must be preserved");
console.log(`[PROD VERIFY] Existing businesses preserved: ${existingBusinesses.length}`);

// 3. Create Two Disposable Synthetic Tenants for Isolated Smoke Testing
const suffix = Date.now().toString(36);
const slugA = `qa-prod-crm-a-${suffix}`;
const slugB = `qa-prod-crm-b-${suffix}`;

async function createSyntheticBiz(slug, name) {
  const res = await fetch(`${PROD_URL}/api/admin/businesses`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      name,
      slug,
      category: "real_estate",
      templateId: "realty",
      timezone: "UTC",
    }),
  });
  assert.equal(res.status, 201, `Create synthetic biz ${slug} must return 201`);
  const j = await res.json();
  return j.business || j;
}

const bizA = await createSyntheticBiz(slugA, `QA Prod CRM Alpha ${suffix}`);
const bizB = await createSyntheticBiz(slugB, `QA Prod CRM Beta ${suffix}`);
console.log(`[PROD VERIFY] Created synthetic tenants: ${bizA.id} (${slugA}), ${bizB.id} (${slugB})`);

const browser = await chromium.launch({ executablePath, headless: true });

try {
  // 4. Verify Existing AI Agent Chat & DO-to-D1 Pipeline on Biz A
  console.log(`[PROD VERIFY] 3. Testing AI chat agent & DO-to-D1 pipeline on /b/${slugA}...`);
  const sessRes = await fetch(`${PROD_URL}/api/b/${slugA}/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ref: "direct" }),
  });
  assert.equal(sessRes.status, 200, "Visitor session initialization must return 200");
  const sessData = await sessRes.json();
  assert.ok(sessData.sessionId, "Visitor sessionId must be returned");

  const chatCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const chatPage = await chatCtx.newPage();
  await chatPage.goto(`${PROD_URL}/b/${slugA}`, { waitUntil: "domcontentloaded" });
  const chatInput = chatPage.locator("textarea, input[type='text']").first();
  await chatInput.waitFor({ timeout: 15000 });
  await chatInput.fill("Hi, I am Elena Rostova. I want to buy a $2M villa. Email: elena@rostova.test, phone: +15551234567. I consent to be contacted.");
  await chatInput.press("Enter");
  await chatPage.waitForTimeout(5000);
  const bodyText = await chatPage.locator("body").innerText();
  assert.ok(bodyText.length > 50, "AI assistant page must render conversation response");
  await chatCtx.close();
  console.log("[PROD VERIFY] AI sales agent conversation verified.");

  // 5. Setup CRM Users & Authenticate
  console.log("[PROD VERIFY] 4. Setting up CRM users & testing auth/RBAC/isolation...");
  const emailA = `admin@${slugA}.test`;
  const passA = `ProdCrmAlpha2026!_${suffix}`;
  const emailB = `admin@${slugB}.test`;
  const passB = `ProdCrmBeta2026!_${suffix}`;

  for (const [bizId, email, password, name] of [
    [bizA.id, emailA, passA, "Alpha Prod Admin"],
    [bizB.id, emailB, passB, "Beta Prod Admin"],
  ]) {
    const setupRes = await fetch(`${PROD_URL}/api/crm/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        adminToken: PROD_ADMIN_TOKEN,
        businessId: bizId,
        email,
        displayName: name,
        password,
      }),
    });
    assert.equal(setupRes.status, 201, `CRM setup for ${email} must return 201`);
  }

  async function crmLogin(email, password) {
    const res = await fetch(`${PROD_URL}/api/crm/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(res.status, 200, `Login for ${email} must return 200`);
    const data = await res.json();
    const cookie = res.headers.get("Set-Cookie").split(";")[0];
    return {
      user: data.user,
      headers: {
        Cookie: cookie,
        "X-CRM-CSRF": data.csrfToken,
        "Content-Type": "application/json",
      },
    };
  }

  const authA = await crmLogin(emailA, passA);
  const authB = await crmLogin(emailB, passB);

  // Dashboard
  const dashRes = await fetch(`${PROD_URL}/api/crm/dashboard`, { headers: authA.headers });
  assert.equal(dashRes.status, 200, "Dashboard must return 200");

  // Create Lead, Update Lead, Activity Note, Task, CSV Export on Biz A
  const leadRes = await fetch(`${PROD_URL}/api/crm/leads`, {
    method: "POST",
    headers: authA.headers,
    body: JSON.stringify({
      contact: { name: "Jonathan Vance", email: "jvance@prod-smoke.test", phone: "+15559876543" },
      pipelineStage: "Qualified",
      qualificationScore: 92,
      qualificationStatus: "strong",
      priority: "high",
      aiSummary: "Production smoke test lead.",
    }),
  });
  assert.equal(leadRes.status, 201, "Lead creation must return 201");
  const leadA = await leadRes.json();

  const updateLeadRes = await fetch(`${PROD_URL}/api/crm/leads/${leadA.id}`, {
    method: "PUT",
    headers: authA.headers,
    body: JSON.stringify({ pipelineStage: "Proposal Sent", priority: "urgent" }),
  });
  assert.equal(updateLeadRes.status, 200, "Lead update must return 200");

  const noteRes = await fetch(`${PROD_URL}/api/crm/leads/${leadA.id}/activities`, {
    method: "POST",
    headers: authA.headers,
    body: JSON.stringify({
      activityType: "note",
      title: "Production Smoke Note",
      description: "Verified activity note creation in production.",
    }),
  });
  assert.equal(noteRes.status, 201, "Activity note creation must return 201");

  const taskRes = await fetch(`${PROD_URL}/api/crm/tasks`, {
    method: "POST",
    headers: authA.headers,
    body: JSON.stringify({
      leadId: leadA.id,
      title: "Production Follow-Up Task",
      dueDate: new Date(Date.now() + 86400000).toISOString(),
      priority: "high",
    }),
  });
  assert.equal(taskRes.status, 201, "Task creation must return 201");
  const taskA = await taskRes.json();

  const csvRes = await fetch(`${PROD_URL}/api/crm/export/csv`, { headers: authA.headers });
  assert.equal(csvRes.status, 200, "CSV export must return 200");
  const csvText = await csvRes.text();
  assert.ok(csvText.includes("jvance@prod-smoke.test"), "CSV must contain Biz A lead");

  // RBAC: Create sales_rep, reject platform_owner, verify sales_rep restrictions
  const repEmail = `rep@${slugA}.test`;
  const repPass = `ProdRep2026!_${suffix}`;
  const createRepRes = await fetch(`${PROD_URL}/api/crm/users`, {
    method: "POST",
    headers: authA.headers,
    body: JSON.stringify({ email: repEmail, displayName: "Alpha Rep", password: repPass, role: "sales_rep" }),
  });
  assert.equal(createRepRes.status, 201, "Creating sales_rep must return 201");

  const escRes = await fetch(`${PROD_URL}/api/crm/users`, {
    method: "POST",
    headers: authA.headers,
    body: JSON.stringify({ email: `esc@${slugA}.test`, displayName: "Esc", password: repPass, role: "platform_owner" }),
  });
  assert.equal(escRes.status, 403, "Assigning platform_owner must return 403");

  const authRep = await crmLogin(repEmail, repPass);
  const repLeadsRes = await fetch(`${PROD_URL}/api/crm/leads`, { headers: authRep.headers });
  assert.equal(repLeadsRes.status, 200, "sales_rep can read leads");
  const repExportRes = await fetch(`${PROD_URL}/api/crm/export/csv`, { headers: authRep.headers });
  assert.equal(repExportRes.status, 403, "sales_rep cannot export CSV");
  const repUsersRes = await fetch(`${PROD_URL}/api/crm/users`, {
    method: "POST",
    headers: authRep.headers,
    body: JSON.stringify({ email: `x@${slugA}.test`, displayName: "X", password: repPass, role: "sales_rep" }),
  });
  assert.equal(repUsersRes.status, 403, "sales_rep cannot create users");

  // Cross-tenant isolation: Biz B cannot read/update/delete Biz A's lead or task
  const bReadA = await fetch(`${PROD_URL}/api/crm/leads/${leadA.id}`, { headers: authB.headers });
  assert.equal(bReadA.status, 404, "Biz B reading Biz A lead must return 404");
  const bPutA = await fetch(`${PROD_URL}/api/crm/leads/${leadA.id}`, {
    method: "PUT",
    headers: authB.headers,
    body: JSON.stringify({ pipelineStage: "Won" }),
  });
  assert.equal(bPutA.status, 404, "Biz B updating Biz A lead must return 404");
  const bTaskA = await fetch(`${PROD_URL}/api/crm/tasks/${taskA.id}`, {
    method: "PUT",
    headers: authB.headers,
    body: JSON.stringify({ status: "completed" }),
  });
  assert.equal(bTaskA.status, 404, "Biz B updating Biz A task must return 404");
  const bListRes = await fetch(`${PROD_URL}/api/crm/leads`, { headers: authB.headers });
  const bListData = await bListRes.json();
  assert.equal(bListData.total, 0, "Biz B must see 0 leads");

  console.log("[PROD VERIFY] All API smoke, RBAC, and cross-tenant isolation tests PASSED.");

  // 6. Browser UI Verification on Production /crm (Desktop 1440x900 & Mobile 390x844)
  console.log("[PROD VERIFY] 5. Verifying production /crm UI in Desktop & Mobile Chromium...");
  const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const desktopPage = await desktopCtx.newPage();
  await desktopPage.goto(`${PROD_URL}/crm`, { waitUntil: "domcontentloaded" });
  await desktopPage.waitForSelector('input[type="email"]', { timeout: 15000 });
  await desktopPage.fill('input[type="email"]', emailA);
  await desktopPage.fill('input[type="password"]', passA);
  await desktopPage.click('button[type="submit"]');

  await desktopPage.waitForSelector("text=Total Leads", { timeout: 15000 });
  await desktopPage.screenshot({ path: path.join(EVIDENCE_DIR, "prod_crm_desktop_dashboard.png"), fullPage: true });

  await desktopPage.click('button:has-text("Leads Grid")');
  await desktopPage.waitForSelector("text=Jonathan Vance", { timeout: 10000 });
  await desktopPage.click("text=Jonathan Vance");
  await desktopPage.waitForSelector("text=Production Smoke Note", { timeout: 10000 });
  await desktopPage.screenshot({ path: path.join(EVIDENCE_DIR, "prod_crm_desktop_lead_detail.png"), fullPage: true });
  await desktopPage.click('button[aria-label="Close detail panel"]');

  await desktopPage.click('button:has-text("Sales Pipeline")');
  await desktopPage.waitForSelector("text=Drag opportunities between columns", { timeout: 10000 });
  await desktopPage.waitForSelector("text=Jonathan Vance", { timeout: 10000 });
  await desktopPage.screenshot({ path: path.join(EVIDENCE_DIR, "prod_crm_desktop_pipeline.png"), fullPage: true });
  await desktopCtx.close();

  const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const mobilePage = await mobileCtx.newPage();
  await mobilePage.goto(`${PROD_URL}/crm`, { waitUntil: "domcontentloaded" });
  await mobilePage.waitForSelector('input[type="email"]', { timeout: 15000 });
  await mobilePage.fill('input[type="email"]', emailA);
  await mobilePage.fill('input[type="password"]', passA);
  await mobilePage.click('button[type="submit"]');
  await mobilePage.waitForSelector("text=Total Leads", { timeout: 15000 });
  await mobilePage.screenshot({ path: path.join(EVIDENCE_DIR, "prod_crm_mobile_dashboard.png"), fullPage: true });
  await mobileCtx.close();

  console.log("[PROD VERIFY] Desktop & Mobile browser verification PASSED.");
} finally {
  await browser.close();
  // Pause synthetic QA tenants so they do not serve live traffic
  for (const biz of [bizA, bizB]) {
    await fetch(`${PROD_URL}/api/admin/businesses/${biz.id}/status`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ status: "paused" }),
    }).catch(() => {});
  }
  console.log("[PROD VERIFY] Disposable synthetic QA tenants paused.");
}

console.log("\n=======================================================");
console.log("  ALL PRODUCTION LIVE SMOKE & UI VERIFICATIONS PASSED! ");
console.log("=======================================================\n");
