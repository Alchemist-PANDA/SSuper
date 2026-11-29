import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { SQLiteD1Adapter } from "../src/db/sqlite_adapter.ts";
import { TenantRegistry } from "../src/tenant_registry.ts";
import { CRM_MIGRATION_SQL, parseMigrationStatements } from "../src/crm/schema.ts";
import { CrmAuthService, hasPermission, getRolePermissions } from "../src/crm/auth.ts";
import { CrmDataService } from "../src/crm/data.ts";
import { handleCrmRoutes } from "../src/crm/routes.ts";

function setupTestEnvironment() {
  const db = new DatabaseSync(":memory:");
  const d1 = SQLiteD1Adapter.initSchema(db);

  const statements = parseMigrationStatements(CRM_MIGRATION_SQL);
  for (const stmt of statements) {
    d1.prepare(stmt).run();
  }

  const registry = new TenantRegistry(d1);
  const auth = new CrmAuthService(d1);
  const data = new CrmDataService(d1);

  return { db, d1, registry, auth, data };
}

function callCrm(db, request) {
  return handleCrmRoutes({
    db,
    request,
    url: new URL(request.url),
    corsHeaders: {},
  });
}

test("1. Platform Owner Bootstrap & Verification", async () => {
  const { auth } = setupTestEnvironment();

  // Initially 0 platform owners
  const initialCount = await auth.getPlatformOwnerCount();
  assert.equal(initialCount, 0);

  // Create platform owner
  const owner = await auth.createUser({
    businessId: "__platform__",
    email: "platform.owner@nexus.local",
    displayName: "Lead Platform Architect",
    password: "PlatformMasterSecret99!",
    role: "platform_owner",
  });

  assert.equal(owner.role, "platform_owner");
  assert.equal(owner.businessId, "__platform__");
  assert.equal(owner.email, "platform.owner@nexus.local");

  const newCount = await auth.getPlatformOwnerCount();
  assert.equal(newCount, 1);

  // Authenticate owner
  const loginResult = await auth.login("platform.owner@nexus.local", "PlatformMasterSecret99!", "127.0.0.1");
  assert.ok(loginResult !== null);
  assert.equal(loginResult.user.role, "platform_owner");

  const validated = await auth.validateSession(loginResult.sessionToken);
  assert.ok(validated !== null);
  assert.equal(validated.user.role, "platform_owner");
});

test("2. Comprehensive RBAC Role Permissions & Platform Isolation", async () => {
  // Platform Owner has all platform and crm permissions
  assert.equal(hasPermission("platform_owner", "platform.admin.read"), true);
  assert.equal(hasPermission("platform_owner", "platform.admin.write"), true);
  assert.equal(hasPermission("platform_owner", "crm.leads.export"), true);
  assert.equal(hasPermission("platform_owner", "crm.users.write"), true);
  assert.equal(hasPermission("platform_owner", "crm.invitations.write"), true);

  // Business Admin permissions
  assert.equal(hasPermission("business_admin", "platform.admin.read"), false, "business_admin must NEVER have platform.admin.read");
  assert.equal(hasPermission("business_admin", "platform.admin.write"), false, "business_admin must NEVER have platform.admin.write");
  assert.equal(hasPermission("business_admin", "crm.leads.export"), true);
  assert.equal(hasPermission("business_admin", "crm.users.write"), true);
  assert.equal(hasPermission("business_admin", "crm.invitations.write"), true);

  // Sales Manager permissions
  assert.equal(hasPermission("sales_manager", "platform.admin.read"), false);
  assert.equal(hasPermission("sales_manager", "crm.leads.export"), true);
  assert.equal(hasPermission("sales_manager", "crm.users.write"), false);
  assert.equal(hasPermission("sales_manager", "crm.invitations.write"), false);

  // Sales Rep permissions
  assert.equal(hasPermission("sales_rep", "platform.admin.read"), false);
  assert.equal(hasPermission("sales_rep", "crm.leads.export"), false);
  assert.equal(hasPermission("sales_rep", "crm.users.write"), false);
  assert.equal(hasPermission("sales_rep", "crm.invitations.write"), false);
  assert.equal(hasPermission("sales_rep", "crm.leads.read"), true);
  assert.equal(hasPermission("sales_rep", "crm.leads.write"), true);
});

test("3. Invitation Lifecycle: Invite creation, acceptance without plaintext password", async () => {
  const { auth } = setupTestEnvironment();

  // Create inviter (business admin)
  const inviter = await auth.createUser({
    businessId: "biz_nexus_1",
    email: "admin@nexus1.com",
    displayName: "Admin One",
    password: "AdminPassword123!",
    role: "business_admin",
  });

  // Create invitation for a sales rep
  const inviteResult = await auth.createInvitation({
    businessId: "biz_nexus_1",
    email: "newrep@nexus1.com",
    role: "sales_rep",
    displayName: "New Rep",
    invitedBy: inviter.id,
  });

  assert.ok(inviteResult.inviteToken.length > 20);
  assert.ok(inviteResult.invitationId.length > 5);

  // Retrieve invitation by token
  const retrieved = await auth.getInvitationByToken(inviteResult.inviteToken);
  assert.ok(retrieved !== null);
  assert.equal(retrieved.email, "newrep@nexus1.com");
  assert.equal(retrieved.role, "sales_rep");
  assert.equal(retrieved.acceptedAt, null);

  // Accept invitation with user chosen password
  const acceptedUser = await auth.acceptInvitation(inviteResult.inviteToken, "RepSecurePassword999!");
  assert.ok(acceptedUser !== null);
  assert.equal(acceptedUser.email, "newrep@nexus1.com");
  assert.equal(acceptedUser.role, "sales_rep");
  assert.equal(acceptedUser.businessId, "biz_nexus_1");

  // Trying to accept again must fail because token is consumed
  await assert.rejects(
    async () => {
      await auth.acceptInvitation(inviteResult.inviteToken, "AnotherPassword123!");
    },
    /Invalid or expired invitation token/
  );

  // Successfully log in with newly created account
  const repLogin = await auth.login("newrep@nexus1.com", "RepSecurePassword999!", "127.0.0.1");
  assert.ok(repLogin !== null);
  assert.equal(repLogin.user.id, acceptedUser.id);
});

test("4. Password Reset Flow: Token generation, expiration, and session revocation", async () => {
  const { auth } = setupTestEnvironment();

  const user = await auth.createUser({
    businessId: "biz_nexus_1",
    email: "resetme@nexus1.com",
    displayName: "Reset User",
    password: "OldPassword123!",
    role: "sales_manager",
  });

  // Log in to establish an active session
  const initialSession = await auth.login("resetme@nexus1.com", "OldPassword123!", "127.0.0.1");
  assert.ok(initialSession !== null);

  // Request password reset
  const resetRes = await auth.createPasswordReset("resetme@nexus1.com");
  assert.ok(resetRes !== null);
  assert.ok(resetRes.resetToken.length > 20);

  // Execute password reset
  const resetOk = await auth.resetPassword(resetRes.resetToken, "BrandNewPassword456!");
  assert.equal(resetOk, true);

  // Old session must have been automatically revoked
  const validatedOldSession = await auth.validateSession(initialSession.sessionToken);
  assert.equal(validatedOldSession, null, "All user sessions must be revoked on password reset");

  // Old password must fail
  const oldLogin = await auth.login("resetme@nexus1.com", "OldPassword123!", "127.0.0.1");
  assert.equal(oldLogin, null);

  // New password must succeed
  const newLogin = await auth.login("resetme@nexus1.com", "BrandNewPassword456!", "127.0.0.1");
  assert.ok(newLogin !== null);

  // Token cannot be reused
  const reuseAttempt = await auth.resetPassword(resetRes.resetToken, "ThirdPassword789!");
  assert.equal(reuseAttempt, false, "Reset token cannot be used twice");
});

test("5. Role Hierarchy Enforcement on User Creation & Invitations", async () => {
  const { auth, d1 } = setupTestEnvironment();

  // Create Business Admin
  const bizAdmin = await auth.createUser({
    businessId: "biz_alpha",
    email: "alpha.admin@alpha.com",
    displayName: "Alpha Admin",
    password: "AdminPass123!",
    role: "business_admin",
  });
  const adminLogin = await auth.login("alpha.admin@alpha.com", "AdminPass123!", "127.0.0.1");

  // Route request: Business admin attempts to invite a 'platform_owner' -> MUST BE REJECTED 403
  const forbiddenInviteReq = new Request("http://localhost/api/crm/invitations", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `crm_session=${adminLogin.sessionToken}`,
      "X-CRM-CSRF": adminLogin.csrfToken,
    },
    body: JSON.stringify({
      email: "intruder@alpha.com",
      role: "platform_owner",
      displayName: "Intruder",
    }),
  });

  const forbiddenInviteRes = await callCrm(d1, forbiddenInviteReq);
  assert.equal(forbiddenInviteRes.status, 403);
  const forbiddenInviteJson = await forbiddenInviteRes.json();
  assert.match(forbiddenInviteJson.error, /can only invite sales managers or sales representatives/i);

  // Route request: Business admin attempts to invite 'business_admin' -> MUST BE REJECTED 403
  const forbiddenAdminInviteReq = new Request("http://localhost/api/crm/invitations", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `crm_session=${adminLogin.sessionToken}`,
      "X-CRM-CSRF": adminLogin.csrfToken,
    },
    body: JSON.stringify({
      email: "newadmin@alpha.com",
      role: "business_admin",
      displayName: "New Admin",
    }),
  });

  const forbiddenAdminInviteRes = await callCrm(d1, forbiddenAdminInviteReq);
  assert.equal(forbiddenAdminInviteRes.status, 403);

  // Route request: Business admin inviting 'sales_rep' -> MUST SUCCEED 201
  const validInviteReq = new Request("http://localhost/api/crm/invitations", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `crm_session=${adminLogin.sessionToken}`,
      "X-CRM-CSRF": adminLogin.csrfToken,
    },
    body: JSON.stringify({
      email: "validrep@alpha.com",
      role: "sales_rep",
      displayName: "Valid Rep",
    }),
  });

  const validInviteRes = await callCrm(d1, validInviteReq);
  assert.equal(validInviteRes.status, 201);
  const validInviteJson = await validInviteRes.json();
  assert.ok(validInviteJson.inviteUrl.includes("/crm?invite="));
});

test("6. Multi-Tenant Access & Cross-Tenant Rejection", async () => {
  const { auth, d1 } = setupTestEnvironment();

  // Create Business A Admin
  const adminA = await auth.createUser({
    businessId: "biz_alpha",
    email: "admin@alpha.com",
    displayName: "Admin Alpha",
    password: "AlphaPassword123!",
    role: "business_admin",
  });
  const loginA = await auth.login("admin@alpha.com", "AlphaPassword123!", "127.0.0.1");

  // Create Business B Admin
  const adminB = await auth.createUser({
    businessId: "biz_beta",
    email: "admin@beta.com",
    displayName: "Admin Beta",
    password: "BetaPassword123!",
    role: "business_admin",
  });

  // Admin A tries to access Business B by header -> MUST BE REJECTED 403
  const crossTenantReq = new Request("http://localhost/api/crm/leads", {
    method: "GET",
    headers: {
      Cookie: `crm_session=${loginA.sessionToken}`,
      "X-Business-Id": "biz_beta",
    },
  });

  const crossTenantRes = await callCrm(d1, crossTenantReq);
  assert.equal(crossTenantRes.status, 403);
  const crossTenantJson = await crossTenantRes.json();
  assert.match(crossTenantJson.error, /Cross-tenant access denied/i);

  // Platform Owner CAN access any business
  const owner = await auth.createUser({
    businessId: "__platform__",
    email: "superadmin@platform.local",
    displayName: "Super Admin",
    password: "SuperSecretOwner123!",
    role: "platform_owner",
  });
  const ownerLogin = await auth.login("superadmin@platform.local", "SuperSecretOwner123!", "127.0.0.1");

  const ownerAccessReq = new Request("http://localhost/api/crm/leads", {
    method: "GET",
    headers: {
      Cookie: `crm_session=${ownerLogin.sessionToken}`,
      "X-Business-Id": "biz_beta",
    },
  });

  const ownerAccessRes = await callCrm(d1, ownerAccessReq);
  assert.equal(ownerAccessRes.status, 200, "Platform owner should be authorized to access biz_beta");
});

test("7. Password Change for Authenticated User", async () => {
  const { auth, d1 } = setupTestEnvironment();

  const user = await auth.createUser({
    businessId: "biz_test",
    email: "changepass@test.com",
    displayName: "Change Pass",
    password: "InitialPassword123!",
    role: "sales_rep",
  });
  const login = await auth.login("changepass@test.com", "InitialPassword123!", "127.0.0.1");

  // Incorrect current password -> 400
  const wrongCurrentReq = new Request("http://localhost/api/crm/change-password", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `crm_session=${login.sessionToken}`,
      "X-CRM-CSRF": login.csrfToken,
    },
    body: JSON.stringify({
      currentPassword: "WrongPassword999!",
      newPassword: "UpdatedPassword456!",
    }),
  });
  const wrongRes = await callCrm(d1, wrongCurrentReq);
  assert.equal(wrongRes.status, 400);

  // Correct current password -> 200
  const correctReq = new Request("http://localhost/api/crm/change-password", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `crm_session=${login.sessionToken}`,
      "X-CRM-CSRF": login.csrfToken,
    },
    body: JSON.stringify({
      currentPassword: "InitialPassword123!",
      newPassword: "UpdatedPassword456!",
    }),
  });
  const correctRes = await callCrm(d1, correctReq);
  assert.equal(correctRes.status, 200);

  // Login with new password succeeds
  const newLogin = await auth.login("changepass@test.com", "UpdatedPassword456!", "127.0.0.1");
  assert.ok(newLogin !== null);
});

test("8. Public forgot-password NEVER exposes resetToken in response", async () => {
  const { auth, d1 } = setupTestEnvironment();

  await auth.createUser({
    businessId: "biz_sec",
    email: "victim@sec.com",
    displayName: "Victim User",
    password: "VictimPassword123!",
    role: "business_admin",
  });

  const req = new Request("http://localhost/api/crm/forgot-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "victim@sec.com" }),
  });

  const res = await callCrm(d1, req);
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.success, true);
  assert.equal(json.resetToken, undefined, "Public forgot-password MUST NOT leak resetToken");
  assert.equal(json.expiresAt, undefined);
});

test("9. Expiration & Tenant Binding: Expired invitations and password resets rejected", async () => {
  const { auth, d1 } = setupTestEnvironment();

  const admin = await auth.createUser({
    businessId: "biz_bound",
    email: "admin@bound.com",
    displayName: "Bound Admin",
    password: "BoundPassword123!",
    role: "business_admin",
  });

  // Expired invitation
  const expiredInvite = await auth.createInvitation({
    businessId: "biz_bound",
    email: "expired.rep@bound.com",
    role: "sales_rep",
    invitedBy: admin.id,
    expiresInHours: -1, // Already expired
  });

  const retrievedExpired = await auth.getInvitationByToken(expiredInvite.inviteToken);
  assert.equal(retrievedExpired, null, "Expired invitation must not be retrievable");
  await assert.rejects(
    async () => auth.acceptInvitation(expiredInvite.inviteToken, "NewPass123!"),
    /Invalid or expired invitation token/,
  );

  // Tenant binding: valid invite binds user strictly to invitation businessId
  const validInvite = await auth.createInvitation({
    businessId: "biz_bound",
    email: "bound.rep@bound.com",
    role: "sales_rep",
    invitedBy: admin.id,
  });
  const accepted = await auth.acceptInvitation(validInvite.inviteToken, "RepPassword123!");
  assert.equal(accepted.businessId, "biz_bound");

  // Expired password reset token
  const reset = await auth.createPasswordReset("admin@bound.com");
  assert.ok(reset !== null);
  await d1.prepare("UPDATE crm_password_resets SET expires_at = ? WHERE used_at IS NULL")
    .bind(new Date(Date.now() - 60_000).toISOString())
    .run();

  const expiredResetOk = await auth.resetPassword(reset.resetToken, "BrandNewPass999!");
  assert.equal(expiredResetOk, false, "Expired password reset token must be rejected");
});

test("10. Admin-Issued Recovery Link enforces Tenant Isolation & Role Hierarchy", async () => {
  const { auth, d1 } = setupTestEnvironment();

  const adminA = await auth.createUser({
    businessId: "biz_a",
    email: "admin@a.com",
    displayName: "Admin A",
    password: "AdminAPass123!",
    role: "business_admin",
  });
  const repA = await auth.createUser({
    businessId: "biz_a",
    email: "rep@a.com",
    displayName: "Rep A",
    password: "RepAPass123!",
    role: "sales_rep",
  });
  const repB = await auth.createUser({
    businessId: "biz_b",
    email: "rep@b.com",
    displayName: "Rep B",
    password: "RepBPass123!",
    role: "sales_rep",
  });

  const loginA = await auth.login("admin@a.com", "AdminAPass123!", "127.0.0.1");

  // Cross-tenant recovery link request -> 403
  const crossReq = new Request(`http://localhost/api/crm/users/${repB.id}/reset-link`, {
    method: "POST",
    headers: {
      Cookie: `crm_session=${loginA.sessionToken}`,
      "X-CRM-CSRF": loginA.csrfToken,
    },
  });
  const crossRes = await callCrm(d1, crossReq);
  assert.equal(crossRes.status, 403);

  // Same-tenant rep recovery link -> 200
  const validReq = new Request(`http://localhost/api/crm/users/${repA.id}/reset-link`, {
    method: "POST",
    headers: {
      Cookie: `crm_session=${loginA.sessionToken}`,
      "X-CRM-CSRF": loginA.csrfToken,
    },
  });
  const validRes = await callCrm(d1, validReq);
  assert.equal(validRes.status, 200);
  const validJson = await validRes.json();
  assert.ok(validJson.resetUrl.startsWith("/crm?reset="));
});
