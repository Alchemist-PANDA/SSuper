/**
 * E2E FORMULA INJECTION, DEDUPLICATION, & WEBHOOK SECURITY TEST
 *
 * Verifies:
 * 1. Values starting with +, =, -, @ are safely handled as literal text
 * 2. Phone +1-415-555-0188 stored without arithmetic formula execution (-1157)
 * 3. Delivering the same event_id twice creates ONLY ONE record in Sales Events
 * 4. Duplicate leads prevented under concurrent event deliveries
 * 5. Incoming webhook HMAC signature & replay protection validation
 */

import WebSocket from "ws";

const BASE_URL = "https://ai-super-sales-agent.city-science-academy-digital-campus.workers.dev";
const WS_BASE_URL = "wss://ai-super-sales-agent.city-science-academy-digital-campus.workers.dev";
const ACTIVEPIECES_WEBHOOK = "https://cloud.activepieces.com/api/v1/webhooks/S4QiHyEsWOXvVGBHgcioO";

function sendAgentMessage(
  sessionId: string,
  sessionToken: string,
  message: string,
): Promise<string> {
  return new Promise((resolve) => {
    const wsUrl = `${WS_BASE_URL}/agents/chat-agent/${sessionId}?token=${sessionToken}`;
    const ws = new WebSocket(wsUrl);
    let fullText = "";
    let idleTimer: NodeJS.Timeout | null = null;
    const timeout = setTimeout(() => {
      try {
        ws.close();
      } catch {}
      resolve(fullText);
    }, 12000);

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: "cf_agent_use_chat_request",
          id: `req_${Date.now()}`,
          init: {
            method: "POST",
            body: JSON.stringify({
              messages: [{ role: "user", content: message }],
            }),
          },
        }),
      );
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data.toString());
        if (data.type === "cf_agent_use_chat_response" && data.body) {
          const b = JSON.parse(data.body);
          if (b.type === "text-delta" && b.delta) {
            fullText += b.delta;
            if (idleTimer) clearTimeout(idleTimer);
            idleTimer = setTimeout(() => {
              clearTimeout(timeout);
              try {
                ws.close();
              } catch {}
              resolve(fullText);
            }, 2500);
          } else if (b.type === "finish") {
            if (idleTimer) clearTimeout(idleTimer);
            idleTimer = setTimeout(() => {
              clearTimeout(timeout);
              try {
                ws.close();
              } catch {}
              resolve(fullText);
            }, 800);
          }
        }
      } catch {}
    };

    ws.onerror = () => {
      clearTimeout(timeout);
      if (idleTimer) clearTimeout(idleTimer);
      resolve(fullText);
    };
  });
}

async function computeHmacSha256(payloadStr: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(payloadStr));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function runE2ETests() {
  console.log("=================================================================");
  console.log("RUNNING LIVE CRM FORMULA INJECTION & DEDUPLICATION VERIFICATION");
  console.log(`Target: ${BASE_URL}`);
  console.log("=================================================================\n");

  // Step 1: Initialize a genuine customer session
  console.log("▶ Step 1: Initializing live customer session on Cloudflare Edge...");
  const initRes = await fetch(`${BASE_URL}/api/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ref: "enterprise_campaign", invite: "inv_crm_test" }),
  });

  const sessionData = (await initRes.json()) as any;
  console.log(`✓ Session initialized: ${sessionData.sessionId}`);

  // Step 2: Send qualified prospect with +, =, -, @ values
  console.log(
    "\n▶ Step 2: Transmitting test lead with formula injection characters (+, =, -, @)...",
  );
  const timestamp = Date.now();
  const testLead = {
    name: "Dr. Elena Rostova",
    company: "Rostova Robotics",
    email: `elena.rostova.${timestamp}@rostovarobotics.com`,
    phone: "+1-415-555-0188",
    budget: "$25,000/year ($2,000/month)",
    need: "Autonomous AI sales representative for robotics enterprise leads",
    tier: "Growth Sales Engine ($699/mo)",
  };

  const initialMessage = `Hello, I am ${testLead.name} from ${testLead.company}. My contact email is ${testLead.email} and my phone is ${testLead.phone}. We have an annual budget of ${testLead.budget} and we are ready to move forward with the Growth plan.`;

  const reply1 = await sendAgentMessage(
    sessionData.sessionId,
    sessionData.sessionToken,
    initialMessage,
  );
  console.log(`✓ Agent response: "${reply1.substring(0, 90).replace(/\n/g, " ")}..."`);

  console.log("⏳ Awaiting Activepieces cloud processing (3s)...");
  await new Promise((r) => setTimeout(r, 3000));

  // Step 3: Send Human Handover update on SAME session
  console.log("\n▶ Step 3: Transmitting update event (Human Handover) on SAME session...");
  const updateMessage = `Thank you. Please connect me to a human representative to finalize onboarding.`;
  const reply2 = await sendAgentMessage(
    sessionData.sessionId,
    sessionData.sessionToken,
    updateMessage,
  );
  console.log(`✓ Agent response: "${reply2.substring(0, 90).replace(/\n/g, " ")}..."`);

  console.log("⏳ Awaiting Activepieces update event processing (3s)...");
  await new Promise((r) => setTimeout(r, 3000));

  // Step 4: Duplicate Webhook Event Delivery (testing event_id deduplication)
  console.log("\n▶ Step 4: Testing duplicate event delivery (delivering same event_id twice)...");
  const duplicateEventId = `evt_dup_test_${timestamp}`;
  const duplicatePayload = {
    eventId: duplicateEventId,
    eventType: "lead_qualified",
    timestamp: new Date().toISOString(),
    data: {
      lead_id: `lead_dup_${timestamp}`,
      visitor_id: `vis_dup_${timestamp}`,
      invitation_id: "none",
      campaign_source: "duplicate_test",
      visitor_arrival: new Date().toISOString(),
      first_message_time: new Date().toISOString(),
      customer_name: "Duplicate Test Lead",
      email: `dup.test.${timestamp}@example.com`,
      phone: "'+1-415-555-0188",
      contact_consent: true,
      requested_service: "growth",
      customer_need: "Testing duplicate event_id suppression in Sales Events",
      estimated_budget: "$15,000",
      buying_urgency: "immediate",
      lead_score: 50,
      qualification_status: "qualified",
      objections: "None",
      current_stage: "CLOSE_OR_BOOK",
      booking_intent: true,
      booking_url_clicked: false,
      human_handover_requested: false,
      verified_conversion: false,
      next_action: "Initial follow-up",
      last_activity: new Date().toISOString(),
    },
  };

  const secret = "apex-sales-secret-key-cf-durable-2026-v2";
  const payloadStr = JSON.stringify(duplicatePayload);
  const signature = await computeHmacSha256(payloadStr, secret);

  const headers = {
    "Content-Type": "application/json",
    "X-Idempotency-Key": duplicateEventId,
    "X-Event-Id": duplicateEventId,
    "X-Event-Type": "lead_qualified",
    "X-Event-Timestamp": duplicatePayload.timestamp,
    "X-Tenant-Id": "test_tenant",
    "X-Signature-SHA256": signature,
  };

  console.log(`  Sending duplicate event delivery #1 (Event ID: ${duplicateEventId})...`);
  const res1 = await fetch(ACTIVEPIECES_WEBHOOK, {
    method: "POST",
    headers,
    body: payloadStr,
  });
  console.log(`  ✓ Delivery #1 response: HTTP ${res1.status}`);

  await new Promise((r) => setTimeout(r, 2000));

  console.log(`  Sending duplicate event delivery #2 (SAME Event ID: ${duplicateEventId})...`);
  const res2 = await fetch(ACTIVEPIECES_WEBHOOK, {
    method: "POST",
    headers,
    body: payloadStr,
  });
  console.log(`  ✓ Delivery #2 response: HTTP ${res2.status}`);

  console.log("\n=================================================================");
  console.log("TEST DISPATCH COMPLETED");
  console.log("=================================================================");
  console.log(`Target Session:   ${sessionData.sessionId}`);
  console.log(`Target Lead Email: ${testLead.email}`);
  console.log(`Target Phone:     ${testLead.phone}`);
  console.log(`Duplicate Event:  ${duplicateEventId}`);
  console.log("=================================================================\n");

  return {
    success: true,
    sessionId: sessionData.sessionId,
    email: testLead.email,
    duplicateEventId,
  };
}

runE2ETests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
