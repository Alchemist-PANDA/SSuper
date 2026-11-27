/**
 * GRAFANA k6 LOAD TESTING SCRIPT — AI SUPER SALES AGENT X
 *
 * Target: 20, 50, 100, 150, 200 concurrent active customer sessions
 * across 10 independent businesses.
 *
 * Usage:
 *   k6 run tests/k6_load_test.js
 *   k6 run --vus 50 --duration 1m tests/k6_load_test.js
 *   k6 run --vus 100 --duration 2m tests/k6_load_test.js
 *   k6 run --vus 200 --duration 3m tests/k6_load_test.js
 */

import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Trend } from "k6/metrics";

// Custom metrics
const sessionCreationLatency = new Trend("session_creation_duration_ms");
const chatLatency = new Trend("chat_request_duration_ms");
const successfulSessions = new Counter("successful_sessions");
const failedSessions = new Counter("failed_sessions");
const crossTenantViolations = new Counter("cross_tenant_violations");

const BASE_URL = __ENV.TARGET_URL || "http://127.0.0.1:5173";

// 10 Independent Business Slugs
const TENANTS = [
  "apex-realty",
  "smile-dental",
  "omniscale-agency",
  "cloudmetrics-saas",
  "codemasters-academy",
  "prestige-motors",
  "zenith-fitness",
  "solaris-legal",
  "nova-wealth",
  "paws-claws-vet",
];

// Stages ramping up from 20 -> 50 -> 100 -> 150 -> 200 sessions
export const options = {
  stages: [
    { duration: "20s", target: 20 }, // Ramp to 20 VUs
    { duration: "30s", target: 50 }, // Ramp to 50 VUs
    { duration: "40s", target: 100 }, // Ramp to 100 VUs
    { duration: "40s", target: 150 }, // Ramp to 150 VUs
    { duration: "40s", target: 200 }, // Peak at 200 VUs
    { duration: "20s", target: 0 }, // Ramp-down
  ],
  thresholds: {
    http_req_failed: ["rate<0.01"], // Less than 1% failure
    http_req_duration: ["p(95)<1500"], // 95% of requests under 1.5s
    session_creation_duration_ms: ["p(95)<300"], // Fast session creation (<300ms)
    cross_tenant_violations: ["count==0"], // ZERO cross-tenant leaks allowed
  },
};

export default function () {
  // 1. Pick a tenant round-robin based on VU iteration
  const tenantSlug = TENANTS[(__VU + __ITER) % TENANTS.length];

  // 2. Step 1: Inbound Visitor Arrival (POST /api/b/:slug/session)
  const sessionStart = Date.now();
  const sessionPayload = JSON.stringify({
    ref: __ITER % 2 === 0 ? "whatsapp" : "direct",
    invite: `inv_vu_${__VU}_iter_${__ITER}`,
  });

  const sessionRes = http.post(`${BASE_URL}/api/b/${tenantSlug}/session`, sessionPayload, {
    headers: { "Content-Type": "application/json" },
  });

  sessionCreationLatency.add(Date.now() - sessionStart);

  const sessionOk = check(sessionRes, {
    "session status is 200": (r) => r.status === 200,
    "has valid sessionId": (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.sessionId && body.sessionId.startsWith("prospect~");
      } catch {
        return false;
      }
    },
    "welcome message returned": (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.welcomeMessage && body.welcomeMessage.length > 10;
      } catch {
        return false;
      }
    },
  });

  if (!sessionOk) {
    failedSessions.add(1);
    sleep(1);
    return;
  }

  successfulSessions.add(1);
  const sessionData = JSON.parse(sessionRes.body);

  // 3. Verify Tenant Isolation in Session
  if (!sessionData.sessionId.includes(tenantSlug) && !sessionData.sessionId.includes("biz_")) {
    crossTenantViolations.add(1);
  }

  // Realistic human reading delay (1 to 2 seconds)
  sleep(1 + Math.random());

  // 4. Negative Security Check: Attempt to use this token to access another business
  const otherTenantSlug = TENANTS[(__VU + 1) % TENANTS.length];
  const negativeRes = http.post(
    `${BASE_URL}/api/b/${otherTenantSlug}/session`,
    JSON.stringify({ ref: "attack" }),
    {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionData.sessionId}:${sessionData.sessionToken}`,
      },
    },
  );

  // The server must NOT restore another business's session under this business
  if (negativeRes.status === 200) {
    const negBody = JSON.parse(negativeRes.body);
    if (negBody.isReturning && negBody.sessionId === sessionData.sessionId) {
      crossTenantViolations.add(1);
    }
  }

  // Realistic pause between customer interactions
  sleep(1.5 + Math.random());
}
