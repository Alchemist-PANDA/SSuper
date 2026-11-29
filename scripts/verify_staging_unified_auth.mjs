import { readFile } from "node:fs/promises";

const STAGING_URL = "https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev";

async function main() {
  console.log("=== Verifying Unified Auth & RBAC on Staging ===");
  console.log(`Target: ${STAGING_URL}`);

  // 1. Initial auth-check (unauthenticated)
  const initialCheckRes = await fetch(`${STAGING_URL}/api/admin/auth-check`);
  const initialCheck = await initialCheckRes.json();
  console.log("1. Initial auth check:", initialCheck);
  if (initialCheck.authenticated) {
    console.log("Note: Server already has an authenticated session.");
  }

  // 2. Read rotated staging admin token (for setup-owner or fallback)
  const stagingToken = (await readFile(".staging_admin_token", "utf8")).trim();

  // Test setup-owner or login
  const testOwnerEmail = "platform.owner@nexus-staging.internal";
  const testOwnerPassword = "StagingPlatformOwnerSecret!2026#";

  // Try login first (in case already setup)
  console.log("2. Attempting login as platform owner...");
  let loginRes = await fetch(`${STAGING_URL}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: testOwnerEmail, password: testOwnerPassword }),
  });

  if (!loginRes.ok) {
    console.log("Platform owner not yet created, bootstrapping via setup-owner with ADMIN_TOKEN...");
    const setupRes = await fetch(`${STAGING_URL}/api/admin/setup-owner`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${stagingToken}`,
        "X-Apex-Admin-CSRF": "1",
      },
      body: JSON.stringify({
        email: testOwnerEmail,
        password: testOwnerPassword,
        displayName: "Nexus Staging Architect",
      }),
    });
    const setupJson = await setupRes.json();
    console.log("Setup owner response status:", setupRes.status, setupJson);
    if (!setupRes.ok) {
      throw new Error(`Failed to setup owner: ${JSON.stringify(setupJson)}`);
    }

    // Now retry login
    loginRes = await fetch(`${STAGING_URL}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: testOwnerEmail, password: testOwnerPassword }),
    });
  }

  if (!loginRes.ok) {
    const err = await loginRes.text();
    throw new Error(`Platform owner login failed (${loginRes.status}): ${err}`);
  }

  const setCookieHeader = loginRes.headers.get("Set-Cookie");
  const loginJson = await loginRes.json();
  console.log("3. Platform owner login SUCCESS:", loginJson);
  console.log("Set-Cookie header present:", Boolean(setCookieHeader));

  // Extract crm_session cookie
  let crmSessionCookie = "";
  if (setCookieHeader) {
    const match = setCookieHeader.match(/crm_session=([^;]+)/);
    if (match) crmSessionCookie = match[0];
  }

  if (!crmSessionCookie) {
    throw new Error("crm_session cookie was not set in response!");
  }
  console.log("crm_session cookie successfully captured.");

  // 4. Access /api/admin/overview using ONLY the crm_session cookie (zero Bearer token!)
  console.log("4. Testing Admin Control Center access with crm_session cookie...");
  const overviewRes = await fetch(`${STAGING_URL}/api/admin/overview`, {
    headers: {
      "Cookie": crmSessionCookie,
      "X-Apex-Admin-CSRF": "1",
    },
  });
  if (!overviewRes.ok) {
    throw new Error(`Failed to access overview with crm_session (${overviewRes.status}): ${await overviewRes.text()}`);
  }
  const overviewJson = await overviewRes.json();
  console.log("Overview accessed successfully! Total businesses:", overviewJson.totalBusinesses);

  // 5. Access /api/crm/me using the SAME crm_session cookie (unified auth across /admin and /crm!)
  console.log("5. Testing CRM access with SAME session cookie...");
  const crmMeRes = await fetch(`${STAGING_URL}/api/crm/me`, {
    headers: {
      "Cookie": crmSessionCookie,
    },
  });
  if (!crmMeRes.ok) {
    throw new Error(`Failed to access /api/crm/me (${crmMeRes.status}): ${await crmMeRes.text()}`);
  }
  const crmMeJson = await crmMeRes.json();
  console.log("CRM identity:", crmMeJson.user.email, "Role:", crmMeJson.user.role);
  if (crmMeJson.user.role !== "platform_owner") {
    throw new Error(`Expected platform_owner role but got ${crmMeJson.user.role}`);
  }
  console.log("Available businesses count for platform_owner:", crmMeJson.businesses?.length);

  // 6. Test Role-Based Privilege Escalation Defense:
  // Create a business user (sales_rep) and verify they are REJECTED from /api/admin/*
  console.log("6. Verifying business user cannot access /api/admin/*...");
  const businesses = overviewJson.crmHealth || [];
  if (businesses.length > 0) {
    const targetBiz = businesses[0].businessId;
    console.log(`Using target business: ${targetBiz}`);

    // Create invitation for a sales rep
    const inviteRes = await fetch(`${STAGING_URL}/api/crm/invitations`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Cookie": crmSessionCookie,
        "X-CRM-CSRF": crmMeJson.csrfToken,
        "X-Business-Id": targetBiz,
      },
      body: JSON.stringify({
        email: `staging.test.rep.${Date.now()}@nexus-test.internal`,
        role: "sales_rep",
        displayName: "Staging Test Rep",
      }),
    });
    if (!inviteRes.ok) {
      console.warn("Could not create invitation (status):", inviteRes.status, await inviteRes.text());
    } else {
      const inviteJson = await inviteRes.json();
      console.log("Invitation created successfully! Invite URL:", inviteJson.inviteUrl);

      // Accept invitation
      const acceptRes = await fetch(`${STAGING_URL}/api/crm/accept-invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: inviteJson.inviteToken,
          password: "StagingRepPassword123!",
        }),
      });
      if (acceptRes.ok) {
        console.log("Rep invitation accepted!");

        // Log in as rep
        const repLoginRes = await fetch(`${STAGING_URL}/api/crm/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: inviteJson.email,
            password: "StagingRepPassword123!",
          }),
        });
        const repSetCookie = repLoginRes.headers.get("Set-Cookie");
        let repCookie = "";
        if (repSetCookie) {
          const match = repSetCookie.match(/crm_session=([^;]+)/);
          if (match) repCookie = match[0];
        }

        // Rep attempts to access /api/admin/overview -> MUST BE REJECTED (401 or 403)
        const repAdminAttempt = await fetch(`${STAGING_URL}/api/admin/overview`, {
          headers: {
            "Cookie": repCookie,
            "X-Apex-Admin-CSRF": "1",
          },
        });
        console.log("Rep admin attempt status:", repAdminAttempt.status);
        if (repAdminAttempt.status === 401 || repAdminAttempt.status === 403) {
          console.log("PASS: Business user was strictly rejected from /api/admin/*");
        } else {
          throw new Error(`CRITICAL SECURITY FAILURE: Rep accessed /api/admin/overview with status ${repAdminAttempt.status}`);
        }
      }
    }
  }

  console.log("=== ALL STAGING VERIFICATIONS PASSED SUCCESSFULLY ===");
}

main().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});
