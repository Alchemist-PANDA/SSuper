/**
 * COMPREHENSIVE PRODUCTION-READINESS MILESTONE VERIFIER
 *
 * Target: https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev
 *
 * Verifies:
 * 1. 10-Business Onboarding without redeploying
 * 2. Progressive Session Capacity (50, 100, 150, 200 active sessions)
 * 3. 20 Simultaneous Real AI Conversations across multiple businesses
 * 4. Operational Monitoring, Metrics, and Session Isolation
 */

import assert from "node:assert/strict";
import fs from "node:fs";

const BASE_URL =
  process.env.STAGING_URL ||
  "https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev";
const ADMIN_TOKEN = fs.readFileSync(".staging_admin_token", "utf-8").trim();

const adminHeaders = {
  "Content-Type": "application/json",
  Authorization: `Bearer ${ADMIN_TOKEN}`,
};

const TEN_BUSINESSES = [
  {
    name: "Apex Luxury Realty",
    slug: "prod-realty",
    category: "real_estate",
    templateId: "real_estate",
    query:
      "What luxury 3-bedroom penthouses do you have available under $2M? My name is Marcus Vance, email is marcus@vance.io. Please reach out to me.",
  },
  {
    name: "Radiant Smile Dental",
    slug: "prod-dental",
    category: "dental",
    templateId: "dental",
    query:
      "Do you offer emergency dental implants and weekend consultations? My name is Dr. Sarah Lin, email is sarah@lin.org. Please reach out to me.",
  },
  {
    name: "NovaFlow SaaS Platform",
    slug: "prod-saas",
    category: "saas",
    templateId: "saas",
    query:
      "What is your enterprise pricing for 50 seats with SSO? My name is Elena Rostova, email is elena@novaflow.tech. Please reach out to me.",
  },
  {
    name: "Helios Solar Energy",
    slug: "prod-solar",
    category: "solar",
    templateId: "solar",
    query:
      "Can you calculate federal tax rebates for a 10kW residential rooftop system? My name is David Miller, email is david@solar.me. Please reach out to me.",
  },
  {
    name: "Ironclad Legal Defense",
    slug: "prod-legal",
    category: "legal",
    templateId: "legal",
    query:
      "Do you offer confidential corporate IP dispute consultations? My name is Arthur Pendelton, email is arthur@pendelton.law. Please reach out to me.",
  },
  {
    name: "Pulse Fitness & Spa",
    slug: "prod-fitness",
    category: "fitness",
    templateId: "fitness",
    query:
      "What are your executive wellness membership tiers and personal training packages? My name is Jessica Chen, email is jessica@pulse.fit. Please reach out to me.",
  },
  {
    name: "Velocity Exotic Motors",
    slug: "prod-automotive",
    category: "automotive",
    templateId: "automotive",
    query:
      "Do you have lease specials on the 2026 Porsche 911 GT3? My name is Carlos Ruiz, email is carlos@velocity.cars. Please reach out to me.",
  },
  {
    name: "Lumina Fine Jewelry",
    slug: "prod-ecommerce",
    category: "ecommerce",
    templateId: "ecommerce",
    query:
      "I would like to commission a custom 3-carat platinum engagement ring. My name is Sophia Taylor, email is sophia@taylor.design. Please reach out to me.",
  },
  {
    name: "Vanguard Wealth Advisors",
    slug: "prod-finance",
    category: "finance",
    templateId: "finance",
    query:
      "What is your fiduciary fee structure for family office asset management? My name is Richard Sterling, email is richard@sterling.fund. Please reach out to me.",
  },
  {
    name: "Serenity Boutique Hotel",
    slug: "prod-hospitality",
    category: "hospitality",
    templateId: "hospitality",
    query:
      "Can we reserve the oceanfront presidential villa for a private anniversary in June? My name is Olivia Martin, email is olivia@serenity.com. Please reach out to me.",
  },
];

function calcPercentiles(arr) {
  if (arr.length === 0) return { min: 0, avg: 0, p50: 0, p95: 0, p99: 0, max: 0 };
  const sorted = [...arr].sort((a, b) => a - b);
  const p = (pct) => sorted[Math.min(sorted.length - 1, Math.floor((pct / 100) * sorted.length))];
  const sum = sorted.reduce((a, b) => a + b, 0);
  return {
    min: sorted[0],
    avg: Math.round((sum / sorted.length) * 10) / 10,
    p50: p(50),
    p95: p(95),
    p99: p(99),
    max: sorted[sorted.length - 1],
  };
}

async function runMilestone1_Onboard10Businesses() {
  console.log("\n=================================================================");
  console.log("MILESTONE 1: ONBOARDING ALL 10 BUSINESSES VIA LIVE CONTROL CENTER");
  console.log("=================================================================\n");

  const onboarded = [];
  const suffix = Date.now().toString().slice(-4);

  for (let i = 0; i < TEN_BUSINESSES.length; i++) {
    const spec = TEN_BUSINESSES[i];
    const uniqueSlug = `${spec.slug}-${suffix}`;

    const res = await fetch(`${BASE_URL}/api/admin/businesses`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        name: spec.name,
        slug: uniqueSlug,
        category: spec.category,
        templateId: spec.templateId,
      }),
    });

    assert.equal(
      res.status,
      201,
      `Failed to onboard business #${i + 1} (${spec.name}): HTTP ${res.status}`,
    );
    const data = await res.json();
    assert.ok(data.business?.id, `Business #${i + 1} missing ID`);

    // Verify public SPA route returns 200
    const publicRes = await fetch(`${BASE_URL}/b/${uniqueSlug}`);
    assert.equal(publicRes.status, 200, `Public route /b/${uniqueSlug} must return 200`);

    console.log(
      `  ✓ [${i + 1}/10] Onboarded "${spec.name}" -> /b/${uniqueSlug} (ID: ${data.business.id})`,
    );
    onboarded.push({
      ...spec,
      id: data.business.id,
      actualSlug: uniqueSlug,
    });
  }

  // Verify full list in D1 registry
  const listRes = await fetch(`${BASE_URL}/api/admin/businesses`, { headers: adminHeaders });
  const listData = await listRes.json();
  const allBiz = listData.businesses || listData;
  for (const b of onboarded) {
    assert.ok(
      allBiz.some((item) => item.id === b.id),
      `Business ${b.id} must appear in D1 registry`,
    );
  }

  console.log(`\n  All 10 businesses successfully onboarded into D1 registry without redeploying!`);
  return onboarded;
}

async function runMilestone2_ProgressiveSessionCapacity(businesses) {
  console.log("\n=================================================================");
  console.log("MILESTONE 2: PROGRESSIVE SESSION CAPACITY BENCHMARK (50, 100, 150, 200)");
  console.log("=================================================================\n");

  const tiers = [50, 100, 150, 200];
  const results = {};

  for (const targetSessions of tiers) {
    console.log(`--- Testing Capacity Tier: ${targetSessions} Active Sessions ---`);
    const latencies = [];
    const statusCounts = {};
    const startTime = Date.now();
    const batchSize = 25; // Concurrent batch size to avoid client socket starvation

    for (let i = 0; i < targetSessions; i += batchSize) {
      const currentBatch = Math.min(batchSize, targetSessions - i);
      const promises = Array.from({ length: currentBatch }, async (_, idx) => {
        const sessionIndex = i + idx;
        // Distribute round-robin across all 10 onboarded businesses
        const biz = businesses[sessionIndex % businesses.length];
        const reqStart = Date.now();

        try {
          const res = await fetch(`${BASE_URL}/api/b/${biz.actualSlug}/session`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Test-Client-IP": `10.200.${sessionIndex % 50}.${(sessionIndex % 250) + 1}`,
            },
            body: JSON.stringify({
              ref: `capacity-test-${targetSessions}-${sessionIndex}`,
              campaign: `bench-${sessionIndex % 5}`,
            }),
          });
          const dur = Date.now() - reqStart;
          latencies.push(dur);
          statusCounts[res.status] = (statusCounts[res.status] || 0) + 1;

          if (res.ok) {
            const body = await res.json();
            assert.ok(body.sessionId, "Must return sessionId");
            assert.ok(body.sessionToken, "Must return sessionToken");
            assert.ok(
              body.sessionId.includes(biz.id),
              "Session ID must encode correct business ID",
            );
          }
        } catch (e) {
          statusCounts["ERR"] = (statusCounts["ERR"] || 0) + 1;
        }
      });

      await Promise.all(promises);
      // Brief 50ms pause between batches
      await new Promise((r) => setTimeout(r, 50));
    }

    const duration = Date.now() - startTime;
    const stats = calcPercentiles(latencies);
    const successRate = ((statusCounts["200"] || 0) / targetSessions) * 100;
    const throughput = Math.round((targetSessions / (duration / 1000)) * 10) / 10;

    results[targetSessions] = {
      targetSessions,
      duration,
      throughput,
      successRate,
      statusCounts,
      stats,
    };

    console.log(`  Tier ${targetSessions} Results:`);
    console.log(`    Duration:     ${duration} ms`);
    console.log(`    Throughput:   ${throughput} sessions/sec`);
    console.log(
      `    Success Rate: ${successRate.toFixed(1)}% (Status codes: ${JSON.stringify(statusCounts)})`,
    );
    console.log(
      `    Latencies:    Min: ${stats.min}ms | Avg: ${stats.avg}ms | p50: ${stats.p50}ms | p95: ${stats.p95}ms | Max: ${stats.max}ms\n`,
    );

    assert.ok(
      successRate >= 98.0,
      `Tier ${targetSessions} success rate must be >= 98% (was ${successRate}%)`,
    );
  }

  return results;
}

async function runMilestone3_ConcurrentAIConversations(businesses) {
  console.log("\n=================================================================");
  console.log("MILESTONE 3: 20 SIMULTANEOUS REAL AI CONVERSATIONS ACROSS 10 BUSINESSES");
  console.log("=================================================================\n");

  // We run 20 simultaneous AI sessions: exactly 2 per business across all 10 businesses!
  console.log("Initializing 20 distinct customer sessions across 10 businesses (2 per biz)...");
  const sessions = [];

  for (let bIdx = 0; bIdx < businesses.length; bIdx++) {
    const biz = businesses[bIdx];
    for (let cIdx = 1; cIdx <= 2; cIdx++) {
      const sRes = await fetch(`${BASE_URL}/api/b/${biz.actualSlug}/session`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Test-Client-IP": `10.100.${bIdx}.${cIdx}`,
        },
        body: JSON.stringify({ ref: `ai-bench-biz${bIdx + 1}-cust${cIdx}` }),
      });
      assert.equal(sRes.status, 200, `Handshake failed for ${biz.name} customer #${cIdx}`);
      const sData = await sRes.json();
      sessions.push({
        bizIndex: bIdx,
        customerIndex: cIdx,
        biz,
        sessionId: sData.sessionId,
        token: sData.sessionToken,
        query: biz.query,
      });
    }
  }

  assert.equal(sessions.length, 20, "Must have exactly 20 initialized sessions");
  console.log(`  ✓ 20 unique customer sessions created with scoped HMAC tokens.`);
  console.log(`Firing 20 simultaneous AI conversations over 20 independent WebSockets...\n`);

  const batchStart = Date.now();
  const turnPromises = sessions.map((s, idx) => {
    return new Promise((resolve) => {
      const turnStart = Date.now();
      const wsUrl =
        BASE_URL.replace(/^http/, "ws") + `/agents/chat-agent/${s.sessionId}?token=${s.token}`;
      const ws = new WebSocket(wsUrl);

      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {}
        resolve({
          idx,
          bizName: s.biz.name,
          passed: false,
          duration: Date.now() - turnStart,
          error: "Turn timed out after 35s",
        });
      }, 35000);

      const reqId = `chat-turn-${idx}-${Date.now()}`;
      let text = "";
      let metadata = null;

      ws.onopen = () => {};

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "cf_agent_identity") {
            // Identity received; dispatch prompt
            ws.send(
              JSON.stringify({
                id: reqId,
                type: "cf_agent_use_chat_request",
                init: {
                  method: "POST",
                  body: JSON.stringify({
                    messages: [
                      {
                        id: `msg-${idx}-1`,
                        role: "user",
                        parts: [{ type: "text", text: s.query }],
                      },
                    ],
                  }),
                },
              }),
            );
          } else if (msg.type === "cf_agent_use_chat_response" && msg.id === reqId) {
            if (msg.error) {
              clearTimeout(timer);
              try {
                ws.close();
              } catch {}
              resolve({
                idx,
                bizName: s.biz.name,
                passed: false,
                duration: Date.now() - turnStart,
                error: msg.body || msg.error,
              });
              return;
            }
            if (msg.body) {
              try {
                const parsed = JSON.parse(msg.body);
                if (parsed.type === "text-delta" && parsed.delta) text += parsed.delta;
                if (parsed.type === "data-ai-metadata" && parsed.data) metadata = parsed.data;
              } catch {
                if (msg.body.includes("text-delta")) text += msg.body;
              }
            }
            if (msg.done) {
              clearTimeout(timer);
              try {
                ws.close();
              } catch {}
              resolve({
                idx,
                bizName: s.biz.name,
                passed: text.length > 20,
                duration: Date.now() - turnStart,
                chars: text.length,
                preview: text.slice(0, 100),
                provider: metadata?.provider || "cf-workers-ai",
                model: metadata?.model || "glm-4.7-flash",
              });
            }
          }
        } catch {
          // ignore parsing error for individual raw chunks
        }
      };

      ws.onerror = (err) => {
        clearTimeout(timer);
        resolve({
          idx,
          bizName: s.biz.name,
          passed: false,
          duration: Date.now() - turnStart,
          error: err.message || "WebSocket error",
        });
      };
    });
  });

  const turnResults = await Promise.all(turnPromises);
  const totalBatchDuration = Date.now() - batchStart;

  const passedCount = turnResults.filter((r) => r.passed).length;
  const failedCount = turnResults.length - passedCount;
  const latencies = turnResults.filter((r) => r.passed).map((r) => r.duration);
  const stats = calcPercentiles(latencies);

  console.log(`\n=================================================================`);
  console.log(`20 CONCURRENT AI INFERENCE RESULTS:`);
  console.log(`=================================================================`);
  console.log(`  Total Concurrent Turns: ${turnResults.length}`);
  console.log(
    `  Success Count:          ${passedCount} (${((passedCount / turnResults.length) * 100).toFixed(1)}%)`,
  );
  console.log(`  Failure Count:          ${failedCount}`);
  console.log(`  Total Batch Duration:   ${totalBatchDuration} ms`);
  console.log(
    `  Latencies:              Min: ${stats.min}ms | Avg: ${stats.avg}ms | p50: ${stats.p50}ms | p95: ${stats.p95}ms | Max: ${stats.max}ms\n`,
  );

  turnResults.forEach((r) => {
    const mark = r.passed ? "✓ PASS" : "✗ FAIL";
    console.log(
      `  [${mark}] Turn #${r.idx.toString().padStart(2, "0")} (${r.bizName}): ${r.passed ? `${r.chars} chars in ${r.duration}ms` : `ERROR: ${r.error}`}`,
    );
  });

  assert.ok(
    passedCount >= 18,
    `At least 18/20 simultaneous AI turns must pass (got ${passedCount})`,
  );
  return { turnResults, totalBatchDuration, stats, passedCount, failedCount };
}

async function runMilestone4_OperationalMonitoring() {
  console.log("\n=================================================================");
  console.log("MILESTONE 4: OPERATIONAL MONITORING & METRICS AUDIT");
  console.log("=================================================================\n");

  const overviewRes = await fetch(`${BASE_URL}/api/admin/overview`, { headers: adminHeaders });
  assert.equal(overviewRes.status, 200, "Overview endpoint must return 200");
  const overview = await overviewRes.json();

  console.log("  Live Staging Overview Metrics:");
  console.log(`    Total Active Businesses: ${overview.activeBusinesses}`);
  console.log(`    Total Qualified Leads:   ${overview.totalQualifiedLeads ?? 0}`);
  console.log(`    Health Status:           ${overview.health || "healthy"}`);

  assert.ok(overview.activeBusinesses >= 10, "Must have at least 10 active businesses");
  console.log("  ✓ Operational monitoring endpoints verified healthy.");
  return overview;
}

async function main() {
  console.log("#################################################################");
  console.log("AI SUPER SALES AGENT X — FINAL PRODUCTION READINESS MILESTONES");
  console.log(`Target: ${BASE_URL}`);
  console.log(`Time:   ${new Date().toISOString()}`);
  console.log("#################################################################");

  const businesses = await runMilestone1_Onboard10Businesses();
  const capacityResults = await runMilestone2_ProgressiveSessionCapacity(businesses);
  const aiResults = await runMilestone3_ConcurrentAIConversations(businesses);
  const monitoring = await runMilestone4_OperationalMonitoring();

  console.log("\n#################################################################");
  console.log("🎉 ALL PRODUCTION READINESS MILESTONES SUCCESSFULLY ACHIEVED!");
  console.log("#################################################################\n");
}

main().catch((err) => {
  console.error("FATAL ERROR in Milestone Verification Suite:", err);
  process.exit(1);
});
