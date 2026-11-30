import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const TARGET_URL = process.env.TARGET_URL || "https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev";
const SLUG = process.env.SLUG || "prod-saas-0696";

async function main() {
  console.log(`=== Playwright D1-First SSE Browser Verification (${TARGET_URL}/b/${SLUG}) ===`);
  const executablePath =
    process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
  const browser = await chromium.launch({ executablePath, headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  const wsUrls = [];
  const chatPosts = [];
  const chatGets = [];
  const consoleErrors = [];

  page.on("websocket", (ws) => wsUrls.push(ws.url()));
  page.on("request", (req) => {
    const u = req.url();
    if (u.includes(`/api/b/${SLUG}/chat`)) {
      if (req.method() === "POST") chatPosts.push(u);
      if (req.method() === "GET") chatGets.push(u);
    }
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  await page.goto(`${TARGET_URL}/b/${SLUG}`, { waitUntil: "networkidle" });
  await page.waitForSelector("textarea", { timeout: 15000 });

  // Send a customer message via the real UI composer
  const testPrompt = "Hi, what plans and free trial options do you offer?";
  await page.fill("textarea", testPrompt);
  await page.keyboard.press("Enter");

  // Wait for POST /api/b/:slug/chat to complete and assistant bubble to appear (not typing indicator)
  await page.waitForFunction(
    () =>
      document.querySelector(".xanders-typing") === null &&
      document.querySelectorAll(".xanders-message").length >= 3,
    { timeout: 30000 },
  );

  assert.equal(wsUrls.length, 0, `Expected 0 WebSocket connections, got: ${wsUrls.join(", ")}`);
  assert.ok(chatPosts.length >= 1, "Expected POST /api/b/:slug/chat to be called by browser");
  console.log(`✔ Browser sent ${chatPosts.length} POST /api/b/${SLUG}/chat request(s) with 0 WebSocket connections`);

  // Reload browser and verify conversation persistence from D1
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector("textarea", { timeout: 15000 });
  await page.waitForFunction(
    (txt) => document.body.innerText.includes(txt),
    testPrompt,
    { timeout: 15000 },
  );
  assert.ok(chatGets.length >= 2, "Expected GET /api/b/:slug/chat history restore on reload");
  assert.equal(wsUrls.length, 0, "Expected 0 WebSocket connections after reload");
  console.log("✔ Browser reload restored persisted conversation from D1 (GET /api/b/:slug/chat)");

  await page.screenshot({
    path: "C:/Users/CGS_Computer/.gemini/antigravity/brain/58e48960-6735-4bc0-88b8-2b3367d76633/playwright_evidence/d1_sse_browser_reload.png",
  });
  await browser.close();
  console.log("=== PLAYWRIGHT D1-FIRST SSE VERIFICATION PASSED ===");
}

main().catch((err) => {
  console.error("Playwright D1-SSE test failed:", err);
  process.exit(1);
});
