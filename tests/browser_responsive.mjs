import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";

const base = process.env.LOCAL_TEST_URL || "http://127.0.0.1:5173";
assert.ok(
  ["127.0.0.1", "localhost"].includes(new URL(base).hostname),
  "Browser suite is local-only",
);
const executablePath =
  process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const browser = await chromium.launch({ executablePath, headless: true });
const results = {};
await mkdir("test-results", { recursive: true });

try {
  const loadingContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const loadingPage = await loadingContext.newPage();
  await loadingPage.route("**/api/session", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.continue();
  });
  const loadingNavigation = loadingPage.goto(base, {
    waitUntil: "domcontentloaded",
  });
  await loadingPage.getByText("Opening your private conversation…").waitFor();
  await loadingNavigation;
  await loadingPage.getByRole("heading", { name: "Xanders" }).waitFor();
  results.loadingState = "passed";
  await loadingContext.close();

  const errorContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const errorPage = await errorContext.newPage();
  await errorPage.route("**/api/session", (route) =>
    route.fulfill({ status: 503, body: "staging failure" }),
  );
  await errorPage.goto(base);
  await errorPage.getByRole("heading", { name: "Connection error" }).waitFor();
  await errorPage.getByRole("button", { name: "Retry" }).waitFor();
  results.errorState = "passed";
  await errorContext.close();

  const desktopContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const desktop = await desktopContext.newPage();
  await desktop.goto(`${base}/?ref=linkedin&invite=browser-desktop`, {
    waitUntil: "networkidle",
  });
  await desktop.getByText(/How does your team currently handle new property inquiries/i).waitFor();
  assert.ok(
    await desktop.locator("body").evaluate((body) => body.scrollWidth <= window.innerWidth),
  );

  for (const prohibited of [
    "Free Demonstration",
    "My Agency",
    "How It Works",
    "Speak to Human",
    "Request Human Review",
    "processed",
  ]) {
    assert.equal(await desktop.getByText(prohibited, { exact: false }).count(), 0);
  }
  assert.equal(await desktop.getByText(/campaign attribution|AI quotas/i).count(), 0);
  assert.equal(await desktop.locator(".xanders-message svg").count(), 0);
  assert.equal(await desktop.getByRole("button", { name: "Record voice message" }).count(), 1);

  await desktop.getByRole("button", { name: "Privacy and consent" }).click();
  await desktop.getByRole("heading", { name: "Privacy and consent" }).waitFor();
  await desktop.getByText(/Continued conversation is never treated/i).waitFor();
  await desktop.getByRole("button", { name: "Done" }).click();

  const input = desktop.getByRole("textbox", { name: "Message Xanders" });
  const incomingBefore = await desktop.locator(".xanders-message.incoming").count();
  await input.fill("How does the seven-day free demonstration work?");
  assert.equal(await desktop.getByRole("button", { name: "Send message" }).count(), 1);
  assert.equal(await desktop.getByRole("button", { name: "Record voice message" }).count(), 0);
  await input.press("Enter");
  await desktop.locator(".xanders-message.outgoing").last().waitFor();
  await desktop.waitForFunction(
    (count) => document.querySelectorAll(".xanders-message.incoming").length > count,
    incomingBefore,
    { timeout: 70000 },
  );

  const sessionCookieBefore = (await desktopContext.cookies()).find(
    (cookie) => cookie.name === "apex_sales_session",
  );
  assert.ok(sessionCookieBefore?.httpOnly);
  assert.ok(sessionCookieBefore?.secure);
  assert.equal(await desktop.evaluate(() => localStorage.getItem("apex_sales_session")), null);
  const outgoingBefore = await desktop.locator(".xanders-message.outgoing").count();
  await desktop.reload({ waitUntil: "networkidle" });
  await desktop.getByText(/How does your team currently handle new property inquiries/i).waitFor();
  const sessionCookieAfter = (await desktopContext.cookies()).find(
    (cookie) => cookie.name === "apex_sales_session",
  );
  assert.equal(sessionCookieAfter?.value, sessionCookieBefore?.value);
  assert.equal(await desktop.locator(".xanders-message.outgoing").count(), outgoingBefore);
  assert.equal(
    await desktop.getByText(/How does your team currently handle new property inquiries/i).count(),
    1,
  );
  await desktop.screenshot({
    path: "test-results/desktop.png",
    fullPage: true,
  });
  results.desktop = "passed";
  results.sessionRestore = "passed";
  results.chat = "passed";
  results.navigation = "passed";
  await desktopContext.close();

  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const mobile = await mobileContext.newPage();
  await mobile.goto(`${base}/?ref=whatsapp&invite=browser-mobile`, {
    waitUntil: "networkidle",
  });
  await mobile.getByRole("heading", { name: "Xanders" }).waitFor();
  assert.ok(await mobile.locator("body").evaluate((body) => body.scrollWidth <= window.innerWidth));
  await mobile.getByRole("textbox", { name: "Message Xanders" }).waitFor();
  assert.equal(await mobile.getByRole("button", { name: "Record voice message" }).count(), 1);
  const composerBox = await mobile.locator(".xanders-composer").boundingBox();
  assert.ok(composerBox);
  assert.ok(composerBox.y + composerBox.height <= 845);
  assert.equal(await mobile.getByText("Free Demonstration", { exact: true }).count(), 0);
  assert.equal(await mobile.getByText("Request Human Review", { exact: true }).count(), 0);
  await mobile.screenshot({ path: "test-results/mobile.png", fullPage: true });
  results.mobile = "passed";
  results.mobileWidth = await mobile.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.body.scrollWidth,
  }));
  await mobileContext.close();

  const adminContext = await browser.newContext({
    viewport: { width: 1366, height: 900 },
  });
  const admin = await adminContext.newPage();
  let authenticated = false;
  let followUpCsrf = "";
  let followUpStatus = "unreviewed";
  await admin.route("**/api/admin/**", async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const json = (status, body) =>
      route.fulfill({
        status,
        contentType: "application/json",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify(body),
      });
    if (url.pathname === "/api/admin/session") {
      return json(
        authenticated ? 200 : 401,
        authenticated
          ? { authenticated: true, csrfToken: "browser-csrf" }
          : { error: "Unauthorized" },
      );
    }
    if (url.pathname === "/api/admin/login" && method === "POST") {
      authenticated = true;
      return json(200, { authenticated: true, csrfToken: "browser-csrf" });
    }
    if (url.pathname === "/api/admin/logout" && method === "POST") {
      authenticated = false;
      return json(200, { ok: true });
    }
    if (url.pathname === "/api/admin/leads" && method === "GET") {
      return json(200, {
        counts: {
          total: 1,
          strong: 1,
          medium: 0,
          weak: 0,
          insufficient_evidence: 0,
        },
        items: [
          {
            leadId: "lead_browser_owner",
            displayName: "Browser Agency",
            category: "strong",
            score: 85,
            campaignSource: "direct",
            lastActivity: "2026-11-23T10:00:00.000Z",
            followUpStatus,
            syncStatus: "blocked",
          },
        ],
      });
    }
    if (url.pathname === "/api/admin/leads/lead_browser_owner/follow-up" && method === "POST") {
      followUpCsrf = route.request().headers()["x-csrf-token"] || "";
      followUpStatus = JSON.parse(route.request().postData() || "{}").status;
      return json(200, { ok: true });
    }
    if (url.pathname === "/api/admin/leads/lead_browser_owner" && method === "GET") {
      return json(200, {
        followUpStatus,
        sync: { status: "blocked", error: "network_or_timeout" },
        lead: {
          leadId: "lead_browser_owner",
          leadScore: 85,
          qualificationStatus: "strong",
          stage: "QUALIFY",
          lastActivity: "2026-11-23T10:00:00.000Z",
          contact: {
            consent: true,
            name: "Browser Agency",
            email: "owner@example.com",
          },
          bookingIntent: true,
          humanHandoverRequested: true,
          nextAction: "Owner follow-up",
          qualification: {
            scoring: {
              score: 85,
              category: "strong",
              confidence: "high",
              evidence: [
                {
                  id: "e1",
                  dimension: "fit",
                  detail: "Runs a real-estate agency",
                },
              ],
              missingInformation: [],
              needs: ["After-hours inquiry coverage"],
              objections: ["Accuracy"],
              nextAction: "Arrange a human-reviewed demonstration",
              handoffRecommendation: "human_review",
            },
          },
        },
        conversation: [
          { role: "user", text: "We miss inquiries after hours." },
          { role: "assistant", text: "How are those inquiries handled today?" },
        ],
      });
    }
    if (url.pathname === "/api/admin/retry" && method === "POST") {
      return json(200, { ok: true });
    }
    return json(404, { error: "Not found" });
  });

  await admin.goto(`${base}/admin`, { waitUntil: "networkidle" });
  await admin.getByRole("heading", { name: "Lead review" }).waitFor();
  await admin.getByLabel("Owner password").fill("browser-owner-secret");
  await admin.getByRole("button", { name: "Sign in" }).click();
  await admin.getByRole("heading", { name: "Qualified leads" }).waitFor();
  await admin.getByText("Browser Agency", { exact: true }).click();
  await admin.getByText("Runs a real-estate agency", { exact: true }).waitFor();
  await admin.getByText("We miss inquiries after hours.", { exact: true }).waitFor();
  await admin.getByRole("button", { name: "follow up" }).click();
  await admin.waitForFunction(() => true);
  assert.equal(followUpCsrf, "browser-csrf");
  assert.equal(await admin.locator(".owner-conversation [dangerouslySetInnerHTML]").count(), 0);
  assert.ok(await admin.locator("body").evaluate((body) => body.scrollWidth <= window.innerWidth));
  await admin.screenshot({ path: "test-results/admin.png", fullPage: true });
  results.ownerDashboard = "passed";
  results.ownerCsrf = "passed";
  await adminContext.close();

  console.log(JSON.stringify(results));
} finally {
  await browser.close();
}
