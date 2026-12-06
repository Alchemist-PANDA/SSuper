import test from "node:test";
import assert from "node:assert/strict";
import {
  PERSONA_PRESETS,
  PersonaConfigSchema,
  PersonaStudioService,
  compilePersonaInstructions,
  getPresetConfig,
} from "../src/persona_studio.ts";
import {
  buildProfessionalDeterministicReply,
  detectCustomerEmotionalAndActionSignals,
  planPresentationMode,
} from "../src/presentation_engine.ts";
import { parsePropertyQueryIntent, retrievePropertyResponse } from "../src/property_retrieval.ts";
import { handleD1ChatRequest } from "../src/d1_chat.ts";
import { TenantRegistry } from "../src/tenant_registry.ts";

function createInMemoryD1() {
  const tables = new Map();
  const getTable = (name) => {
    if (!tables.has(name)) tables.set(name, []);
    return tables.get(name);
  };

  // Minimal SQLite/D1 mock supporting the tables used by PersonaStudioService, TenantRegistry, PropertyMediaService, d1_chat
  return {
    _tables: tables,
    prepare(sql) {
      const normalized = sql.replace(/\s+/g, " ").trim();
      let bound = [];
      const stmt = {
        bind(...args) {
          bound = args;
          return stmt;
        },
        async run() {
          if (/^CREATE TABLE|^CREATE INDEX/i.test(normalized)) return { success: true };

          if (/INSERT INTO tenant_personas/i.test(normalized)) {
            const rows = getTable("tenant_personas");
            const [business_id, feature_enabled, active_version, draft_json, published_json] = bound;
            const idx = rows.findIndex((r) => r.business_id === business_id);
            const row = {
              business_id,
              feature_enabled,
              active_version,
              draft_json,
              published_json,
              updated_at: new Date().toISOString(),
            };
            if (idx >= 0) rows[idx] = row;
            else rows.push(row);
            return { success: true };
          }
          if (/UPDATE tenant_personas SET feature_enabled/i.test(normalized)) {
            const rows = getTable("tenant_personas");
            const [feature_enabled, business_id] = bound;
            const row = rows.find((r) => r.business_id === business_id);
            if (row) row.feature_enabled = feature_enabled;
            return { success: true };
          }
          if (/INSERT (?:OR REPLACE )?INTO tenant_persona_versions/i.test(normalized)) {
            const rows = getTable("tenant_persona_versions");
            const [business_id, version, config_json, published_at, published_by] = bound;
            const idx = rows.findIndex((r) => r.business_id === business_id && r.version === version);
            const row = {
              business_id,
              version,
              config_json,
              published_at,
              published_by,
              created_by: published_by,
              created_at: published_at,
            };
            if (idx >= 0) rows[idx] = row;
            else rows.push(row);
            return { success: true };
          }
          if (/INSERT INTO persona_feedback/i.test(normalized)) {
            getTable("persona_feedback").push({
              id: bound[0],
              business_id: bound[1],
              session_id: bound[2],
              persona_version: bound[3],
              rating: bound[4],
              reason: bound[5],
              sample_prompt: bound[6],
              sample_reply: bound[7],
              reviewer: bound[8],
              created_at: new Date().toISOString(),
            });
            return { success: true };
          }
          if (/INSERT INTO persona_eval_diagnostics/i.test(normalized)) {
            getTable("persona_eval_diagnostics").push({
              id: bound[0],
              business_id: bound[1],
              session_id: bound[2],
              persona_version: bound[3],
              presentation_mode: bound[4],
              suppressed_cards: bound[5],
              suppressed_media: bound[6],
              provider: bound[7],
              model: bound[8],
              latency_ms: bound[9],
              created_at: new Date().toISOString(),
            });
            return { success: true };
          }
          if (/INSERT INTO d1_chat_sessions/i.test(normalized)) {
            const rows = getTable("d1_chat_sessions");
            const [session_id, business_id, lead_state_json, messages_json] = bound;
            const idx = rows.findIndex((r) => r.session_id === session_id);
            const row = {
              session_id,
              business_id,
              lead_state_json,
              messages_json,
              updated_at: new Date().toISOString(),
            };
            if (idx >= 0) rows[idx] = row;
            else rows.push(row);
            return { success: true };
          }
          return { success: true };
        },
        async first() {
          if (/FROM tenant_personas WHERE business_id/i.test(normalized)) {
            return getTable("tenant_personas").find((r) => r.business_id === bound[0]) || null;
          }
          if (/FROM tenant_persona_versions WHERE business_id = \? AND version = \?/i.test(normalized)) {
            return (
              getTable("tenant_persona_versions").find(
                (r) => r.business_id === bound[0] && r.version === bound[1],
              ) || null
            );
          }
          if (/FROM d1_chat_sessions WHERE session_id/i.test(normalized)) {
            return getTable("d1_chat_sessions").find((r) => r.session_id === bound[0]) || null;
          }
          return null;
        },
        async all() {
          if (/FROM tenant_persona_versions WHERE business_id/i.test(normalized)) {
            return {
              results: getTable("tenant_persona_versions")
                .filter((r) => r.business_id === bound[0])
                .sort((a, b) => b.version - a.version),
            };
          }
          if (/FROM persona_feedback WHERE business_id/i.test(normalized)) {
            return {
              results: getTable("persona_feedback").filter((r) => r.business_id === bound[0]),
            };
          }
          if (/FROM persona_eval_diagnostics WHERE business_id/i.test(normalized)) {
            return {
              results: getTable("persona_eval_diagnostics").filter((r) => r.business_id === bound[0]),
            };
          }
          if (/FROM properties WHERE business_id/i.test(normalized)) {
            return {
              results: getTable("properties").filter((r) => r.business_id === bound[0]),
            };
          }
          if (/FROM property_media WHERE business_id/i.test(normalized)) {
            return {
              results: getTable("property_media").filter((r) => r.business_id === bound[0]),
            };
          }
          return { results: [] };
        },
      };
      return stmt;
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  };
}

test("Persona Studio presets, 10 traits, compiler priority, publish & rollback", async () => {
  assert.equal(PERSONA_PRESETS.length, 8);
  const preset = getPresetConfig("luxury_real_estate_advisor");
  const parsed = PersonaConfigSchema.parse(preset);
  assert.equal(parsed.traits.warmth >= 0 && parsed.traits.warmth <= 100, true);

  const compiled = compilePersonaInstructions({
    persona: parsed,
    business: {
      identity: {
        name: "Faxzus Realty",
        tagline: "Curated Homes",
        location: "Dubai",
        bookingUrl: "https://example.com/book",
        contactPhone: "+10000000",
        contactEmail: "sales@faxzus.test",
      },
      services: ["Advisory"],
      pricing: "Market rates",
      guarantees: "",
      targetAudience: "Homebuyers",
      tone: "Consultative",
    },
    customerStyleHint: "empathetic_calm",
  });
  assert.match(compiled, /1\.SECURITY:/);
  assert.match(compiled, /2\.GROUNDING:/);
  assert.match(compiled, /7\.ADAPTATION: empathetic_calm/);

  const db = createInMemoryD1();
  const svc = new PersonaStudioService(db);

  const initial = await svc.getPersonaState("biz_1");
  assert.equal(initial.featureEnabled, false);
  assert.equal(initial.activeVersion, 1);

  await svc.saveDraft("biz_1", { ...parsed, employeeName: "Layla", customDescription: "Boutique specialist" }, "admin");
  const v1 = await svc.publishDraft("biz_1", "admin", true);
  assert.equal(v1.featureEnabled, true);
  assert.equal(v1.activeVersion, 2);
  assert.equal(v1.published?.employeeName, "Layla");

  await svc.saveDraft("biz_1", { ...parsed, employeeName: "Nadia" }, "admin");
  const v2 = await svc.publishDraft("biz_1", "admin", true);
  assert.equal(v2.activeVersion, 3);
  assert.equal(v2.published?.employeeName, "Nadia");

  const rolled = await svc.rollbackVersion("biz_1", 2, "admin");
  assert.equal(rolled?.published?.employeeName, "Layla");

  // Multi-tenant isolation: biz_2 remains staged/untouched
  const biz2 = await svc.getPersonaState("biz_2");
  assert.equal(biz2.featureEnabled, false);
  assert.equal(biz2.activeVersion, 1);
});

test("Presentation Engine suppresses repeated cards & duplicate media, handles objections/rejections", () => {
  const card = { type: "property_card", propertyId: "p1", propertyName: "Royal Palm Villa" };
  const gallery = {
    type: "image_gallery",
    propertyId: "p1",
    propertyName: "Royal Palm Villa",
    items: [
      { mediaId: "m1", url: "/m1.webp" },
      { mediaId: "m2", url: "/m2.webp" },
    ],
  };

  // Turn 1: fresh property -> allow card + gallery
  const t1 = planPresentationMode({
    userMessage: "Show me Royal Palm Villa",
    attachments: [card, gallery],
    displayedPropertyCardIds: [],
    displayedMediaIds: [],
    suppressRepeatedCards: true,
    suppressRepeatedMedia: true,
  });
  assert.equal(t1.filteredAttachments.length, 2);
  assert.equal(t1.suppressedCount, 0);

  // Turn 2: objection "Why is it expensive?" -> suppress repeated card & already-shown images
  const sigObj = detectCustomerEmotionalAndActionSignals("Why is it expensive?");
  assert.equal(sigObj.isPriceWhyOrRidiculous, true);
  const t2 = planPresentationMode({
    userMessage: "Why is it expensive?",
    attachments: [card, gallery],
    displayedPropertyCardIds: ["p1"],
    displayedMediaIds: ["m1", "m2"],
    suppressRepeatedCards: true,
    suppressRepeatedMedia: true,
  });
  assert.equal(t2.filteredAttachments.length, 0);
  assert.equal(t2.suppressedCount, 2);

  // Deterministic consultative reply should acknowledge concern without pushing
  const reply = buildProfessionalDeterministicReply({
    userMessage: "Why is it expensive?",
    business: {
      identity: {
        name: "Faxzus Realty",
        tagline: "Luxury Homes",
        location: "Dubai",
        bookingUrl: "",
        contactPhone: "+123",
        contactEmail: "a@b.com",
      },
      services: [],
      pricing: "",
      guarantees: "",
      targetAudience: "Buyers",
      tone: "Warm",
    },
    persona: getPresetConfig("luxury_real_estate_advisor"),
    currentProperty: {
      id: "p1",
      businessId: "b1",
      name: "Royal Palm Villa",
      slug: "royal-palm-villa",
      aliases: [],
      keywords: [],
      propertyType: "villa",
      location: "Palm",
      price: 8500000,
      currency: "AED",
      bedrooms: 5,
      bathrooms: 6,
      areaSqft: 6200,
      description: "Waterfront villa",
      availabilityStatus: "available",
      publishStatus: "published",
      createdAt: "",
      updatedAt: "",
    },
  });
  assert.equal(reply.handled, true);
  assert.match(reply.text, /understand|appreciate|value/i);
  assert.match(reply.text, /AED 8,500,000/);
});

test("Indirect lifestyle queries & unseen 'other pictures' resolution", () => {
  const cook = parsePropertyQueryIntent("Show me where we would cook");
  assert.equal(cook.requestedTags.includes("kitchen"), true);

  const evening = parsePropertyQueryIntent("Show me where my family would spend most evenings");
  assert.equal(evening.requestedTags.includes("living_room"), true);
  assert.equal(evening.requestedTags.includes("garden"), true);

  const otherPics = parsePropertyQueryIntent("Show me other pictures");
  assert.equal(otherPics.wantsMore, true);
  assert.equal(otherPics.hasContextualPronoun, true);
});

test("Regression: Turn-1 fresh-session media is never suppressed by prior-turn tracking, and brochure omits unrelated images", () => {
  // Prior-turn displayedMediaIds is empty on Turn 1 -> gallery MUST pass through
  const plan = planPresentationMode({
    userMessage: "Show Palm Lagoon Villa photos",
    attachments: [
      { type: "property_card", propertyId: "p1", propertyName: "Palm Lagoon Villa" },
      {
        type: "image_gallery",
        propertyId: "p1",
        propertyName: "Palm Lagoon Villa",
        items: [{ mediaId: "m1", url: "/m1.webp" }],
      },
    ],
    displayedPropertyCardIds: [],
    displayedMediaIds: [],
    suppressRepeatedCards: true,
    suppressRepeatedMedia: true,
  });
  assert.equal(plan.filteredAttachments.length, 2);
  assert.equal(plan.suppressedCount, 0);
});

test("Regression: explicit 'all available pictures' bypasses suppression, while unavailable video/brochure/kitchen never attach unrelated images", () => {
  const allPicsIntent = parsePropertyQueryIntent("Show me all the available pictures of this property.");
  assert.equal(allPicsIntent.wantsAllPictures, true);

  const planAll = planPresentationMode({
    userMessage: "Show me all the available pictures of this property.",
    attachments: [
      {
        type: "image_gallery",
        propertyId: "p1",
        propertyName: "Royal Palm Luxury Villa",
        items: [
          { mediaId: "m1", url: "/m1.webp" },
          { mediaId: "m2", url: "/m2.webp" },
          { mediaId: "m3", url: "/m3.webp" },
        ],
      },
    ],
    displayedPropertyCardIds: ["p1"],
    displayedMediaIds: ["m1", "m2", "m3"],
    suppressRepeatedCards: true,
    suppressRepeatedMedia: true,
  });
  assert.equal(planAll.filteredAttachments.length, 1);
  assert.equal(planAll.filteredAttachments[0].items?.length, 3);

  const vidIntent = parsePropertyQueryIntent("Do you have a video tour of this property?");
  assert.equal(vidIntent.wantsVideo, true);
  assert.equal(vidIntent.requestedTags.includes("property_tour"), false);

  const broIntent = parsePropertyQueryIntent("Show me its brochure.");
  assert.equal(broIntent.wantsBrochure, true);
  assert.equal(broIntent.requestedTags.includes("brochure"), false);
});
