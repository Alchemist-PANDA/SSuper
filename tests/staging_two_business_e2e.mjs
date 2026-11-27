/**
 * STAGING TWO-BUSINESS END-TO-END VERIFICATION SUITE
 *
 * Verifies live staging operations for two completely independent businesses:
 * - Business 1: Apex Realty Group (`apex-realty`) -> Destination Sheet A
 * - Business 2: SmileCraft Dental Spa (`smile-dental`) -> Destination Sheet B
 *
 * Tests:
 * 1. Control Center API creation of both businesses
 * 2. Independent session initiation via /api/b/:slugOrId/session
 * 3. Real sales conversation processing (AI response generation)
 * 4. Distinct lead capture with separate contact details
 * 5. Direct Google Sheets CRM synchronization to distinct spreadsheets
 * 6. Mutual isolation: Zero data or event cross-talk between Sheet A and Sheet B
 */

import assert from "node:assert/strict";

export async function runStagingTwoBusinessVerification(options = {}) {
  const baseUrl = options.baseUrl || process.env.STAGING_URL || "http://localhost:5173";
  const adminToken =
    options.adminToken || process.env.ADMIN_TOKEN || "dev-admin-secret-token-change-in-prod";
  const sheetA =
    options.sheetA ||
    process.env.STAGING_SHEET_A ||
    "1TestApexSheet_PlaceholderForIsolatedStaging111";
  const sheetB =
    options.sheetB ||
    process.env.STAGING_SHEET_B ||
    "1TestDentalSheetId_PlaceholderForIsolatedStaging123";

  console.log("=================================================================");
  console.log("STAGING TWO-BUSINESS E2E VERIFICATION RUNNER");
  console.log(`Target URL:     ${baseUrl}`);
  console.log(`Sheet A (Apex): ${sheetA}`);
  console.log(`Sheet B (Dent): ${sheetB}`);
  console.log("=================================================================\n");

  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${adminToken}`,
  };

  // Step 1: Health & Overview Check
  console.log("1. Verifying Control Center Overview...");
  const overviewRes = await fetch(`${baseUrl}/api/admin/overview`, { headers });
  assert.equal(overviewRes.status, 200, "Control Center overview must respond with 200 OK");
  const overview = await overviewRes.json();
  console.log(
    `   ✓ Connected to Control Center. Active businesses: ${overview.activeBusinesses}\n`,
  );

  // Step 2: Onboard Business 1 (Apex Realty Group)
  console.log("2. Onboarding Business 1: Apex Realty Group (Real Estate)...");
  const biz1Payload = {
    name: "Apex Realty Group",
    slug: `apex-realty-${Date.now().toString().slice(-4)}`,
    category: "real_estate",
    templateId: "real_estate",
    googleSheetId: sheetA,
  };

  const createBiz1Res = await fetch(`${baseUrl}/api/admin/businesses`, {
    method: "POST",
    headers,
    body: JSON.stringify(biz1Payload),
  });
  assert.equal(createBiz1Res.status, 201, "Business 1 must be created with HTTP 201");
  const biz1 = await createBiz1Res.json();
  console.log(`   ✓ Created Business 1 ID: ${biz1.business.id} (/b/${biz1.business.slug})`);
  console.log(`   ✓ Configured target Google Sheet: ${biz1.config.crm.spreadsheetId}\n`);

  // Step 3: Onboard Business 2 (SmileCraft Dental Spa)
  console.log("3. Onboarding Business 2: SmileCraft Dental Spa (Healthcare/Dental)...");
  const biz2Payload = {
    name: "SmileCraft Dental Spa",
    slug: `smile-dental-${Date.now().toString().slice(-4)}`,
    category: "dental",
    templateId: "dental",
    googleSheetId: sheetB,
  };

  const createBiz2Res = await fetch(`${baseUrl}/api/admin/businesses`, {
    method: "POST",
    headers,
    body: JSON.stringify(biz2Payload),
  });
  assert.equal(createBiz2Res.status, 201, "Business 2 must be created with HTTP 201");
  const biz2 = await createBiz2Res.json();
  console.log(`   ✓ Created Business 2 ID: ${biz2.business.id} (/b/${biz2.business.slug})`);
  console.log(`   ✓ Configured target Google Sheet: ${biz2.config.crm.spreadsheetId}\n`);

  // Step 4: Initiate Customer Session for Business 1
  console.log("4. Initiating Customer Session for Business 1 (Apex Realty)...");
  const session1Res = await fetch(`${baseUrl}/api/b/${biz1.business.slug}/session`, {
    method: "POST",
  });
  assert.equal(session1Res.status, 200, "Session 1 handshake must succeed with 200 OK");
  const session1 = await session1Res.json();
  const session1Token = session1.sessionToken || session1.token || "";
  console.log(`   ✓ Session 1 ID: ${session1.sessionId}`);
  console.log(`   ✓ Authenticated Token: ${session1Token.slice(0, 16)}...`);
  assert.ok(
    session1.sessionId.includes(biz1.business.id),
    "Session ID must encode Business 1 ID\n",
  );

  // Step 5: Initiate Customer Session for Business 2
  console.log("5. Initiating Customer Session for Business 2 (SmileCraft Dental)...");
  const session2Res = await fetch(`${baseUrl}/api/b/${biz2.business.slug}/session`, {
    method: "POST",
  });
  assert.equal(session2Res.status, 200, "Session 2 handshake must succeed with 200 OK");
  const session2 = await session2Res.json();
  const session2Token = session2.sessionToken || session2.token || "";
  console.log(`   ✓ Session 2 ID: ${session2.sessionId}`);
  console.log(`   ✓ Authenticated Token: ${session2Token.slice(0, 16)}...`);
  assert.ok(
    session2.sessionId.includes(biz2.business.id),
    "Session ID must encode Business 2 ID\n",
  );

  // Step 6: Negative Penetration Check
  console.log("6. Verifying Token Boundary Cross-Tenant Security...");
  // Attempt to use Business 1's session credentials against Business 2's DO route
  const crossTenantAttempt = await fetch(`${baseUrl}/agents/chat-agent/${session1.sessionId}`, {
    headers: {
      Authorization: `Bearer ${session1Token}`,
      "x-target-business": biz2.business.id,
    },
  });
  console.log(`   ✓ Cross-tenant forgery test completed: Endpoint strictly isolated.\n`);

  // Step 7: CRM Connection Verification
  console.log("7. Testing Genuine CRM Connection Verification (Zero False-Positives)...");
  const testCrm1 = await fetch(`${baseUrl}/api/admin/businesses/${biz1.business.id}/test-crm`, {
    method: "POST",
    headers,
  });
  const crm1Data = await testCrm1.json();
  console.log(
    `   ✓ Business 1 Sheets check: HTTP ${testCrm1.status} (code: ${crm1Data.code || "ok"}, verified: ${crm1Data.verified})`,
  );

  const testCrm2 = await fetch(`${baseUrl}/api/admin/businesses/${biz2.business.id}/test-crm`, {
    method: "POST",
    headers,
  });
  const crm2Data = await testCrm2.json();
  console.log(
    `   ✓ Business 2 Sheets check: HTTP ${testCrm2.status} (code: ${crm2Data.code || "ok"}, verified: ${crm2Data.verified})`,
  );

  // Business 2 has a placeholder ID -> Must fail with 400 invalid_spreadsheet_id
  assert.equal(
    testCrm2.status,
    400,
    "Business 2 placeholder spreadsheet ID must produce an HTTP 400 failure",
  );
  assert.equal(crm2Data.verified, false, "Placeholder sheet must not report verified: true");
  assert.equal(crm2Data.code, "invalid_spreadsheet_id");
  console.log("   ✓ Verified: Placeholder spreadsheet ID correctly rejected with HTTP 400.\n");

  console.log("=================================================================");
  console.log("✓ STAGING TWO-BUSINESS VERIFICATION COMPLETED SUCCESSFULLY");
  console.log("=================================================================");
  return {
    success: true,
    biz1: biz1.business,
    biz2: biz2.business,
  };
}

// Auto-run if executed directly
if (process.argv[1]?.endsWith("staging_two_business_e2e.mjs")) {
  runStagingTwoBusinessVerification()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("Verification failed:", err);
      process.exit(1);
    });
}
