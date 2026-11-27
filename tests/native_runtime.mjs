import assert from "node:assert/strict";
import WebSocket from "ws";
const base = process.env.LOCAL_TEST_URL || "http://127.0.0.1:5173";
const concurrency = Number(process.env.CONCURRENCY || 20);
assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname), "Local-only test");
async function session() {
  const r = await fetch(base + "/api/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ref: "native_regression" }),
  });
  assert.equal(r.status, 200, await r.clone().text());
  const data = await r.json();
  return { ...data, cookie: r.headers.get("set-cookie").split(";")[0] };
}
function chat(s, i) {
  return new Promise((resolve, reject) => {
    const start = performance.now(),
      ws = new WebSocket(base.replace("http", "ws") + `/agents/chat-agent/${s.sessionId}`, {
        headers: { Cookie: s.cookie },
      });
    let text = "",
      finished = false,
      metadata;
    const timer = setTimeout(() => {
      ws.close();
      reject(Error("Chat timeout " + i));
    }, 100000);
    ws.on("error", reject);
    ws.on("open", () =>
      ws.send(
        JSON.stringify({
          type: "cf_agent_use_chat_request",
          id: `req${i}`,
          url: base,
          init: {
            method: "POST",
            body: JSON.stringify({
              messages: [
                {
                  id: `msg${i}`,
                  role: "user",
                  parts: [
                    {
                      type: "text",
                      text: `My name is Alice Smith. Please contact me at alice${i}@example.com. I want to talk to a human.`,
                    },
                  ],
                },
              ],
            }),
          },
        }),
      ),
    );
    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg.type === "cf_agent_use_chat_response" && msg.id === `req${i}` && msg.body) {
          if (!metadata && msg.headers)
            metadata = {
              provider: msg.headers["x-ai-provider"] || msg.headers["X-AI-Provider"],
              model: msg.headers["x-ai-model"] || msg.headers["X-AI-Model"],
              latencyMs: Number(
                msg.headers["x-ai-latency-ms"] || msg.headers["X-AI-Latency-Ms"] || 0,
              ),
            };
          const b = JSON.parse(msg.body);
          if (b.type === "text-delta") text += b.delta || b.textDelta || b.text || "";
          if (b.type === "data-ai-metadata") metadata = b.data;
          if (b.type === "finish" && !finished) {
            finished = true;
            ws.send(
              JSON.stringify({
                type: "rpc",
                id: "state",
                method: "getLeadState",
                args: [],
              }),
            );
          }
        }
        if (msg.type === "rpc" && msg.id === "state") {
          assert.equal(msg.success, true);
          const state = msg.result;
          assert.equal(state.contact.email, `alice${i}@example.com`);
          assert.equal(state.contact.consent, true);
          assert.equal(state.converted, false);
          clearTimeout(timer);
          ws.close();
          resolve({
            ms: performance.now() - start,
            leadId: state.leadId,
            textLength: text.length,
            success: text.length > 0,
            metadata,
          });
        }
      } catch (e) {
        clearTimeout(timer);
        ws.close();
        reject(e);
      }
    });
  });
}
const sessions = await Promise.all(Array.from({ length: concurrency }, session));
assert.equal(new Set(sessions.map((s) => s.sessionId)).size, concurrency);
const started = Date.now();
const results = await Promise.all(sessions.map(chat));
assert.equal(new Set(results.map((r) => r.leadId)).size, concurrency);
const attack = await fetch(base + `/agents/chat-agent/${sessions[0].sessionId}`, {
  headers: { Cookie: sessions[1].cookie },
});
assert.equal(attack.status, 403);
const coordinator = await fetch(base + "/agents/chat-agent/__crm__");
assert.equal(coordinator.status, 403);
const origin = await fetch(base + "/api/session", {
  method: "POST",
  headers: { Origin: "https://attacker.example" },
  body: "{}",
});
assert.equal(origin.status, 403);
const big = await fetch(base + "/api/session", {
  method: "POST",
  body: "x".repeat(70000),
});
assert.equal(big.status, 413);
const admin = await fetch(base + "/api/admin/metrics");
assert.equal(admin.status, 403);
const times = results.map((r) => r.ms).sort((a, b) => a - b);
const providerCounts = Object.groupBy(results, (result) => result.metadata?.provider || "unknown");
const actualModelCalls = results.filter((result) => result.metadata?.provider === "cloudflare");
const successfulResponses = results.filter((result) => result.success);
const report = {
  date: new Date().toISOString(),
  mode:
    actualModelCalls.length === concurrency
      ? `${concurrency} real Workers AI calls`
      : "mixed or fallback",
  concurrency,
  passed: successfulResponses.length,
  successfulResponses: successfulResponses.length,
  failedResponses: results.length - successfulResponses.length,
  p50: Math.round(times[Math.floor((times.length - 1) * 0.5)]),
  p95: Math.round(times[Math.floor((times.length - 1) * 0.95)]),
  wallMs: Date.now() - started,
  securityChecks: 5,
  providerCounts: Object.fromEntries(
    Object.entries(providerCounts).map(([key, values]) => [key, values.length]),
  ),
  models: [...new Set(actualModelCalls.map((result) => result.metadata.model))],
  modelLatencyP50: actualModelCalls.length
    ? actualModelCalls.map((result) => result.metadata.latencyMs).sort((a, b) => a - b)[
        Math.floor(actualModelCalls.length * 0.5)
      ]
    : null,
  modelLatencyP95: actualModelCalls.length
    ? actualModelCalls.map((result) => result.metadata.latencyMs).sort((a, b) => a - b)[
        Math.floor(actualModelCalls.length * 0.95)
      ]
    : null,
};
console.log(report);
