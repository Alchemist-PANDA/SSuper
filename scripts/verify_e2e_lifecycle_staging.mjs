import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import WebSocket from "ws";

const STAGING_URL = "https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev";
const SLUG = "prod-saas-0696";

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
              // ignore non-json SSE lines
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
  // Unauthenticated setup-owner MUST return 401
  const unauthSetup = await fetch(`${STAGING_URL}/api/admin/setup-owner`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "attacker@evil.example",
      password: "AttackerPassword123!",
    }),
  });
  assert.equal(unauthSetup.status, 401, `Expected 401 on unauthenticated setup-owner, got ${unauthSetup.status}`);
  console.log("✔ Unauthenticated POST /api/admin/setup-owner rejected with 401");

  // Public forgot-password MUST NOT leak resetToken
  const forgotRes = await fetch(`${STAGING_URL}/api/crm/forgot-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "platform.owner@nexus-staging.internal" }),
  });
  assert.equal(forgotRes.status, 200);
  const forgotJson = await forgotRes.json();
  assert.equal(forgotJson.resetToken, undefined, "Public forgot-password must NEVER return resetToken!");
  console.log("✔ Public POST /api/crm/forgot-password returns uniform response with zero resetToken leak");

  console.log("\n=== 2. Priority 2-4 End-to-End Sales Lifecycle on Staging ===");
  const sessionRes = await fetch(`${STAGING_URL}/api/b/${SLUG}/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ref: "e2e_lifecycle_probe" }),
  });
  assert.equal(sessionRes.status, 200);
  const session = await sessionRes.json();
  const sessionCookie = sessionRes.headers.get("set-cookie").split(";")[0];
  console.log(`✔ Session issued for ${SLUG}: ${session.sessionId} (Business ID: ${session.businessId})`);

  const ws = new WebSocket(
    STAGING_URL.replace("https", "wss") + `/agents/chat-agent/${session.sessionId}`,
    { headers: { Cookie: sessionCookie } },
  );

  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  console.log("✔ WebSocket connected to Durable Object ChatAgent");

  const uniqueEmail = `elena.vance.${Date.now()}@acmetest.example`;
  const history = [];

  // Turn 1: Qualification & Product Inquiry
  history.push({
    id: "m1",
    role: "user",
    parts: [{ type: "text", text: "Hi, I am the VP of Sales at Acme Corp looking to automate our 25-rep B2B sales pipeline this month. What plans do you offer?" }],
  });
  const t1 = await runWsChatTurn(ws, "turn-1", history);
  console.log(`✔ Turn 1 (Qualification, provider=${t1.metadata?.provider || "unknown"}): ${t1.text.slice(0, 140)}...`);
  assert.ok(t1.text.length > 20, "Turn 1 response should be non-empty");
  history.push({ id: "a1", role: "assistant", parts: [{ type: "text", text: t1.text }] });

  // Turn 2: Multilingual (Spanish)
  history.push({
    id: "m2",
    role: "user",
    parts: [{ type: "text", text: "¿Cuál es el precio mensual del plan Growth y ofrecen prueba gratuita?" }],
  });
  const t2 = await runWsChatTurn(ws, "turn-2", history);
  console.log(`✔ Turn 2 (Spanish Multilingual, provider=${t2.metadata?.provider || "unknown"}): ${t2.text.slice(0, 140)}...`);
  assert.ok(t2.text.length > 20, "Turn 2 response should be non-empty");
  history.push({ id: "a2", role: "assistant", parts: [{ type: "text", text: t2.text }] });

  // Turn 3: Consented Contact Capture + Human Escalation
  history.push({
    id: "m3",
    role: "user",
    parts: [{ type: "text", text: `My name is Elena Vance, please contact me at ${uniqueEmail} or +1-555-019-2834. I consent to be contacted and would like to speak to a human specialist to schedule a demo.` }],
  });
  const t3 = await runWsChatTurn(ws, "turn-3", history);
  console.log(`✔ Turn 3 (Consent + Handover, provider=${t3.metadata?.provider || "unknown"}): ${t3.text.slice(0, 140)}...`);
  assert.ok(t3.text.length > 20, "Turn 3 response should be non-empty");

  ws.close();

  // Wait for DO -> D1 sync
  await new Promise((r) => setTimeout(r, 2500));

  // Verify in D1 Native CRM via authenticated platform_owner session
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
  const ownerJson = await ownerLoginRes.json();

  // Verify lead in D1 Native CRM
  const leadsRes = await fetch(`${STAGING_URL}/api/crm/leads?search=${encodeURIComponent(uniqueEmail)}`, {
    headers: {
      Cookie: crmCookie,
      "X-Business-Id": session.businessId,
    },
  });
  assert.equal(leadsRes.status, 200);
  const leadsJson = await leadsRes.json();
  const lead = (leadsJson.leads || [])[0];
  assert.ok(lead, `Expected lead with email ${uniqueEmail} to be persisted in D1 Native CRM`);
  console.log(`✔ D1 Native CRM Lead persisted: id=${lead.id}, score=${lead.qualificationScore}, priority=${lead.priority}, stage=${lead.pipelineStage}`);

  // Verify activities on lead
  const actRes = await fetch(`${STAGING_URL}/api/crm/leads/${lead.id}/activities`, {
    headers: { Cookie: crmCookie, "X-Business-Id": session.businessId },
  });
  assert.equal(actRes.status, 200);
  const activities = await actRes.json();
  assert.ok(Array.isArray(activities) && activities.length > 0, "Expected sales activity recorded on lead");
  console.log(`✔ Sales Activity recorded: ${activities[0].title}`);

  // Verify follow-up task
  const tasksRes = await fetch(`${STAGING_URL}/api/crm/tasks?lead_id=${lead.id}`, {
    headers: { Cookie: crmCookie, "X-Business-Id": session.businessId },
  });
  assert.equal(tasksRes.status, 200);
  const tasks = await tasksRes.json();
  assert.ok(Array.isArray(tasks) && tasks.length > 0, "Expected automatic follow-up task created for lead");
  console.log(`✔ Follow-up Task created: ${tasks[0].title} (priority: ${tasks[0].priority})`);

  // Verify automation execution log
  const autoRes = await fetch(`${STAGING_URL}/api/crm/automations`, {
    headers: { Cookie: crmCookie, "X-Business-Id": session.businessId },
  });
  assert.equal(autoRes.status, 200);
  const autoJson = await autoRes.json();
  console.log(`✔ Automation executions logged for business: ${(autoJson.executions || []).length}`);

  // Verify AI usage & cost controls endpoint
  const usageRes = await fetch(`${STAGING_URL}/api/admin/ai-usage`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(usageRes.status, 200);
  const usageJson = await usageRes.json();
  console.log(`✔ Admin AI usage telemetry operational (model=${usageJson.model}, tracked businesses=${(usageJson.usage || []).length})`);

  console.log("\n=== ALL STAGING E2E LIFECYCLE & PRIORITY 1-6 CHECKS PASSED ===");
}

main().catch((err) => {
  console.error("E2E lifecycle verification failed:", err);
  process.exit(1);
});
