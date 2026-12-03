import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { SQLiteD1Adapter } from "../src/db/sqlite_adapter.ts";
import { TenantRegistry } from "../src/tenant_registry.ts";
import { ResourceGovernor } from "../src/resource_governor.ts";
import { handleD1ChatRequest } from "../src/d1_chat.ts";
import { createSessionCookie, signSessionId } from "../src/security.ts";
import {
  AI_PROVIDER_PRESETS,
  CloudflareAIAdapter,
  GlobalAISettingsService,
  OpenAICompatibleAdapter,
  discoverModelsFromEndpoint,
  encryptApiKey,
  decryptApiKey,
  suggestProviderFromKeyPrefix,
  testOpenAICompatibleConnection,
  validateProviderBaseUrl,
} from "../src/ai_provider.ts";

const SECRET = "test-global-ai-connector-secret-32chars";

function setupDb() {
  const sqlite = new DatabaseSync(":memory:");
  const db = SQLiteD1Adapter.initSchema(sqlite);
  sqlite.exec(readFileSync("migrations/0003_native_crm_schema.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0004_auth_and_platform_owner.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0005_public_url_aliases.sql", "utf8"));
  sqlite.exec(`CREATE TABLE IF NOT EXISTS d1_chat_sessions (
    session_id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    lead_state_json TEXT NOT NULL,
    messages_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  return { sqlite, db, registry: new TenantRegistry(db) };
}

test("1. Presets include Cloudflare default and verified OpenAI-compatible providers", () => {
  const ids = AI_PROVIDER_PRESETS.map((p) => p.id);
  assert.deepEqual(ids, ["cloudflare", "openai", "gemini", "deepseek", "groq", "openrouter", "custom"]);
  const cf = AI_PROVIDER_PRESETS.find((p) => p.id === "cloudflare");
  assert.equal(cf?.defaultModel, "@cf/zai-org/glm-4.7-flash");
  assert.equal(cf?.requiresApiKey, false);
});

test("2. Local key format suggestion detects prefixes and flags unsupported Anthropic keys", () => {
  assert.equal(suggestProviderFromKeyPrefix("gsk_abc123").suggestedProvider, "groq");
  assert.equal(suggestProviderFromKeyPrefix("AIzaSyTest123").suggestedProvider, "gemini");
  assert.equal(suggestProviderFromKeyPrefix("sk-or-v1-123").suggestedProvider, "openrouter");
  assert.equal(suggestProviderFromKeyPrefix("sk-proj-123").suggestedProvider, "openai");
  const ant = suggestProviderFromKeyPrefix("sk-ant-api03-xyz");
  assert.equal(ant.suggestedProvider, undefined);
  assert.ok(ant.unsupportedMessage?.includes("Anthropic"));
});

test("3. SSRF & URL validation blocks non-HTTPS, loopback, private IPs, metadata, and embedded creds", () => {
  assert.equal(validateProviderBaseUrl("https://api.openai.com/v1/"), "https://api.openai.com/v1");
  const badUrls = [
    "http://api.openai.com/v1",
    "https://localhost/v1",
    "https://127.0.0.1/v1",
    "https://169.254.169.254/latest/meta-data",
    "https://10.0.0.5/v1",
    "https://172.16.0.1/v1",
    "https://192.168.1.10/v1",
    "https://[::1]/v1",
    "https://user:pass@api.openai.com/v1",
    "https://internal-service.local/v1",
  ];
  for (const u of badUrls) {
    assert.throws(() => validateProviderBaseUrl(u), /HTTPS|Private|Embedded|Invalid/i, `Should reject ${u}`);
  }
});

test("4. AES-256-GCM encryption hides API key in D1 and never exposes it in public settings", async () => {
  const { db } = setupDb();
  const svc = new GlobalAISettingsService(db);

  const rawKey = "sk-test-secret-key-9876";
  const cipher = await encryptApiKey(rawKey, SECRET);
  assert.ok(cipher.startsWith("v1:"));
  assert.ok(!cipher.includes(rawKey));
  assert.equal(await decryptApiKey(cipher, SECRET), rawKey);

  const initial = await svc.getPublicSettings();
  assert.equal(initial.provider, "cloudflare");
  assert.equal(initial.hasApiKey, false);

  const saved = await svc.saveAndActivate(
    {
      provider: "openai",
      apiKey: rawKey,
      model: "gpt-4o-mini",
      maxOutputTokens: 250,
      timeoutMs: 10000,
    },
    SECRET,
    "admin@test",
  );

  assert.equal(saved.provider, "openai");
  assert.equal(saved.baseUrl, "https://api.openai.com/v1");
  assert.equal(saved.model, "gpt-4o-mini");
  assert.equal(saved.hasApiKey, true);
  assert.equal(saved.keyLast4, "9876");
  assert.ok(!JSON.stringify(saved).includes(rawKey));

  const row = await db.prepare("SELECT encrypted_api_key FROM global_ai_settings WHERE id = 'default'").first();
  assert.ok(String(row.encrypted_api_key).startsWith("v1:"));
  assert.ok(!String(row.encrypted_api_key).includes(rawKey));
});

test("5. Model discovery, connection testing, redirect:error, and manual fallback on 404", async () => {
  let seenRedirect = "";
  const mockOkFetch = async (input, init) => {
    seenRedirect = init?.redirect || "";
    const url = String(input);
    if (url.endsWith("/models")) {
      return new Response(JSON.stringify({ data: [{ id: "model-b" }, { id: "model-a" }] }), { status: 200 });
    }
    return new Response(
      JSON.stringify({
        model: "model-a",
        choices: [{ message: { content: "OK" } }],
        usage: { prompt_tokens: 10, completion_tokens: 2 },
      }),
      { status: 200 },
    );
  };

  const disc = await discoverModelsFromEndpoint({
    baseUrl: "https://api.example.com/v1",
    apiKey: "k1",
    transport: mockOkFetch,
  });
  assert.equal(disc.supported, true);
  assert.deepEqual(disc.models, ["model-a", "model-b"]);
  assert.equal(seenRedirect, "error");

  const testRes = await testOpenAICompatibleConnection({
    baseUrl: "https://api.example.com/v1",
    apiKey: "k1",
    model: "model-a",
    transport: mockOkFetch,
  });
  assert.equal(testRes.ok, true);

  const mock404Fetch = async () => new Response("Not Found", { status: 404 });
  const unsupported = await discoverModelsFromEndpoint({
    baseUrl: "https://api.example.com/v1",
    apiKey: "k1",
    transport: mock404Fetch,
  });
  assert.equal(unsupported.supported, false);
  assert.deepEqual(unsupported.models, []);
});

test("6. Dynamic global switching updates adapter across businesses and restores Cloudflare default", async () => {
  const { db, registry } = setupDb();
  const svc = new GlobalAISettingsService(db);
  const fakeAi = {};

  // Default resolves to CloudflareAIAdapter
  const defaultAdapter = await svc.resolveProvider({ AI: fakeAi, SESSION_SECRET: SECRET }, "@cf/zai-org/glm-4.7-flash");
  assert.ok(defaultAdapter instanceof CloudflareAIAdapter);

  // Switch globally to Groq
  await svc.saveAndActivate(
    {
      provider: "groq",
      apiKey: "gsk_live_test_1234",
      model: "llama-3.3-70b-versatile",
      maxOutputTokens: 200,
      timeoutMs: 9000,
    },
    SECRET,
    "owner@test",
  );

  let capturedBody = null;
  const mockGroq = async (_input, init) => {
    capturedBody = JSON.parse(init.body);
    return new Response(
      JSON.stringify({
        model: "llama-3.3-70b-versatile",
        choices: [{ message: { content: "Groq advisory reply." } }],
        usage: { prompt_tokens: 40, completion_tokens: 12 },
      }),
      { status: 200 },
    );
  };

  const groqAdapter = await svc.resolveProvider({ AI: fakeAi, SESSION_SECRET: SECRET }, "@cf/zai-org/glm-4.7-flash", mockGroq);
  assert.ok(groqAdapter instanceof OpenAICompatibleAdapter);
  const res = await groqAdapter.generate({
    system: "Test system",
    messages: [{ role: "user", content: "Hello" }],
  });
  assert.equal(res.provider, "groq");
  assert.equal(res.text, "Groq advisory reply.");
  assert.equal(capturedBody.max_tokens, 200);

  // Also verify handleD1ChatRequest uses deterministic fallback cleanly if ResourceGovernor AI budget is exhausted
  const biz = await registry.createBusiness({
    name: "Global Connector Realty",
    slug: "global-conn-realty",
    category: "real_estate",
    template: "real_estate",
    status: "active",
    crmProvider: "native",
  });
  const gov = new ResourceGovernor(db);
  await gov.checkAndReserveAI(biz.business.id, 100);
  await gov.recordAIUsage(biz.business.id, 100000, 100000);

  const sessId = `prospect~${biz.business.id}~${Date.now()}~${crypto.randomUUID()}`;
  const tok = await signSessionId(sessId, SECRET);
  const cookie = createSessionCookie(sessId, tok).split(";")[0];
  const chatRes = await handleD1ChatRequest({
    request: new Request(`https://chat.test/api/b/${biz.business.id}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie, "X-Requested-With": "XMLHttpRequest" },
      body: JSON.stringify({ sessionId: sessId, message: "What services do you offer?", requestId: "r_1" }),
    }),
    idOrSlug: biz.business.id,
    db,
    registry,
    env: { AI: fakeAi, SESSION_SECRET: SECRET },
    corsHeaders: {},
    safetyConstraints: "",
  });
  assert.equal(chatRes.status, 200);
  const sseText = await chatRes.text();
  assert.ok(sseText.includes("Global Connector Realty"));

  // Restore Cloudflare Default clears encrypted key & switches back
  const restored = await svc.restoreDefault("owner@test");
  assert.equal(restored.provider, "cloudflare");
  assert.equal(restored.hasApiKey, false);
  const backToCf = await svc.resolveProvider({ AI: fakeAi, SESSION_SECRET: SECRET }, "@cf/zai-org/glm-4.7-flash");
  assert.ok(backToCf instanceof CloudflareAIAdapter);
});
