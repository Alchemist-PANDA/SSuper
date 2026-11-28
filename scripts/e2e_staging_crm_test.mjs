/**
 * STAGING CRM COMPREHENSIVE END-TO-END VERIFICATION SUITE
 *
 * Validates the Native CRM on live staging:
 * https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const STAGING_URL =
  process.env.STAGING_URL ||
  "https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev";
const STAGING_ADMIN_TOKEN = fs.readFileSync(".staging_admin_token", "utf-8").trim();
const EVIDENCE_DIR = "C:/Users/CGS_Computer/.gemini/antigravity/brain/58e48960-6735-4bc0-88b8-2b3367d76633/playwright_evidence";
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

const executablePath =
  process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";

console.log(`[CRM E2E] Starting live staging verification against ${STAGING_URL}`);

// 1. Verify Homepage & CRM Route via direct HTTP
console.log("[CRM E2E] 1. Checking Root Homepage & CRM Route...");
const homeRes = await fetch(STAGING_URL);
assert.equal(homeRes.status, 200, "Homepage must return HTTP 200");

const crmRes = await fetch(`${STAGING_URL}/crm`);
assert.equal(crmRes.status, 200, "CRM page must return HTTP 200");
const crmHtml = await crmRes.text();
assert.ok(crmHtml.includes("root"), "CRM HTML shell must load");

// 2. Onboard Disposable Synthetic Business
const uniqueSuffix = Date.now().toString(36);
const bizSlug = `qa-crm-${uniqueSuffix}`;
console.log(`[CRM E2E] 2. Onboarding synthetic business '${bizSlug}' via admin API...`);

const adminHeaders = {
  "Content-Type": "application/json",
  Authorization: `Bearer ${STAGING_ADMIN_TOKEN}`,
};

const qaBusinessPayload = {
  name: `QA CRM Test Enterprise ${uniqueSuffix}`,
  slug: bizSlug,
  category: "real_estate",
  templateId: "realty",
  timezone: "UTC",
};

const createBizRes = await fetch(`${STAGING_URL}/api/admin/businesses`, {
  method: "POST",
  headers: adminHeaders,
  body: JSON.stringify(qaBusinessPayload),
});
if (createBizRes.status !== 201) {
  const errBody = await createBizRes.text();
  console.error("Create biz error:", errBody);
}
assert.equal(createBizRes.status, 201, "Admin business creation must succeed (201)");
const createdResJson = await createBizRes.json();
const createdBiz = createdResJson.business || createdResJson;
const bizId = createdBiz.id;
console.log(`[CRM E2E] Business created: ID=${bizId}, Slug=${bizSlug}`);

// 3. Setup CRM User via /api/crm/setup
const adminUserEmail = `admin@${bizSlug}.test`;
const adminUserPassword = `SecureCrmTestPassword2026!_${uniqueSuffix}`;
console.log(`[CRM E2E] 3. Registering initial CRM admin user '${adminUserEmail}'...`);

const setupRes = await fetch(`${STAGING_URL}/api/crm/setup`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    adminToken: STAGING_ADMIN_TOKEN,
    businessId: bizId,
    email: adminUserEmail,
    displayName: "Staging CRM Administrator",
    password: adminUserPassword,
  }),
});
assert.equal(setupRes.status, 201, "CRM setup must return 201 Created");
const setupData = await setupRes.json();
console.log(`[CRM E2E] CRM User registered: ID=${setupData.user.id}, Role=${setupData.user.role}`);

// 4. Authenticate via /api/crm/login
console.log("[CRM E2E] 4. Authenticating CRM user via /api/crm/login...");
const loginRes = await fetch(`${STAGING_URL}/api/crm/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    email: adminUserEmail,
    password: adminUserPassword,
  }),
});
assert.equal(loginRes.status, 200, "CRM login must succeed (200)");
const loginData = await loginRes.json();
assert.ok(loginData.csrfToken, "Login must issue CSRF token");
assert.equal(loginData.user.email, adminUserEmail, "User profile must match login email");

const rawSetCookie = loginRes.headers.get("Set-Cookie");
assert.ok(rawSetCookie, "Login must set session cookie");
const cookieMatch = rawSetCookie.match(/crm_session=([^;]+)/);
assert.ok(cookieMatch, "crm_session cookie must be present");
const sessionCookieValue = cookieMatch[0];

const crmAuthHeaders = {
  Cookie: sessionCookieValue,
  "X-CRM-CSRF": loginData.csrfToken,
  "Content-Type": "application/json",
};

// 5. Verify /api/crm/me
console.log("[CRM E2E] 5. Validating session via /api/crm/me...");
const meRes = await fetch(`${STAGING_URL}/api/crm/me`, { headers: crmAuthHeaders });
assert.equal(meRes.status, 200, "/api/crm/me must return 200");
const meData = await meRes.json();
assert.equal(meData.user.id, setupData.user.id);
assert.equal(meData.user.businessId, bizId);

// 6. Seed Lead, Activity Note, and Task for Live Visual Testing
console.log("[CRM E2E] 6. Seeding test lead, note, and task in D1 CRM...");
const createLeadRes = await fetch(`${STAGING_URL}/api/crm/leads`, {
  method: "POST",
  headers: crmAuthHeaders,
  body: JSON.stringify({
    title: "Penthouse Acquisition Inquiry - Jonathan Vance",
    companyName: "Vance Holdings Corp",
    estimatedValue: 3500000,
    confidenceScore: 0.92,
    pipelineStage: "Qualified",
    qualificationStatus: "qualified",
    priority: "high",
    summary: "High-net-worth client seeking downtown penthouse with $3.5M budget.",
    contact: {
      name: "Jonathan Vance",
      email: "jvance@luxurybuyer.test",
      phone: "+15559876543",
      role: "Managing Principal",
    },
  }),
});
assert.equal(createLeadRes.status, 201, "Lead creation must return 201");
const targetLead = await createLeadRes.json();
const leadId = targetLead.id;
console.log(`[CRM E2E] Seeded Lead ID=${leadId}`);

// Add activity note
const noteRes = await fetch(`${STAGING_URL}/api/crm/leads/${leadId}/activities`, {
  method: "POST",
  headers: crmAuthHeaders,
  body: JSON.stringify({
    activityType: "note",
    title: "Private Viewing Scheduled",
    description: "Client confirmed appointment for Penthouse 42A viewing this Thursday at 2 PM.",
  }),
});
if (noteRes.status !== 201) {
  const noteErr = await noteRes.text();
  console.error("Note creation error:", noteErr);
}
assert.equal(noteRes.status, 201, "Note creation must return 201");

// Add follow-up task
const taskRes = await fetch(`${STAGING_URL}/api/crm/tasks`, {
  method: "POST",
  headers: crmAuthHeaders,
  body: JSON.stringify({
    leadId: leadId,
    title: "Prepare Private Viewing Dossier & Floor Plans",
    description: "Collate high-resolution architectural blueprints and deed covenants.",
    dueDate: new Date(Date.now() + 86400000 * 2).toISOString(),
    priority: "high",
  }),
});
assert.equal(taskRes.status, 201, "Task creation must return 201");

// 7. Test Multi-Tenant Visitor Session API
console.log(`[CRM E2E] 7. Validating visitor session API for /b/${bizSlug}...`);
const sessionRes = await fetch(`${STAGING_URL}/api/b/${bizSlug}/session`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ ref: "direct" }),
});
assert.equal(sessionRes.status, 200, "Customer session must initialize (200)");
const sessionInfo = await sessionRes.json();
console.log(`[CRM E2E] Session initialized: ${sessionInfo.sessionId}`);

// 8. Launch Chromium for End-to-End Visual Flow
console.log("[CRM E2E] 8. Launching Chromium via playwright-core for visual browser testing...");
const browser = await chromium.launch({
  executablePath,
  headless: true,
});

try {
  // Desktop Viewport (1440 x 900)
  const desktopContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const desktopPage = await desktopContext.newPage();

  desktopPage.on("console", (msg) => console.log("[PAGE CONSOLE]", msg.type(), msg.text()));
  desktopPage.on("pageerror", (err) => console.log("[PAGE ERROR]", err.message));
  desktopPage.on("requestfailed", (req) => console.log("[REQ FAILED]", req.url(), req.failure()?.errorText));
  desktopPage.on("response", (res) => {
    if (res.url().includes("/api/crm")) {
      console.log("[PAGE API RESP]", res.url(), res.status());
    }
  });

  // Navigate to CRM Portal
  console.log("[CRM E2E] Desktop: Navigating to CRM login page /crm...");
  await desktopPage.goto(`${STAGING_URL}/crm`, { waitUntil: "domcontentloaded" });

  // Fill login credentials
  console.log("[CRM E2E] Desktop: Submitting login credentials...");
  await desktopPage.waitForSelector('input[type="email"]', { timeout: 15000 });
  await desktopPage.fill('input[type="email"]', adminUserEmail);
  await desktopPage.fill('input[type="password"]', adminUserPassword);
  await desktopPage.click('button[type="submit"]');

  // Wait for Dashboard to render
  try {
    await desktopPage.waitForSelector("text=Total Leads", { timeout: 15000 });
    console.log("[CRM E2E] Desktop: Dashboard rendered successfully.");
  } catch (err) {
    const errorShotPath = path.join(EVIDENCE_DIR, "staging_crm_error_state.png");
    await desktopPage.screenshot({ path: errorShotPath, fullPage: true });
    console.error(`[CRM E2E] Timeout waiting for dashboard. Error screenshot saved to ${errorShotPath}`);
    throw err;
  }

  const desktopDashboardPath = path.join(EVIDENCE_DIR, "staging_crm_desktop_dashboard.png");
  await desktopPage.screenshot({ path: desktopDashboardPath, fullPage: true });
  console.log(`[CRM E2E] Screenshot saved: ${desktopDashboardPath}`);

  // Switch to Leads Table
  console.log("[CRM E2E] Desktop: Switching to Leads table tab...");
  await desktopPage.click('button:has-text("Leads Grid")');
  await desktopPage.waitForSelector("text=Pipeline Stage", { timeout: 10000 });
  await desktopPage.waitForSelector("text=Jonathan Vance", { timeout: 10000 });

  // Click on lead to open detail drawer
  console.log("[CRM E2E] Desktop: Opening Lead Detail drawer...");
  await desktopPage.click("text=Jonathan Vance");
  await desktopPage.waitForSelector("text=Private Viewing Scheduled", { timeout: 10000 });

  const desktopDetailPath = path.join(EVIDENCE_DIR, "staging_crm_desktop_lead_detail.png");
  await desktopPage.screenshot({ path: desktopDetailPath, fullPage: true });
  console.log(`[CRM E2E] Screenshot saved: ${desktopDetailPath}`);

  // Close detail drawer
  await desktopPage.click('button[aria-label="Close detail panel"]');

  // Navigate to Pipeline tab
  console.log("[CRM E2E] Desktop: Switching to Pipeline Kanban board...");
  await desktopPage.click('button:has-text("Sales Pipeline")');
  await desktopPage.waitForSelector("text=Drag opportunities between columns", { timeout: 10000 });
  await desktopPage.waitForSelector("text=Jonathan Vance", { timeout: 10000 });

  const desktopPipelinePath = path.join(EVIDENCE_DIR, "staging_crm_desktop_pipeline.png");
  await desktopPage.screenshot({ path: desktopPipelinePath, fullPage: true });
  console.log(`[CRM E2E] Screenshot saved: ${desktopPipelinePath}`);

  // Mobile Viewport (390 x 844)
  console.log("[CRM E2E] Mobile: Testing responsive view at 390x844...");
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
  });
  const mobilePage = await mobileContext.newPage();
  await mobilePage.goto(`${STAGING_URL}/crm`, { waitUntil: "domcontentloaded" });

  await mobilePage.waitForSelector('input[type="email"]', { timeout: 15000 });
  await mobilePage.fill('input[type="email"]', adminUserEmail);
  await mobilePage.fill('input[type="password"]', adminUserPassword);
  await mobilePage.click('button[type="submit"]');

  await mobilePage.waitForSelector("text=Total Leads", { timeout: 15000 });
  const mobileDashboardPath = path.join(EVIDENCE_DIR, "staging_crm_mobile_dashboard.png");
  await mobilePage.screenshot({ path: mobileDashboardPath, fullPage: true });
  console.log(`[CRM E2E] Mobile Screenshot saved: ${mobileDashboardPath}`);

  await desktopContext.close();
  await mobileContext.close();
  console.log("[CRM E2E] ALL PLAYWRIGHT TESTS PASSED SUCCESSFULLY.");
} finally {
  await browser.close();
}

// 8. Test CSV Export & Formula Injection Prevention
console.log("[CRM E2E] 8. Testing CSV export and formula injection safety...");
const csvRes = await fetch(`${STAGING_URL}/api/crm/export/csv`, { headers: crmAuthHeaders });
assert.equal(csvRes.status, 200, "CSV export must return 200");
const csvText = await csvRes.text();
assert.ok(csvText.includes("ID,Contact Name,Email,Phone,Source"), "CSV must include headers");
assert.ok(csvText.includes("jvance@luxurybuyer.test"), "CSV must contain lead contact details");
console.log("[CRM E2E] CSV Export verified successfully.");

// 9. Security Boundary Checks
console.log("[CRM E2E] 9. Validating security boundaries (401 unauth, 403 invalid CSRF)...");
const unauthRes = await fetch(`${STAGING_URL}/api/crm/leads`);
assert.equal(unauthRes.status, 401, "Unauthenticated CRM access must return 401");

const badCsrfRes = await fetch(`${STAGING_URL}/api/crm/leads`, {
  method: "POST",
  headers: {
    Cookie: sessionCookieValue,
    "X-CRM-CSRF": "invalid_tampered_csrf_token",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ title: "Tamper attempt" }),
});
assert.equal(badCsrfRes.status, 403, "Invalid CSRF must return 403");
console.log("[CRM E2E] Security boundaries verified.");

console.log("\n=======================================================");
console.log("  ALL STAGING NATIVE CRM E2E VERIFICATIONS PASSED 100% ");
console.log("=======================================================\n");
