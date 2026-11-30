import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { SQLiteD1Adapter } from "../src/db/sqlite_adapter.ts";
import { TenantRegistry } from "../src/tenant_registry.ts";
import { CRM_MIGRATION_SQL, parseMigrationStatements } from "../src/crm/schema.ts";
import { CrmDataService } from "../src/crm/data.ts";
import { handleD1ChatRequest, handleD1ChatHistory } from "../src/d1_chat.ts";
import { signSessionId } from "../src/security.ts";

const SECRET = "test-session-secret-key-at-least-32-chars";

function setupEnv() {
  const db = new DatabaseSync(":memory:");
  const d1 = SQLiteD1Adapter.initSchema(db);
  for (const stmt of parseMigrationStatements(CRM_MIGRATION_SQL)) {
    d1.prepare(stmt).run();
  }
  const registry = new TenantRegistry(d1);
  return { db, d1, registry };
}

test("1. D1 Chat: Persistence, Reload History, Simultaneous Messages, Duplicate requestId & Fallback Recovery", async () => {
  const { d1, registry } = setupEnv();
  const { business } = await registry.createBusiness(
    { name: "D1 Chat SaaS", slug: "d1-chat-saas", category: "saas", templateId: "saas" },
    "owner:test",
  );

  const sessionId = `prospect~${business.id}~${Date.now()}~${crypto.randomUUID()}`;
  const sig = await signSessionId(sessionId, SECRET);
  const cookie = `apex_sales_session=${sessionId}:${sig}`;

  let aiCallCount = 0;
  const mockAi = {
    id: "mock-ai",
    capabilities: { streaming: false, toolCalls: false, structuredOutputs: false, cancellation: true },
    async generate(req) {
      aiCallCount += 1;
      const last = req.messages[req.messages.length - 1];
      return {
        text: `AI reply #${aiCallCount} to: ${String(last.content)}`,
        provider: "cloudflare",
        model: "@cf/zai-org/glm-4.7-flash",
        inputTokens: 200,
        outputTokens: 60,
      };
    },
  };

  // Duplicate requestId must invoke AI only once
  const makeChatReq = (message, requestId) =>
    new Request("http://localhost/api/b/d1-chat-saas/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ sessionId, message, requestId }),
    });

  const res1 = await handleD1ChatRequest({
    request: makeChatReq("Hello, what plans do you offer?", "req-dup-1"),
    idOrSlug: "d1-chat-saas",
    db: d1,
    registry,
    env: { AI: null, SESSION_SECRET: SECRET },
    corsHeaders: {},
    safetyConstraints: "BE SAFE",
    aiProviderOverride: mockAi,
  });
  assert.equal(res1.status, 200);
  const body1 = await res1.text();
  assert.match(body1, /AI reply #1/);

  // Exact duplicate requestId -> cached response, aiCallCount stays 1
  const resDup = await handleD1ChatRequest({
    request: makeChatReq("Hello, what plans do you offer?", "req-dup-1"),
    idOrSlug: "d1-chat-saas",
    db: d1,
    registry,
    env: { AI: null, SESSION_SECRET: SECRET },
    corsHeaders: {},
    safetyConstraints: "BE SAFE",
    aiProviderOverride: mockAi,
  });
  assert.equal(resDup.status, 200);
  const bodyDup = await resDup.text();
  assert.match(bodyDup, /AI reply #1/);
  assert.equal(aiCallCount, 1, "Duplicate requestId must NOT re-invoke AI");

  // Simultaneous messages on same session -> serialized without losing either turn
  await Promise.all([
    handleD1ChatRequest({
      request: makeChatReq("Concurrent message A", "req-sim-a"),
      idOrSlug: "d1-chat-saas",
      db: d1,
      registry,
      env: { AI: null, SESSION_SECRET: SECRET },
      corsHeaders: {},
      safetyConstraints: "BE SAFE",
      aiProviderOverride: mockAi,
    }),
    handleD1ChatRequest({
      request: makeChatReq("Concurrent message B", "req-sim-b"),
      idOrSlug: "d1-chat-saas",
      db: d1,
      registry,
      env: { AI: null, SESSION_SECRET: SECRET },
      corsHeaders: {},
      safetyConstraints: "BE SAFE",
      aiProviderOverride: mockAi,
    }),
  ]);
  assert.equal(aiCallCount, 3);

  // Browser reload history restoration via GET /api/b/:slug/chat?sessionId=...
  const histReq = new Request(`http://localhost/api/b/d1-chat-saas/chat?sessionId=${encodeURIComponent(sessionId)}`, {
    method: "GET",
    headers: { Cookie: cookie },
  });
  const histRes = await handleD1ChatHistory({
    request: histReq,
    idOrSlug: "d1-chat-saas",
    db: d1,
    registry,
    sessionSecret: SECRET,
    corsHeaders: {},
  });
  assert.equal(histRes.status, 200);
  const histJson = await histRes.json();
  assert.equal(histJson.messages.length, 6, "All 3 user + 3 assistant turns must persist across reload");

  // Error recovery: failing AI provider falls back gracefully to deterministic engine
  const failingAi = {
    id: "failing-ai",
    capabilities: { streaming: false, toolCalls: false, structuredOutputs: false, cancellation: true },
    async generate() {
      throw new Error("simulated_ai_outage");
    },
  };
  const fallbackRes = await handleD1ChatRequest({
    request: makeChatReq("What pricing tiers do you have?", "req-fallback-1"),
    idOrSlug: "d1-chat-saas",
    db: d1,
    registry,
    env: { AI: null, SESSION_SECRET: SECRET },
    corsHeaders: {},
    safetyConstraints: "BE SAFE",
    aiProviderOverride: failingAi,
  });
  assert.equal(fallbackRes.status, 200);
  assert.equal(fallbackRes.headers.get("X-AI-Provider"), "deterministic");
});

test("2. Dead-Letter Event Visibility, Safe Replay & Duplicate Prevention", async () => {
  const { d1 } = setupEnv();
  const data = new CrmDataService(d1);
  const bizId = "biz_dlq_test";

  // Simulate a failed/dead-lettered delivery record in crm_event_delivery
  const payload = {
    sourceEventId: "evt_dlq_001",
    sourceLeadId: "lead_dlq_001",
    eventType: "lead_qualified",
    contactName: "Dana Deadletter",
    contactEmail: "dana@dlq.example",
    consentGiven: true,
    qualificationScore: 80,
    qualificationStatus: "hot_lead",
    pipelineStage: "Qualified",
  };
  await d1
    .prepare(
      "INSERT INTO crm_event_delivery (id, business_id, event_type, source_event_id, source_lead_id, processing_status, attempt_count, last_error, payload_json) VALUES (?, ?, ?, ?, ?, 'dead_letter', 5, 'transient_timeout', ?)",
    )
    .bind("dlq_1", bizId, "lead_qualified", "evt_dlq_001", "lead_dlq_001", JSON.stringify(payload))
    .run();

  // Replay once -> succeeds and delivers lead
  const replay1 = await data.processLeadEvent(bizId, payload);
  assert.ok(replay1.leadId);
  assert.equal(replay1.created, true);

  // Replay second time -> idempotent no-op, zero duplicate leads
  const replay2 = await data.processLeadEvent(bizId, payload);
  assert.equal(replay2.created, false);
  const leadsList = await data.listLeads({ businessId: bizId });
  assert.equal(leadsList.total, 1);
});
