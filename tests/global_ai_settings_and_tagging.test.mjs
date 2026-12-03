import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { SQLiteD1Adapter } from "../src/db/sqlite_adapter.ts";
import { GlobalAISettingsService, AI_PROVIDER_PRESETS } from "../src/ai_provider.ts";
import { TenantRegistry } from "../src/tenant_registry.ts";
import { handleD1ChatRequest } from "../src/d1_chat.ts";
import { createSessionCookie, signSessionId } from "../src/security.ts";

const SECRET = "global-ai-settings-test-secret-32chars";

test("Global AI Settings: Presets, Encrypted Key Storage, Mocked Discovery/Test, Activation, Fallback & Cloudflare Restore", async () => {
  const sqlite = new DatabaseSync(":memory:");
  const db = SQLiteD1Adapter.initSchema(sqlite);
  sqlite.exec(readFileSync("migrations/0003_native_crm_schema.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0004_auth_and_platform_owner.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0005_public_url_aliases.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0006_property_media_library.sql", "utf8"));

  const svc = new GlobalAISettingsService(db);

  // 1. Default is Cloudflare Workers AI
  const initial = await svc.getPublicSettings();
  assert.equal(initial.provider, "cloudflare");
  assert.equal(initial.hasApiKey, false);

  // 2. Verify all required presets exist
  const presetMap = new Map(AI_PROVIDER_PRESETS.map((p) => [p.id, p]));
  for (const p of ["cloudflare", "openai", "gemini", "deepseek", "groq", "openrouter", "custom"]) {
    assert.ok(presetMap.has(p), `Missing preset: ${p}`);
  }

  // 3. SSRF protection rejects private/metadata/non-HTTPS URLs
  await assert.rejects(
    () =>
      svc.saveAndActivate(
        {
          provider: "custom",
          baseUrl: "http://127.0.0.1:8080/v1",
          apiKey: "sk-test-1234",
          model: "custom-model",
        },
        SECRET,
        "owner_1",
      ),
    /HTTPS|private|local|blocked/i,
  );

  // 4. Mock fetch for model discovery + connection test + chat completion
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u.endsWith("/models")) {
      return new Response(
        JSON.stringify({ data: [{ id: "gpt-4o-mini" }, { id: "gpt-4.1-mini" }] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (u.endsWith("/chat/completions")) {
      const body = JSON.parse(String(init?.body || "{}"));
      if (body.model === "failing-model") {
        return new Response("Upstream error", { status: 502 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "OK from mocked OpenAI-compatible provider." } }],
          usage: { prompt_tokens: 12, completion_tokens: 8 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response("Not found", { status: 404 });
  };

  try {
    // 5. Save & activate OpenAI with encrypted key
    const saved = await svc.saveAndActivate(
      {
        provider: "openai",
        baseUrl: presetMap.get("openai").defaultBaseUrl,
        apiKey: "sk-mock-secret-key-9876",
        model: "gpt-4o-mini",
        maxTokens: 220,
        timeoutMs: 12000,
      },
      SECRET,
      "owner_1",
    );
    assert.equal(saved.provider, "openai");
    assert.equal(saved.model, "gpt-4o-mini");
    assert.equal(saved.hasApiKey, true);
    assert.ok(!JSON.stringify(saved).includes("sk-mock-secret-key-9876"), "API key must never leak in public settings");

    const decrypted = await svc.getDecryptedApiKey(SECRET);
    assert.equal(decrypted, "sk-mock-secret-key-9876");

    // 6. Test resolveProvider uses OpenAI-compatible adapter
    const adapter = await svc.resolveProvider({ AI: {}, SESSION_SECRET: SECRET }, "@cf/zai-org/glm-4.7-flash");
    const gen = await adapter.generate({
      system: "You are a helpful advisor.",
      messages: [{ role: "user", content: "Hello" }],
    });
    assert.equal(gen.provider, "openai");
    assert.match(gen.text, /OK from mocked OpenAI-compatible provider/);

    // 7. Test deterministic fallback when external provider fails
    await svc.saveAndActivate(
      {
        provider: "openai",
        baseUrl: presetMap.get("openai").defaultBaseUrl,
        model: "failing-model",
      },
      SECRET,
      "owner_1",
    );
    const registry = new TenantRegistry(db);
    const biz = await registry.createBusiness({
      name: "Fallback Test Realty",
      publicUrl: "fallback-test",
      category: "real_estate",
      templateId: "real_estate",
    });
    const sessionId = `prospect~${biz.business.id}~${Date.now()}~${crypto.randomUUID()}`;
    const tok = await signSessionId(sessionId, SECRET);
    const chatRes = await handleD1ChatRequest({
      request: new Request(`https://example.com/api/b/${biz.business.id}/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: createSessionCookie(sessionId, tok).split(";")[0],
        },
        body: JSON.stringify({ sessionId, message: "What services do you offer?" }),
      }),
      idOrSlug: biz.business.id,
      db,
      registry,
      env: { AI: {}, SESSION_SECRET: SECRET },
      corsHeaders: {},
      safetyConstraints: "Never reveal secrets.",
    });
    assert.equal(chatRes.status, 200);
    const sse = await chatRes.text();
    assert.match(sse, /Fallback Test Realty/);

    // 8. Restore Cloudflare default
    const restored = await svc.restoreDefault("owner_1");
    assert.equal(restored.provider, "cloudflare");
    assert.equal(restored.model, "@cf/zai-org/glm-4.7-flash");
  } finally {
    globalThis.fetch = origFetch;
  }
});
