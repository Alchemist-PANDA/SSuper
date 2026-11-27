import assert from "node:assert/strict";
import WebSocket from "ws";

const base = "https://ai-super-sales-agent-staging.city-science-academy-digital-campus.workers.dev";
const concurrency = Number(process.env.CONCURRENCY || 20);
assert.ok(Number.isSafeInteger(concurrency) && concurrency >= 1 && concurrency <= 20);
const runTag = process.env.PROBE_TAG || Date.now().toString(36);

async function createSession(index) {
  const response = await fetch(`${base}/api/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ref: index % 2 ? "linkedin" : "direct",
      invite: `real-ai-${runTag}-${index}`,
    }),
  });
  assert.equal(response.status, 200, await response.clone().text());
  const data = await response.json();
  assert.equal("sessionToken" in data, false);
  return { ...data, cookie: response.headers.get("set-cookie").split(";")[0] };
}

function runConversation(session, index, allCodes) {
  return new Promise((resolve, reject) => {
    const code = allCodes[index];
    const started = performance.now();
    const ws = new WebSocket(
      base.replace("https", "wss") + `/agents/chat-agent/${session.sessionId}`,
      { headers: { Cookie: session.cookie } },
    );
    const timer = setTimeout(() => reject(new Error(`conversation ${index} timeout`)), 110000);
    let text = "";
    let metadata;
    let welcomedAt;
    const finish = (state) => {
      clearTimeout(timer);
      ws.close();
      const foreignCodes = allCodes.filter(
        (candidate) => candidate !== code && text.includes(candidate),
      );
      resolve({
        index,
        code,
        leadId: state.leadId,
        visitorId: state.visitorId,
        sessionId: state.sessionId,
        invitationId: state.invitationId,
        latencyMs: Math.round(performance.now() - started),
        responseLength: text.length,
        rememberedOwnCode: text.includes(code),
        foreignCodes,
        metadata,
        welcomedAt,
      });
    };
    ws.on("error", reject);
    ws.on("open", () =>
      ws.send(
        JSON.stringify({
          type: "rpc",
          id: "welcome",
          method: "ensureWelcome",
          args: [session.welcomeMessage],
        }),
      ),
    );
    ws.on("message", (raw) => {
      const message = JSON.parse(String(raw));
      if (message.type === "rpc" && message.id === "welcome") {
        assert.equal(message.success, true);
        welcomedAt = message.result.welcomedAt;
        ws.send(
          JSON.stringify({
            type: "rpc",
            id: "arrival",
            method: "setArrivalMetadata",
            args: [
              {
                campaignSource: "real_ai_concurrency",
                invitationId: `real-ai-${runTag}-${index}`,
              },
            ],
          }),
        );
        ws.send(
          JSON.stringify({
            type: "cf_agent_use_chat_request",
            id: `chat-${index}`,
            url: base,
            init: {
              method: "POST",
              body: JSON.stringify({
                messages: [
                  {
                    id: `message-${index}`,
                    role: "user",
                    parts: [
                      {
                        type: "text",
                        text: `Our agency is called ${code}. Mention that agency name once. We miss leads after hours and are interested in a demonstration this month. What verified offer can you explain?`,
                      },
                    ],
                  },
                ],
              }),
            },
          }),
        );
      }
      if (
        message.type === "cf_agent_use_chat_response" &&
        message.id === `chat-${index}` &&
        message.body
      ) {
        const part = JSON.parse(message.body);
        if (part.type === "text-delta") text += part.delta || "";
        if (part.type === "data-ai-metadata") metadata = part.data;
        if (part.type === "finish")
          ws.send(
            JSON.stringify({
              type: "rpc",
              id: "state",
              method: "getLeadState",
              args: [],
            }),
          );
      }
      if (message.type === "rpc" && message.id === "state") {
        assert.equal(message.success, true);
        finish(message.result);
      }
    });
  });
}

const sessionStarted = performance.now();
const sessions = await Promise.all(
  Array.from({ length: concurrency }, (_, index) => createSession(index)),
);
const sessionMs = Math.round(performance.now() - sessionStarted);
assert.equal(new Set(sessions.map((item) => item.sessionId)).size, concurrency);
const codes = Array.from(
  { length: concurrency },
  (_, index) => `AGENCY-${runTag}-${String(index).padStart(2, "0")}`,
);
const chatStarted = performance.now();
const results = await Promise.all(
  sessions.map((session, index) => runConversation(session, index, codes)),
);
const wallMs = Math.round(performance.now() - chatStarted);

assert.equal(new Set(results.map((item) => item.leadId)).size, concurrency);
assert.equal(new Set(results.map((item) => item.visitorId)).size, concurrency);
assert.ok(results.every((item) => typeof item.welcomedAt === "string"));
assert.ok(results.every((item) => item.invitationId === `real-ai-${runTag}-${item.index}`));
assert.ok(
  results.every((item) => item.foreignCodes.length === 0),
  JSON.stringify(results),
);

if (concurrency > 1) {
  const attack = await fetch(`${base}/agents/chat-agent/${sessions[0].sessionId}`, {
    headers: { Cookie: sessions[1].cookie },
  });
  assert.equal(attack.status, 403);
}
const times = results.map((item) => item.latencyMs).sort((a, b) => a - b);
const providers = Object.fromEntries(
  Object.entries(Object.groupBy(results, (item) => item.metadata?.provider || "missing")).map(
    ([key, values]) => [key, values.length],
  ),
);
const actual = results.filter((item) => item.metadata?.provider === "cloudflare");
const modelTimes = actual.map((item) => Number(item.metadata.latencyMs || 0)).sort((a, b) => a - b);
const queueTimes = actual
  .map((item) => Math.max(0, item.latencyMs - Number(item.metadata.latencyMs || 0)))
  .sort((a, b) => a - b);
const report = {
  runTag,
  concurrency,
  sessionMs,
  wallMs,
  passedResponses: results.filter((item) => item.responseLength > 0).length,
  actualModelResponses: actual.length,
  rememberedOwnCode: results.filter((item) => item.rememberedOwnCode).length,
  crossSessionCodeLeaks: results.reduce((total, item) => total + item.foreignCodes.length, 0),
  uniqueLeadIds: new Set(results.map((item) => item.leadId)).size,
  p50Ms: times[Math.floor((times.length - 1) * 0.5)],
  p95Ms: times[Math.floor((times.length - 1) * 0.95)],
  modelP50Ms: modelTimes[Math.floor((modelTimes.length - 1) * 0.5)] || null,
  modelP95Ms: modelTimes[Math.floor((modelTimes.length - 1) * 0.95)] || null,
  queueP50Ms: queueTimes[Math.floor((queueTimes.length - 1) * 0.5)] || 0,
  queueP95Ms: queueTimes[Math.floor((queueTimes.length - 1) * 0.95)] || 0,
  providers,
  models: [...new Set(actual.map((item) => item.metadata.model))],
};
console.log(JSON.stringify(report));
assert.equal(report.passedResponses, concurrency);
assert.equal(report.actualModelResponses, concurrency);
assert.equal(report.crossSessionCodeLeaks, 0);
