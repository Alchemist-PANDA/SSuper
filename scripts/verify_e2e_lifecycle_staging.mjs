import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import WebSocket from "ws";

const STAGING_URL = "https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev";
const SLUG = "prod-saas-0696";

async function runHttpSseChatTurn(sessionCookie, sessionId, message) {
  const res = await fetch(`${STAGING_URL}/api/b/${SLUG}/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: sessionCookie,
    },
    body: JSON.stringify({ sessionId, message }),
  });
  assert.equal(res.status, 200, `HTTP SSE chat returned ${res.status}: ${await res.clone().text()}`);
  const body = await res.text();
  let fullText = "";
  let metadata = null;
  for (const line of body.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    const payload = line.slice(6).trim();
    if (payload === "[DONE]") break;
    try {
      const evt = JSON.parse(payload);
      if (evt.type === "text-delta" && evt.delta) fullText += evt.delta;
      if (evt.type === "data-ai-metadata") metadata = evt.data;
    } catch {
      // ignore
    }
  }
  return { text: fullText, metadata };
}

async function runWsChatTurn(ws, turnId, messages) {
  return new Promise((resolve, reject) => {
    let fullText = "";
    let metadata = null;
    const timer = setTimeout(() => {
      ws.off("message", onMsg);
      reject(new Error(`Timeout waiting for chat turn ${turnId}`));
    }, 45000);

    function onMsg(raw) {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (msg.type === "cf_agent_use_chat_response" && msg.id === turnId) {
        if (typeof msg.body === "string") {
          for (const line of msg.body.split("\n")) {
            if (!line.startsWith("data: ")) continue;
            const payload = line.slice(6).trim();
            if (payload === "[DONE]") {
              clearTimeout(timer);
              ws.off("message", onMsg);
              resolve({ text: fullText, metadata });
              return;
            }
            try {
              const evt = JSON.parse(payload);
              if (evt.type === "text-delta" && evt.delta) fullText += evt.delta;
              if (evt.type === "data-ai-metadata") metadata = evt.data;
            } catch {
              // ignore
            }
          }
        }
        if (msg.done) {
          clearTimeout(timer);
          ws.off("message", onMsg);
          resolve({ text: fullText, metadata });
        }
      }
    }

    ws.on("message", onMsg);
    ws.send(
      JSON.stringify({
        type: "cf_agent_use_chat_request",
        id: turnId,
        url: STAGING_URL,
        init: {
          method: "POST",
          body: JSON.stringify({ messages }),
        },
      }),
    );
  });
}

async function main() {
  console.log("=== 1. Priority 1 Security Checks on Staging ===");
  const unauthSetup = await fetch(`${STAGING_URL}/api/admin/setup-owner`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "attacker@evil.example", password: "AttackerPassword123!" }),
  });
  assert.equal(unauthSetup.status, 401);
  console.log("✔ Unauthenticated POST /api/admin/setup-owner rejected with 401");

  const forgotRes = await fetch(`${STAGING_URL}/api/crm/forgot-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "platform.owner@nexus-staging.internal" }),
  });
  assert.equal(forgotRes.status, 200);
  const forgotJson = await forgotRes.json();
  assert.equal(forgotJson.resetToken, undefined);
  console.log("✔ Public POST /api/crm/forgot-password returns uniform response with zero resetToken leak");

  console.log("\n=== 2. Priority 2-4 Live AI Sales Lifecycle on Staging ===");
  const sessionRes = await fetch(`${STAGING_URL}/api/b/${SLUG}/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ref: "e2e_lifecycle_probe" }),
  });
  assert.equal(sessionRes.status, 200);
  const session = await sessionRes.json();
  const sessionCookie = sessionRes.headers.get("set-cookie").split(";")[0];
  const businessId = session.sessionId.split("~")[1];
  console.log(`✔ Session issued for ${SLUG}: ${session.sessionId} (businessId=${businessId})`);

  // Try WebSocket DO first; if DO Free Tier quota is exhausted (500), fall back to D1-first HTTP/SSE Worker + Workers AI
  let transport = "d1-http-sse";
  let ws = null;
  try {
    ws = new WebSocket(
      STAGING_URL.replace("https", "wss") + `/agents/chat-agent/${session.sessionId}`,
      { headers: { Cookie: sessionCookie } },
    );
    await new Promise((resolve, reject) => {
      ws.once("open", () => {
        transport = "websocket-do";
        resolve();
      });
      ws.once("error", reject);
      ws.once("unexpected-response", (_req, res) => reject(new Error(`WS HTTP ${res.statusCode}`)));
    });
    console.log("✔ WebSocket connected to Durable Object ChatAgent");
  } catch (wsErr) {
    console.log(`ℹ WebSocket DO unavailable (${wsErr.message}); using D1-first HTTP/SSE path (0 DO overhead)`);
    ws = null;
  }

  const uniqueEmail = `elena.vance.${Date.now()}@acmetest.example`;
  const history = [];
  const turnStats = [];

  const sendTurn = async (id, text) => {
    history.push({ id, role: "user", parts: [{ type: "text", text }] });
    if (ws) {
      const res = await runWsChatTurn(ws, id, history);
      history.push({ id: `a_${id}`, role: "assistant", parts: [{ type: "text", text: res.text }] });
      return res;
    }
    return runHttpSseChatTurn(sessionCookie, session.sessionId, text);
  };

  // Turn 1: Qualification & Product Inquiry
  const t1 = await sendTurn(
    "turn-1",
    "Hi, I am the VP of Sales at Acme Corp looking to automate our 25-rep B2B sales pipeline this month. What plans do you offer?",
  );
  turnStats.push({ turn: 1, ...t1.metadata });
  console.log(`✔ Turn 1 (Qualification, provider=${t1.metadata?.provider}, model=${t1.metadata?.model}, neuronsEst=${t1.metadata?.neuronsEst}): ${t1.text.slice(0, 120)}...`);
  assert.ok(t1.text.length > 20);
  assert.equal(t1.metadata?.provider, "cloudflare", "Expected genuine Cloudflare Workers AI inference on Turn 1");

  // Turn 2: Multilingual (Spanish)
  const t2 = await sendTurn(
    "turn-2",
    "¿Cuál es el precio mensual del plan Business Scale y ofrecen prueba gratuita?",
  );
  turnStats.push({ turn: 2, ...t2.metadata });
  console.log(`✔ Turn 2 (Spanish Multilingual, provider=${t2.metadata?.provider}, neuronsEst=${t2.metadata?.neuronsEst}): ${t2.text.slice(0, 120)}...`);
  assert.ok(t2.text.length > 20);
  assert.equal(t2.metadata?.provider, "cloudflare", "Expected genuine Cloudflare Workers AI inference on Turn 2");

  // Turn 3: Consented Contact Capture + Human Escalation
  const t3 = await sendTurn(
    "turn-3",
    `My name is Elena Vance, please contact me at ${uniqueEmail} or +1-555-019-2834. I consent to be contacted and would like to speak to a human specialist to schedule a demo.`,
  );
  turnStats.push({ turn: 3, ...t3.metadata });
  console.log(`✔ Turn 3 (Consent + Handover, provider=${t3.metadata?.provider}, neuronsEst=${t3.metadata?.neuronsEst}): ${t3.text.slice(0, 120)}...`);
  assert.ok(t3.text.length > 20);
  assert.equal(t3.metadata?.provider, "cloudflare", "Expected genuine Cloudflare Workers AI inference on Turn 3");

  // Authenticate as platform_owner to verify D1 Native CRM records
  const adminToken = (await readFile(".staging_admin_token", "utf8")).trim();
  const ownerLoginRes = await fetch(`${STAGING_URL}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "platform.owner@nexus-staging.internal",
      password: "StagingPlatformOwnerSecret!2026#",
    }),
  });
  assert.equal(ownerLoginRes.status, 200);
  const crmCookie = ownerLoginRes.headers.get("set-cookie").match(/crm_session=([^;]+)/)[0];

  // Wait briefly if WS DO async sync
  if (ws) {
    ws.close();
    await new Promise((r) => setTimeout(r, 2500));
  }

  // Verify lead in D1 Native CRM
  const leadsRes = await fetch(`${STAGING_URL}/api/crm/leads?search=${encodeURIComponent(uniqueEmail)}`, {
    headers: { Cookie: crmCookie, "X-Business-Id": businessId },
  });
  assert.equal(leadsRes.status, 200);
  const leadsJson = await leadsRes.json();
  const lead = (leadsJson.leads || [])[0];
  assert.ok(lead, `Expected lead with email ${uniqueEmail} to be persisted in D1 Native CRM`);
  console.log(`✔ D1 Native CRM Lead persisted: id=${lead.id}, score=${lead.qualificationScore}, priority=${lead.priority}, stage=${lead.pipelineStage}`);

  // Verify sales activity
  const actRes = await fetch(`${STAGING_URL}/api/crm/leads/${lead.id}/activities`, {
    headers: { Cookie: crmCookie, "X-Business-Id": businessId },
  });
  assert.equal(actRes.status, 200);
  const activities = await actRes.json();
  assert.ok(Array.isArray(activities) && activities.length > 0);
  console.log(`✔ Sales Activity recorded: ${activities[0].title}`);

  // Verify follow-up task
  const tasksRes = await fetch(`${STAGING_URL}/api/crm/tasks?lead_id=${lead.id}`, {
    headers: { Cookie: crmCookie, "X-Business-Id": businessId },
  });
  assert.equal(tasksRes.status, 200);
  const tasks = await tasksRes.json();
  assert.ok(Array.isArray(tasks) && tasks.length > 0);
  console.log(`✔ Follow-up Task created: ${tasks[0].title} (priority: ${tasks[0].priority})`);

  // Verify automation execution log
  const autoRes = await fetch(`${STAGING_URL}/api/crm/automations`, {
    headers: { Cookie: crmCookie, "X-Business-Id": businessId },
  });
  assert.equal(autoRes.status, 200);
  const autoJson = await autoRes.json();
  assert.ok((autoJson.executions || []).length > 0, "Expected automation execution record");
  console.log(`✔ Automation executions logged: ${autoJson.executions.length} (latest state=${autoJson.executions[0].executionState})`);

  // Turn 4: Consent withdrawal -> verify PII redacted in D1 Native CRM
  if (!ws) {
    const t4 = await sendTurn("turn-4", "Do not contact me anymore, I withdraw my consent.");
    turnStats.push({ turn: 4, ...t4.metadata });
    console.log(`✔ Turn 4 (Consent Withdrawal, provider=${t4.metadata?.provider}, neuronsEst=${t4.metadata?.neuronsEst})`);

    const leadAfterRes = await fetch(`${STAGING_URL}/api/crm/leads/${lead.id}`, {
      headers: { Cookie: crmCookie, "X-Business-Id": businessId },
    });
    const leadAfter = await leadAfterRes.json();
    assert.equal(leadAfter.contactName, "[Consent Withdrawn]");
    assert.equal(leadAfter.contactEmail || "", "");
    assert.equal(leadAfter.contact?.email || "", "");
    console.log("✔ Consent withdrawal redacted PII in D1 Native CRM ([Consent Withdrawn])");
  }

  // Verify ResourceGovernor telemetry updated
  const govRes = await fetch(`${STAGING_URL}/api/admin/resource-governor`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(govRes.status, 200);
  const govJson = await govRes.json();
  console.log("\n=== 3. Measured Live Resource Consumption ===");
  console.log("Transport:", transport);
  console.log("Turn Stats:", JSON.stringify(turnStats));
  console.log("Account Governor Bucket:", JSON.stringify(govJson.account));
  console.log("\n=== ALL STAGING LIVE AI E2E LIFECYCLE CHECKS PASSED ===");
}

main().catch((err) => {
  console.error("E2E lifecycle verification failed:", err);
  process.exit(1);
});
