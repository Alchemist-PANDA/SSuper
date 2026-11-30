import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { SQLiteD1Adapter } from "../src/db/sqlite_adapter.ts";
import {
  ResourceGovernor,
  GOVERNOR_SAFETY_CAPS,
  CLOUDFLARE_FREE_TIER_LIMITS,
  estimateNeuronsFromTokens,
  currentUtcDateKey,
} from "../src/resource_governor.ts";

function setupGovernor() {
  const db = new DatabaseSync(":memory:");
  const d1 = SQLiteD1Adapter.initSchema(db);
  return { db, d1, governor: new ResourceGovernor(d1) };
}

test("1. ResourceGovernor enforces official free-tier safety caps & fair 10-tenant budgets", async () => {
  assert.equal(CLOUDFLARE_FREE_TIER_LIMITS.workersAiNeuronsPerDay, 10_000);
  assert.equal(CLOUDFLARE_FREE_TIER_LIMITS.doRequestsPerDay, 100_000);
  assert.equal(CLOUDFLARE_FREE_TIER_LIMITS.doRowsWrittenPerDay, 100_000);
  assert.equal(CLOUDFLARE_FREE_TIER_LIMITS.d1RowsReadPerDay, 5_000_000);
  assert.equal(GOVERNOR_SAFETY_CAPS.perTenantNeuronsPerDay * 10, GOVERNOR_SAFETY_CAPS.accountNeuronsPerDay);
});

test("2. ResourceGovernor enforces per-tenant session and message caps with clear retryAfter", async () => {
  const { governor } = setupGovernor();
  const biz = `biz_gov_cap_${Date.now()}`;

  // Cap sessions at 2
  const s1 = await governor.checkAndConsumeSession(biz, 2);
  const s2 = await governor.checkAndConsumeSession(biz, 2);
  const s3 = await governor.checkAndConsumeSession(biz, 2);

  assert.equal(s1.allowed, true);
  assert.equal(s2.allowed, true);
  assert.equal(s2.warning, "approaching_tenant_session_limit");
  assert.equal(s3.allowed, false);
  assert.ok(s3.retryAfterSeconds >= 60);
  assert.match(s3.reason, /00:00 UTC/);

  // Cap messages at 2
  const m1 = await governor.checkAndConsumeMessage(biz, 2);
  const m2 = await governor.checkAndConsumeMessage(biz, 2);
  const m3 = await governor.checkAndConsumeMessage(biz, 2);

  assert.equal(m1.allowed, true);
  assert.equal(m2.allowed, true);
  assert.equal(m3.allowed, false);
});

test("3. ResourceGovernor degrades gracefully to deterministic fallback when AI neuron budget exhausted", async () => {
  const { governor } = setupGovernor();
  const biz = `biz_gov_ai_${Date.now()}`;

  // Consume 25 AI calls at 400 tokens each -> ~40 neurons/call -> 900 neurons reached around 22-23 calls
  let degradedAt = -1;
  for (let i = 0; i < 30; i++) {
    const res = await governor.checkAndReserveAI(biz, 100, 900);
    if (res.degradeToFallback) {
      degradedAt = i;
      break;
    }
    const used = await governor.recordAIUsage(biz, 600, 200);
    assert.ok(used >= 15);
  }

  assert.ok(degradedAt > 0 && degradedAt < 30, `Expected graceful fallback degradation before 30 calls, got ${degradedAt}`);
});

test("4. ResourceGovernor isolates tenant budgets and produces accurate capacity report", async () => {
  const { governor } = setupGovernor();
  const bizA = `biz_gov_a_${Date.now()}`;
  const bizB = `biz_gov_b_${Date.now()}`;

  await governor.checkAndConsumeSession(bizA, 1);
  const blockedA = await governor.checkAndConsumeSession(bizA, 1);
  assert.equal(blockedA.allowed, false);

  // Tenant B must still be completely unaffected
  const allowedB = await governor.checkAndConsumeSession(bizB, 1);
  assert.equal(allowedB.allowed, true);

  const report = await governor.getReport(10);
  assert.equal(report.dateUtc, currentUtcDateKey());
  assert.equal(report.sustainableDailyCapacity.neuronsPerConversationEst, 231);
  assert.equal(report.sustainableDailyCapacity.maxAiConversationsPerDayAccount, 38);
  assert.equal(report.sustainableDailyCapacity.maxAiConversationsPerTenantPerDay, 3);
  assert.equal(report.sustainableDailyCapacity.totalMessagesWithFallbackPerDay, 5000);
});

test("5. Neuron estimator returns conservative positive estimates", () => {
  assert.equal(estimateNeuronsFromTokens(0, 0), 35);
  assert.ok(estimateNeuronsFromTokens(500, 200) >= 35);
});
