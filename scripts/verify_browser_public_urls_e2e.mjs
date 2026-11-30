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
  const bizName = `Faxzus Demo ${ts}`;
  const initialAlias = `custom-wa-${ts}`;
  const updatedAlias = `support-desk-${ts}`;
  const leadEmail = `lead.${ts}@url-test.example.com`;

  console.log(`=== Playwright Public URL Customization E2E (${STAGING_URL}) ===`);
  const executablePath =
    process.env.CHROME_PATH ||
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
  const browser = await chromium.launch({ executablePath, headless: true });

  let createdBizId = null;

  try {
    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const adminPage = await adminCtx.newPage();

    await adminPage.goto(`${STAGING_URL}/admin`, { waitUntil: "domcontentloaded" });
    await adminPage.waitForSelector('input[type="email"]', { timeout: 15000 });
    await adminPage.fill('input[type="email"]', OWNER_EMAIL);
    await adminPage.fill('input[type="password"]', OWNER_PASSWORD);
    await adminPage.click('button[type="submit"]');
    await adminPage.waitForSelector('button:has-text("Add Business")', { timeout: 20000 });
    console.log("✔ Logged into /admin Control Center");

    // 1. Open Onboarding Wizard and test Public URL Customization
    await adminPage.click('button:has-text("Add Business")');
    await adminPage.waitForSelector('text=Public URL Customization', { timeout: 10000 });

    await adminPage.fill('input[placeholder*="Horizon Real Estate"]', bizName);
    const urlInput = adminPage.locator('input[aria-label="Custom Public URL Name *"]');

    // Auto-suggested value check
    const suggested = await urlInput.inputValue();
    assert.ok(suggested.includes("faxzus-demo"), `Expected auto-suggested URL, got ${suggested}`);

    // Reserved URL check
    await urlInput.fill("admin");
    await adminPage.waitForSelector('text=Reserved URL name', { timeout: 5000 });

    // Invalid character check
    await urlInput.fill("bad/url");
    await adminPage.waitForSelector('text=Invalid URL format', { timeout: 5000 });

    // Valid independent custom URL check
    await urlInput.fill(initialAlias);
    await adminPage.waitForSelector('text=URL available', { timeout: 10000 });
    const previewText = await adminPage.locator('code').filter({ hasText: `${STAGING_URL}/${initialAlias}` }).innerText();
    assert.ok(previewText.includes(`${STAGING_URL}/${initialAlias}`));
    await adminPage.screenshot({
      path: path.join(EVIDENCE_DIR, "public_url_onboarding_step1.png"),
    });
    console.log(`✔ Step 1 Public URL Customization verified (reserved, invalid, available, live preview)`);

    // Complete Steps 2 -> 5
    await adminPage.click('button:has-text("Continue")');
    await adminPage.waitForSelector('text=Step 2', { timeout: 10000 });
    await adminPage.click('button:has-text("Continue")');
    await adminPage.waitForSelector('text=Step 3', { timeout: 10000 });
    await adminPage.click('button:has-text("Continue")');
    await adminPage.waitForSelector('text=Step 4', { timeout: 10000 });
    await adminPage.click('button:has-text("Continue")');
    await adminPage.waitForSelector('text=Step 5', { timeout: 10000 });

    const createRespPromise = adminPage.waitForResponse(
      (res) => res.url().endsWith("/api/admin/businesses") && res.request().method() === "POST",
      { timeout: 25000 },
    );
    await adminPage.click('button:has-text("Activate Business Now")');
    const createResp = await createRespPromise;
    assert.equal(createResp.status(), 201, `Expected 201, got ${createResp.status()}`);
    const createJson = await createResp.json();
    createdBizId = createJson.business?.id;
    assert.equal(createJson.business?.publicUrl, initialAlias);
    console.log(`✔ Activated ${bizName} (${createdBizId}) with custom URL /${initialAlias}`);

    // Reload /admin so any post-creation ConfigEditor modal is closed
    await adminPage.goto(`${STAGING_URL}/admin`, { waitUntil: "domcontentloaded" });
    await adminPage.waitForSelector('button:has-text("Add Business")', { timeout: 15000 });
    await adminPage.waitForSelector(`text=/${initialAlias}`, { timeout: 15000 });

    // 2. Verify duplicate URL rejection in Onboarding Wizard
    await adminPage.click('button:has-text("Add Business")');
    await adminPage.waitForSelector('text=Public URL Customization', { timeout: 10000 });
    await adminPage.locator('input[aria-label="Custom Public URL Name *"]').fill(initialAlias);
    await adminPage.waitForSelector('text=URL already taken', { timeout: 10000 });
    await adminPage.click('div.fixed button:has(svg)'); // close modal via X or Escape
    await adminPage.keyboard.press("Escape").catch(() => undefined);
    // Click the close X button on the modal header
    const closeBtn = adminPage.locator('div.fixed button').first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click();
    }
    console.log("✔ Duplicate URL rejection verified in Onboarding Wizard");

    // 3. Open ConfigEditor for the created business and update Public URL
    await adminPage.goto(`${STAGING_URL}/admin`, { waitUntil: "domcontentloaded" });
    await adminPage.waitForSelector(`text=${bizName}`, { timeout: 15000 });
    await adminPage.locator('button:has-text("Manage")').first().click();

    await adminPage.waitForSelector('text=Public URL Settings', { timeout: 15000 });
    const editorUrlInput = adminPage.locator('input[aria-label="Editable Custom URL Name"]');
    await editorUrlInput.fill(updatedAlias);
    await adminPage.waitForSelector('text=URL available', { timeout: 10000 });
    await adminPage.click('button:has-text("Save and Publish URL")');
    await adminPage.waitForSelector('button:has-text("Confirm & Publish")', { timeout: 5000 });
    await adminPage.click('button:has-text("Confirm & Publish")');
    await adminPage.waitForSelector(`text=Previous URL aliases:`, { timeout: 15000 });
    await adminPage.waitForSelector(`text=/${initialAlias}`, { timeout: 10000 });
    await adminPage.screenshot({
      path: path.join(EVIDENCE_DIR, "public_url_config_editor.png"),
    });
    console.log(`✔ Updated Public URL in ConfigEditor to /${updatedAlias}; previous alias /${initialAlias} preserved`);

    // 4. Test clean root-level public URL (Desktop + SSE + Reload)
    const chatCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const chatPage = await chatCtx.newPage();
    const wsUrls = [];
    const chatPosts = [];
    chatPage.on("websocket", (ws) => wsUrls.push(ws.url()));
    chatPage.on("request", (req) => {
      if (req.url().includes("/chat") && req.method() === "POST") chatPosts.push(req.url());
    });
    chatPage.on("response", (res) => {
      if (res.url().includes("/api/b/")) {
        console.log("  [chat API]", res.request().method(), res.url(), res.status());
      }
    });

    await chatPage.goto(`${STAGING_URL}/${updatedAlias}`, { waitUntil: "domcontentloaded" });
    await chatPage.waitForSelector("textarea", { timeout: 15000 });
    const msg = `Hi! We need a demo for our team. Yes, I consent to follow-up at ${leadEmail}.`;
    await chatPage.fill("textarea", msg);
    await chatPage.keyboard.press("Enter");
    try {
      await chatPage.waitForFunction(
        () =>
          document.querySelector(".xanders-typing") === null &&
          document.querySelectorAll(".xanders-message").length >= 2,
        null,
        { timeout: 45000 },
      );
    } catch (e) {
      const diag = await chatPage.evaluate(() => ({
        msgCount: document.querySelectorAll(".xanders-message").length,
        hasTyping: document.querySelector(".xanders-typing") !== null,
        text: document.body.innerText.slice(-400),
      }));
      console.error("Chat wait diagnostic:", diag);
      throw e;
    }
    assert.equal(wsUrls.length, 0, "Expected 0 WebSocket connections");
    assert.ok(chatPosts.length >= 1, "Expected D1-first SSE POST /chat");
    await chatPage.screenshot({
      path: path.join(EVIDENCE_DIR, "public_url_root_chat_desktop.png"),
    });

    // Reload and verify persistence
    await chatPage.reload({ waitUntil: "domcontentloaded" });
    await chatPage.waitForFunction((txt) => document.body.innerText.includes(txt), msg, {
      timeout: 15000,
    });
    console.log(`✔ Clean root-level /${updatedAlias} chat + SSE + reload persistence verified`);

    // 5. Test mobile viewport + previous alias backward compatibility + legacy /b/:slug
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileCtx.newPage();
    await mobilePage.goto(`${STAGING_URL}/${initialAlias}`, { waitUntil: "domcontentloaded" });
    await mobilePage.waitForSelector("textarea", { timeout: 15000 });
    // Should canonicalize URL bar to updatedAlias
    await mobilePage.waitForFunction(
      (target) => window.location.pathname === `/${target}`,
      updatedAlias,
      { timeout: 10000 },
    );
    await mobilePage.screenshot({
      path: path.join(EVIDENCE_DIR, "public_url_root_chat_mobile.png"),
    });

    // Legacy /b/:slug backward compatibility
    await mobilePage.goto(`${STAGING_URL}/b/${updatedAlias}`, { waitUntil: "domcontentloaded" });
    await mobilePage.waitForSelector("textarea", { timeout: 15000 });
    console.log(`✔ Previous alias /${initialAlias} and legacy /b/${updatedAlias} backward compatibility verified`);

    // 6. Clean up: pause disposable test business
    if (createdBizId) {
      await adminPage.evaluate(async ({ bizId }) => {
        await fetch(`/api/admin/businesses/${bizId}/status`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
          body: JSON.stringify({ status: "paused" }),
        });
      }, { bizId: createdBizId });
      console.log(`✔ Paused disposable staging test business ${createdBizId}`);
    }

    await adminCtx.close();
    await chatCtx.close();
    await mobileCtx.close();
    console.log("=== PLAYWRIGHT PUBLIC URL CUSTOMIZATION E2E PASSED ===");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("Playwright Public URL E2E failed:", err);
  process.exit(1);
});
