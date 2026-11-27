import fs from "fs";

const STAGING_URL =
  "https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev";
const token = fs.readFileSync(".staging_admin_token", "utf-8").trim();

async function runTests() {
  console.log("--- TEST 1: Unauthenticated request ---");
  let res = await fetch(`${STAGING_URL}/api/admin/overview`);
  console.log("Status:", res.status, res.status === 401 ? "PASS (401 Unauthorized)" : "FAIL");

  console.log("\n--- TEST 2: Query param token attempt (Must be rejected) ---");
  res = await fetch(`${STAGING_URL}/api/admin/overview?token=${encodeURIComponent(token)}`);
  console.log(
    "Status:",
    res.status,
    res.status === 401 ? "PASS (Query param ignored -> 401)" : "FAIL",
  );

  console.log("\n--- TEST 3: Invalid token login attempt ---");
  res = await fetch(`${STAGING_URL}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: "wrong-token-value-12345" }),
  });
  console.log("Status:", res.status, res.status === 401 ? "PASS (401 Unauthorized)" : "FAIL");

  console.log("\n--- TEST 4: Valid login via POST /api/admin/login ---");
  res = await fetch(`${STAGING_URL}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  console.log("Status:", res.status, res.status === 200 ? "PASS (200 OK)" : "FAIL");
  const cookieHeader = res.headers.get("set-cookie");
  console.log("Set-Cookie present:", Boolean(cookieHeader));
  console.log("Cookie has HttpOnly:", cookieHeader ? cookieHeader.includes("HttpOnly") : false);
  console.log("Cookie has Secure:", cookieHeader ? cookieHeader.includes("Secure") : false);
  console.log(
    "Cookie has SameSite=Lax:",
    cookieHeader ? cookieHeader.includes("SameSite=Lax") : false,
  );

  const cookieVal = cookieHeader ? cookieHeader.split(";")[0] : "";

  console.log("\n--- TEST 5: Access protected route with session cookie ---");
  res = await fetch(`${STAGING_URL}/api/admin/overview`, {
    headers: { Cookie: cookieVal },
  });
  console.log(
    "Status:",
    res.status,
    res.status === 200 ? "PASS (200 OK with session cookie)" : "FAIL",
  );
  if (res.status === 200) {
    const data = await res.json();
    console.log("Overview returned totalBusinesses:", data.totalBusinesses);
  }

  console.log("\n--- TEST 6: Logout via POST /api/admin/logout ---");
  res = await fetch(`${STAGING_URL}/api/admin/logout`, {
    method: "POST",
    headers: { Cookie: cookieVal },
  });
  console.log("Status:", res.status, res.status === 200 ? "PASS (200 OK)" : "FAIL");
  const logoutCookie = res.headers.get("set-cookie");
  console.log(
    "Cleared cookie header has Max-Age=0:",
    logoutCookie ? logoutCookie.includes("Max-Age=0") : false,
  );

  console.log("\n--- TEST 7: Access protected route after logout ---");
  res = await fetch(`${STAGING_URL}/api/admin/overview`, {
    headers: { Cookie: "apex_admin_session=deleted" },
  });
  console.log("Status:", res.status, res.status === 401 ? "PASS (401 Unauthorized)" : "FAIL");
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
