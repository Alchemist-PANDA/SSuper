import assert from "node:assert/strict";
import WebSocket from "ws";

const base = "https://ai-super-sales-agent-staging.city-science-academy-digital-campus.workers.dev";
const adminToken = process.env.STAGING_ADMIN_TOKEN;
if (!adminToken) throw new Error("STAGING_ADMIN_TOKEN is required");
const tag = process.env.PROBE_TAG || `staging-${Date.now()}`;
const adminHeaders = { Authorization: `Bearer ${adminToken}` };
const initialMetricsResponse = await fetch(`${base}/api/admin/metrics`, {
  headers: adminHeaders,
});
assert.equal(initialMetricsResponse.status, 200, await initialMetricsResponse.clone().text());
const initialMetrics = await initialMetricsResponse.json();
const initialDelivered = (initialMetrics.sync || [])
  .filter((row) => row.status === "delivered")
  .reduce((total, row) => total + Number(row.count || 0), 0);

const sessionResponse = await fetch(`${base}/api/session`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ ref: "staging_crm_probe", invite: tag }),
});
assert.equal(sessionResponse.status, 200, await sessionResponse.clone().text());
const session = await sessionResponse.json();
const sessionCookie = sessionResponse.headers.get("set-cookie").split(";")[0];
assert.equal("sessionToken" in session, false);

const result = await new Promise((resolve, reject) => {
  const ws = new WebSocket(
    base.replace("https", "wss") + `/agents/chat-agent/${session.sessionId}`,
    { headers: { Cookie: sessionCookie } },
  );
  const timer = setTimeout(() => reject(new Error("staging chat timeout")), 90000);
  let text = "";
  let firstState;
  const modelResults = [];
  let firstWelcome;
  const sendChat = (id, messageId, message) =>
    ws.send(
      JSON.stringify({
        type: "cf_agent_use_chat_request",
        id,
        url: base,
        init: {
          method: "POST",
          body: JSON.stringify({
            messages: [
              {
                id: messageId,
                role: "user",
                parts: [{ type: "text", text: message }],
              },
            ],
          }),
        },
      }),
    );
  ws.on("error", reject);
  ws.on("open", () => {
    ws.send(
      JSON.stringify({
        type: "rpc",
        id: "welcome-1",
        method: "ensureWelcome",
        args: [session.welcomeMessage],
      }),
    );
  });
  ws.on("message", (raw) => {
    const message = JSON.parse(String(raw));
    if (message.type === "rpc" && message.id === "welcome-1") {
      assert.equal(message.success, true);
      firstWelcome = message.result;
      ws.send(
        JSON.stringify({
          type: "rpc",
          id: "welcome-2",
          method: "ensureWelcome",
          args: ["DO NOT REPLACE"],
        }),
      );
    }
    if (message.type === "rpc" && message.id === "welcome-2") {
      assert.equal(message.success, true);
      assert.deepEqual(message.result, firstWelcome);
      ws.send(
        JSON.stringify({
          type: "rpc",
          id: "arrival",
          method: "setArrivalMetadata",
          args: [{ campaignSource: "staging_crm_probe", invitationId: tag }],
        }),
      );
      sendChat(
        "probe-chat-1",
        "probe-message-1",
        `My name is Staging CRM Probe. Please contact me at crm-probe-${tag}@example.com. I consent to contact and want to talk to a human.`,
      );
    }
    if (
      message.type === "cf_agent_use_chat_response" &&
      message.id?.startsWith("probe-chat-") &&
      message.body
    ) {
      const part = JSON.parse(message.body);
      if (part.type === "text-delta") text += part.delta || "";
      if (part.type === "data-ai-metadata") modelResults.push(part.data);
      if (part.type === "finish") {
        const phase = message.id.endsWith("1") ? "1" : "2";
        ws.send(
          JSON.stringify({
            type: "rpc",
            id: `state-${phase}`,
            method: "getLeadState",
            args: [],
          }),
        );
      }
    }
    if (message.type === "rpc" && message.id === "state-1") {
      assert.equal(message.success, true);
      firstState = message.result;
      sendChat(
        "probe-chat-2",
        "probe-message-2",
        "Please update my request: I have budget approval and want the earliest consultation slot.",
      );
    }
    if (message.type === "rpc" && message.id === "state-2") {
      clearTimeout(timer);
      ws.close();
      assert.equal(message.success, true);
      assert.ok(text.length > 0);
      resolve({
        first: firstState,
        updated: message.result,
        modelResults,
        welcome: firstWelcome,
      });
    }
  });
});

assert.equal(result.first.contact.consent, true);
assert.equal(result.first.humanHandoverRequested, true);
assert.equal(result.updated.leadId, result.first.leadId);
assert.ok(result.updated.recordVersion > result.first.recordVersion);
assert.equal(result.welcome.text, session.welcomeMessage);
assert.equal(result.modelResults.length, 2);
assert.ok(
  result.modelResults.every((item) => item.provider === "cloudflare"),
  JSON.stringify(result.modelResults),
);
const eventPrefix = `${result.updated.leadId}:`;

const restoreResponse = await fetch(`${base}/api/session`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: sessionCookie },
  body: JSON.stringify({ ref: "ignored-on-restore" }),
});
assert.equal(restoreResponse.status, 200, await restoreResponse.clone().text());
const restored = await restoreResponse.json();
assert.equal(restored.isReturning, true);
assert.equal(restored.sessionId, session.sessionId);

let metrics;
for (let attempt = 0; attempt < 18; attempt++) {
  await new Promise((resolve) => setTimeout(resolve, 5000));
  const response = await fetch(`${base}/api/admin/metrics`, {
    headers: adminHeaders,
  });
  assert.equal(response.status, 200, await response.clone().text());
  metrics = await response.json();
  const sync = metrics.sync || [];
  if (sync.some((row) => row.status === "blocked")) break;
  const delivered = sync
    .filter((row) => row.status === "delivered")
    .reduce((total, row) => total + Number(row.count || 0), 0);
  if (
    delivered >= initialDelivered + 2 &&
    !sync.some((row) => row.status === "pending" || row.status === "processing")
  )
    break;
}

const finalDelivered = (metrics?.sync || [])
  .filter((row) => row.status === "delivered")
  .reduce((total, row) => total + Number(row.count || 0), 0);
assert.ok(finalDelivered >= initialDelivered + 2, JSON.stringify(metrics));
assert.ok(
  !(metrics?.sync || []).some(
    (row) => row.status === "blocked" || row.status === "pending" || row.status === "processing",
  ),
  JSON.stringify(metrics),
);

console.log(
  JSON.stringify({
    tag,
    leadId: result.updated.leadId,
    visitorId: result.updated.visitorId,
    versions: [result.first.recordVersion, result.updated.recordVersion],
    welcomePersistedOnce: true,
    sessionRestored: true,
    modelResults: result.modelResults,
    eventPrefix,
    sync: metrics?.sync || [],
  }),
);
