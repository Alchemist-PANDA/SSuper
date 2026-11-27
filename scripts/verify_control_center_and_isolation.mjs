/**
 * COMPREHENSIVE CONTROL CENTER & TWO-BUSINESS ISOLATION VERIFICATION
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

const headers = {
  "Content-Type": "application/json",
  Authorization: `Bearer ${ADMIN_TOKEN}`,
};

const results = [];

function record(step, name, passed, detail = "") {
  results.push({ step, name, passed, detail });
  const mark = passed ? "✅ PASS" : "❌ FAIL";
  console.log(`[${mark}] Step ${step}: ${name} ${detail ? "(" + detail + ")" : ""}`);
}

async function run() {
  console.log("=================================================================");
  console.log("CONTROL CENTER & FULL JOURNEY TWO-BUSINESS ISOLATION VERIFICATION");
  console.log(`Target URL: ${BASE_URL}`);
  console.log("=================================================================\n");

  const suffix = Date.now().toString().slice(-4);
  const sheetA = "1TestSheetA_RealEstate_StagingIsolated_" + suffix;
  const sheetB = "1TestSheetB_DentalCare_StagingIsolated_" + suffix;

  let bizA = null;
  let bizB = null;

  // -----------------------------------------------------------------
  // 1. Control Center Auth & Endpoints
  // -----------------------------------------------------------------
  console.log("--- 1. Testing Control Center Endpoints & Auth ---");
  try {
    const unauth = await fetch(`${BASE_URL}/api/admin/overview`);
    assert.equal(unauth.status, 401, "Unauthenticated access must be 401");

    const overviewRes = await fetch(`${BASE_URL}/api/admin/overview`, { headers });
    assert.equal(overviewRes.status, 200, "Authenticated overview must be 200");
    const overview = await overviewRes.json();
    assert.ok(typeof overview.activeBusinesses === "number");

    const auditRes = await fetch(`${BASE_URL}/api/admin/audit-logs`, { headers });
    assert.equal(auditRes.status, 200, "Audit logs must return 200");

    const businessesRes = await fetch(`${BASE_URL}/api/admin/businesses`, { headers });
    assert.equal(businessesRes.status, 200, "Businesses list must return 200");

    record(
      1,
      "Control Center Endpoints & Auth",
      true,
      `Overview, audit logs, and businesses secured (401 unauth, 200 auth)`,
    );
  } catch (err) {
    record(1, "Control Center Endpoints & Auth", false, err.message);
  }

  // -----------------------------------------------------------------
  // 2. Onboard Two Distinct Businesses
  // -----------------------------------------------------------------
  console.log("\n--- 2. Onboarding Two Distinct Businesses ---");
  try {
    // Create Business A: Vertex PropTech
    const resA = await fetch(`${BASE_URL}/api/admin/businesses`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Vertex Luxury PropTech Staging",
        slug: `vertex-proptech-${suffix}`,
        category: "real_estate",
        templateId: "real_estate",
        googleSheetId: sheetA,
      }),
    });
    assert.equal(resA.status, 201, "Business A creation must return 201");
    const dataA = await resA.json();
    bizA = dataA.business;
    assert.ok(bizA.id);

    // Create Business B: Beacon Dental Care
    const resB = await fetch(`${BASE_URL}/api/admin/businesses`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Beacon Dental Care Staging",
        slug: `beacon-dental-${suffix}`,
        category: "dental",
        templateId: "dental",
        googleSheetId: sheetB,
      }),
    });
    assert.equal(resB.status, 201, "Business B creation must return 201");
    const dataB = await resB.json();
    bizB = dataB.business;
    assert.ok(bizB.id);

    record(
      2,
      "Onboard Two Businesses",
      true,
      `Biz A: ${bizA.slug} (${bizA.id}) -> Sheet A; Biz B: ${bizB.slug} (${bizB.id}) -> Sheet B`,
    );
  } catch (err) {
    record(2, "Onboard Two Businesses", false, err.message);
  }

  // -----------------------------------------------------------------
  // 3. Configuration Update & Version Increment on Business A
  // -----------------------------------------------------------------
  console.log("\n--- 3. Configuration Update & Versioning on Business A ---");
  try {
    const getBizARes = await fetch(`${BASE_URL}/api/admin/businesses/${bizA.id}`, { headers });
    assert.equal(getBizARes.status, 200);
    const bizADetails = await getBizARes.json();
    const origVersion = bizADetails.configVersion || 1;

    // Update Business A config
    const updateRes = await fetch(`${BASE_URL}/api/admin/businesses/${bizA.id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        ai: {
          ...bizADetails.config.ai,
          callsPerDay: 2500,
        },
      }),
    });
    assert.equal(updateRes.status, 200, "Update config must return 200");
    const updatedA = await updateRes.json();
    assert.equal(updatedA.version, 2, "Config version must increment to 2");

    // Verify Business B config version is still 1 (unaffected)
    const getBizBRes = await fetch(`${BASE_URL}/api/admin/businesses/${bizB.id}`, { headers });
    const bizBDetails = await getBizBRes.json();
    assert.equal(bizBDetails.config.version, 1, "Business B config version must remain 1");

    record(
      3,
      "Config Update & Versioning",
      true,
      `Biz A version bumped to ${updatedA.version}, Biz B remained v1`,
    );
  } catch (err) {
    record(3, "Config Update & Versioning", false, err.message);
  }

  // -----------------------------------------------------------------
  // 4. Customer Session Creation & Isolation
  // -----------------------------------------------------------------
  console.log("\n--- 4. Customer Session Initiation & Signing ---");
  let sessionA = null;
  let sessionB = null;

  try {
    const sARes = await fetch(`${BASE_URL}/api/b/${bizA.slug}/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "realty-campaign-1" }),
    });
    assert.equal(sARes.status, 200);
    sessionA = await sARes.json();
    assert.ok(sessionA.sessionId.includes(bizA.id));
    assert.ok(sessionA.sessionToken);

    const sBRes = await fetch(`${BASE_URL}/api/b/${bizB.slug}/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "dental-campaign-2" }),
    });
    assert.equal(sBRes.status, 200);
    sessionB = await sBRes.json();
    assert.ok(sessionB.sessionId.includes(bizB.id));
    assert.ok(sessionB.sessionToken);

    assert.notEqual(sessionA.sessionId, sessionB.sessionId);
    assert.notEqual(sessionA.sessionToken, sessionB.sessionToken);

    record(
      4,
      "Session Handshake & Scoping",
      true,
      `Session A (${sessionA.sessionId.slice(0, 25)}...) and Session B strictly scoped`,
    );
  } catch (err) {
    record(4, "Session Handshake & Scoping", false, err.message);
  }

  // -----------------------------------------------------------------
  // 5. Cross-Tenant Negative Penetration (Zero Cross-Talk)
  // -----------------------------------------------------------------
  console.log("\n--- 5. Cross-Tenant Negative Penetration Tests ---");
  try {
    // Attempt 1: Use Session A token to access Session B DO
    const leakAttempt1 = await fetch(
      `${BASE_URL}/agents/chat-agent/${sessionB.sessionId}?token=${sessionA.sessionToken}`,
    );
    assert.ok(
      leakAttempt1.status === 401 || leakAttempt1.status === 403,
      "Token A cannot access Session B DO",
    );

    // Attempt 2: Use Session B token to access Session A DO
    const leakAttempt2 = await fetch(
      `${BASE_URL}/agents/chat-agent/${sessionA.sessionId}?token=${sessionB.sessionToken}`,
    );
    assert.ok(
      leakAttempt2.status === 401 || leakAttempt2.status === 403,
      "Token B cannot access Session A DO",
    );

    // Attempt 3: Direct attempt to invoke internal coordinator DO
    const coordAttempt = await fetch(`${BASE_URL}/agents/chat-agent/crm~${bizA.id}`);
    assert.ok(
      coordAttempt.status === 401 || coordAttempt.status === 403,
      "Direct CRM coordinator route must be blocked",
    );

    record(
      5,
      "Cross-Tenant Negative Penetration",
      true,
      "All cross-tenant token forgery and direct internal DO calls rejected",
    );
  } catch (err) {
    record(5, "Cross-Tenant Negative Penetration", false, err.message);
  }

  // -----------------------------------------------------------------
  // 6. Full Customer Journey & Lead State Qualification
  // -----------------------------------------------------------------
  console.log("\n--- 6. Real Customer Journey: AI Conversation -> Lead State ---");
  try {
    // Helper to send message via DO WebSocket
    async function executeChatTurn(session, userMessage) {
      const wsUrl =
        BASE_URL.replace(/^http/, "ws") +
        `/agents/chat-agent/${session.sessionId}?token=${session.sessionToken}`;
      const ws = new WebSocket(wsUrl);

      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          ws.close();
          reject(new Error("Chat WebSocket timeout after 40s"));
        }, 40000);

        const requestId = "chat-" + Date.now();
        let aggregatedText = "";
        let meta = null;

        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            if (data.type === "cf_agent_identity") {
              ws.send(
                JSON.stringify({
                  type: "cf_agent_use_chat_request",
                  id: requestId,
                  init: {
                    method: "POST",
                    body: JSON.stringify({
                      messages: [
                        {
                          id: "msg-user-1",
                          role: "user",
                          parts: [{ type: "text", text: userMessage }],
                        },
                      ],
                    }),
                  },
                }),
              );
            } else if (data.type === "cf_agent_use_chat_response" && data.id === requestId) {
              if (data.body) {
                try {
                  const chunk = JSON.parse(data.body);
                  if (chunk.type === "text-delta" && chunk.delta) aggregatedText += chunk.delta;
                  if (chunk.type === "data-ai-metadata" && chunk.data) meta = chunk.data;
                } catch {
                  if (data.body.includes("text-delta")) aggregatedText += data.body;
                }
              }
              if (data.done) {
                clearTimeout(timer);
                ws.close();
                resolve({ text: aggregatedText, meta });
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

    // Business A conversation
    const turnA = await executeChatTurn(
      sessionA,
      "Hello! My name is Marcus Vance. Please reach out to me at marcus.vance@example.com or phone +1-555-0199. I need a 4-bedroom penthouse in downtown. My budget is 2.5 million and I want to book a VIP viewing this weekend.",
    );
    assert.ok(turnA.text.length > 20, "Turn A AI response must not be empty");
    console.log(`   [Biz A / Real Estate AI]: "${turnA.text.slice(0, 120)}..."`);

    // Business B conversation
    const turnB = await executeChatTurn(
      sessionB,
      "Hi there! My name is Dr. Sarah Lin. Please contact me at sarah.lin@example.com or call me at +1-555-0288. I am interested in dental veneers and Invisalign treatment for my smile makeover.",
    );
    assert.ok(turnB.text.length > 20, "Turn B AI response must not be empty");
    console.log(`   [Biz B / Dental AI]: "${turnB.text.slice(0, 120)}..."`);

    // Helper to get lead state via DO RPC
    async function fetchLeadState(session) {
      const wsUrl =
        BASE_URL.replace(/^http/, "ws") +
        `/agents/chat-agent/${session.sessionId}?token=${session.sessionToken}`;
      const ws = new WebSocket(wsUrl);

      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          ws.close();
          reject(new Error("RPC timeout after 10s"));
        }, 10000);

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              type: "rpc",
              id: "rpc-lead-" + Date.now(),
              method: "getLeadState",
              args: [],
            }),
          );
        };

        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            if (data.type === "rpc" && data.result) {
              clearTimeout(timer);
              ws.close();
              resolve(data.result);
            }
          } catch {}
        };

        ws.onerror = (err) => {
          clearTimeout(timer);
          reject(err);
        };
      });
    }

    const stateA = await fetchLeadState(sessionA);
    const stateB = await fetchLeadState(sessionB);

    assert.equal(stateA.contact.name, "Marcus Vance", "State A must extract buyer name");
    assert.equal(
      stateA.contact.email,
      "marcus.vance@example.com",
      "State A must extract buyer email",
    );
    assert.ok(stateA.leadScore > 10, "State A lead score must increase above initial 10 baseline");

    assert.equal(stateB.contact.name, "Dr. Sarah Lin", "State B must extract patient name");
    assert.equal(
      stateB.contact.email,
      "sarah.lin@example.com",
      "State B must extract patient email",
    );
    assert.ok(stateB.leadScore > 10, "State B lead score must increase above initial 10 baseline");

    // Complete isolation check
    assert.notEqual(
      stateA.contact.email,
      stateB.contact.email,
      "Lead contacts must be completely isolated",
    );
    assert.notEqual(stateA.leadId, stateB.leadId, "Lead IDs must be distinct");

    record(
      6,
      "Full Journey: Conversation & Qualification",
      true,
      `Both sessions independently advanced: A=${stateA.contact.name} (score ${stateA.leadScore}), B=${stateB.contact.name} (score ${stateB.leadScore})`,
    );
  } catch (err) {
    record(6, "Full Journey: Conversation & Qualification", false, err.message);
  }

  // -----------------------------------------------------------------
  // 7. Dynamic Suspension & Edge Isolation
  // -----------------------------------------------------------------
  console.log("\n--- 7. Dynamic Suspension & Edge Isolation ---");
  try {
    // Pause Business A
    const pauseRes = await fetch(`${BASE_URL}/api/admin/businesses/${bizA.id}/status`, {
      method: "POST",
      headers,
      body: JSON.stringify({ status: "paused" }),
    });
    assert.equal(pauseRes.status, 200);

    // Business A returns 503
    const sAPaused = await fetch(`${BASE_URL}/api/b/${bizA.slug}/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    assert.equal(sAPaused.status, 503, "Paused business must return 503");

    // Business B remains 200
    const sBActive = await fetch(`${BASE_URL}/api/b/${bizB.slug}/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    assert.equal(sBActive.status, 200, "Unpaused business B must remain 200");

    // Reactivate Business A
    const unpauseRes = await fetch(`${BASE_URL}/api/admin/businesses/${bizA.id}/status`, {
      method: "POST",
      headers,
      body: JSON.stringify({ status: "active" }),
    });
    assert.equal(unpauseRes.status, 200);

    // Business A restored to 200
    const sARestored = await fetch(`${BASE_URL}/api/b/${bizA.slug}/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    assert.equal(sARestored.status, 200, "Reactivated business A must return 200");

    record(
      7,
      "Dynamic Suspension & Reactivation",
      true,
      "Instant edge pause (503), zero impact on Business B, instant resumption (200)",
    );
  } catch (err) {
    record(7, "Dynamic Suspension & Reactivation", false, err.message);
  }

  // -----------------------------------------------------------------
  // Summary
  // -----------------------------------------------------------------
  console.log("\n=================================================================");
  console.log("TWO-BUSINESS END-TO-END VERIFICATION SUMMARY");
  console.log("=================================================================");
  const allPassed = results.every((r) => r.passed);
  results.forEach((r) => {
    console.log(`${r.passed ? "✅ PASS" : "❌ FAIL"} - Step ${r.step}: ${r.name}`);
    if (r.detail) console.log(`         ${r.detail}`);
  });
  console.log("=================================================================");
  console.log(`FINAL RESULT: ${allPassed ? "ALL VERIFICATIONS PASSED 🎉" : "FAILURES DETECTED"}`);
  console.log("=================================================================\n");

  if (!allPassed) process.exit(1);
}

run().catch((err) => {
  console.error("Fatal error in verification runner:", err);
  process.exit(1);
});
