import fs from "fs";

const STAGING_URL =
  "https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev";
const token = fs.readFileSync(".staging_admin_token", "utf-8").trim();

async function check() {
  const loginRes = await fetch(`${STAGING_URL}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  const cookie = loginRes.headers.get("set-cookie").split(";")[0];

  // Use a dedicated staging test business: bench-ai-8540 (biz_a9fa1ea0427f4f48)
  const testBizId = "biz_a9fa1ea0427f4f48";

  console.log("--- Step 1: Update config with dummy Sheet ID (real format, unshared) ---");
  const updateRes = await fetch(`${STAGING_URL}/api/admin/businesses/${testBizId}/config`, {
    method: "POST",
    headers: {
      Cookie: cookie,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      crm: {
        provider: "sheets",
        spreadsheetId: "1AbCdEfGhIjKlMnOpQrStUvWxYz_1234567890",
        leadsTab: "Leads",
        eventsTab: "Sales Events",
        maxRows: 1000,
      },
    }),
  });
  console.log("Update config status:", updateRes.status);

  console.log("\n--- Step 2: Trigger real CRM test ---");
  const res = await fetch(`${STAGING_URL}/api/admin/businesses/${testBizId}/test-crm`, {
    method: "POST",
    headers: { Cookie: cookie },
  });
  console.log("CRM Test Status:", res.status);
  const body = await res.json();
  console.log("CRM Test Response:", body);
}

check().catch(console.error);
