/**
 * COMPREHENSIVE LIVE CLOUDFLARE STAGING VERIFICATION
 *
 * Runs end-to-end against:
 * https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev
 */

import assert from "node:assert/strict";
import fs from "node:fs";

const BASE_URL =
  process.env.STAGING_URL ||
  "https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev";
const ADMIN_TOKEN =
  process.env.ADMIN_TOKEN || fs.readFileSync(".staging_admin_token", "utf-8").trim();

console.log("=================================================================");
console.log("CLOUDFLARE STAGING LIVE VERIFICATION SUITE");
console.log(`Target URL:   ${BASE_URL}`);
console.log(`Admin Token:  ${ADMIN_TOKEN.slice(0, 15)}...`);
console.log(`Node Version: ${process.version}`);
console.log("=================================================================\n");

const adminHeaders = {
  "Content-Type": "application/json",
  Authorization: `Bearer ${ADMIN_TOKEN}`,
};

const results = [];

function recordResult(step, name, passed, detail = "") {
  results.push({ step, name, passed, detail });
  const mark = passed ? "✅ PASS" : "❌ FAIL";
  console.log(`[${mark}] Step ${step}: ${name} ${detail ? "(" + detail + ")" : ""}`);
}

async function main() {
  // -------------------------------------------------------------
  // TEST 1: Public Routes (SPA Asset Delivery)
  // -------------------------------------------------------------
  console.log("\n--- TEST 1: Public Routes (SPA Assets) ---");
  try {
    const resRoot = await fetch(`${BASE_URL}/`);
    assert.equal(resRoot.status, 200, "Root / should return 200 OK");
    const rootText = await resRoot.text();
    assert.ok(
      rootText.includes("<html") || rootText.includes("<!DOCTYPE"),
      "Root should return HTML",
    );

    const resAdmin = await fetch(`${BASE_URL}/admin`);
    assert.equal(resAdmin.status, 200, "Admin /admin should return 200 OK");

    const resChat = await fetch(`${BASE_URL}/b/apex-realty-staging`);
    assert.equal(resChat.status, 200, "Chat route /b/:slug should return 200 OK");

    recordResult(1, "Public SPA Routes", true, "Root, /admin, and /b/:slug respond HTTP 200");
  } catch (err) {
    recordResult(1, "Public SPA Routes", false, err.message);
  }

  // -------------------------------------------------------------
  // TEST 2: Admin Auth Security
  // -------------------------------------------------------------
  console.log("\n--- TEST 2: Admin Authentication Hardening ---");
  try {
    const noAuth = await fetch(`${BASE_URL}/api/admin/overview`);
    assert.equal(noAuth.status, 401, "Overview without auth must return 401");

    const badAuth = await fetch(`${BASE_URL}/api/admin/overview`, {
      headers: { Authorization: "Bearer wrong-token-12345" },
    });
    assert.equal(badAuth.status, 401, "Overview with bad token must return 401");

    const goodAuth = await fetch(`${BASE_URL}/api/admin/overview`, {
      headers: adminHeaders,
    });
    assert.equal(goodAuth.status, 200, "Overview with valid token must return 200");
    const overview = await goodAuth.json();
    assert.ok(typeof overview.activeBusinesses === "number", "Overview contains activeBusinesses");

    recordResult(
      2,
      "Admin Auth Hardening",
      true,
      `Unauthenticated blocked (401), Authorized OK (200, ${overview.activeBusinesses} active biz)`,
    );
  } catch (err) {
    recordResult(2, "Admin Auth Hardening", false, err.message);
  }

  // -------------------------------------------------------------
  // TEST 3: Multi-Business Onboarding via D1
  // -------------------------------------------------------------
  console.log("\n--- TEST 3: Onboarding 2 Independent Businesses to D1 ---");
  const suffix = Date.now().toString().slice(-4);
  const biz1Slug = `apex-realty-${suffix}`;
  const biz2Slug = `smile-dental-${suffix}`;
  let biz1Id = null;
  let biz2Id = null;

  try {
    // Create Business 1 (Apex Realty)
    const res1 = await fetch(`${BASE_URL}/api/admin/businesses`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        name: "Apex Luxury Realty Staging",
        slug: biz1Slug,
        category: "real_estate",
        templateId: "real_estate",
        googleSheetId: "1TestApexSheet_StagingIsolated_AAA111",
      }),
    });
    assert.equal(res1.status, 201, "Business 1 created 201");
    const data1 = await res1.json();
    biz1Id = data1.business.id;
    assert.ok(biz1Id, "Business 1 must have an ID");

    // Create Business 2 (Smile Dental)
    const res2 = await fetch(`${BASE_URL}/api/admin/businesses`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        name: "Smile Dental Clinic Staging",
        slug: biz2Slug,
        category: "dental",
        templateId: "dental",
        googleSheetId: "1TestDentalSheet_StagingIsolated_BBB222",
      }),
    });
    assert.equal(res2.status, 201, "Business 2 created 201");
    const data2 = await res2.json();
    biz2Id = data2.business.id;
    assert.ok(biz2Id, "Business 2 must have an ID");

    // Verify list in D1
    const listRes = await fetch(`${BASE_URL}/api/admin/businesses`, { headers: adminHeaders });
    assert.equal(listRes.status, 200);
    const list = await listRes.json();
    assert.ok(
      list.some((b) => b.id === biz1Id),
      "Business 1 present in D1 list",
    );
    assert.ok(
      list.some((b) => b.id === biz2Id),
      "Business 2 present in D1 list",
    );

    recordResult(
      3,
      "Multi-Business Onboarding (D1)",
      true,
      `Created ${biz1Slug} (${biz1Id}) and ${biz2Slug} (${biz2Id})`,
    );
  } catch (err) {
    recordResult(3, "Multi-Business Onboarding (D1)", false, err.message);
  }

  // -------------------------------------------------------------
  // TEST 4: Customer Session Initiation & Signing
  // -------------------------------------------------------------
  console.log("\n--- TEST 4: Independent Customer Session Handshakes ---");
  let session1 = null;
  let session2 = null;

  try {
    const s1Res = await fetch(`${BASE_URL}/api/b/${biz1Slug}/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "staging-test-apex" }),
    });
    assert.equal(s1Res.status, 200, "Session 1 created 200");
    session1 = await s1Res.json();
    assert.ok(session1.sessionId.includes(biz1Id), "Session 1 ID encodes Business 1 ID");
    assert.ok(session1.sessionToken, "Session 1 must have signed token");
    assert.equal(session1.business.identity.name, "Apex Luxury Realty Staging");

    const s2Res = await fetch(`${BASE_URL}/api/b/${biz2Slug}/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "staging-test-dental" }),
    });
    assert.equal(s2Res.status, 200, "Session 2 created 200");
    session2 = await s2Res.json();
    assert.ok(session2.sessionId.includes(biz2Id), "Session 2 ID encodes Business 2 ID");
    assert.ok(session2.sessionToken, "Session 2 must have signed token");
    assert.equal(session2.business.identity.name, "Smile Dental Clinic Staging");

    assert.notEqual(session1.sessionId, session2.sessionId, "Sessions must be distinct");
    assert.notEqual(session1.sessionToken, session2.sessionToken, "Tokens must be distinct");

    recordResult(
      4,
      "Session Handshake & Signing",
      true,
      `Distinct sessions & cryptographic tokens generated`,
    );
  } catch (err) {
    recordResult(4, "Session Handshake & Signing", false, err.message);
  }

  // -------------------------------------------------------------
  // TEST 5: Security Boundary (Negative Penetration)
  // -------------------------------------------------------------
  console.log("\n--- TEST 5: Cross-Tenant Security Boundary ---");
  try {
    // Attempt to access Business 2's DO using Business 1's token
    const crossRes = await fetch(
      `${BASE_URL}/agents/chat-agent/${session2.sessionId}?token=${session1.sessionToken}`,
    );
    assert.ok(
      crossRes.status === 401 || crossRes.status === 403,
      `Cross-tenant token reuse must be rejected with 401/403 (got ${crossRes.status})`,
    );

    // Attempt direct access to CRM coordinator
    const directCrm = await fetch(`${BASE_URL}/agents/chat-agent/crm~${biz1Id}`);
    assert.ok(
      directCrm.status === 401 || directCrm.status === 403,
      `Direct CRM coordinator access must be rejected with 401/403 (got ${directCrm.status})`,
    );

    recordResult(
      5,
      "Cross-Tenant Security Boundary",
      true,
      "Cross-session token reuse and direct coordinator invocation blocked",
    );
  } catch (err) {
    recordResult(5, "Cross-Tenant Security Boundary", false, err.message);
  }

  // -------------------------------------------------------------
  // TEST 6: Real-time Suspension & Immediate Edge Enforcement
  // -------------------------------------------------------------
  console.log("\n--- TEST 6: Real-Time Suspension & Reactivation ---");
  try {
    // 1. Pause Business 1
    const pauseRes = await fetch(`${BASE_URL}/api/admin/businesses/${biz1Id}/status`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ status: "paused" }),
    });
    assert.equal(pauseRes.status, 200, "Pause status update must return 200");

    // 2. Try creating session for Business 1 -> Must be rejected with 503
    const pausedSession = await fetch(`${BASE_URL}/api/b/${biz1Slug}/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    assert.equal(pausedSession.status, 503, "Paused business must return 503 Service Unavailable");
    const pauseBody = await pausedSession.json();
    assert.ok(pauseBody.message?.includes("paused"), "Error message clarifies business is paused");

    // 3. Verify Business 2 is COMPLETELY UNAFFECTED (HTTP 200)
    const dentalActive = await fetch(`${BASE_URL}/api/b/${biz2Slug}/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    assert.equal(dentalActive.status, 200, "Business 2 must remain fully active (200 OK)");

    // 4. Reactivate Business 1 back to active
    const unpauseRes = await fetch(`${BASE_URL}/api/admin/businesses/${biz1Id}/status`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ status: "active" }),
    });
    assert.equal(unpauseRes.status, 200, "Reactivate status update must return 200");

    // 5. Verify Business 1 session creation succeeds again
    const resumedSession = await fetch(`${BASE_URL}/api/b/${biz1Slug}/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    assert.equal(resumedSession.status, 200, "Resumed business must allow sessions again (200 OK)");

    recordResult(
      6,
      "Suspension & Reactivation",
      true,
      "Immediate 503 rejection when paused, unpaused cleanly, zero cross-tenant impact",
    );
  } catch (err) {
    recordResult(6, "Suspension & Reactivation", false, err.message);
  }

  // -------------------------------------------------------------
  // TEST 7: Strict CRM Connection Checks (No False Positives)
  // -------------------------------------------------------------
  console.log("\n--- TEST 7: Strict Google Sheets CRM Validation ---");
  try {
    const crmTest1 = await fetch(`${BASE_URL}/api/admin/businesses/${biz1Id}/test-crm`, {
      method: "POST",
      headers: adminHeaders,
    });
    const crmData1 = await crmTest1.json();

    const crmTest2 = await fetch(`${BASE_URL}/api/admin/businesses/${biz2Id}/test-crm`, {
      method: "POST",
      headers: adminHeaders,
    });
    const crmData2 = await crmTest2.json();

    // Verify neither reported a false positive 200 OK
    assert.equal(crmData1.verified, false, "Placeholder Sheet A must not report verified: true");
    assert.equal(crmData2.verified, false, "Placeholder Sheet B must not report verified: true");
    assert.ok(
      crmTest1.status === 400 || crmTest1.status === 503,
      "Must return descriptive error code (400 or 503)",
    );
    assert.ok(
      crmTest2.status === 400 || crmTest2.status === 503,
      "Must return descriptive error code (400 or 503)",
    );

    recordResult(
      7,
      "Strict CRM Validation",
      true,
      `Zero false-positives: Sheet 1 returned ${crmTest1.status} (${crmData1.code || crmData1.error}), Sheet 2 returned ${crmTest2.status} (${crmData2.code || crmData2.error})`,
    );
  } catch (err) {
    recordResult(7, "Strict CRM Validation", false, err.message);
  }

  // -------------------------------------------------------------
  // TEST 8: Live Durable Object RPC via WebSocket
  // -------------------------------------------------------------
  console.log("\n--- TEST 8: Live Durable Object RPC (getLeadState) ---");
  try {
    const wsUrl =
      BASE_URL.replace(/^http/, "ws") +
      `/agents/chat-agent/${session1.sessionId}?token=${session1.sessionToken}`;
    const ws = new WebSocket(wsUrl);

    const leadState = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error("DO WebSocket RPC timeout after 10s"));
      }, 10000);

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: "rpc",
            id: "rpc-lead-1",
            method: "getLeadState",
            args: [],
          }),
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "rpc" && msg.id === "rpc-lead-1") {
            clearTimeout(timer);
            ws.close();
            resolve(msg.result);
          }
        } catch (e) {
          // ignore non-json
        }
      };

      ws.onerror = (err) => {
        clearTimeout(timer);
        reject(err);
      };
    });

    assert.ok(leadState, "LeadState object returned from DO");
    assert.equal(leadState.stage, "ENGAGE", "Initial stage must be ENGAGE");
    assert.ok(typeof leadState.leadScore === "number", "Lead score is numeric");

    recordResult(
      8,
      "Live DO WebSocket RPC",
      true,
      `Connected to Cloudflare DO; stage=${leadState.stage}, score=${leadState.leadScore}`,
    );
  } catch (err) {
    recordResult(8, "Live DO WebSocket RPC", false, err.message);
  }

  // -------------------------------------------------------------
  // TEST 9: Controlled Concurrency & Latency Measurement
  // -------------------------------------------------------------
  console.log("\n--- TEST 9: Controlled Concurrency & Latency ---");
  try {
    const start = Date.now();
    const count = 10;
    const promises = Array.from({ length: count }, async (_, i) => {
      const reqStart = Date.now();
      const res = await fetch(`${BASE_URL}/api/b/${biz1Slug}/session`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ref: `concurrency-test-${i}` }),
      });
      const dur = Date.now() - reqStart;
      return { status: res.status, dur };
    });

    const latencies = await Promise.all(promises);
    const totalTime = Date.now() - start;
    const avgLatency = (latencies.reduce((sum, l) => sum + l.dur, 0) / count).toFixed(1);
    const all200 = latencies.every((l) => l.status === 200);

    assert.ok(all200, "All concurrent session requests must succeed (200 OK)");

    recordResult(
      9,
      "Concurrency & Latency",
      true,
      `${count} concurrent handshakes in ${totalTime}ms (avg ${avgLatency}ms/req, 100% 200 OK)`,
    );
  } catch (err) {
    recordResult(9, "Concurrency & Latency", false, err.message);
  }

  // -------------------------------------------------------------
  // TEST 10: Real AI Conversation via Cloudflare DO & Workers AI
  // -------------------------------------------------------------
  console.log("\n--- TEST 10: Real AI Conversation via Cloudflare DO & Workers AI ---");
  try {
    const wsUrl =
      BASE_URL.replace(/^http/, "ws") +
      `/agents/chat-agent/${session1.sessionId}?token=${session1.sessionToken}`;
    const ws = new WebSocket(wsUrl);

    const chatResponse = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error("AI Chat response timeout after 25s"));
      }, 25000);

      const requestId = "chat-req-" + Date.now();
      let aggregatedText = "";
      let metadata = null;

      ws.onopen = () => {
        // Wait for cf_agent_identity before sending chat turn
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "cf_agent_identity") {
            const payload = {
              id: requestId,
              type: "cf_agent_use_chat_request",
              init: {
                method: "POST",
                body: JSON.stringify({
                  messages: [
                    {
                      id: "msg-user-1",
                      role: "user",
                      parts: [
                        {
                          type: "text",
                          text: "Hi! I am looking for a 3-bedroom luxury apartment in downtown with a budget of 1.5M. My name is Alex and my email is alex.tester@example.com.",
                        },
                      ],
                    },
                  ],
                }),
              },
            };
            ws.send(JSON.stringify(payload));
          } else if (msg.type === "cf_agent_use_chat_response" && msg.id === requestId) {
            if (msg.error) {
              clearTimeout(timer);
              ws.close();
              reject(new Error(`Chat error from worker: ${msg.body || msg.error}`));
              return;
            }
            if (msg.body) {
              try {
                const parsed = JSON.parse(msg.body);
                if (parsed.type === "text-delta" && parsed.delta) {
                  aggregatedText += parsed.delta;
                }
                if (parsed.type === "data-ai-metadata" && parsed.data) {
                  metadata = parsed.data;
                }
              } catch {
                if (msg.body.includes("text-delta")) {
                  aggregatedText += msg.body;
                }
              }
            }
            if (msg.done) {
              clearTimeout(timer);
              ws.close();
              resolve({ text: aggregatedText, metadata });
            }
          }
        } catch (e) {
          // ignore parsing error for individual frames
        }
      };

      ws.onerror = (err) => {
        clearTimeout(timer);
        reject(err);
      };
    });

    assert.ok(chatResponse.text && chatResponse.text.length > 10, "AI response must not be empty");
    console.log(`   [AI Message Output]: "${chatResponse.text.slice(0, 150)}..."`);
    console.log(
      `   [AI Metadata]: Provider=${chatResponse.metadata?.provider || "cf"}, Model=${chatResponse.metadata?.model || "glm-4.7-flash"}`,
    );

    recordResult(
      10,
      "Real AI Conversation (Workers AI)",
      true,
      `Generated ${chatResponse.text.length} chars (Provider: ${chatResponse.metadata?.provider || "cloudflare"})`,
    );
  } catch (err) {
    recordResult(10, "Real AI Conversation (Workers AI)", false, err.message);
  }

  // -------------------------------------------------------------
  // Summary
  // -------------------------------------------------------------
  console.log("\n=================================================================");
  console.log("CLOUDFLARE STAGING VERIFICATION REPORT SUMMARY");
  console.log("=================================================================");
  const allPassed = results.every((r) => r.passed);
  results.forEach((r) => {
    console.log(`${r.passed ? "✅ PASS" : "❌ FAIL"} - Step ${r.step}: ${r.name}`);
    if (r.detail) console.log(`         ${r.detail}`);
  });
  console.log("=================================================================");
  console.log(`FINAL RESULT: ${allPassed ? "ALL TESTS PASSED 🎉" : "FAILURES DETECTED"}`);
  console.log("=================================================================\n");

  if (!allPassed) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Unhandled error in staging test runner:", err);
  process.exit(1);
});
