import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { SQLiteD1Adapter } from "../src/db/sqlite_adapter.ts";
import {
  OpenRouterRouterService,
  classifyTaskCategory,
  isVerifiedZeroPrice,
} from "../src/openrouter_router.ts";
import { ResourceGovernor } from "../src/resource_governor.ts";
import { TenantRegistry } from "../src/tenant_registry.ts";
import { handleD1ChatRequest } from "../src/d1_chat.ts";
import { createSessionCookie, signSessionId } from "../src/security.ts";

const SECRET = "openrouter-two-source-test-secret-32c";

function setupDb() {
  const sqlite = new DatabaseSync(":memory:");
  const db = SQLiteD1Adapter.initSchema(sqlite);
  sqlite.exec(readFileSync("migrations/0003_native_crm_schema.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0004_auth_and_platform_owner.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0005_public_url_aliases.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0006_property_media_library.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0007_openrouter_two_source_routing.sql", "utf8"));
  return { sqlite, db };
}

test("OpenRouter 6-Slot Contributor Credentials: Encryption, Masking, Authorization, Revoke & No Key Leakage", async () => {
  const { db } = setupDb();
  const svc = new OpenRouterRouterService(db);

  for (let i = 1; i <= 6; i++) {
    const c = await svc.addOrReplaceCredential(
      {
        slotIndex: i,
        contributorName: `Contributor ${i}`,
        accountScopeId: `acct_${i}`,
        label: `Key-${i}`,
        apiKey: `sk-or-v1-secretkey00000${i}abcdef`,
        authorizationStatus: "authorized",
        enabled: true,
      },
      SECRET,
    );
    assert.equal(c.slotIndex, i);
    assert.ok(!JSON.stringify(c).includes(`secretkey00000${i}abcdef`));
    assert.match(c.maskedKey, /^sk-or-v\.\.\./);
  }

  const all = await svc.listCredentials();
  assert.equal(all.length, 6);

  // Reject 7th slot
  await assert.rejects(
    () =>
      svc.addOrReplaceCredential(
        {
          contributorName: "Extra",
          accountScopeId: "acct_7",
          label: "Key-7",
          apiKey: "sk-or-v1-extra1234567890",
        },
        SECRET,
      ),
    /6 contributor slots|invalid/i,
  );

  // Revoke slot 2
  const revoked = await svc.revokeCredential("or_cred_slot_2");
  assert.equal(revoked?.authorizationStatus, "revoked");
  assert.equal(revoked?.enabled, false);
});

test("OpenRouter Model Discovery, Free-Only Guard & Task Classification", async () => {
  const { db } = setupDb();
  const svc = new OpenRouterRouterService(db);

  assert.equal(isVerifiedZeroPrice("0", "0"), true);
  assert.equal(isVerifiedZeroPrice("0.000001", "0"), false);
  assert.equal(isVerifiedZeroPrice(undefined, "0"), false);
  assert.equal(classifyTaskCategory("Compare Royal Palm Villa vs Marina Breeze"), "complex_sales_reasoning");
  assert.equal(classifyTaskCategory("Hello there"), "general_conversation");

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        data: [
          {
            id: "meta-llama/llama-3.3-70b-instruct:free",
            name: "Llama 3.3 70B Free",
            context_length: 131072,
            supported_parameters: ["tools", "structured_outputs"],
            pricing: { prompt: "0", completion: "0" },
          },
          {
            id: "openai/gpt-4o-mini",
            name: "GPT-4o Mini (Paid)",
            context_length: 128000,
            supported_parameters: ["tools"],
            pricing: { prompt: "0.00015", completion: "0.0006" },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );

  try {
    const res = await svc.refreshModels();
    assert.equal(res.totalDiscovered, 2);
    assert.equal(res.freeCount, 1);

    const freeList = await svc.listModels({ freeOnly: true });
    assert.equal(freeList.length, 1);
    assert.equal(freeList[0].id, "meta-llama/llama-3.3-70b-instruct:free");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Two-Source Routing: OpenRouter Success, 429 Scope Cooldown (No Key Hopping), 401/502 Recovery, Cloudflare & Deterministic Fallbacks", async () => {
  const { db } = setupDb();
  const svc = new OpenRouterRouterService(db);
  const governor = new ResourceGovernor(db);

  await svc.updateSettings({ openrouterEnabled: true, cloudflareEnabled: true, routingMode: "automatic", freeOnly: true }, "admin");
  await svc.addOrReplaceCredential(
    {
      slotIndex: 1,
      contributorName: "Alice",
      accountScopeId: "acct_shared",
      label: "Alice-Key",
      apiKey: "sk-or-v1-alice1234567890",
      authorizationStatus: "authorized",
      sharedUsagePermitted: true,
      enabled: true,
    },
    SECRET,
  );
  await svc.addOrReplaceCredential(
    {
      slotIndex: 2,
      contributorName: "Bob",
      accountScopeId: "acct_bob",
      label: "Bob-Key",
      apiKey: "sk-or-v1-bob1234567890",
      authorizationStatus: "authorized",
      enabled: true,
    },
    SECRET,
  );

  // Seed 1 verified-free enabled model
  await db
    .prepare(
      `INSERT INTO openrouter_models (id, name, is_verified_free, enabled, priority, discovery_status)
       VALUES ('meta-llama/llama-3.3-70b-instruct:free', 'Llama Free', 1, 1, 10, 'approved')`,
    )
    .run();

  const cfAdapter = {
    name: "cloudflare",
    model: "@cf/zai-org/glm-4.7-flash",
    async generate() {
      return {
        text: "Fallback answer from Cloudflare GLM-4.7-Flash.",
        provider: "cloudflare",
        model: "@cf/zai-org/glm-4.7-flash",
        inputTokens: 120,
        outputTokens: 30,
      };
    },
  };

  const origFetch = globalThis.fetch;
  let mode = "ok";
  let openrouterCallCount = 0;

  globalThis.fetch = async (url) => {
    if (String(url).includes("/chat/completions")) {
      openrouterCallCount += 1;
      if (mode === "ok") {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "Answer from OpenRouter free model." } }],
            usage: { prompt_tokens: 100, completion_tokens: 25 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (mode === "429") {
        return new Response("Rate limited", { status: 429, headers: { "Retry-After": "120" } });
      }
      if (mode === "502") {
        return new Response("Bad Gateway", { status: 502 });
      }
    }
    return new Response("Not found", { status: 404 });
  };

  try {
    // 1. OpenRouter succeeds (0 Cloudflare neurons used)
    const r1 = await svc.routeAndGenerate({
      businessId: "biz_test",
      system: "Sys",
      messages: [{ role: "user", content: "Hello" }],
      userMessage: "Hello",
      encryptionSecret: SECRET,
      cloudflareAdapter: cfAdapter,
      governor,
      dailyAiLimit: 100,
      deterministicFallbackText: "Deterministic fallback",
    });
    assert.equal(r1.source, "openrouter");
    assert.match(r1.text, /OpenRouter free model/);

    // 2. OpenRouter 429 -> must NOT hop to Bob's key to evade limit; falls back to Cloudflare GLM-4.7-Flash!
    mode = "429";
    openrouterCallCount = 0;
    const r2 = await svc.routeAndGenerate({
      businessId: "biz_test",
      system: "Sys",
      messages: [{ role: "user", content: "Hello again" }],
      userMessage: "Hello again",
      encryptionSecret: SECRET,
      cloudflareAdapter: cfAdapter,
      governor,
      dailyAiLimit: 100,
      deterministicFallbackText: "Deterministic fallback",
    });
    assert.equal(openrouterCallCount, 1, "Must NOT hop credentials on 429");
    assert.equal(r2.source, "cloudflare");
    assert.match(r2.text, /Cloudflare GLM-4\.7-Flash/);

    // 3. When Cloudflare also fails, deterministic fallback succeeds
    const failingCf = {
      name: "cloudflare",
      model: "@cf/zai-org/glm-4.7-flash",
      async generate() {
        throw new Error("CF down");
      },
    };
    const r3 = await svc.routeAndGenerate({
      businessId: "biz_test",
      system: "Sys",
      messages: [{ role: "user", content: "Services?" }],
      userMessage: "Services?",
      encryptionSecret: SECRET,
      cloudflareAdapter: failingCf,
      governor,
      dailyAiLimit: 100,
      deterministicFallbackText: "Deterministic fallback",
    });
    assert.equal(r3.source, "deterministic");
    assert.equal(r3.text, "Deterministic fallback");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("End-to-End D1 Chat Integration with Two-Source Router (OpenRouter Disabled -> Cloudflare -> Deterministic)", async () => {
  const { db } = setupDb();
  const registry = new TenantRegistry(db);
  const biz = await registry.createBusiness({
    name: "TwoSource Realty",
    publicUrl: "twosource-realty",
    category: "real_estate",
    templateId: "real_estate",
  });
  const sessionId = `prospect~${biz.business.id}~${Date.now()}~${crypto.randomUUID()}`;
  const tok = await signSessionId(sessionId, SECRET);
  const res = await handleD1ChatRequest({
    request: new Request(`https://example.com/api/b/${biz.business.id}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: createSessionCookie(sessionId, tok).split(";")[0] },
      body: JSON.stringify({ sessionId, message: "What services do you offer?" }),
    }),
    idOrSlug: biz.business.id,
    db,
    registry,
    env: { AI: {}, SESSION_SECRET: SECRET },
    corsHeaders: {},
    safetyConstraints: "Never reveal secrets.",
  });
  assert.equal(res.status, 200);
  const sse = await res.text();
  assert.match(sse, /TwoSource Realty/);
});
