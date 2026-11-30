import assert from "node:assert/strict";
import path from "node:path";
import { chromium } from "playwright-core";

const STAGING_URL =
  process.env.STAGING_URL ||
  "https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev";
const OWNER_EMAIL = "platform.owner@nexus-staging.internal";
const OWNER_PASSWORD = "StagingPlatformOwnerSecret!2026#";
const EVIDENCE_DIR =
  "C:/Users/CGS_Computer/.gemini/antigravity/brain/58e48960-6735-4bc0-88b8-2b3367d76633/playwright_evidence";

async function main() {
  const ts = Date.now().toString().slice(-6);
  const bizName = `Native Onboarding Test ${ts}`;
  const slug = `native-onboard-${ts}`;
  const adminEmail = `admin.${ts}@native-test.example.com`;
  const leadEmail = `lead.${ts}@native-test.example.com`;

  console.log(`=== Playwright Native CRM Onboarding E2E (${STAGING_URL}) ===`);
  console.log(`Test slug: ${slug}, adminEmail: ${adminEmail}, leadEmail: ${leadEmail}`);

  const executablePath =
    process.env.CHROME_PATH ||
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
  const browser = await chromium.launch({ executablePath, headless: true });

  let createdBizId = null;

  try {
    // 1. Log into Control Center (/admin) as Platform Owner
    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const adminPage = await adminCtx.newPage();

    await adminPage.goto(`${STAGING_URL}/admin`, { waitUntil: "domcontentloaded" });
    await adminPage.waitForSelector('input[type="email"]', { timeout: 15000 });
    await adminPage.fill('input[type="email"]', OWNER_EMAIL);
    await adminPage.fill('input[type="password"]', OWNER_PASSWORD);
    await adminPage.click('button[type="submit"]');

    await adminPage.waitForSelector('button:has-text("Add Business")', { timeout: 20000 });
    console.log("✔ Logged into /admin Control Center");

    // 2. Open Onboarding Wizard
    await adminPage.click('button:has-text("Add Business")');
    await adminPage.waitForSelector('text="Add New Business Wizard"', { timeout: 10000 });

    // Step 1: Identity
    await adminPage.fill('input[placeholder*="Horizon Real Estate"]', bizName);
    await adminPage.fill('input[placeholder*="horizon-real-estate"]', slug);
    await adminPage.fill('input[placeholder="https://example.com"]', "https://native-test.example.com");
    await adminPage.click('button:has-text("Continue")');

    // Step 2: Template
    await adminPage.waitForSelector('text=Step 2', { timeout: 10000 });
    await adminPage.click('button:has-text("Continue")');

    // Step 3: Native CRM Configuration (NO Google Spreadsheet ID!)
    await adminPage.waitForSelector('text=Step 3 — Native CRM Configuration', { timeout: 10000 });
    const step3Text = await adminPage.locator("body").innerText();
    assert.ok(
      step3Text.includes("Cloudflare D1 Native CRM"),
      "Step 3 must display Cloudflare D1 Native CRM",
    );
    assert.ok(
      !step3Text.includes("Independent Google Sheets CRM"),
      "Step 3 must NOT display Independent Google Sheets CRM",
    );
    // Verify optional Google Sheets checkbox is unchecked by default and Spreadsheet ID input is hidden
    const sheetCheckbox = adminPage.locator('input[type="checkbox"]').first();
    assert.equal(await sheetCheckbox.isChecked(), false, "Optional Google Sheets sync must be unchecked by default");
    assert.equal(
      await adminPage.locator('input[placeholder*="1BxiMVs0XRA"]').count(),
      0,
      "Google Spreadsheet ID input must be hidden by default",
    );

    // Fill optional Business Administrator Email
    await adminPage.fill('input[placeholder="admin@mybusiness.com"]', adminEmail);
    await adminPage.screenshot({
      path: path.join(EVIDENCE_DIR, "onboarding_step3_native_crm.png"),
    });
    console.log("✔ Step 3 verified: Cloudflare D1 Native CRM default, no mandatory Sheets ID");
    await adminPage.click('button:has-text("Continue")');

    // Step 4: AI Limits
    await adminPage.waitForSelector('text=Step 4', { timeout: 10000 });
    await adminPage.click('button:has-text("Continue")');

    // Step 5: Activation & Review
    await adminPage.waitForSelector('text=Step 5', { timeout: 10000 });
    const step5Text = await adminPage.locator("body").innerText();
    assert.ok(
      step5Text.includes("Cloudflare D1 Native CRM (Auto-Provisioned)"),
      "Step 5 summary must show Cloudflare D1 Native CRM (Auto-Provisioned)",
    );
    assert.ok(
      step5Text.includes("Disabled (Optional)"),
      "Step 5 summary must show Secondary Google Sheets Sync: Disabled (Optional)",
    );

    // Intercept POST /api/admin/businesses response to grab created business ID
    const createRespPromise = adminPage.waitForResponse(
      (res) => res.url().endsWith("/api/admin/businesses") && res.request().method() === "POST",
      { timeout: 25000 },
    );
    await adminPage.click('button:has-text("Activate Business Now")');
    const createResp = await createRespPromise;
    const createJson = await createResp.json();
    assert.equal(createResp.status(), 201, `Expected 201 from POST /api/admin/businesses, got ${createResp.status()}: ${JSON.stringify(createJson)}`);
    createdBizId = createJson.business?.id;
    assert.ok(createdBizId, "Created business ID must be returned");

    await adminPage.waitForSelector('text=Business Activated & Admin Invitation Generated', { timeout: 15000 });
    const inviteCodeText = await adminPage.locator('div.select-all').first().innerText();
    assert.ok(inviteCodeText.includes("/crm?invite="), `Expected invite URL, got: ${inviteCodeText}`);
    await adminPage.screenshot({
      path: path.join(EVIDENCE_DIR, "onboarding_step5_activated.png"),
    });
    console.log(`✔ Business ${createdBizId} (${slug}) activated without Google Sheets; invite URL generated`);

    // 3. Accept business_admin invite in a clean browser context
    const crmCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const crmPage = await crmCtx.newPage();
    await crmPage.goto(inviteCodeText.trim(), { waitUntil: "domcontentloaded" });
    await crmPage.waitForSelector('text="Complete Your Account Setup"', { timeout: 15000 });
    await crmPage.fill('input[placeholder="Jane Doe"]', "Native Biz Admin");
    const pwInputs = crmPage.locator('input[type="password"]');
    await pwInputs.nth(0).fill("NativeBizAdmin!2026#");
    await pwInputs.nth(1).fill("NativeBizAdmin!2026#");
    await crmPage.click('button[type="submit"]');

    await crmPage.waitForSelector('text="Total Leads"', { timeout: 20000 });
    const crmMe = await crmPage.evaluate(async () => {
      const r = await fetch("/api/crm/me");
      return r.json();
    });
    assert.equal(crmMe.user?.businessId, createdBizId, `Expected CRM user scoped to ${createdBizId}, got ${crmMe.user?.businessId}`);
    assert.equal(crmMe.user?.role, "business_admin", `Expected role business_admin, got ${crmMe.user?.role}`);
    await crmPage.screenshot({
      path: path.join(EVIDENCE_DIR, "onboarding_crm_scoped.png"),
    });
    console.log("✔ business_admin accepted invite and accessed scoped Native CRM");

    // 4. Open public AI chat (/b/:slug) in a fresh context and capture a lead via D1-first SSE
    const chatCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const chatPage = await chatCtx.newPage();
    const wsUrls = [];
    const chatPosts = [];
    chatPage.on("websocket", (ws) => wsUrls.push(ws.url()));
    chatPage.on("request", (req) => {
      if (req.url().includes(`/api/b/${slug}/chat`) && req.method() === "POST") {
        chatPosts.push(req.url());
      }
    });

    await chatPage.goto(`${STAGING_URL}/b/${slug}`, { waitUntil: "networkidle" });
    await chatPage.waitForSelector("textarea", { timeout: 15000 });
    const msg = `Hi, I am Alex Mercer and I want a demo for our 25-person team. Yes, I consent to follow-up at ${leadEmail}.`;
    await chatPage.fill("textarea", msg);
    await chatPage.keyboard.press("Enter");

    await chatPage.waitForFunction(
      () =>
        document.querySelector(".xanders-typing") === null &&
        document.querySelectorAll(".xanders-message").length >= 3,
      { timeout: 35000 },
    );
    assert.equal(wsUrls.length, 0, "Expected 0 WebSocket connections on D1-first SSE chat");
    assert.ok(chatPosts.length >= 1, "Expected POST /api/b/:slug/chat");
    await chatPage.screenshot({
      path: path.join(EVIDENCE_DIR, "onboarding_public_chat.png"),
    });
    console.log("✔ Public AI chat (/b/:slug) replied via D1-first SSE with 0 WebSockets");

    // 5. Verify captured lead appears in /crm Native CRM UI
    await crmPage.reload({ waitUntil: "domcontentloaded" });
    await crmPage.waitForSelector('button:has-text("Leads Grid")', { timeout: 15000 });
    await crmPage.click('button:has-text("Leads Grid")');
    await crmPage.waitForFunction(
      (email) => document.body.innerText.includes(email) || document.body.innerText.includes("Alex Mercer"),
      leadEmail,
      { timeout: 20000 },
    );
    await crmPage.screenshot({
      path: path.join(EVIDENCE_DIR, "onboarding_crm_lead_captured.png"),
    });
    console.log(`✔ Lead (${leadEmail}) verified in scoped Native CRM UI`);

    // 6. Clean up: pause disposable staging test business
    if (createdBizId) {
      await adminPage.evaluate(async ({ bizId }) => {
        await fetch(`/api/admin/businesses/${bizId}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
          body: JSON.stringify({ status: "paused" }),
        });
      }, { bizId: createdBizId });
      console.log(`✔ Paused disposable staging test business ${createdBizId}`);
    }

    await adminCtx.close();
    await crmCtx.close();
    await chatCtx.close();
    console.log("=== PLAYWRIGHT NATIVE CRM ONBOARDING E2E PASSED ===");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("Playwright onboarding E2E failed:", err);
  process.exit(1);
});
