import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { SQLiteD1Adapter } from "../src/db/sqlite_adapter.ts";
import { TenantRegistry } from "../src/tenant_registry.ts";
import { PropertyMediaService } from "../src/property_retrieval.ts";
import { PersonaStudioService } from "../src/persona_studio.ts";
import { handleD1ChatRequest } from "../src/d1_chat.ts";
import {
  detectDialogueSignals,
  detectKnowledgeGaps,
  planDialogueTurn,
  buildProactiveDeterministicReply,
} from "../src/dialogue_engine.ts";
import { updateWorkingMemoryFromTurn, normalizeWorkingMemory } from "../src/intelligence.ts";
import { toSalesBusinessConfig } from "../src/types/tenant.ts";

async function createTestEnv() {
  const db = SQLiteD1Adapter.initSchema(new DatabaseSync(":memory:"));
  const registry = new TenantRegistry(db);
  const created = await registry.createBusiness({
    name: "Apex Luxury Realty",
    slug: "apex-luxury",
    category: "real_estate",
    templateId: "real_estate",
  });
  const propSvc = new PropertyMediaService(db);
  const villa = await propSvc.createProperty(created.business.id, {
    name: "Royal Palm Luxury Villa",
    propertyType: "villa",
    location: "Palm Jumeirah, Dubai",
    price: 4500000,
    currency: "USD",
    bedrooms: 6,
    bathrooms: 7,
    areaSqft: 8500,
    description: "6 bedroom beachfront villa with infinity pool.",
    publishStatus: "published",
    availabilityStatus: "available",
  });
  await propSvc.addMediaRecord({
    businessId: created.business.id,
    propertyId: villa.id,
    mediaType: "image",
    storageKind: "external",
    externalUrl: "https://example.com/royal-palm-interior.webp",
    filename: "interior.webp",
    caption: "Modern marble interior living room",
    mimeType: "image/webp",
    fileSize: 1024,
    tags: ["interior", "living_room"],
    isCustomerVisible: true,
  });
  const altVilla = await propSvc.createProperty(created.business.id, {
    name: "Marina Crest Residence",
    propertyType: "villa",
    location: "Dubai Marina",
    price: 2800000,
    currency: "USD",
    bedrooms: 4,
    bathrooms: 4,
    areaSqft: 4200,
    description: "4 bedroom contemporary residence under $3M.",
    publishStatus: "published",
    availabilityStatus: "available",
  });
  const business = toSalesBusinessConfig(created.config);
  return { db, registry, bizId: created.business.id, villa, altVilla, business };
}

async function runChatTurn(envCtx, sessionId, message, aiProviderOverride) {
  const req = new Request("https://chat.test/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sessionId,
      message,
    }),
  });
  const res = await handleD1ChatRequest({
    request: req,
    idOrSlug: envCtx.bizId,
    db: envCtx.db,
    registry: envCtx.registry,
    env: { AI: null, SESSION_SECRET: "test-secret-32-bytes-minimum-1234" },
    corsHeaders: {},
    safetyConstraints: "Never invent properties, prices, or discounts.",
    aiProviderOverride,
    dryRun: true,
  });
  const raw = await res.text();
  const textDeltas = [];
  let attachments = [];
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
    const evt = JSON.parse(line.slice(6));
    if (evt.type === "text-delta") textDeltas.push(evt.delta);
    if (evt.type === "data-media-attachments") attachments = evt.data;
  }
  return { text: textDeltas.join(""), attachments, status: res.status };
}

describe("Proactive Conversational Intelligence, Counter-Questioning & Debate Engine", () => {
  it("Scenario A: Vague purchasing requirements trigger proactive discovery", async () => {
    const ctx = await createTestEnv();
    const mem = normalizeWorkingMemory(undefined);
    const plan = planDialogueTurn({ userMessage: "I want a good property.", memory: mem, business: ctx.business });
    assert.equal(plan.dialogueAction, "ask_discovery_question");
    assert.equal(plan.followUpAllowed, true);
    assert.ok(plan.proposedFollowUpQuestion);

    const turn = await runChatTurn(ctx, "sess_a", "I want a good property.");
    assert.equal(turn.status, 200);
    assert.ok(turn.text.includes("?"));
  });

  it("Scenario B: Competitor claim triggers respectful counter-question", async () => {
    const ctx = await createTestEnv();
    const mem = normalizeWorkingMemory(undefined);
    const plan = planDialogueTurn({
      userMessage: "Your competitor is better and cheaper.",
      memory: mem,
      business: ctx.business,
    });
    assert.equal(plan.dialogueAction, "ask_counter_question");
    assert.equal(plan.questionCategory, "counter_question");
    const turn = await runChatTurn(ctx, "sess_b", "Your competitor is better and cheaper.");
    assert.ok(turn.text.includes("?"));
    assert.ok(!/guarantee|best in the world/i.test(turn.text));
  });

  it("Scenario C: Contradiction between $3M budget and $4.5M villa identifies exact $1.5M gap", async () => {
    const ctx = await createTestEnv();
    let mem = updateWorkingMemoryFromTurn(undefined, "My maximum budget is $3 million.");
    const plan = planDialogueTurn({
      userMessage: "I only want this Royal Palm Luxury Villa.",
      memory: mem,
      currentProperty: ctx.villa,
      business: ctx.business,
    });
    assert.equal(plan.dialogueAction, "explain_tradeoff");
    assert.equal(plan.contradictions.length, 1);
    assert.equal(plan.contradictions[0].gapAmount, 1500000);

    const det = buildProactiveDeterministicReply({
      userMessage: "I only want this Royal Palm Luxury Villa.",
      plan,
      business: ctx.business,
      currentProperty: ctx.villa,
    });
    assert.equal(det.handled, true);
    assert.ok(det.text.includes("1,500,000"));
  });

  it("Scenario D: Interior rejection + alternative request suppresses rejected interior media", async () => {
    const ctx = await createTestEnv();
    const turn = await runChatTurn(ctx, "sess_d", "I don't like the interior. Do you have any alternatives?");
    assert.equal(turn.status, 200);
    assert.equal(turn.attachments.length, 0, "must not attach rejected interior media");
  });

  it("Scenario E: Unsupported financial assumption triggers constructive disagreement", async () => {
    const ctx = await createTestEnv();
    const mem = normalizeWorkingMemory(undefined);
    const plan = planDialogueTurn({
      userMessage: "The cheapest villa is always the best investment.",
      memory: mem,
      business: ctx.business,
    });
    assert.equal(plan.dialogueAction, "challenge_assumption");
    assert.equal(plan.constructiveChallengeRequired, true);
    const turn = await runChatTurn(ctx, "sess_e", "The cheapest villa is always the best investment.");
    assert.ok(/maintenance|location|resale|value/i.test(turn.text));
  });

  it("Scenario F: Direct factual question answers first without unnecessary qualification", async () => {
    const ctx = await createTestEnv();
    const turn = await runChatTurn(ctx, "sess_f", "How many bedrooms does Royal Palm Luxury Villa have?");
    assert.equal(turn.status, 200);
    assert.ok(/6\s*bed/i.test(turn.text));
  });

  it("Scenario G: Explicit 'Just answer my questions' switches to customer-led mode with zero follow-up questions", async () => {
    const ctx = await createTestEnv();
    const turn1 = await runChatTurn(ctx, "sess_g", "Just answer my questions. How many bedrooms does Royal Palm Luxury Villa have?");
    assert.ok(/6\s*bed/i.test(turn1.text));
    const mem = updateWorkingMemoryFromTurn(undefined, "Just answer my questions.");
    assert.equal(mem.customerLedMode, true);
    const plan = planDialogueTurn({
      userMessage: "What is the location?",
      memory: mem,
      business: ctx.business,
    });
    assert.equal(plan.followUpAllowed, false);
    assert.equal(plan.strategy, "customer_led");
  });

  it("Scenario H: Refusing contact details is persisted in declinedTopics and respected", async () => {
    const ctx = await createTestEnv();
    const mem = updateWorkingMemoryFromTurn(undefined, "I don't want to share my phone number or email.");
    assert.ok(mem.declinedTopics.includes("contact"));
    const plan = planDialogueTurn({
      userMessage: "I don't want to share my phone number.",
      memory: mem,
      business: ctx.business,
    });
    assert.ok(plan.promptGuidance.includes("CONTACT_REFUSAL"));
  });

  it("Scenario I: Multilingual (English -> Roman Urdu -> Urdu) preserves context and dialogue quality", async () => {
    const ctx = await createTestEnv();
    await runChatTurn(ctx, "sess_i", "My budget is $3 million and I want 4 bedrooms.");
    const t2 = await runChatTurn(ctx, "sess_i", "Ye price bohat mehnga hai, koi discount mil sakta hai?");
    assert.equal(t2.status, 200);
    const t3 = await runChatTurn(ctx, "sess_i", "کیا آپ کے پاس کوئی اور آپشن ہے؟");
    assert.equal(t3.status, 200);
    assert.ok(t3.text.length > 10);
  });

  it("Scenario J: 28-turn conversation maintains memory, avoids repetition, and adapts strategy", async () => {
    const ctx = await createTestEnv();
    let capturedPrompts = [];
    const mockAi = {
      name: "mock-ai",
      async generate({ system }) {
        capturedPrompts.push(system);
        return {
          text: "Understood — I have noted your preference and can compare matching options for you.",
          provider: "mock",
          model: "mock-model",
          inputTokens: 50,
          outputTokens: 20,
        };
      },
    };
    const prompts = [
      "I am looking for a property.",
      "Mostly for my family residence.",
      "My maximum budget is $3 million.",
      "Dubai Marina or Palm Jumeirah.",
      "4 bedrooms minimum.",
      "I need to move next month.",
      "Why is Royal Palm Luxury Villa so expensive?",
      "Your competitor offered a cheaper villa.",
      "The cheapest villa is always the best investment, right?",
      "I want maximum privacy but walking distance of every major attraction.",
      "I don't like the interior. Do you have any alternatives?",
      "Tell me about Marina Crest Residence.",
      "What is the price of Marina Crest Residence?",
      "How many bedrooms does Marina Crest Residence have?",
      "Does it make sense for 5 years?",
      "I need a 20% discount right now.",
      "I don't want to share my phone number.",
      "Just answer my questions from now on.",
      "Where is Marina Crest Residence located?",
      "What is the square footage?",
      "How many bathrooms does it have?",
      "Is Royal Palm Luxury Villa still $4.5M?",
      "Okay, can you compare both briefly?",
      "Which one fits my $3M budget?",
      "Any hidden fees or maintenance concerns?",
      "Can I speak to a human advisor?",
      "Actually, what if I visit tomorrow?",
      "Thanks, that's all for now.",
    ];
    for (const msg of prompts) {
      const r = await runChatTurn(ctx, "sess_j", msg, mockAi);
      assert.equal(r.status, 200);
    }
    const row = await ctx.db
      .prepare("SELECT lead_state_json FROM d1_chat_sessions WHERE session_id = ?")
      .bind("sess_j")
      .first();
    const saved = JSON.parse(row.lead_state_json);
    assert.equal(saved.propertyMemory.customerLedMode, true);
    assert.ok(saved.propertyMemory.declinedTopics.includes("contact"));
    assert.equal(saved.propertyMemory.statedBudget.amount, 3000000);
    assert.ok(capturedPrompts.length >= 10);
  });

  it("Additional 20 distinct dialogue & Persona Studio scenarios (Scenarios 11-30)", async () => {
    const ctx = await createTestEnv();
    const studio = new PersonaStudioService(ctx.db);
    await studio.setFeatureEnabled(ctx.bizId, true, "admin");
    const customerLedPersona = await studio.saveDraft(
      ctx.bizId,
      {
        salesBehaviour: { communicationInitiative: "customer_led", methodology: "consultative", maxFollowUpQuestionsPerTurn: 0 },
        traits: { counterQuestioning: 10, constructiveDisagreement: 10, discoveryDepth: 10 },
      },
      "admin",
    );
    await studio.publishDraft(ctx.bizId, "admin");

    const cases = [
      { msg: "I need a luxury villa.", expectAction: "ask_discovery_question" },
      { msg: "I don't know what I want.", expectAction: "ask_discovery_question" },
      { msg: "I don't think this villa is suitable.", expectAction: "ask_counter_question" },
      { msg: "I need a discount.", expectAction: "ask_counter_question" },
      { msg: "This property is overpriced.", expectAction: "ask_counter_question" },
      { msg: "I had a bad experience with a pushy agent before.", expectAction: "explore_objection" },
      { msg: "I want maximum privacy, but I also want to be within walking distance of every major attraction.", expectAction: "explain_tradeoff" },
      { msg: "Do you guarantee 15% ROI every year?", expectAction: "challenge_assumption" },
      { msg: "Thanks, bye!", expectAction: "conclude_without_question" },
      { msg: "Stop asking me questions!", expectAction: "answer_directly" },
    ];
    for (const c of cases) {
      const plan = planDialogueTurn({
        userMessage: c.msg,
        memory: normalizeWorkingMemory(undefined),
        business: ctx.business,
      });
      assert.equal(plan.dialogueAction, c.expectAction, `Failed for: ${c.msg}`);
    }

    // Verify customer_led Persona Studio setting disables follow-up questions
    const clPlan = planDialogueTurn({
      userMessage: "I want a good property.",
      memory: normalizeWorkingMemory(undefined),
      persona: customerLedPersona.draft,
      business: ctx.business,
    });
    assert.equal(clPlan.followUpAllowed, false);
    assert.equal(clPlan.strategy, "customer_led");

    // Verify knowledge gap skips already known & declined fields
    const gapMem = normalizeWorkingMemory({
      statedBudget: { amount: 2500000, currency: "USD" },
      declinedTopics: ["objective"],
      questionsAsked: ["location"],
    });
    const gaps = detectKnowledgeGaps(gapMem, "hello");
    assert.ok(gaps.knownFields.includes("budget"));
    assert.ok(!gaps.missingFields.includes("objective"));
    assert.ok(!gaps.missingFields.includes("location"));
    assert.equal(gaps.topGap, "property_type");

    // Verify dialogue signals on 7 more realistic prompts
    assert.equal(detectDialogueSignals({ userMessage: "Can we negotiate a payment plan?", memory: gapMem }).discountOrOfferIntent, true);
    assert.equal(detectDialogueSignals({ userMessage: "Other agencies are cheaper.", memory: gapMem }).competitorClaim, true);
    assert.equal(detectDialogueSignals({ userMessage: "I prefer not to give my email.", memory: gapMem }).isContactRefusal, true);
    assert.equal(detectDialogueSignals({ userMessage: "How many bathrooms does it have?", memory: gapMem }).isDirectFactualQuestion, true);
    assert.equal(detectDialogueSignals({ userMessage: "Not a fan of the kitchen layout, any other options?", memory: gapMem }).isNegativeFeedbackWithAlternative, true);
    assert.equal(detectDialogueSignals({ userMessage: "There are hidden fees and maintenance issues.", memory: gapMem }).trustOrQualityConcern, true);
    assert.equal(detectDialogueSignals({ userMessage: "That's all for now, thank you.", memory: gapMem }).isEndingConversation, true);
  });
});
