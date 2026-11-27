/**
 * EXTERNAL LOAD & SIMULTANEOUS AI CONCURRENCY BENCHMARK
 *
 * Runs against live Cloudflare staging URL:
 * https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev
 */

import assert from "node:assert/strict";
import fs from "node:fs";

const BASE_URL =
  process.env.STAGING_URL ||
  "https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev";
const ADMIN_TOKEN = fs.readFileSync(".staging_admin_token", "utf-8").trim();

function percentile(arr, p) {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const index = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, index)];
}

async function runLoadBenchmark() {
  console.log("=================================================================");
  console.log("EXTERNAL LOAD & CONCURRENT AI INFERENCE BENCHMARK");
  console.log(`Target URL: ${BASE_URL}`);
  console.log("=================================================================\n");

  // -------------------------------------------------------------
  // PART A: Edge Throughput & Session Handshake Load Test
  // -------------------------------------------------------------
  console.log("--- PART A: Edge Throughput & Session Handshake Load Test ---");

  // Create a dedicated benchmark business
  const benchSlug = `bench-${Date.now().toString().slice(-4)}`;
  const createBenchRes = await fetch(`${BASE_URL}/api/admin/businesses`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${ADMIN_TOKEN}`,
    },
    body: JSON.stringify({
      name: "Load Benchmark Business",
      slug: benchSlug,
      category: "real_estate",
      templateId: "real_estate",
    }),
  });
  assert.equal(createBenchRes.status, 201, "Benchmark business created");
  console.log(`  ✓ Created isolated benchmark business /b/${benchSlug}`);

  // The system enforces a strict DDoS IP rate limit of 20 sessions/min per IP per business
  const TOTAL_REQUESTS = 18;
  const CONCURRENCY = 6;
  console.log(
    `Dispatching ${TOTAL_REQUESTS} total requests across ${CONCURRENCY} concurrent workers (per-IP limit = 20/min)...`,
  );

  const latencies = [];
  const statusCodes = {};
  let errors = 0;

  const queue = Array.from({ length: TOTAL_REQUESTS }, (_, i) => i);
  const startTime = Date.now();

  async function worker() {
    while (queue.length > 0) {
      const idx = queue.shift();
      if (idx === undefined) break;

      const t0 = Date.now();
      try {
        const res = await fetch(`${BASE_URL}/api/b/${benchSlug}/session`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ref: `load-test-${idx}` }),
        });
        const elapsed = Date.now() - t0;
        latencies.push(elapsed);
        statusCodes[res.status] = (statusCodes[res.status] || 0) + 1;
        if (res.status !== 200) errors++;
      } catch (err) {
        errors++;
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  const totalDuration = Date.now() - startTime;
  const rps = ((TOTAL_REQUESTS / totalDuration) * 1000).toFixed(1);

  const p50 = percentile(latencies, 50);
  const p95 = percentile(latencies, 95);
  const p99 = percentile(latencies, 99);
  const avg = (latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(1);
  const min = Math.min(...latencies);
  const max = Math.max(...latencies);

  console.log(`\nPart A Results:`);
  console.log(`  Total Handshakes:  ${TOTAL_REQUESTS}`);
  console.log(`  Duration:          ${totalDuration}ms`);
  console.log(`  Throughput:        ${rps} req/sec`);
  console.log(
    `  Success Rate:      ${(((TOTAL_REQUESTS - errors) / TOTAL_REQUESTS) * 100).toFixed(1)}%`,
  );
  console.log(`  Status Codes:      ${JSON.stringify(statusCodes)}`);
  console.log(
    `  Latencies:         Min: ${min}ms | Avg: ${avg}ms | p50: ${p50}ms | p95: ${p95}ms | p99: ${p99}ms | Max: ${max}ms`,
  );

  assert.equal(errors, 0, "No requests should fail during load test");
  assert.equal(statusCodes["200"], TOTAL_REQUESTS, "All requests must return 200 OK");

  // -------------------------------------------------------------
  // PART B: Simultaneous Real AI Inference Concurrency Test
  // -------------------------------------------------------------
  console.log("\n--- PART B: Simultaneous Real AI Inference Concurrency Test ---");
  const AI_CONCURRENT_SESSIONS = 5; // Matches AI_MAX_CONCURRENCY limit in config

  // Create a separate business for AI concurrency so it has a fresh quota bucket
  const aiBenchSlug = `bench-ai-${Date.now().toString().slice(-4)}`;
  const createAiBenchRes = await fetch(`${BASE_URL}/api/admin/businesses`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${ADMIN_TOKEN}`,
    },
    body: JSON.stringify({
      name: "AI Concurrency Benchmark Business",
      slug: aiBenchSlug,
      category: "real_estate",
      templateId: "real_estate",
    }),
  });
  assert.equal(createAiBenchRes.status, 201, "AI Benchmark business created");
  console.log(`  ✓ Created isolated AI benchmark business /b/${aiBenchSlug}`);
  console.log(
    `Initializing ${AI_CONCURRENT_SESSIONS} distinct customer sessions for simultaneous AI turns...`,
  );

  // Create 5 distinct sessions for the AI benchmark business
  const sessions = await Promise.all(
    Array.from({ length: AI_CONCURRENT_SESSIONS }, async (_, i) => {
      const res = await fetch(`${BASE_URL}/api/b/${aiBenchSlug}/session`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ref: `ai-concurrency-session-${i}` }),
      });
      assert.equal(res.status, 200);
      return res.json();
    }),
  );

  console.log(`  ✓ Created ${sessions.length} unique prospect sessions.`);
  console.log(
    `Firing ${AI_CONCURRENT_SESSIONS} simultaneous AI chat turns over independent WebSockets...`,
  );

  const aiInferenceStartTime = Date.now();

  async function runSingleAISession(session, index) {
    const wsUrl =
      BASE_URL.replace(/^http/, "ws") +
      `/agents/chat-agent/${session.sessionId}?token=${session.sessionToken}`;
    const ws = new WebSocket(wsUrl);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`AI Turn ${index} timed out after 35s`));
      }, 35000);

      const requestId = `ai-conc-req-${index}-${Date.now()}`;
      let text = "";
      let meta = null;
      let streamStart = null;

      ws.onmessage = (event) => {
        try {
          const d = JSON.parse(event.data);
          if (d.type === "cf_agent_identity") {
            streamStart = Date.now();
            ws.send(
              JSON.stringify({
                type: "cf_agent_use_chat_request",
                id: requestId,
                init: {
                  method: "POST",
                  body: JSON.stringify({
                    messages: [
                      {
                        id: `msg-conc-${index}`,
                        role: "user",
                        parts: [
                          {
                            type: "text",
                            text: `Buyer Inquiry #${index}: What are the best features and pricing options for your sales automation platform? Please contact me at tester.${index}@example.com.`,
                          },
                        ],
                      },
                    ],
                  }),
                },
              }),
            );
          } else if (d.type === "cf_agent_use_chat_response" && d.id === requestId) {
            if (d.body) {
              try {
                const chunk = JSON.parse(d.body);
                if (chunk.type === "text-delta" && chunk.delta) text += chunk.delta;
                if (chunk.type === "data-ai-metadata" && chunk.data) meta = chunk.data;
              } catch {}
            }
            if (d.done) {
              clearTimeout(timer);
              const duration = Date.now() - (streamStart || aiInferenceStartTime);
              ws.close();
              resolve({ index, text, duration, meta });
            }
          }
        } catch {}
      };

      ws.onerror = (err) => {
        clearTimeout(timer);
        reject(err);
      };
    });
  }

  // Fire all AI sessions simultaneously
  const aiResults = await Promise.all(sessions.map((s, idx) => runSingleAISession(s, idx)));

  const totalAIDuration = Date.now() - aiInferenceStartTime;

  console.log(`\nPart B Results:`);
  console.log(`  Simultaneous AI Turns:  ${AI_CONCURRENT_SESSIONS}`);
  console.log(`  Total Batch Duration:   ${totalAIDuration}ms`);
  aiResults.forEach((r) => {
    console.log(
      `  Turn #${r.index}: Generated ${r.text.length} chars in ${r.duration}ms | Provider: ${r.meta?.provider || "cf"}`,
    );
    assert.ok(r.text.length > 20, `AI response #${r.index} must be non-empty`);
  });

  console.log("\n=================================================================");
  console.log("BENCHMARK COMPLETED: ALL CONCURRENT INFERENCE TESTS PASSED 🎉");
  console.log("=================================================================\n");
}

runLoadBenchmark().catch((err) => {
  console.error("Benchmark failed:", err);
  process.exit(1);
});
