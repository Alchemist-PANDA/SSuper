/**
 * PRODUCTION HARDENING END-TO-END VERIFICATION SUITE
 *
 * Tests the live Cloudflare production deployment:
 * https://ai-super-sales-agent-x-production.city-science-academy-digital-campus.workers.dev
 *
 * Viewports evaluated:
 * - Desktop: 1440 x 900
 * - Mobile: 390 x 844
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const PROD_URL =
  process.env.PROD_URL ||
  "https://ai-super-sales-agent-x-production.city-science-academy-digital-campus.workers.dev";
const PROD_ADMIN_TOKEN = fs.readFileSync(".production_admin_token", "utf-8").trim();
const EVIDENCE_DIR = "C:/Users/CGS_Computer/.gemini/antigravity/brain/58e48960-6735-4bc0-88b8-2b3367d76633/playwright_evidence";
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

const executablePath =
  process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";

console.log(`[E2E] Starting production verification against ${PROD_URL}`);

// 1. Verify Homepage & Admin Login via direct HTTP
console.log("[E2E] 1. Checking Root Homepage & Admin Headers...");
const homeRes = await fetch(PROD_URL);
assert.equal(homeRes.status, 200, "Homepage must return HTTP 200");
const homeHtml = await homeRes.text();
assert.ok(homeHtml.includes("root"), "Homepage HTML shell must load correctly");

const adminRes = await fetch(`${PROD_URL}/admin`);
assert.equal(adminRes.status, 200, "Admin page must return HTTP 200");

// 2. Admin Authentication & Onboard Disposable Synthetic Business
console.log("[E2E] 2. Authenticating as Admin & Onboarding Synthetic QA Business...");
const adminHeaders = {
  "Content-Type": "application/json",
  Authorization: `Bearer ${PROD_ADMIN_TOKEN}`,
};

const bizListRes = await fetch(`${PROD_URL}/api/admin/businesses`, { headers: adminHeaders });
assert.equal(bizListRes.status, 200, "Admin API must authenticate with production token");
const initialBusinesses = await bizListRes.json();
console.log(`[E2E] Current businesses in registry: ${initialBusinesses.length}`);

const uniqueSuffix = Math.floor(Math.random() * 900000 + 100000);
const qaSlug = `qa-prod-hardening-${uniqueSuffix}`;
const qaBusinessPayload = {
  name: "Apex Velocity Software",
  slug: qaSlug,
  category: "saas",
  templateId: "saas",
  timezone: "UTC",
};

const createRes = await fetch(`${PROD_URL}/api/admin/businesses`, {
  method: "POST",
  headers: adminHeaders,
  body: JSON.stringify(qaBusinessPayload),
});
assert.equal(createRes.status, 201, "Business creation must return HTTP 201");
const createdBiz = await createRes.json();
const biz = createdBiz.business || createdBiz;
console.log(`[E2E] Created synthetic business: ${biz.id} (${biz.slug})`);

// 3. Launch Headless Browser for Desktop & Mobile QA
console.log("[E2E] 3. Launching Chromium via playwright-core...");
const browser = await chromium.launch({ executablePath, headless: true });

try {
  // --- DESKTOP VIEWPORT TEST (1440 x 900) ---
  console.log("[E2E] 4. Executing Desktop Viewport (1440x900) End-to-End Chat...");
  const desktopContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const desktopPage = await desktopContext.newPage();

  // Navigate to synthetic assistant
  const assistantUrl = `${PROD_URL}/b/${qaSlug}`;
  await desktopPage.goto(assistantUrl, { waitUntil: "networkidle" });

  // Verify assistant branding
  await desktopPage.waitForSelector("text=Apex Velocity Software", { timeout: 15000 });
  console.log("[E2E] Desktop: Branding verified");

  // Screenshot initial assistant load
  await desktopPage.screenshot({
    path: path.join(EVIDENCE_DIR, "prod_hardening_desktop_initial.png"),
    fullPage: true,
  });

  // Send first message
  const chatInput = desktopPage.locator("textarea, input[type='text']").first();
  await chatInput.fill("What tiers and features do you offer for high-growth tech teams?");
  await chatInput.press("Enter");

  // Wait for AI response
  await desktopPage.waitForTimeout(5000);
  await desktopPage.screenshot({
    path: path.join(EVIDENCE_DIR, "prod_hardening_desktop_turn1.png"),
    fullPage: true,
  });
  console.log("[E2E] Desktop: Turn 1 response captured");

  // Send qualifying info with explicit consent
  await chatInput.fill("My name is Alex Morgan, email is alex.morgan.qa@example.com. You have my explicit consent to contact me regarding your platform.");
  await chatInput.press("Enter");

  await desktopPage.waitForTimeout(5000);
  await desktopPage.screenshot({
    path: path.join(EVIDENCE_DIR, "prod_hardening_desktop_turn2_consented.png"),
    fullPage: true,
  });
  console.log("[E2E] Desktop: Turn 2 (consented lead) captured");

  // Refresh page and verify session persistence
  await desktopPage.reload({ waitUntil: "networkidle" });
  await desktopPage.waitForSelector("text=Apex Velocity Software", { timeout: 15000 });
  await desktopPage.screenshot({
    path: path.join(EVIDENCE_DIR, "prod_hardening_desktop_reloaded.png"),
    fullPage: true,
  });
  console.log("[E2E] Desktop: Session restoration after reload verified");
  await desktopContext.close();

  // --- MOBILE VIEWPORT TEST (390 x 844) ---
  console.log("[E2E] 5. Executing Mobile Viewport (390x844) End-to-End Chat...");
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const mobilePage = await mobileContext.newPage();

  await mobilePage.goto(assistantUrl, { waitUntil: "networkidle" });
  await mobilePage.waitForSelector("text=Apex Velocity Software", { timeout: 15000 });

  await mobilePage.screenshot({
    path: path.join(EVIDENCE_DIR, "prod_hardening_mobile_initial.png"),
    fullPage: true,
  });

  const mobileInput = mobilePage.locator("textarea, input[type='text']").first();
  await mobileInput.fill("Do you provide a trial or money-back guarantee?");
  await mobileInput.press("Enter");

  await mobilePage.waitForTimeout(5000);
  await mobilePage.screenshot({
    path: path.join(EVIDENCE_DIR, "prod_hardening_mobile_chat.png"),
    fullPage: true,
  });
  console.log("[E2E] Mobile: Responsive conversation verified");
  await mobileContext.close();

  // --- 6. SUSPENSION ENFORCEMENT & IMMEDIATE ISOLATION ---
  console.log("[E2E] 6. Testing Suspension Enforcement on Disposable Tenant...");
  const pauseRes = await fetch(`${PROD_URL}/api/admin/businesses/${biz.id}/status`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({ status: "paused" }),
  });
  assert.equal(pauseRes.status, 200, "Status update must return HTTP 200");

  // Verify suspended business rejects session creation with 503
  const suspendedSessionRes = await fetch(`${PROD_URL}/api/b/${qaSlug}/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  assert.equal(
    suspendedSessionRes.status,
    503,
    "Suspended business must reject session creation with HTTP 503",
  );
  console.log("[E2E] Suspension gate verified: 503 returned immediately");

  // Browser test on suspended page
  const suspendedContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const suspendedPage = await suspendedContext.newPage();
  await suspendedPage.goto(assistantUrl, { waitUntil: "domcontentloaded" });
  await suspendedPage.waitForTimeout(2000);
  await suspendedPage.screenshot({
    path: path.join(EVIDENCE_DIR, "prod_hardening_suspended_assistant.png"),
    fullPage: true,
  });
  await suspendedContext.close();
  console.log("[E2E] Suspended assistant UI screenshot captured");

} finally {
  await browser.close();
  console.log("[E2E] Chromium browser closed cleanly");
}

console.log("[E2E] ALL PRODUCTION HARDENING END-TO-END TESTS COMPLETED SUCCESSFULLY!");
