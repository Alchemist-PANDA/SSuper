import miniflarePkg from "miniflare";
const { Miniflare } = miniflarePkg;
const convertV4MiniflareOptions = miniflarePkg.convertV4MiniflareOptions ?? ((opts) => opts);
import { readdirSync } from "node:fs";
import assert from "node:assert/strict";

const mf = new Miniflare(
  convertV4MiniflareOptions({
    modules: [
      "index.js",
      ...readdirSync("dist/ai_super_sales_agent/assets")
        .filter((file) => file.endsWith(".js"))
        .map((file) => `assets/${file}`),
    ].map((path) => ({
      type: "ESModule",
      path: `dist/ai_super_sales_agent/${path}`,
    })),
    modulesRoot: "dist/ai_super_sales_agent",
    compatibilityDate: "2026-06-11",
    compatibilityFlags: ["nodejs_compat"],
    durableObjects: { ChatAgent: { className: "ChatAgent", useSQLite: true } },
    bindings: {
      SESSION_SECRET: "test-only-secret".repeat(3),
      AI_CALLS_PER_DAY: "0",
      SESSIONS_PER_MINUTE: "100",
      ADMIN_TOKEN: "admin-test-token".repeat(3),
    },
    unsafeEvalBinding: "__TEST_EVAL",
  }),
);
const adminPassword = "admin-test-token".repeat(3);

async function rpc(ws, id, method, args = []) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error(`${method} timeout`)), 15000);
    const listener = ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === "rpc" && message.id === id) {
        clearTimeout(timeout);
        ws.removeEventListener("message", listener);
        if (!message.success) reject(Error(message.error || `${method} failed`));
        else resolve(message.result);
      }
    };
    ws.addEventListener("message", listener);
    ws.send(JSON.stringify({ type: "rpc", id, method, args }));
  });
}

async function chat(ws, id, text) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error(`${id} timeout`)), 15000);
    const listener = ({ data }) => {
      const message = JSON.parse(data);
      if (message.type !== "cf_agent_use_chat_response" || message.id !== id) return;
      if (!message.body) return;
      const part = JSON.parse(message.body);
      if (part.type === "finish") {
        clearTimeout(timeout);
        ws.removeEventListener("message", listener);
        resolve();
      }
    };
    ws.addEventListener("message", listener);
    ws.send(
      JSON.stringify({
        type: "cf_agent_use_chat_request",
        id,
        url: "https://agent.example",
        init: {
          method: "POST",
          body: JSON.stringify({
            messages: [
              {
                id: `${id}-message`,
                role: "user",
                parts: [{ type: "text", text }],
              },
            ],
          }),
        },
      }),
    );
  });
}

try {
  const sessions = await Promise.all(
    Array.from({ length: 20 }, async (_, index) => {
      const response = await mf.dispatchFetch("https://agent.example/api/session", {
        method: "POST",
        body: JSON.stringify({ ref: `prospect_${index}` }),
      });
      assert.equal(response.status, 200, await response.clone().text());
      const data = await response.json();
      return {
        ...data,
        cookie: response.headers.get("set-cookie").split(";")[0],
      };
    }),
  );
  assert.equal(new Set(sessions.map((item) => item.sessionId)).size, 20);
  assert.equal(new Set(sessions.map((item) => item.business.identity.name)).size, 1);

  const states = await Promise.all(
    sessions.map(async (session, index) => {
      const response = await mf.dispatchFetch(
        `https://agent.example/agents/chat-agent/${session.sessionId}`,
        { headers: { Upgrade: "websocket", Cookie: session.cookie } },
      );
      assert.equal(response.status, 101);
      const ws = response.webSocket;
      ws.accept();
      const first = await rpc(ws, `welcome1-${index}`, "ensureWelcome", [session.welcomeMessage]);
      const second = await rpc(ws, `welcome2-${index}`, "ensureWelcome", ["DO NOT REPLACE"]);
      assert.equal(first.text, session.welcomeMessage);
      assert.equal(second.text, session.welcomeMessage);
      assert.equal(second.welcomedAt, first.welcomedAt);
      const state = await rpc(ws, `state-${index}`, "getLeadState");
      ws.close();
      return state;
    }),
  );
  assert.equal(new Set(states.map((state) => state.leadId)).size, 20);
  assert.equal(new Set(states.map((state) => state.visitorId)).size, 20);
  assert.equal(new Set(states.map((state) => state.sessionId)).size, 20);

  const indexedResponse = await mf.dispatchFetch(
    `https://agent.example/agents/chat-agent/${sessions[2].sessionId}`,
    { headers: { Upgrade: "websocket", Cookie: sessions[2].cookie } },
  );
  assert.equal(indexedResponse.status, 101);
  const indexedSocket = indexedResponse.webSocket;
  indexedSocket.accept();
  await chat(
    indexedSocket,
    "index-chat",
    "I run a real-estate agency. My private email is owner@example.com, but do not contact me.",
  );
  indexedSocket.close();

  const bookingResponse = await mf.dispatchFetch(
    `https://agent.example/agents/chat-agent/${sessions[0].sessionId}`,
    { headers: { Upgrade: "websocket", Cookie: sessions[0].cookie } },
  );
  assert.equal(bookingResponse.status, 101);
  const bookingSocket = bookingResponse.webSocket;
  bookingSocket.accept();
  await rpc(bookingSocket, "booking-click", "recordBookingClick");
  const bookingState = await rpc(bookingSocket, "booking-state", "getLeadState");
  bookingSocket.close();
  assert.equal(bookingState.bookingUrlClicked, true);
  assert.equal(bookingState.bookingIntent, true);
  assert.equal(bookingState.converted, false);
  assert.equal(bookingState.qualificationStatus, "insufficient_evidence");
  assert.equal(bookingState.leadScore, 0);

  const attack = await mf.dispatchFetch(
    `https://agent.example/agents/chat-agent/${sessions[0].sessionId}`,
    { headers: { Cookie: sessions[1].cookie } },
  );
  assert.equal(attack.status, 403);
  const coordinator = await mf.dispatchFetch("https://agent.example/agents/chat-agent/__crm__");
  assert.equal(coordinator.status, 403);
  const metrics = await mf.dispatchFetch("https://agent.example/api/admin/metrics", {
    headers: { Authorization: `Bearer ${adminPassword}` },
  });
  assert.equal(metrics.status, 200);
  assert.equal(metrics.headers.get("cache-control"), "no-store");
  assert.match(metrics.headers.get("content-security-policy"), /frame-ancestors 'none'/);

  const unauthorizedLeads = await mf.dispatchFetch("https://agent.example/api/admin/leads");
  assert.equal(unauthorizedLeads.status, 403);
  const badLogin = await mf.dispatchFetch("https://agent.example/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "wrong" }),
  });
  assert.equal(badLogin.status, 401);
  const login = await mf.dispatchFetch("https://agent.example/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: adminPassword }),
  });
  assert.equal(login.status, 200, await login.clone().text());
  const owner = await login.json();
  const adminCookie = login.headers.get("set-cookie").split(";")[0];
  assert.match(login.headers.get("set-cookie"), /HttpOnly/);
  assert.match(login.headers.get("set-cookie"), /SameSite=Strict/);
  assert.match(login.headers.get("set-cookie"), /Secure/);
  const ownerSession = await mf.dispatchFetch("https://agent.example/api/admin/session", {
    headers: { Cookie: adminCookie },
  });
  assert.equal(ownerSession.status, 200);
  const ownerLeads = await mf.dispatchFetch("https://agent.example/api/admin/leads?category=weak", {
    headers: { Cookie: adminCookie },
  });
  assert.equal(ownerLeads.status, 200);
  const ownerLeadList = await ownerLeads.json();
  assert.equal(ownerLeadList.total, 1);
  assert.equal(ownerLeadList.leads[0].leadId, states[2].leadId);
  const ownerDetail = await mf.dispatchFetch(
    `https://agent.example/api/admin/leads/${states[2].leadId}`,
    { headers: { Cookie: adminCookie } },
  );
  assert.equal(ownerDetail.status, 200);
  const ownerLeadDetail = await ownerDetail.json();
  assert.equal(ownerLeadDetail.snapshot.lead.contact.consent, false);
  assert.doesNotMatch(JSON.stringify(ownerLeadDetail.snapshot.messages), /owner@example\.com/);
  assert.match(JSON.stringify(ownerLeadDetail.snapshot.messages), /redacted email/);
  const noCsrf = await mf.dispatchFetch("https://agent.example/api/admin/retry", {
    method: "POST",
    headers: { Cookie: adminCookie },
  });
  assert.equal(noCsrf.status, 403);
  const retry = await mf.dispatchFetch("https://agent.example/api/admin/retry", {
    method: "POST",
    headers: {
      Cookie: adminCookie,
      "X-CSRF-Token": owner.csrfToken,
      "Sec-Fetch-Site": "same-origin",
    },
  });
  assert.equal(retry.status, 200);
  const bearerRetry = await mf.dispatchFetch("https://agent.example/api/admin/retry", {
    method: "POST",
    headers: { Authorization: `Bearer ${adminPassword}` },
  });
  assert.equal(bearerRetry.status, 403);
  console.log(
    "PASS: one business, 20 isolated prospect Durable Objects, 20 persisted nonduplicating welcomes, unique lead/visitor/session state, honest booking-click state, cross-session denial, private CRM coordinator, secure owner cookie login, CSRF-protected retry, read-only bearer diagnostics.",
  );
} finally {
  await mf.dispose();
}
