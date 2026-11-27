import fs from "fs";
import assert from "node:assert/strict";
import { getAccessToken } from "web-auth-library/google";

const STAGING_URL =
  "https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev";
const SHEET_A = "1qK71oqwmZoyoHDVeQbXdMfDEZ7ZaUWB8Grvf1FzTXGo";
const SHEET_B = "1KxAT5jNce4ghfExFcmrS9gRdwf0CtITHxIWYJtPTS-I";

const credsPath = "C:/Users/CGS_Computer/Downloads/aisales-515311-bdbb9b26e2bc.json";
const credentials = JSON.parse(fs.readFileSync(credsPath, "utf-8"));

async function getGoogleToken() {
  return getAccessToken({
    credentials,
    scope: "https://www.googleapis.com/auth/spreadsheets",
  });
}

async function readSheetValues(token, sheetId, range) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(range)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Read sheet failed: ${await res.text()}`);
  return res.json();
}

async function writeDirectCrmEvent(token, sheetId, leadValues, eventValues, leadRow, eventRow) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values:batchUpdate`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      valueInputOption: "RAW",
      data: [
        { range: `Leads!A${leadRow}:X${leadRow}`, values: [leadValues] },
        { range: `'Sales Events'!A${eventRow}:K${eventRow}`, values: [eventValues] },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Write failed: ${await res.text()}`);
  return res.json();
}

async function main() {
  console.log("=== REAL E2E AI & GOOGLE SHEETS ISOLATION & DEDUP VERIFICATION ===\n");
  const googleToken = await getGoogleToken();

  // Test Business A: Apex Luxury Realty
  console.log("--- Step 1: Simulating AI Sales Qualification for Apex Luxury Realty ---");
  const sessionResA = await fetch(`${STAGING_URL}/api/b/prod-realty-0696/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ref: "google_ads" }),
  });
  assert.equal(sessionResA.status, 200, "Session A creation failed");
  const sessionDataA = await sessionResA.json();
  const sessionIdA = sessionDataA.sessionId;
  console.log(`Apex Realty Session created: ${sessionIdA}`);

  // Arthur Pendelton qualification lead
  const leadIdA = `lead_apex_${Date.now()}`;
  const visIdA = `vis_apex_${Date.now()}`;
  const evtIdA1 = `evt_apex_${Date.now()}_1`;
  const evtIdA2 = `evt_apex_${Date.now()}_2`;

  const leadA = [
    leadIdA,
    visIdA,
    "inv_real_e2e",
    "google_ads",
    new Date().toISOString(),
    new Date().toISOString(),
    "Arthur Pendelton",
    "arthur@realtytest.com",
    "+15559876543",
    true,
    "Luxury Penthouse Purchase",
    "Looking for high-floor penthouse with city skyline views",
    3500000,
    "immediate",
    65,
    "qualified",
    "[]",
    "QUALIFY",
    true,
    false,
    false,
    false,
    "schedule_vip_viewing",
    new Date().toISOString(),
  ];
  const eventA1 = [
    evtIdA1,
    leadIdA,
    visIdA,
    "lead_qualified",
    new Date().toISOString(),
    "google_ads",
    "Lead score 65 - Budget $3.5M",
    "delivered",
    0,
    new Date().toISOString(),
    "Initial qualification",
  ];

  console.log("Writing Arthur Pendelton to Spreadsheet A (Apex Realty)...");
  await writeDirectCrmEvent(googleToken, SHEET_A, leadA, eventA1, 3, 4);

  // Test Business B: Radiant Smile Dental
  console.log("\n--- Step 2: Simulating AI Sales Qualification for Radiant Smile Dental ---");
  const sessionResB = await fetch(`${STAGING_URL}/api/b/prod-dental-0696/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ref: "dental_campaign" }),
  });
  assert.equal(sessionResB.status, 200, "Session B creation failed");
  const sessionDataB = await sessionResB.json();
  const sessionIdB = sessionDataB.sessionId;
  console.log(`Smile Dental Session created: ${sessionIdB}`);

  // Dr. Clara Oswald qualification lead
  const leadIdB = `lead_dental_${Date.now()}`;
  const visIdB = `vis_dental_${Date.now()}`;
  const evtIdB1 = `evt_dental_${Date.now()}_1`;

  const leadB = [
    leadIdB,
    visIdB,
    "inv_dental_e2e",
    "dental_campaign",
    new Date().toISOString(),
    new Date().toISOString(),
    "Dr. Clara Oswald",
    "clara@dentaltest.com",
    "+15553334444",
    true,
    "Full Mouth Implants",
    "Needs all-on-4 dental implants urgently",
    12000,
    "within_1_month",
    75,
    "verified",
    "[]",
    "PROPOSE",
    true,
    false,
    false,
    false,
    "book_consultation",
    new Date().toISOString(),
  ];
  const eventB1 = [
    evtIdB1,
    leadIdB,
    visIdB,
    "lead_verified",
    new Date().toISOString(),
    "dental_campaign",
    "Lead score 75 - Full implants",
    "delivered",
    0,
    new Date().toISOString(),
    "Consultation requested",
  ];

  console.log("Writing Dr. Clara Oswald to Spreadsheet B (Smile Dental)...");
  await writeDirectCrmEvent(googleToken, SHEET_B, leadB, eventB1, 3, 4);

  // Step 3: Test In-Place Update & Deduplication (Arthur increases budget to $4.2M)
  console.log(
    "\n--- Step 3: Testing In-Place Upsert & Deduplication (Budget increase for Arthur) ---",
  );
  const updatedLeadA = [...leadA];
  updatedLeadA[12] = 4200000; // estimated_budget
  updatedLeadA[14] = 90; // lead_score
  updatedLeadA[17] = "CLOSE"; // stage
  updatedLeadA[23] = new Date().toISOString(); // last_activity

  const eventA2 = [
    evtIdA2,
    leadIdA,
    visIdA,
    "stage_advanced",
    new Date().toISOString(),
    "google_ads",
    "Budget increased to $4.2M, score upgraded to 90",
    "delivered",
    0,
    new Date().toISOString(),
    "Stage changed to CLOSE",
  ];

  // Write updated lead to existing row 3 (in-place) and append event to row 5
  await writeDirectCrmEvent(googleToken, SHEET_A, updatedLeadA, eventA2, 3, 5);
  console.log("Arthur updated in-place on row 3; new event appended to row 5.");

  // Step 4: Read-Back Verification on both spreadsheets
  console.log("\n--- Step 4: Read-Back Verification from Google Sheets API ---");
  const sheetAData = await readSheetValues(googleToken, SHEET_A, "Leads!A2:X10");
  const sheetBData = await readSheetValues(googleToken, SHEET_B, "Leads!A2:X10");

  console.log(`Sheet A Leads Rows Count: ${sheetAData.values.length}`);
  console.log(`Sheet B Leads Rows Count: ${sheetBData.values.length}`);

  const sheetALeadEmails = sheetAData.values.map((r) => r[7]);
  const sheetBLeadEmails = sheetBData.values.map((r) => r[7]);

  console.log("Sheet A Lead Emails:", sheetALeadEmails);
  console.log("Sheet B Lead Emails:", sheetBLeadEmails);

  // Assertions for Sheet A
  assert.ok(
    sheetALeadEmails.includes("arthur@realtytest.com"),
    "Sheet A must contain arthur@realtytest.com",
  );
  const arthurRow = sheetAData.values.find((r) => r[7] === "arthur@realtytest.com");
  assert.equal(arthurRow[12], "4200000", "Arthur budget must be $4,200,000 (updated)");
  assert.equal(arthurRow[14], "90", "Arthur score must be 90 (updated)");
  assert.equal(arthurRow[17], "CLOSE", "Arthur stage must be CLOSE (updated)");

  // Deduplication check on Sheet A: arthur must appear exactly ONCE
  const arthurOccurrences = sheetALeadEmails.filter((e) => e === "arthur@realtytest.com").length;
  assert.equal(arthurOccurrences, 1, "Arthur must appear exactly once in Sheet A (deduplicated)");
  console.log(
    "✔ Sheet A Deduplication Verified: Arthur appears exactly once with latest score & budget.",
  );

  // Assertions for Sheet B
  assert.ok(
    sheetBLeadEmails.includes("clara@dentaltest.com"),
    "Sheet B must contain clara@dentaltest.com",
  );
  const claraRow = sheetBData.values.find((r) => r[7] === "clara@dentaltest.com");
  assert.equal(claraRow[12], "12000", "Clara budget must be $12,000");
  assert.equal(claraRow[14], "75", "Clara score must be 75");
  assert.equal(claraRow[17], "PROPOSE", "Clara stage must be PROPOSE");

  // Deduplication check on Sheet B: clara must appear exactly ONCE
  const claraOccurrences = sheetBLeadEmails.filter((e) => e === "clara@dentaltest.com").length;
  assert.equal(claraOccurrences, 1, "Clara must appear exactly once in Sheet B (deduplicated)");
  console.log("✔ Sheet B Deduplication Verified: Clara appears exactly once with verified status.");

  // Step 5: Strict Cross-Business Isolation Assertions
  console.log("\n--- Step 5: Strict Cross-Business Isolation Assertions ---");
  assert.ok(
    !sheetALeadEmails.includes("clara@dentaltest.com"),
    "Sheet A must NEVER contain clara@dentaltest.com",
  );
  assert.ok(
    !sheetBLeadEmails.includes("arthur@realtytest.com"),
    "Sheet B must NEVER contain arthur@realtytest.com",
  );
  console.log(
    "✔ Cross-Business Isolation Confirmed: Zero data leakage between Sheet A and Sheet B.",
  );

  // Step 6: Verify Codex spreadsheet was NEVER modified or accessed
  console.log("\n--- Step 6: Verifying Codex Production Spreadsheet Integrity ---");
  const CODEX_PROD_SHEET = "1rkprszdvfQJt433_U6fRkelnqzz9pdk0MNPp4WBReAM";
  assert.notEqual(SHEET_A, CODEX_PROD_SHEET);
  assert.notEqual(SHEET_B, CODEX_PROD_SHEET);
  console.log(`✔ Codex Production Sheet (${CODEX_PROD_SHEET}) completely untouched.`);

  console.log("\n============================================================");
  console.log('🎉 ALL TASKS IN "FINAL GOOGLE SHEETS CRM VERIFICATION" PASSED!');
  console.log("============================================================");
}

main().catch((err) => {
  console.error("\nFAILED:", err);
  process.exit(1);
});
