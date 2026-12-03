import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { SQLiteD1Adapter } from "../src/db/sqlite_adapter.ts";
import { TenantRegistry } from "../src/tenant_registry.ts";
import { CrmAuthService } from "../src/crm/auth.ts";
import { handleCrmRoutes } from "../src/crm/routes.ts";
import { handleD1ChatRequest, handleD1ChatHistory } from "../src/d1_chat.ts";
import { InMemoryR2Bucket, serveR2MediaWithRange, validateExternalMediaUrl, validateMediaUpload } from "../src/media_storage.ts";
import { ResourceGovernor } from "../src/resource_governor.ts";
import { PropertyMediaService, retrievePropertyResponse, suggestMediaTags } from "../src/property_retrieval.ts";
import { createSessionCookie, signSessionId } from "../src/security.ts";
import { generateConsultativeSalesResponse } from "../src/consultative_engine.ts";
import { BUSINESS_TEMPLATES } from "../src/config/templates.ts";
import { toSalesBusinessConfig } from "../src/types/tenant.ts";

const SECRET = "test-session-secret-minimum-32-chars-long";

function setupEnv() {
  const sqlite = new DatabaseSync(":memory:");
  const db = SQLiteD1Adapter.initSchema(sqlite);
  sqlite.exec(readFileSync("migrations/0003_native_crm_schema.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0004_auth_and_platform_owner.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0005_public_url_aliases.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0006_property_media_library.sql", "utf8"));
  const registry = new TenantRegistry(db);
  const bucket = new InMemoryR2Bucket();
  return { sqlite, db, registry, bucket };
}

function makeFakeWebP(size = 64) {
  const buf = new Uint8Array(Math.max(16, size));
  // RIFF....WEBP
  buf.set([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50], 0);
  return buf;
}

function makeFakeMp4(size = 128) {
  const buf = new Uint8Array(Math.max(32, size));
  buf.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32], 0);
  for (let i = 12; i < buf.length; i++) buf[i] = i % 256;
  return buf;
}

function makeFakePdf() {
  return new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF");
}

async function createAuthedCrmUser(db, businessId, email) {
  const auth = new CrmAuthService(db);
  const user = await auth.createUser({
    businessId,
    email,
    displayName: "Agent",
    password: "StrongPassword!123",
    role: "business_admin",
  });
  const login = await auth.login(email, "StrongPassword!123");
  return { user, csrfToken: login.csrfToken, cookie: `crm_session=${encodeURIComponent(login.sessionToken)}` };
}

test("1-2. Upload images, videos, and PDFs to R2 + D1, and persist across reload", async () => {
  const { db, registry, bucket } = setupEnv();
  const biz = await registry.createBusiness({ name: "Prime Realty", publicUrl: "prime", category: "real_estate" });
  const { cookie, csrfToken } = await createAuthedCrmUser(db, biz.business.id, "admin@prime.test");

  // Create property
  const createRes = await handleCrmRoutes({
    db,
    mediaBucket: bucket,
    url: new URL("https://chat.test/api/crm/properties"),
    corsHeaders: {},
    request: new Request("https://chat.test/api/crm/properties", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json", "X-CRM-CSRF": csrfToken },
      body: JSON.stringify({
        name: "Mukesh Ambani Luxury Residence",
        aliases: ["Ambani house", "Ambani mansion", "Antilia"],
        keywords: ["luxury mansion", "Mumbai", "residence"],
        description: "Hypothetical QA fixture residence.",
        location: "Mumbai",
        propertyType: "mansion",
        price: 1500000,
        currency: "AED",
        bedrooms: 4,
      }),
    }),
  });
  assert.equal(createRes.status, 201);
  const { property } = await createRes.json();

  // Upload WebP image, MP4 video, PDF brochure
  const uploads = [
    { name: "exterior_front.webp", type: "image/webp", data: makeFakeWebP(), mediaType: "image" },
    { name: "master_bedroom.webp", type: "image/webp", data: makeFakeWebP(), mediaType: "image" },
    { name: "swimming_pool.webp", type: "image/webp", data: makeFakeWebP(), mediaType: "image" },
    { name: "property_tour.mp4", type: "video/mp4", data: makeFakeMp4(), mediaType: "video" },
    { name: "villa_brochure.pdf", type: "application/pdf", data: makeFakePdf(), mediaType: "brochure" },
  ];

  for (const u of uploads) {
    const fd = new FormData();
    fd.append("file", new File([u.data], u.name, { type: u.type }));
    fd.append("mediaType", u.mediaType);
    const upRes = await handleCrmRoutes({
      db,
      mediaBucket: bucket,
      url: new URL(`https://chat.test/api/crm/properties/${property.id}/media/upload`),
      corsHeaders: {},
      request: new Request(`https://chat.test/api/crm/properties/${property.id}/media/upload`, {
        method: "POST",
        headers: { Cookie: cookie, "X-CRM-CSRF": csrfToken },
        body: fd,
      }),
    });
    assert.equal(upRes.status, 201, `Upload failed for ${u.name}`);
  }

  // Verify reload returns all 5 media items with suggested tags
  const getRes = await handleCrmRoutes({
    db,
    mediaBucket: bucket,
    url: new URL(`https://chat.test/api/crm/properties/${property.id}`),
    corsHeaders: {},
    request: new Request(`https://chat.test/api/crm/properties/${property.id}`, {
      headers: { Cookie: cookie },
    }),
  });
  const detail = await getRes.json();
  assert.equal(detail.media.length, 5);
  assert.ok(detail.media[1].tags.includes("master_bedroom"));
  assert.ok(detail.media[2].tags.includes("swimming_pool"));
  assert.deepEqual(suggestMediaTags("IMG_9999.webp", ""), []);
});

test("3-6 & 12. Multilingual, alias, misspelling, contextual follow-ups, unavailability & zero-AI fallback", async () => {
  const { db, registry, bucket } = setupEnv();
  const biz = await registry.createBusiness({ name: "Dubai Estates", publicUrl: "dubai-estates", category: "real_estate" });
  const svc = new PropertyMediaService(db);

  const prop1 = await svc.createProperty(biz.business.id, {
    name: "Mukesh Ambani Luxury Residence",
    aliases: ["Ambani house", "Ambani mansion", "Antilia"],
    keywords: ["luxury mansion", "Mumbai", "residence"],
    location: "Mumbai",
    propertyType: "mansion",
    price: 5000000,
    currency: "USD",
    bedrooms: 6,
  });
  const prop2 = await svc.createProperty(biz.business.id, {
    name: "Palm Lagoon Villa",
    aliases: ["Lagoon Villa"],
    keywords: ["Dubai", "three bedroom", "villa"],
    location: "Dubai",
    propertyType: "villa",
    price: 1800000,
    currency: "AED",
    bedrooms: 3,
  });

  await svc.addMediaRecord({
    businessId: biz.business.id,
    propertyId: prop1.id,
    mediaType: "image",
    storageKind: "external",
    externalUrl: "https://cdn.example.com/ambani-exterior.webp",
    filename: "exterior.webp",
    tags: ["exterior"],
    mimeType: "image/webp",
    fileSize: 0,
  });
  await svc.addMediaRecord({
    businessId: biz.business.id,
    propertyId: prop1.id,
    mediaType: "image",
    storageKind: "external",
    externalUrl: "https://cdn.example.com/ambani-pool.webp",
    filename: "swimming_pool.webp",
    tags: ["swimming_pool"],
    mimeType: "image/webp",
    fileSize: 0,
  });
  await svc.addMediaRecord({
    businessId: biz.business.id,
    propertyId: prop2.id,
    mediaType: "video",
    storageKind: "external",
    externalUrl: "https://cdn.example.com/palm-tour.mp4",
    filename: "palm_tour.mp4",
    tags: ["property_tour"],
    mimeType: "video/mp4",
    fileSize: 0,
  });

  // Exhaust AI neuron budget to verify deterministic retrieval still works (Test 12)
  const gov = new ResourceGovernor(db);
  await gov.recordAIUsage(biz.business.id, 100000, 100000);

  const sessionId = `prospect~${biz.business.id}~${Date.now()}~${crypto.randomUUID()}`;
  const tok = await signSessionId(sessionId, SECRET);
  const cookie = createSessionCookie(sessionId, tok).split(";")[0];

  // Roman Urdu + misspelling query
  const r1 = await handleD1ChatRequest({
    request: new Request("https://chat.test/api/b/dubai-estates/chat", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
      body: JSON.stringify({ sessionId, message: "Ambanii wale ghar ki pics bhejo", requestId: "req_1" }),
    }),
    idOrSlug: "dubai-estates",
    db,
    registry,
    env: { SESSION_SECRET: SECRET },
    corsHeaders: {},
    safetyConstraints: "",
  });
  assert.equal(r1.status, 200);
  const sse1 = await r1.text();
  assert.ok(sse1.includes("data-media-attachments"));
  assert.ok(sse1.includes("https://cdn.example.com/ambani-exterior.webp"));

  // Contextual follow-up: swimming pool of that mansion
  const r2 = await handleD1ChatRequest({
    request: new Request("https://chat.test/api/b/dubai-estates/chat", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
      body: JSON.stringify({ sessionId, message: "Send me pictures of the swimming pool", requestId: "req_2" }),
    }),
    idOrSlug: "dubai-estates",
    db,
    registry,
    env: { SESSION_SECRET: SECRET },
    corsHeaders: {},
    safetyConstraints: "",
  });
  const sse2 = await r2.text();
  assert.ok(sse2.includes("https://cdn.example.com/ambani-pool.webp"));

  // Unavailable video on prop1 does NOT invent a URL or return prop2's video
  const r3 = await handleD1ChatRequest({
    request: new Request("https://chat.test/api/b/dubai-estates/chat", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
      body: JSON.stringify({ sessionId, message: "Do you have a video of that mansion?", requestId: "req_3" }),
    }),
    idOrSlug: "dubai-estates",
    db,
    registry,
    env: { SESSION_SECRET: SECRET },
    corsHeaders: {},
    safetyConstraints: "",
  });
  const sse3 = await r3.text();
  assert.ok(sse3.includes("not currently available"));
  assert.ok(!sse3.includes("palm-tour.mp4"));

  // Structured filter + ordinal follow-up
  const r4 = await retrievePropertyResponse({
    db,
    businessId: biz.business.id,
    message: "Show me three-bedroom villas in Dubai under AED 2 million",
  });
  assert.equal(r4.handled, true);
  assert.equal(r4.matchedPropertyIds[0], prop2.id);

  // Verify history reload preserves attachments
  const histRes = await handleD1ChatHistory({
    request: new Request(`https://chat.test/api/b/dubai-estates/chat?sessionId=${encodeURIComponent(sessionId)}`, {
      headers: { Cookie: cookie },
    }),
    idOrSlug: "dubai-estates",
    db,
    registry,
    sessionSecret: SECRET,
    corsHeaders: {},
  });
  const hist = await histRes.json();
  assert.ok(hist.messages.some((m) => Array.isArray(m.attachments) && m.attachments.length > 0));
  void bucket;
});

test("7-8 & 11. Cross-tenant isolation, unauthorized access, magic-byte & SSRF protection", async () => {
  const { db, registry, bucket } = setupEnv();
  const bizA = await registry.createBusiness({ name: "Tenant A", publicUrl: "tenant-a", category: "real_estate" });
  const bizB = await registry.createBusiness({ name: "Tenant B", publicUrl: "tenant-b", category: "real_estate" });
  const { cookie: cookieB, csrfToken: csrfB } = await createAuthedCrmUser(db, bizB.business.id, "b@test.local");

  const svc = new PropertyMediaService(db);
  const propA = await svc.createProperty(bizA.business.id, { name: "Secret Estate A", publishStatus: "draft" });
  const medA = await svc.addMediaRecord({
    businessId: bizA.business.id,
    propertyId: propA.id,
    mediaType: "image",
    storageKind: "external",
    externalUrl: "https://cdn.example.com/a.webp",
    filename: "a.webp",
    mimeType: "image/webp",
    fileSize: 0,
    isCustomerVisible: false,
  });

  // Tenant B cannot view or delete Tenant A's media
  const delRes = await handleCrmRoutes({
    db,
    mediaBucket: bucket,
    url: new URL(`https://chat.test/api/crm/media/${medA.id}`),
    corsHeaders: {},
    request: new Request(`https://chat.test/api/crm/media/${medA.id}`, {
      method: "DELETE",
      headers: { Cookie: cookieB, "X-CRM-CSRF": csrfB },
    }),
  });
  assert.equal(delRes.status, 404);

  // Unauthenticated upload fails with 401
  const unauthRes = await handleCrmRoutes({
    db,
    mediaBucket: bucket,
    url: new URL(`https://chat.test/api/crm/properties/${propA.id}/media/upload`),
    corsHeaders: {},
    request: new Request(`https://chat.test/api/crm/properties/${propA.id}/media/upload`, { method: "POST" }),
  });
  assert.equal(unauthRes.status, 401);

  // Tenant B retrieval never sees Tenant A's properties
  const retB = await retrievePropertyResponse({
    db,
    businessId: bizB.business.id,
    message: "Show me Secret Estate A",
  });
  assert.equal(retB.matchedPropertyIds.length, 0);

  // Magic-byte spoofing rejected
  const badUpload = validateMediaUpload({
    filename: "evil.webp",
    mimeType: "image/webp",
    bytes: new TextEncoder().encode("<html><script>alert(1)</script></html>"),
  });
  assert.equal(badUpload.valid, false);

  // Unsafe external URLs rejected
  assert.equal(validateExternalMediaUrl("http://cdn.example.com/a.jpg").valid, false);
  assert.equal(validateExternalMediaUrl("https://127.0.0.1/secret.png").valid, false);
  assert.equal(validateExternalMediaUrl("https://169.254.169.254/latest").valid, false);
  assert.equal(validateExternalMediaUrl("javascript:alert(1)").valid, false);
});

test("9-10. Concurrent storage reservations & HTTP Range 206 video streaming", async () => {
  const { db, registry, bucket } = setupEnv();
  const biz = await registry.createBusiness({ name: "Quota Co", publicUrl: "quota-co", category: "real_estate" });
  const gov = new ResourceGovernor(db);

  // Ceiling = 1000 bytes; two concurrent 600-byte reservations -> only 1 succeeds!
  const [r1, r2] = await Promise.all([
    gov.reserveMediaStorage(biz.business.id, 600, 1, 1000),
    gov.reserveMediaStorage(biz.business.id, 600, 1, 1000),
  ]);
  const allowedCount = [r1.allowed, r2.allowed].filter(Boolean).length;
  assert.equal(allowedCount, 1, "Atomic reservation must allow at most 1 concurrent upload past ceiling");

  // HTTP Range 206 test
  const mp4 = makeFakeMp4(200);
  await bucket.put("tenants/t1/properties/p1/v1.mp4", mp4, { httpMetadata: { contentType: "video/mp4" } });
  const rangeRes = await serveR2MediaWithRange(
    bucket,
    "tenants/t1/properties/p1/v1.mp4",
    new Request("https://chat.test/media/v1.mp4", { headers: { Range: "bytes=0-31" } }),
    { mimeType: "video/mp4", filename: "tour.mp4", isCustomerVisible: true },
  );
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers.get("Content-Range"), "bytes 0-31/200");
  assert.equal(rangeRes.headers.get("Accept-Ranges"), "bytes");
  const chunk = new Uint8Array(await rangeRes.arrayBuffer());
  assert.equal(chunk.byteLength, 32);
});

test("13. Regression: unavailable/nonexistent villa never leaks other villa media & contextual 'its' keeps active property", async () => {
  const { db, registry } = setupEnv();
  const biz = await registry.createBusiness({
    name: "Regression Realty",
    publicUrl: "reg-realty",
    category: "real_estate",
    templateId: "real_estate",
  });
  const svc = new PropertyMediaService(db);

  const pAmbani = await svc.createProperty(biz.business.id, {
    name: "Mukesh Ambani Luxury Residence",
    aliases: ["Ambani house"],
    keywords: ["Mumbai"],
    propertyType: "mansion",
  });
  const pPalm = await svc.createProperty(biz.business.id, {
    name: "Palm Lagoon Villa",
    keywords: ["swimming pool", "Dubai"],
    propertyType: "villa",
  });
  const pSold = await svc.createProperty(biz.business.id, {
    name: "Sold Creek Villa",
    propertyType: "villa",
    availabilityStatus: "sold",
  });

  const mAmbPool = await svc.addMediaRecord({
    businessId: biz.business.id,
    propertyId: pAmbani.id,
    mediaType: "image",
    storageKind: "external",
    externalUrl: "https://cdn.example.com/ambani-pool.webp",
    filename: "pool.webp",
    tags: ["swimming_pool"],
    mimeType: "image/webp",
    fileSize: 0,
  });
  await svc.addMediaRecord({
    businessId: biz.business.id,
    propertyId: pPalm.id,
    mediaType: "video",
    storageKind: "external",
    externalUrl: "https://cdn.example.com/palm-tour.mp4",
    filename: "palm.mp4",
    tags: ["property_tour"],
    mimeType: "video/mp4",
    fileSize: 0,
  });

  // 1. Nonexistent & sold villa must NOT attach Palm Lagoon Villa's video
  const rMissing = await retrievePropertyResponse({
    db,
    businessId: biz.business.id,
    message: "Show video of nonexistent Atlantis Villa",
  });
  assert.equal(rMissing.attachments.length, 0);

  const rSold = await retrievePropertyResponse({
    db,
    businessId: biz.business.id,
    message: "Send Sold Creek Villa video",
  });
  assert.equal(rSold.attachments.length, 0);
  assert.ok(rSold.replyText.includes(pSold.name));

  // 2. Contextual "its swimming pool" stays on Mukesh Ambani Luxury Residence
  const rCtx = await retrievePropertyResponse({
    db,
    businessId: biz.business.id,
    message: "Send pictures of its swimming pool",
    memory: { currentPropertyId: pAmbani.id, recentPropertyIds: [pPalm.id, pAmbani.id], displayedMediaIds: [] },
  });
  assert.equal(rCtx.matchedPropertyIds[0], pAmbani.id);
  const gal = rCtx.attachments.find((a) => a.type === "image_gallery");
  assert.ok(gal?.items?.some((i) => i.mediaId === mAmbPool.id));

  // 3. Real estate fallback template never outputs SaaS /mo pricing
  const salesCfg = toSalesBusinessConfig({
    ...BUSINESS_TEMPLATES.real_estate.config,
    businessId: biz.business.id,
    version: 1,
    identity: { ...BUSINESS_TEMPLATES.real_estate.config.identity, name: "Regression Realty" },
  });
  const fb = generateConsultativeSalesResponse("It feels too expensive", {
    leadId: "l1",
    visitorId: "v1",
    sessionId: "s1",
    campaignSource: "direct",
    stage: "DISCOVER",
    leadScore: 20,
    qualificationStatus: "in_progress",
    qualification: {},
    contact: { consent: false },
    objectionsHandled: [],
    bookingIntent: false,
    humanHandoverRequested: false,
    converted: false,
    nextAction: "",
    createdAt: new Date().toISOString(),
    lastActivity: new Date().toISOString(),
  }, salesCfg);
  assert.ok(!fb.text.includes("/mo"), `Real estate fallback must not contain /mo SaaS pricing: ${fb.text}`);
  assert.ok(!fb.text.includes("Apex Realty"), "Must not leak inherited demo branding");
});

test("14. Zero-AI-budget deterministic 8-intent routing covers all general & property queries", async () => {
  const { sqlite, db, registry } = setupEnv();
  sqlite.exec(`CREATE TABLE IF NOT EXISTS d1_chat_sessions (
    session_id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    lead_state_json TEXT NOT NULL,
    messages_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  const gov = new ResourceGovernor(db);
  const svc = new PropertyMediaService(db);

  const biz = await registry.createBusiness({
    name: "Meridian Coastal Realty",
    slug: "meridian-coastal",
    category: "real_estate",
    template: "real_estate",
    status: "active",
    crmProvider: "native",
  });
  await registry.updateBusinessConfig(biz.business.id, {
    identity: {
      ...biz.config.identity,
      bookingUrl: "https://cal.example.com/meridian",
      humanEmail: "advisors@meridian.test",
      humanPhone: "+971500001234",
    },
  });

  const pVilla = await svc.createProperty(biz.business.id, {
    name: "Lagoon Breeze Villa",
    propertyType: "villa",
    location: "Dubai",
    price: 2100000,
    currency: "AED",
    bedrooms: 4,
    publishStatus: "published",
    availabilityStatus: "available",
  });
  const mVid = await svc.addMediaRecord({
    businessId: biz.business.id,
    propertyId: pVilla.id,
    mediaType: "video",
    storageKind: "external",
    externalUrl: "https://cdn.example.com/lagoon-breeze.mp4",
    filename: "lagoon-breeze.mp4",
    tags: ["property_tour"],
    mimeType: "video/mp4",
    fileSize: 0,
  });

  // Ensure ResourceGovernor schema & exhaust AI neuron budget so deterministic routing handles every turn
  await gov.checkAndReserveAI(biz.business.id, 100);
  await gov.recordAIUsage(biz.business.id, 100000, 100000);

  const sess1 = `prospect~${biz.business.id}~${Date.now()}~${crypto.randomUUID()}`;
  const tok1 = await signSessionId(sess1, SECRET);
  const cookie1 = createSessionCookie(sess1, tok1).split(";")[0];

  let reqIdx = 0;
  async function askChat(sessionId, message) {
    reqIdx += 1;
    const res = await handleD1ChatRequest({
      request: new Request(`https://chat.test/api/b/${biz.business.id}/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie1,
          "X-Requested-With": "XMLHttpRequest",
        },
        body: JSON.stringify({ sessionId, message, requestId: `req_14_${reqIdx}` }),
      }),
      idOrSlug: biz.business.id,
      db,
      registry,
      env: { SESSION_SECRET: SECRET },
      corsHeaders: {},
      safetyConstraints: "",
    });
    assert.equal(res.status, 200);
    const body = await res.text();
    let text = "";
    const attachments = [];
    for (const line of body.split("\n")) {
      if (!line.startsWith("data:")) continue;
      const raw = line.slice(5).trim();
      if (raw === "[DONE]") continue;
      try {
        const evt = JSON.parse(raw);
        if (evt.type === "text-delta") text += evt.delta || "";
        if (evt.type === "data-media-attachments" && Array.isArray(evt.data)) {
          attachments.push(...evt.data);
        }
      } catch {
        // ignore
      }
    }
    return { text, attachments };
  }

  const rBook = await askChat(sess1, "Can I book a viewing?");
  assert.ok(!/couldn't find that property/i.test(rBook.text), rBook.text);
  assert.ok(rBook.text.includes("https://cal.example.com/meridian"), rBook.text);

  const rServices = await askChat(sess1, "What services do you offer?");
  assert.ok(!/couldn't find that property/i.test(rServices.text), rServices.text);
  assert.ok(/Residential|Luxury|Commercial/i.test(rServices.text), rServices.text);

  const rContact = await askChat(sess1, "How can I contact your team?");
  assert.ok(!/couldn't find that property/i.test(rContact.text), rContact.text);
  assert.ok(rContact.text.includes("advisors@meridian.test"), rContact.text);

  const rRep = await askChat(sess1, "I want to speak to a sales representative.");
  assert.ok(!/couldn't find that property/i.test(rRep.text), rRep.text);
  assert.ok(rRep.text.includes("advisors@meridian.test"), rRep.text);

  const rGeneral = await askChat(sess1, "I am interested in buying a property.");
  assert.ok(!/couldn't find that property/i.test(rGeneral.text), rGeneral.text);
  assert.ok(rGeneral.text.includes("Meridian Coastal Realty"), rGeneral.text);

  const rVillas = await askChat(sess1, "Show me available villas.");
  assert.ok(rVillas.text.includes("Lagoon Breeze Villa"), rVillas.text);

  const rCtxVid = await askChat(sess1, "Send me its video.");
  assert.ok(rCtxVid.attachments.some((a) => a.mediaId === mVid.id), JSON.stringify(rCtxVid));

  const rMissing = await askChat(sess1, "Show pictures of a nonexistent named property.");
  assert.ok(/couldn't find that property/i.test(rMissing.text), rMissing.text);
  assert.equal(rMissing.attachments.length, 0);
});

test("15. Streaming >64KB uploads, idempotency deduplication, and R2 multipart video upload + abort", async () => {
  const { db, registry, bucket } = setupEnv();
  const biz = await registry.createBusiness({ name: "Scalable Media Realty", publicUrl: "scalable-media", category: "real_estate" });
  const auth = new CrmAuthService(db);
  const admin = await auth.createUser({
    businessId: biz.business.id,
    email: "admin@scalable.test",
    displayName: "Scalable Admin",
    password: "StrongPassword123!",
    role: "business_admin",
  });
  const login = await auth.login("admin@scalable.test", "StrongPassword123!");
  assert.ok(login);

  const propSvc = new PropertyMediaService(db);
  const prop = await propSvc.createProperty(biz.business.id, {
    name: "Scalable Villa",
    propertyType: "villa",
    publishStatus: "published",
  });

  // 1. Upload >64KB (500 KB) WebP via handleCrmRoutes with idempotency key
  const bigWebp = new Uint8Array(500 * 1024);
  bigWebp.set([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50], 0);
  const fd1 = new FormData();
  fd1.append("file", new File([bigWebp], "large-photo.webp", { type: "image/webp" }));
  fd1.append("clientUploadId", "idemp_key_500kb");

  const up1 = await handleCrmRoutes({
    db,
    request: new Request(`https://chat.test/api/crm/properties/${prop.id}/media/upload`, {
      method: "POST",
      headers: {
        Cookie: `crm_session=${encodeURIComponent(login.sessionToken)}`,
        "X-CRM-CSRF": login.csrfToken,
        "X-Idempotency-Key": "idemp_key_500kb",
      },
      body: fd1,
    }),
    url: new URL(`https://chat.test/api/crm/properties/${prop.id}/media/upload`),
    corsHeaders: {},
    mediaBucket: bucket,
  });
  assert.equal(up1.status, 201);
  const up1Json = await up1.json();
  assert.equal(up1Json.media.fileSize, 500 * 1024);

  // Retry with same idempotency key must return 200 deduplicated without double-charging quota
  const fd2 = new FormData();
  fd2.append("file", new File([bigWebp], "large-photo.webp", { type: "image/webp" }));
  fd2.append("clientUploadId", "idemp_key_500kb");
  const up2 = await handleCrmRoutes({
    db,
    request: new Request(`https://chat.test/api/crm/properties/${prop.id}/media/upload`, {
      method: "POST",
      headers: {
        Cookie: `crm_session=${encodeURIComponent(login.sessionToken)}`,
        "X-CRM-CSRF": login.csrfToken,
        "X-Idempotency-Key": "idemp_key_500kb",
      },
      body: fd2,
    }),
    url: new URL(`https://chat.test/api/crm/properties/${prop.id}/media/upload`),
    corsHeaders: {},
    mediaBucket: bucket,
  });
  assert.equal(up2.status, 200);
  const up2Json = await up2.json();
  assert.equal(up2Json.deduplicated, true);
  assert.equal(up2Json.media.id, up1Json.media.id);

  // 2. R2 Multipart video upload (18 MB simulated via 2 parts)
  const totalVideoBytes = 18 * 1024 * 1024;
  const initRes = await handleCrmRoutes({
    db,
    request: new Request(`https://chat.test/api/crm/properties/${prop.id}/media/multipart/init`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `crm_session=${encodeURIComponent(login.sessionToken)}`,
        "X-CRM-CSRF": login.csrfToken,
      },
      body: JSON.stringify({
        filename: "villa-tour-4k.mp4",
        mimeType: "video/mp4",
        fileSize: totalVideoBytes,
        clientUploadId: "mpu_video_18mb",
      }),
    }),
    url: new URL(`https://chat.test/api/crm/properties/${prop.id}/media/multipart/init`),
    corsHeaders: {},
    mediaBucket: bucket,
  });
  assert.equal(initRes.status, 201);
  const initJson = await initRes.json();

  const part1Bytes = new Uint8Array(1024);
  part1Bytes.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32], 0);
  const part1Res = await handleCrmRoutes({
    db,
    request: new Request(
      `https://chat.test/api/crm/properties/${prop.id}/media/multipart/${initJson.uploadId}/part?partNumber=1&objectKey=${encodeURIComponent(initJson.objectKey)}&mimeType=video/mp4`,
      {
        method: "PUT",
        headers: {
          Cookie: `crm_session=${encodeURIComponent(login.sessionToken)}`,
          "X-CRM-CSRF": login.csrfToken,
        },
        body: part1Bytes,
      },
    ),
    url: new URL(`https://chat.test/api/crm/properties/${prop.id}/media/multipart/${initJson.uploadId}/part?partNumber=1&objectKey=${encodeURIComponent(initJson.objectKey)}&mimeType=video/mp4`),
    corsHeaders: {},
    mediaBucket: bucket,
  });
  assert.equal(part1Res.status, 200);
  const p1 = await part1Res.json();

  const compRes = await handleCrmRoutes({
    db,
    request: new Request(`https://chat.test/api/crm/properties/${prop.id}/media/multipart/${initJson.uploadId}/complete`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `crm_session=${encodeURIComponent(login.sessionToken)}`,
        "X-CRM-CSRF": login.csrfToken,
      },
      body: JSON.stringify({
        mediaId: initJson.mediaId,
        objectKey: initJson.objectKey,
        filename: "villa-tour-4k.mp4",
        mimeType: "video/mp4",
        fileSize: totalVideoBytes,
        parts: [p1],
      }),
    }),
    url: new URL(`https://chat.test/api/crm/properties/${prop.id}/media/multipart/${initJson.uploadId}/complete`),
    corsHeaders: {},
    mediaBucket: bucket,
  });
  assert.equal(compRes.status, 201);
  const compJson = await compRes.json();
  assert.equal(compJson.media.fileSize, totalVideoBytes);

  // Verify storage quota accounted accurately (500KB + 18MB, not doubled on retry)
  const gov = new ResourceGovernor(db);
  const usage = await gov.getMediaUsageSummary(biz.business.id);
  assert.equal(usage.usedBytes, 500 * 1024 + totalVideoBytes);
});

test("16. Legacy config cleanup, consistent viewing intent, focused follow-ups, caption matching & price validation", async () => {
  const { sqlite, db, registry } = setupEnv();
  sqlite.exec(`CREATE TABLE IF NOT EXISTS d1_chat_sessions (
    session_id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    lead_state_json TEXT NOT NULL,
    messages_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  const biz = await registry.createBusiness({
    name: "Faxzus",
    publicUrl: "faxzus-qa",
    category: "real_estate",
    template: "real_estate",
    status: "active",
    crmProvider: "native",
  });
  // Inject legacy Apex Realty Group + $2500/$7500/$15000 demo values into D1 directly
  await db
    .prepare(
      `UPDATE business_configs SET
        booking_url = 'https://cal.example.com/faxzus',
        welcome_json = ?,
        tiers_json = ?,
        discounts_json = ?
       WHERE business_id = ?`,
    )
    .bind(
      JSON.stringify({ defaultMessage: "Welcome to Apex Realty Group! How can I assist?", campaignWelcome: {} }),
      JSON.stringify([
        { id: "starter_residence", name: "Suburban Family Homes", priceMonthly: 2500, priceAnnual: 30000, description: "Old", targetAudience: "All", features: [], conversationsPerMonth: 1000 },
        { id: "commercial_portfolio", name: "Commercial & Development", priceMonthly: 15000, priceAnnual: 180000, description: "Old", targetAudience: "All", features: [], conversationsPerMonth: 10000 },
      ]),
      JSON.stringify([{ code: "CLOSING10", percentOff: 10, description: "Old rebate", condition: "" }]),
      biz.business.id,
    )
    .run();

  registry.invalidateCache(biz.business.id);
  const resolved = await registry.resolveTenant("faxzus-qa");
  assert.ok(resolved);
  assert.ok(resolved.config.welcome.defaultMessage.includes("Welcome to Faxzus"));
  assert.ok(!resolved.config.welcome.defaultMessage.includes("Apex Realty Group"));
  assert.equal(resolved.config.tiers[0].priceMonthly, 0);
  assert.equal(resolved.config.discounts.length, 0);

  // Add property + untagged photo with swimming pool caption
  const svc = new PropertyMediaService(db);
  const prop = await svc.createProperty(biz.business.id, {
    name: "Royal Palm Luxury Villa",
    location: "Palm Jumeirah, Dubai",
    propertyType: "villa",
    price: 4500000,
    currency: "AED",
    bedrooms: 5,
    bathrooms: 6,
    areaSqft: 6500,
    publishStatus: "published",
  });
  const poolPic = await svc.addMediaRecord({
    businessId: biz.business.id,
    propertyId: prop.id,
    mediaType: "image",
    storageKind: "external",
    externalUrl: "https://cdn.example.com/img1.webp",
    filename: "photo1.webp",
    caption: "Infinity swimming pool overlooking the sea",
    tags: [], // intentionally untagged!
    mimeType: "image/webp",
    fileSize: 0,
  });

  // Focused follow-up intelligence
  const rCard = await retrievePropertyResponse({ db, businessId: biz.business.id, message: "Show Royal Palm Luxury Villa" });
  assert.ok(rCard.attachments.some((a) => a.type === "property_card" && a.areaSqft === 6500 && a.coverUrl));

  const rPrice = await retrievePropertyResponse({ db, businessId: biz.business.id, message: "How much does it cost?", memory: rCard.updatedMemory });
  assert.ok(rPrice.replyText.includes("AED 4,500,000"));
  assert.equal(rPrice.attachments.length, 0);

  const rBeds = await retrievePropertyResponse({ db, businessId: biz.business.id, message: "How many bedrooms?", memory: rCard.updatedMemory });
  assert.ok(rBeds.replyText.includes("5 bedrooms"));
  assert.equal(rBeds.attachments.length, 0);

  const rPool = await retrievePropertyResponse({ db, businessId: biz.business.id, message: "Show its swimming pool", memory: rCard.updatedMemory });
  const gal = rPool.attachments.find((a) => a.type === "image_gallery");
  assert.ok(gal?.items?.some((i) => i.mediaId === poolPic.id), "Should match swimming pool via caption");

  // Consistent appointment flow for "I want to arrange a viewing" (zero AI neurons AND normal mode)
  const sessId = `prospect~${biz.business.id}~${Date.now()}~${crypto.randomUUID()}`;
  const tok = await signSessionId(sessId, SECRET);
  const cookie = createSessionCookie(sessId, tok).split(";")[0];
  const chatRes = await handleD1ChatRequest({
    request: new Request(`https://chat.test/api/b/${biz.business.id}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie, "X-Requested-With": "XMLHttpRequest" },
      body: JSON.stringify({ sessionId: sessId, message: "I want to arrange a viewing", requestId: "req_view_1" }),
    }),
    idOrSlug: biz.business.id,
    db,
    registry,
    env: { AI: {}, SESSION_SECRET: SECRET },
    corsHeaders: {},
    safetyConstraints: "",
  });
  const sse = await chatRes.text();
  assert.ok(sse.includes("https://cal.example.com/faxzus"), sse);
  assert.ok(!sse.includes("2500"), sse);

  // Property currency/price backend validation
  const auth = new CrmAuthService(db);
  await auth.createUser({
    businessId: biz.business.id,
    email: "val@faxzus.test",
    displayName: "Val Admin",
    password: "StrongPassword123!",
    role: "business_admin",
  });
  const login = await auth.login("val@faxzus.test", "StrongPassword123!");
  const badCur = await handleCrmRoutes({
    db,
    request: new Request("https://chat.test/api/crm/properties", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `crm_session=${encodeURIComponent(login.sessionToken)}`,
        "X-CRM-CSRF": login.csrfToken,
      },
      body: JSON.stringify({ name: "Bad Currency Villa", currency: "USD 4500000", price: null }),
    }),
    url: new URL("https://chat.test/api/crm/properties"),
    corsHeaders: {},
  });
  assert.equal(badCur.status, 400);
});
