import fs from "fs";
import assert from "node:assert/strict";

const STAGING_URL =
  "https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev";
const token = fs.readFileSync(".staging_admin_token", "utf-8").trim();

const SHEET_A = "1qK71oqwmZoyoHDVeQbXdMfDEZ7ZaUWB8Grvf1FzTXGo";
const SHEET_B = "1KxAT5jNce4ghfExFcmrS9gRdwf0CtITHxIWYJtPTS-I";

async function main() {
  console.log("=== STEP 1: Admin Login ===");
  const loginRes = await fetch(`${STAGING_URL}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  assert.equal(loginRes.status, 200, "Admin login failed");
  const cookie = loginRes.headers.get("set-cookie").split(";")[0];
  console.log("Admin login: SUCCESS (Session cookie received)");

  console.log(
    "\n=== STEP 2: Configure Spreadsheet A for Apex Luxury Realty (prod-realty-0696) ===",
  );
  let updateRes = await fetch(`${STAGING_URL}/api/admin/businesses/prod-realty-0696`, {
    method: "PUT",
    headers: {
      Cookie: cookie,
      "Content-Type": "application/json",
      "X-Apex-Admin-CSRF": "1",
      Origin: STAGING_URL,
    },
    body: JSON.stringify({
      crm: {
        provider: "sheets",
        spreadsheetId: SHEET_A,
        leadsTab: "Leads",
        eventsTab: "Sales Events",
        maxRows: 1000,
      },
    }),
  });
  console.log("Update Apex Realty status:", updateRes.status);
  assert.equal(updateRes.status, 200, "Failed to update Apex Realty config");
  let updateData = await updateRes.json();
  console.log(
    "Apex Realty updated to version:",
    updateData.version,
    "with Google Sheet:",
    updateData.crm.spreadsheetId,
  );

  console.log(
    "\n=== STEP 3: Configure Spreadsheet B for Radiant Smile Dental (prod-dental-0696) ===",
  );
  updateRes = await fetch(`${STAGING_URL}/api/admin/businesses/prod-dental-0696`, {
    method: "PUT",
    headers: {
      Cookie: cookie,
      "Content-Type": "application/json",
      "X-Apex-Admin-CSRF": "1",
      Origin: STAGING_URL,
    },
    body: JSON.stringify({
      crm: {
        provider: "sheets",
        spreadsheetId: SHEET_B,
        leadsTab: "Leads",
        eventsTab: "Sales Events",
        maxRows: 1000,
      },
    }),
  });
  console.log("Update Smile Dental status:", updateRes.status);
  assert.equal(updateRes.status, 200, "Failed to update Smile Dental config");
  updateData = await updateRes.json();
  console.log(
    "Smile Dental updated to version:",
    updateData.version,
    "with Google Sheet:",
    updateData.crm.spreadsheetId,
  );

  console.log("\n=== STEP 4: Live Staging Edge CRM Connection Test for Apex Realty ===");
  let testCrmRes = await fetch(`${STAGING_URL}/api/admin/businesses/prod-realty-0696/test-crm`, {
    method: "POST",
    headers: {
      Cookie: cookie,
      "Content-Type": "application/json",
      "X-Apex-Admin-CSRF": "1",
      Origin: STAGING_URL,
    },
  });
  console.log("Test CRM status:", testCrmRes.status);
  assert.equal(testCrmRes.status, 200, "Test CRM failed for Apex Realty");
  let testCrmData = await testCrmRes.json();
  console.log("Apex Realty CRM Inspection Response:", testCrmData);
  assert.equal(testCrmData.verified, true);
  assert.equal(testCrmData.spreadsheetId, SHEET_A);
  assert.ok(testCrmData.existingLeadsCount >= 1);
  assert.ok(testCrmData.existingEventsCount >= 1);

  console.log("\n=== STEP 5: Live Staging Edge CRM Connection Test for Smile Dental ===");
  testCrmRes = await fetch(`${STAGING_URL}/api/admin/businesses/prod-dental-0696/test-crm`, {
    method: "POST",
    headers: {
      Cookie: cookie,
      "Content-Type": "application/json",
      "X-Apex-Admin-CSRF": "1",
      Origin: STAGING_URL,
    },
  });
  console.log("Test CRM status:", testCrmRes.status);
  assert.equal(testCrmRes.status, 200, "Test CRM failed for Smile Dental");
  testCrmData = await testCrmRes.json();
  console.log("Smile Dental CRM Inspection Response:", testCrmData);
  assert.equal(testCrmData.verified, true);
  assert.equal(testCrmData.spreadsheetId, SHEET_B);
  assert.ok(testCrmData.existingLeadsCount >= 1);
  assert.ok(testCrmData.existingEventsCount >= 1);

  console.log("\n✔ Live Control Center CRM Integration & Edge Verification 100% COMPLETE!");
}

main().catch((err) => {
  console.error("FAILED:", err);
  process.exit(1);
});
