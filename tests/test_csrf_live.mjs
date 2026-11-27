import fs from "fs";

const STAGING_URL =
  "https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev";
const token = fs.readFileSync(".staging_admin_token", "utf-8").trim();

async function runCsrfLiveTests() {
  console.log("--- Logging in to get admin session cookie ---");
  const loginRes = await fetch(`${STAGING_URL}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  const cookie = loginRes.headers.get("set-cookie").split(";")[0];
  console.log("Login status:", loginRes.status);

  console.log("\n--- Test 1: Cookie-auth POST WITHOUT anti-CSRF header (Must be 403) ---");
  let res = await fetch(`${STAGING_URL}/api/admin/businesses/biz_a9fa1ea0427f4f48/status`, {
    method: "POST",
    headers: {
      Cookie: cookie,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ status: "paused" }),
  });
  console.log("Status:", res.status, res.status === 403 ? "PASS (403 Forbidden)" : "FAIL");
  const body1 = await res.json();
  console.log("Body:", body1);

  console.log("\n--- Test 2: Cookie-auth POST with cross-origin Origin header (Must be 403) ---");
  res = await fetch(`${STAGING_URL}/api/admin/businesses/biz_a9fa1ea0427f4f48/status`, {
    method: "POST",
    headers: {
      Cookie: cookie,
      "Content-Type": "application/json",
      "X-Apex-Admin-CSRF": "1",
      Origin: "https://malicious-attacker-domain.com",
    },
    body: JSON.stringify({ status: "paused" }),
  });
  console.log("Status:", res.status, res.status === 403 ? "PASS (403 Forbidden)" : "FAIL");
  const body2 = await res.text();
  console.log("Body:", body2);

  console.log(
    "\n--- Test 3: Cookie-auth POST WITH anti-CSRF header & matching Origin (Must be 200) ---",
  );
  res = await fetch(`${STAGING_URL}/api/admin/businesses/biz_a9fa1ea0427f4f48/status`, {
    method: "POST",
    headers: {
      Cookie: cookie,
      "Content-Type": "application/json",
      "X-Apex-Admin-CSRF": "1",
      Origin: STAGING_URL,
    },
    body: JSON.stringify({ status: "active" }),
  });
  console.log("Status:", res.status, res.status === 200 ? "PASS (200 OK)" : "FAIL");

  console.log("\n--- Test 4: Bearer-token POST WITHOUT anti-CSRF header (Must be 200) ---");
  res = await fetch(`${STAGING_URL}/api/admin/businesses/biz_a9fa1ea0427f4f48/status`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ status: "active" }),
  });
  console.log("Status:", res.status, res.status === 200 ? "PASS (200 OK)" : "FAIL");
}

runCsrfLiveTests().catch(console.error);
