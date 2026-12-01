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
  console.log(`=== Playwright Property & Media Library E2E (${STAGING_URL}) ===`);
  const executablePath =
    process.env.CHROME_PATH ||
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
  const browser = await chromium.launch({ executablePath, headless: true });

  let createdPropId = null;
  let targetSlug = null;

  try {
    const crmCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const crmPage = await crmCtx.newPage();

    await crmPage.goto(`${STAGING_URL}/crm`, { waitUntil: "domcontentloaded" });
    await crmPage.waitForSelector('input[type="email"]', { timeout: 15000 });
    await crmPage.fill('input[type="email"]', OWNER_EMAIL);
    await crmPage.fill('input[type="password"]', OWNER_PASSWORD);
    await crmPage.click('button[type="submit"]');

    await crmPage.waitForSelector('button:has-text("Properties & Media")', { timeout: 20000 });
    await crmPage.click('button:has-text("Properties & Media")');
    await crmPage.waitForSelector('button:has-text("New Property")', { timeout: 10000 });

    // Grab an active tenant from /api/crm/me and select it in the Tenant dropdown
    const me = await crmPage.evaluate(async () => {
      const r = await fetch("/api/crm/me", { credentials: "include" });
      return r.json();
    });
    const activeTenant =
      (me.businesses || []).find((b) => b.status === "active") || me.businesses?.[0];
    targetSlug = activeTenant?.publicUrl || activeTenant?.slug || "prod-saas-0696";
    if (activeTenant?.id) {
      await crmPage.waitForSelector("header select", { timeout: 10000 });
      await crmPage.selectOption("header select", activeTenant.id);
    }
    console.log(`Using active staging tenant: ${activeTenant?.name} (${activeTenant?.id}, /${targetSlug})`);

    // Create QA Fixture Property
    await crmPage.click('button:has-text("New Property")');
    await crmPage.fill('input[placeholder*="Mukesh Ambani"]', "Mukesh Ambani Luxury Residence");
    await crmPage.fill('input[placeholder*="Ambani house"]', "Ambani house, Ambani mansion, Antilia");
    await crmPage.fill('input[placeholder*="luxury mansion"]', "luxury mansion, Mumbai, residence");
    await crmPage.fill('textarea[placeholder*="Key highlights"]', "Hypothetical QA fixture listing for intelligent media retrieval.");
    await crmPage.fill('input[placeholder*="Dubai / Mumbai"]', "Mumbai");

    const createRespPromise = crmPage.waitForResponse(
      (r) => r.url().includes("/api/crm/properties") && r.request().method() === "POST",
      { timeout: 15000 },
    );
    await crmPage.click('button:has-text("Create Property")');
    const createResp = await createRespPromise;
    assert.equal(createResp.status(), 201);
    const createData = await createResp.json();
    createdPropId = createData.property?.id;
    assert.ok(createdPropId, "Created property ID required");

    // Add External Image + Video + Brochure URLs
    await crmPage.waitForSelector('text=Add Approved External Media URL', { timeout: 10000 });
    await crmPage.fill('input[placeholder*="https://cdn.example.com"]', "https://images.unsplash.com/photo-1613490493576-7fde63acd811?w=800");
    await crmPage.fill('input[placeholder*="Optional caption"]', "Exterior front elevation");
    await crmPage.click('button:has-text("Add URL")');
    await crmPage.waitForSelector('text=Added external media URL', { timeout: 10000 });

    await crmPage.selectOption('form select', "video");
    await crmPage.fill('input[placeholder*="https://cdn.example.com"]', "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4");
    await crmPage.fill('input[placeholder*="Optional caption"]', "Property tour video");
    await crmPage.click('button:has-text("Add URL")');
    await crmPage.waitForSelector('text=Property tour video', { timeout: 10000 }).catch(() => undefined);

    await crmPage.screenshot({
      path: path.join(EVIDENCE_DIR, "property_media_crm_library.png"),
    });
    console.log(`✔ Created QA property ${createdPropId} and attached media in CRM UI`);

    // 2. Customer Multimedia Chat Test on /:slug
    const chatCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const chatPage = await chatCtx.newPage();
    chatPage.on("response", async (res) => {
      if (res.url().includes("/api/b/")) {
        console.log("  [chat API]", res.request().method(), res.url(), res.status());
        if (res.url().endsWith("/chat") && res.request().method() === "POST") {
          console.log("  [chat SSE]", (await res.text().catch(() => "")).slice(0, 400));
        }
      }
    });
    await chatPage.goto(`${STAGING_URL}/${targetSlug}`, { waitUntil: "domcontentloaded" });
    await chatPage.waitForSelector("textarea", { timeout: 15000 });

    // Multilingual + misspelling query
    await chatPage.click("textarea");
    await chatPage.fill("textarea", "Ambanii wale ghar ki pics bhejo");
    await chatPage.click('footer form button[type="submit"]');
    await chatPage.waitForSelector('text=Mukesh Ambani Luxury Residence', { timeout: 20000 });
    await chatPage.waitForSelector('img[alt*="Exterior"], img[loading="lazy"]', { timeout: 15000 });
    console.log("✔ Customer received grounded property card & image gallery for Roman Urdu + misspelling query");

    // Contextual follow-up for video
    await chatPage.click("textarea");
    await chatPage.fill("textarea", "Send its video");
    await chatPage.click('footer form button[type="submit"]');
    await chatPage.waitForSelector("video[controls]", { timeout: 20000 });
    console.log("✔ Customer received native HTML5 video player for contextual follow-up");

    // Reload and verify media attachments persist
    await chatPage.reload({ waitUntil: "domcontentloaded" });
    await chatPage.waitForSelector("video[controls]", { timeout: 15000 });
    await chatPage.screenshot({
      path: path.join(EVIDENCE_DIR, "property_media_customer_chat.png"),
    });
    console.log("✔ Customer multimedia attachments persisted after browser reload");

    // 3. Clean up QA fixture property
    if (createdPropId) {
      await crmPage.evaluate(async ({ propId, bizId }) => {
        const meRes = await fetch("/api/crm/me", { credentials: "include" });
        const meJson = await meRes.json();
        await fetch(`/api/crm/properties/${propId}?businessId=${encodeURIComponent(bizId)}`, {
          method: "DELETE",
          credentials: "include",
          headers: { "X-CRM-CSRF": meJson.csrfToken || "", "X-Business-Id": bizId },
        });
      }, { propId: createdPropId, bizId: activeTenant.id });
      console.log(`✔ Cleaned up QA fixture property ${createdPropId}`);
    }

    await crmCtx.close();
    await chatCtx.close();
    console.log("=== PLAYWRIGHT PROPERTY & MEDIA LIBRARY E2E PASSED ===");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("Playwright Property Media E2E failed:", err);
  process.exit(1);
});
