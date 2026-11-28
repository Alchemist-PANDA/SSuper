import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { SQLiteD1Adapter } from "../src/db/sqlite_adapter.ts";
import { TenantRegistry } from "../src/tenant_registry.ts";
import { CRM_MIGRATION_SQL, parseMigrationStatements, DEFAULT_PIPELINE_STAGES } from "../src/crm/schema.ts";
import { CrmAuthService, hasPermission, getRolePermissions, hashPassword, verifyPassword } from "../src/crm/auth.ts";
import { CrmDataService } from "../src/crm/data.ts";
import { handleCrmRoutes } from "../src/crm/routes.ts";

function setupTestEnvironment() {
  const db = new DatabaseSync(":memory:");
  const d1 = SQLiteD1Adapter.initSchema(db);

  // Apply CRM schema
  const statements = parseMigrationStatements(CRM_MIGRATION_SQL);
  for (const stmt of statements) {
    d1.prepare(stmt).run();
  }

  const registry = new TenantRegistry(d1);
  const auth = new CrmAuthService(d1);
  const data = new CrmDataService(d1);

  return { db, d1, registry, auth, data };
}

test("1. CRM Schema Migration: Idempotency & Table Verification", async () => {
  const { d1 } = setupTestEnvironment();

  // Re-running schema migration statements must succeed without error (idempotent)
  const statements = parseMigrationStatements(CRM_MIGRATION_SQL);
  for (const stmt of statements) {
    const res = await d1.prepare(stmt).run();
    assert.ok(res.success !== false);
  }

  // Verify tables exist
  const tables = [
    "crm_contacts",
    "crm_leads",
    "crm_pipeline_stages",
    "crm_activities",
    "crm_tasks",
    "crm_memberships",
    "crm_sessions",
    "crm_event_delivery",
    "crm_audit_logs",
  ];

  for (const table of tables) {
    const check = await d1.prepare(`SELECT count(*) as c FROM ${table}`).first();
    assert.ok(check !== null, `Table ${table} should exist and be queryable`);
  }
});

test("2. Client Authentication & RBAC: Password hashing, Session Tokens, and Permissions", async () => {
  const { auth } = setupTestEnvironment();

  // Password hashing test
  const { hash, salt } = await hashPassword("SecretP@ssw0rd!123");
  assert.ok(hash.length === 64, "PBKDF2 hash should be 64-char hex");
  assert.ok(salt.length === 64, "Salt should be 64-char hex");

  const isValid = await verifyPassword("SecretP@ssw0rd!123", hash, salt);
  assert.equal(isValid, true, "Correct password must verify");

  const isInvalid = await verifyPassword("WrongPassword", hash, salt);
  assert.equal(isInvalid, false, "Incorrect password must fail");

  // Create CRM users with different roles
  const adminUser = await auth.createUser({
    businessId: "biz_realty_01",
    email: "admin@realty.com",
    displayName: "Realty Admin",
    password: "AdminPassword123!",
    role: "business_admin",
  });
  assert.equal(adminUser.role, "business_admin");
  assert.equal(adminUser.businessId, "biz_realty_01");

  const repUser = await auth.createUser({
    businessId: "biz_realty_01",
    email: "rep@realty.com",
    displayName: "Sales Rep",
    password: "RepPassword123!",
    role: "sales_rep",
  });
  assert.equal(repUser.role, "sales_rep");

  // RBAC Permission checks
  assert.equal(hasPermission("business_admin", "crm.leads.export"), true);
  assert.equal(hasPermission("business_admin", "crm.users.write"), true);
  assert.equal(hasPermission("sales_rep", "crm.leads.export"), false);
  assert.equal(hasPermission("sales_rep", "crm.users.write"), false);
  assert.equal(hasPermission("sales_rep", "crm.leads.read"), true);
  assert.equal(hasPermission("sales_rep", "crm.leads.write"), true);

  // Login verification
  const loginSuccess = await auth.login("admin@realty.com", "AdminPassword123!", "127.0.0.1");
  assert.ok(loginSuccess !== null);
  assert.equal(loginSuccess.user.email, "admin@realty.com");
  assert.ok(loginSuccess.sessionToken.length > 32);
  assert.ok(loginSuccess.csrfToken.length > 16);

  // Validate session
  const validated = await auth.validateSession(loginSuccess.sessionToken);
  assert.ok(validated !== null);
  assert.equal(validated.user.id, adminUser.id);
  assert.equal(validated.session.csrfToken, loginSuccess.csrfToken);

  // Logout & session revocation
  await auth.logout(loginSuccess.sessionToken);
  const afterLogout = await auth.validateSession(loginSuccess.sessionToken);
  assert.equal(afterLogout, null, "Logged out session token must immediately fail validation");
});

test("3. Two-Business CRM Isolation: Zero Cross-Tenant Data Leaks", async () => {
  const { auth, data } = setupTestEnvironment();

  const bizA = "biz_realty_001";
  const bizB = "biz_dental_002";

  // Create users for each business
  const userA = await auth.createUser({
    businessId: bizA,
    email: "manager@realty.com",
    displayName: "Realty Manager",
    password: "RealtyPassword123!",
    role: "business_admin",
  });

  const userB = await auth.createUser({
    businessId: bizB,
    email: "dentist@dental.com",
    displayName: "Dental Admin",
    password: "DentalPassword123!",
    role: "business_admin",
  });

  // Create leads in Business A
  const contactA = await data.upsertContact(bizA, {
    fullName: "Alice Homebuyer",
    email: "alice@buyer.com",
    phone: "+15551234567",
    consentGiven: true,
  });
  const leadA = await data.createLead(bizA, {
    contactId: contactA.id,
    qualificationScore: 85,
    qualificationStatus: "qualified",
    pipelineStage: "Qualified",
    aiSummary: "Looking for 3-bed townhouse in suburbs",
  });

  // Create leads in Business B
  const contactB = await data.upsertContact(bizB, {
    fullName: "Bob Dentalpatient",
    email: "bob@patient.com",
    phone: "+15559876543",
    consentGiven: true,
  });
  const leadB = await data.createLead(bizB, {
    contactId: contactB.id,
    qualificationScore: 60,
    qualificationStatus: "medium",
    pipelineStage: "New",
    aiSummary: "Needs dental implant consultation",
  });

  // Business A listing must NEVER return Business B records
  const listA = await data.listLeads({ businessId: bizA });
  assert.equal(listA.total, 1);
  assert.equal(listA.leads[0].id, leadA.id);
  assert.equal(listA.leads[0].contactName, "Alice Homebuyer");
  assert.ok(!listA.leads.some((l) => l.id === leadB.id), "Biz A must not see Biz B lead");

  // Business B listing must NEVER return Business A records
  const listB = await data.listLeads({ businessId: bizB });
  assert.equal(listB.total, 1);
  assert.equal(listB.leads[0].id, leadB.id);
  assert.equal(listB.leads[0].contactName, "Bob Dentalpatient");
  assert.ok(!listB.leads.some((l) => l.id === leadA.id), "Biz B must not see Biz A lead");

  // Cross-tenant direct lead fetch must return null
  const crossFetch = await data.getLead(bizA, leadB.id);
  assert.equal(crossFetch, null, "Fetching Biz B lead with Biz A tenant ID must return null");

  // Cross-tenant lead update attempt must fail silently without mutating
  await data.updateLead(bizA, leadB.id, { pipelineStage: "Won" });
  const freshLeadB = await data.getLead(bizB, leadB.id);
  assert.equal(freshLeadB.pipelineStage, "New", "Biz A cannot mutate Biz B lead stage");
});

test("4. Pipeline Stages, Tasks, and Activities Lifecycle", async () => {
  const { data } = setupTestEnvironment();
  const bizId = "biz_test_lifecycle";

  // Ensure stages
  const stages = await data.ensurePipelineStages(bizId);
  assert.equal(stages.length, DEFAULT_PIPELINE_STAGES.length);
  assert.equal(stages[0].name, "New");
  assert.equal(stages[stages.length - 1].name, "Lost");

  // Create lead
  const lead = await data.createLead(bizId, {
    qualificationScore: 75,
    pipelineStage: "New",
    priority: "high",
  });

  // Move stage
  const updated = await data.updateLead(bizId, lead.id, {
    pipelineStage: "Meeting Scheduled",
    priority: "medium",
  });
  assert.equal(updated.pipelineStage, "Meeting Scheduled");
  assert.equal(updated.priority, "medium");

  // Add Activity / Note
  const activity = await data.createActivity(bizId, {
    leadId: lead.id,
    activityType: "note",
    title: "Intro Call Completed",
    description: "Customer agreed to Zoom demo on Friday.",
  });
  assert.ok(activity.id.startsWith("act_"));

  const activities = await data.getActivities(bizId, lead.id);
  assert.equal(activities.length, 1);
  assert.equal(activities[0].title, "Intro Call Completed");

  // Add Task
  const task = await data.createTask(bizId, {
    leadId: lead.id,
    title: "Send Proposal Document",
    dueDate: "2026-12-05",
    priority: "high",
  });
  assert.ok(task.id.startsWith("tsk_"));
  assert.equal(task.status, "pending");

  // Complete task
  const completedTask = await data.updateTask(bizId, task.id, { status: "completed" });
  assert.equal(completedTask.status, "completed");
  assert.ok(completedTask.completedAt !== null);
});

test("5. Durable Lead Synchronization: DO-to-D1 Idempotent Event Processing", async () => {
  const { data } = setupTestEnvironment();
  const bizId = "biz_sync_test";

  const eventPayload = {
    sourceEventId: "evt_durable_unique_998877",
    sourceLeadId: "lead_uuid_112233",
    eventType: "lead_qualified",
    contactName: "David Enterprise",
    contactEmail: "david@enterprise.com",
    contactPhone: "+18005550199",
    consentGiven: true,
    consentTimestamp: new Date().toISOString(),
    qualificationScore: 90,
    qualificationStatus: "strong",
    pipelineStage: "Qualified",
    aiSummary: "Enterprise client inquiring about 50-seat deployment.",
    conversationSessionId: "prospect~biz_sync_test~123~abc",
    source: "inbound_chat",
  };

  // First sync attempt
  const result1 = await data.processLeadEvent(bizId, eventPayload);
  assert.equal(result1.created, true, "First ingestion must create the lead");
  assert.ok(result1.leadId.startsWith("ld_"));

  // Verify lead was stored in D1
  const storedLead = await data.getLead(bizId, result1.leadId);
  assert.ok(storedLead !== null);
  assert.equal(storedLead.contactName, "David Enterprise");
  assert.equal(storedLead.contactEmail, "david@enterprise.com");
  assert.equal(storedLead.qualificationScore, 90);

  // Replay exact same event (idempotency test)
  const result2 = await data.processLeadEvent(bizId, eventPayload);
  assert.equal(result2.created, false, "Replayed event must be recognized as duplicate and not re-created");
  assert.equal(result2.leadId, result1.leadId, "Replayed event must return existing lead ID");

  // Verify no duplicate lead records created
  const list = await data.listLeads({ businessId: bizId });
  assert.equal(list.total, 1, "There must be exactly one lead in D1 after replay");
});

test("6. CSV Export & Formula Injection Prevention", async () => {
  const { data } = setupTestEnvironment();
  const bizId = "biz_export_test";

  // Create lead with formula injection vector in contact details
  const maliciousContact = await data.upsertContact(bizId, {
    fullName: "=cmd|' /C calc'!A0", // DDE injection
    email: "+123456789@test.com",
    phone: "@SUM(1+1)",
  });

  const normalContact = await data.upsertContact(bizId, {
    fullName: "Normal Customer, LLC", // Comma test
    email: 'test"quoted"@company.com', // Quote test
    phone: "1234567890",
  });

  await data.createLead(bizId, {
    contactId: maliciousContact.id,
    qualificationScore: 50,
  });

  await data.createLead(bizId, {
    contactId: normalContact.id,
    qualificationScore: 80,
  });

  const list = await data.listLeads({ businessId: bizId });
  const csv = data.exportLeadsCsv(list.leads);

  // Formula characters (=, +, -, @) must be escaped with leading quote
  assert.ok(csv.includes("\"'=cmd|' /C calc'!A0\""), "Formula injection must be safely escaped");
  assert.ok(csv.includes("\"'@SUM(1+1)\""), "@ symbol formula must be safely escaped");
  assert.ok(csv.includes('"Normal Customer, LLC"'), "Commas must be quoted");
});

test("7. Full API Route Handling: Authentication, CSRF, and Tenancy Enforcement", async () => {
  const { d1, auth } = setupTestEnvironment();
  const bizId = "biz_api_test";

  // Setup user
  const user = await auth.createUser({
    businessId: bizId,
    email: "sarah@apibiz.com",
    displayName: "Sarah Smith",
    password: "Password123!Safe",
    role: "business_admin",
  });

  // Login via API
  const loginReq = new Request("http://localhost/api/crm/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "sarah@apibiz.com", password: "Password123!Safe" }),
  });

  const loginRes = await handleCrmRoutes({
    db: d1,
    request: loginReq,
    url: new URL(loginReq.url),
    corsHeaders: {},
  });

  assert.ok(loginRes !== null);
  assert.equal(loginRes.status, 200);
  const cookie = loginRes.headers.get("Set-Cookie");
  assert.ok(cookie?.includes("crm_session="));
  const tokenMatch = cookie.match(/crm_session=([^;]+)/);
  const sessionToken = decodeURIComponent(tokenMatch[1]);

  const loginData = await loginRes.json();
  const csrfToken = loginData.csrfToken;

  // Unauthenticated request must return 401
  const unauthReq = new Request("http://localhost/api/crm/leads", { method: "GET" });
  const unauthRes = await handleCrmRoutes({
    db: d1,
    request: unauthReq,
    url: new URL(unauthReq.url),
    corsHeaders: {},
  });
  assert.equal(unauthRes.status, 401);

  // Authenticated GET request with cookie
  const authGetReq = new Request("http://localhost/api/crm/leads", {
    method: "GET",
    headers: { Cookie: `crm_session=${sessionToken}` },
  });
  const authGetRes = await handleCrmRoutes({
    db: d1,
    request: authGetReq,
    url: new URL(authGetReq.url),
    corsHeaders: {},
  });
  assert.equal(authGetRes.status, 200);
  const getJson = await authGetRes.json();
  assert.equal(getJson.total, 0);

  // Mutation without CSRF token must return 403 Forbidden
  const noCsrfReq = new Request("http://localhost/api/crm/leads", {
    method: "POST",
    headers: {
      Cookie: `crm_session=${sessionToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ qualificationScore: 90 }),
  });
  const noCsrfRes = await handleCrmRoutes({
    db: d1,
    request: noCsrfReq,
    url: new URL(noCsrfReq.url),
    corsHeaders: {},
  });
  assert.equal(noCsrfRes.status, 403, "POST mutation without X-CRM-CSRF header must be blocked");

  // Mutation WITH CSRF token must succeed (201)
  const validCsrfReq = new Request("http://localhost/api/crm/leads", {
    method: "POST",
    headers: {
      Cookie: `crm_session=${sessionToken}`,
      "X-CRM-CSRF": csrfToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ qualificationScore: 95, priority: "high" }),
  });
  const validCsrfRes = await handleCrmRoutes({
    db: d1,
    request: validCsrfReq,
    url: new URL(validCsrfReq.url),
    corsHeaders: {},
  });
  assert.equal(validCsrfRes.status, 201);
  const createdLead = await validCsrfRes.json();
  assert.equal(createdLead.businessId, bizId);
  assert.equal(createdLead.qualificationScore, 95);
});

test("8. Adversarial Vectors: Cross-Tenant Export, SQL Injection, Privilege Escalation", async () => {
  const { d1, auth, data } = setupTestEnvironment();
  const bizA = "biz_security_alpha";
  const bizB = "biz_security_beta";

  // Create users
  const repA = await auth.createUser({
    businessId: bizA,
    email: "rep@alpha.com",
    displayName: "Alpha Rep",
    password: "Password123!",
    role: "sales_rep",
  });

  const adminA = await auth.createUser({
    businessId: bizA,
    email: "admin@alpha.com",
    displayName: "Alpha Admin",
    password: "Password123!",
    role: "business_admin",
  });

  // Create lead in Beta
  const betaContact = await data.upsertContact(bizB, {
    fullName: "Secret Beta Prospect",
    email: "secret@beta.com",
  });
  const betaLead = await data.createLead(bizB, {
    contactId: betaContact.id,
    qualificationScore: 99,
  });

  // Login as Rep A
  const repLogin = await auth.login("rep@alpha.com", "Password123!");
  assert.ok(repLogin !== null);

  // Attack 1: Rep A attempts to export leads (requires business_admin)
  const exportReq = new Request("http://localhost/api/crm/export/leads", {
    method: "GET",
    headers: { Cookie: `crm_session=${repLogin.sessionToken}` },
  });
  const exportRes = await handleCrmRoutes({
    db: d1,
    request: exportReq,
    url: new URL(exportReq.url),
    corsHeaders: {},
  });
  assert.equal(exportRes.status, 403, "Sales rep must be forbidden from exporting leads");

  // Attack 2: Rep A attempts to escalate role by creating platform_owner user
  const escalateReq = new Request("http://localhost/api/crm/users", {
    method: "POST",
    headers: {
      Cookie: `crm_session=${repLogin.sessionToken}`,
      "X-CRM-CSRF": repLogin.csrfToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: "hacker@evil.com",
      displayName: "Evil Admin",
      password: "HackedPassword123!",
      role: "platform_owner",
    }),
  });
  const escalateRes = await handleCrmRoutes({
    db: d1,
    request: escalateReq,
    url: new URL(escalateReq.url),
    corsHeaders: {},
  });
  assert.equal(escalateRes.status, 403, "User creation by rep must be forbidden");

  // Attack 3: SQL Injection via search query
  const sqlInjectionReq = new Request("http://localhost/api/crm/leads?search=%27+OR+1%3D1--", {
    method: "GET",
    headers: { Cookie: `crm_session=${repLogin.sessionToken}` },
  });
  const sqlInjRes = await handleCrmRoutes({
    db: d1,
    request: sqlInjectionReq,
    url: new URL(sqlInjectionReq.url),
    corsHeaders: {},
  });
  assert.equal(sqlInjRes.status, 200, "Parameterized query safely handles SQL injection vector");
  const sqlInjJson = await sqlInjRes.json();
  assert.equal(sqlInjJson.total, 0, "SQL injection must return 0 records and not dump database");

  // Attack 4: Parameter tampering — trying to read beta's lead by supplying beta lead ID
  const crossTamperReq = new Request(`http://localhost/api/crm/leads/${betaLead.id}`, {
    method: "GET",
    headers: { Cookie: `crm_session=${repLogin.sessionToken}` },
  });
  const crossTamperRes = await handleCrmRoutes({
    db: d1,
    request: crossTamperReq,
    url: new URL(crossTamperReq.url),
    corsHeaders: {},
  });
  assert.equal(crossTamperRes.status, 404, "Access to another tenant's lead must return 404 Not Found");
});

test("9. Google Sheets Independence: Native Lead Capture Works 100% Without Google Credentials", async () => {
  const { data } = setupTestEnvironment();
  const bizId = "biz_no_google_creds";

  // Simulate an AI lead capture event for a tenant with NO google_sheet_id configured
  const incomingEvent = {
    sourceEventId: "evt_standalone_001",
    sourceLeadId: "lead_standalone_001",
    eventType: "lead_qualified",
    contactName: "Marcus CompletelyOffline",
    contactEmail: "marcus@offline.com",
    contactPhone: "+14155552671",
    consentGiven: true,
    qualificationScore: 88,
    qualificationStatus: "qualified",
    pipelineStage: "Qualified",
    aiSummary: "Client interested in private AI without any external cloud spreadsheets.",
  };

  // Process lead event into native D1 CRM
  const syncResult = await data.processLeadEvent(bizId, incomingEvent);
  assert.equal(syncResult.created, true);

  // Verify dashboard metrics reflect this lead
  const dashboard = await data.getDashboard(bizId);
  assert.equal(dashboard.totalLeads, 1);
  assert.equal(dashboard.qualifiedLeads, 1);
  assert.equal(dashboard.recentActivities.length, 1);

  // Add notes and tasks
  const note = await data.createActivity(bizId, {
    leadId: syncResult.leadId,
    activityType: "note",
    title: "Verified Native CRM Independence",
    description: "Operates 100% offline from Google Sheets API.",
  });
  assert.ok(note.id);

  // Export CSV
  const leads = await data.listLeads({ businessId: bizId });
  const csv = data.exportLeadsCsv(leads.leads);
  assert.ok(csv.includes("Marcus CompletelyOffline"));
  assert.ok(csv.includes("marcus@offline.com"));
});

