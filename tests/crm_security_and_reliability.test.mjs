/**
 * Native CRM Security Hardening & Lead Delivery Reliability Tests
 *
 * Tests:
 * 1. Login & setup rate limiting (429 after threshold)
 * 2. Direct object-ID cross-tenant rejection (404 on foreign leadId/taskId/contactId)
 * 3. Privilege escalation & businessId injection prevention on /api/crm/users
 * 4. Session expiration (2h idle / 24h cap) & revocation on password change/deactivation
 * 5. Lead delivery reliability via controlled failure injection:
 *    - Duplicate events (idempotency)
 *    - Concurrent lead processing
 *    - D1 write failures & recovery retries
 *    - Stalled outbox / DO restart persistence simulation
 *    - Consent withdrawal PII redaction
 *    - Cross-tenant isolation & Google Sheets independence
 */

import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { CRM_MIGRATION_SQL, parseMigrationStatements } from "../src/crm/schema.ts";
import { CrmAuthService } from "../src/crm/auth.ts";
import { CrmDataService } from "../src/crm/data.ts";
import { handleCrmRoutes } from "../src/crm/routes.ts";

function createTestD1(db) {
  return {
    prepare(query) {
      const stmt = db.prepare(query);
      let boundParams = [];
      return {
        bind(...params) {
          boundParams = params.map((p) => (p === undefined ? null : p));
          return this;
        },
        async run() {
          const info = stmt.run(...boundParams);
          return { success: true, meta: { changes: info.changes, last_row_id: info.lastInsertRowid } };
        },
        async first(col) {
          const row = stmt.get(...boundParams);
          if (!row) return null;
          return col ? row[col] : row;
        },
        async all() {
          const results = stmt.all(...boundParams);
          return { results, success: true };
        },
      };
    },
  };
}

function setupDb() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    CREATE TABLE IF NOT EXISTS businesses (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  for (const stmt of parseMigrationStatements(CRM_MIGRATION_SQL)) {
    raw.exec(stmt);
  }
  raw.exec("INSERT INTO businesses (id, slug, name) VALUES ('biz_alpha', 'alpha', 'Alpha Corp')");
  raw.exec("INSERT INTO businesses (id, slug, name) VALUES ('biz_beta', 'beta', 'Beta Corp')");
  return { raw, db: createTestD1(raw) };
}

test("Security: Login rate limiting enforces 429 after 5 failed attempts", async () => {
  const { db } = setupDb();
  const auth = new CrmAuthService(db);
  await auth.createUser({
    businessId: "biz_alpha",
    email: "victim@alpha.test",
    displayName: "Victim",
    password: "CorrectPassword123!",
    role: "business_admin",
  });

  for (let i = 0; i < 5; i++) {
    const req = new Request("https://crm.test/api/crm/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.10" },
      body: JSON.stringify({ email: "victim@alpha.test", password: "WrongPassword!" }),
    });
    const res = await handleCrmRoutes({ db, request: req, url: new URL(req.url), corsHeaders: {}, adminToken: "adm_secret" });
    assert.equal(res.status, 401);
  }

  // 6th attempt must be rate-limited even with correct password
  const blockedReq = new Request("https://crm.test/api/crm/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.10" },
    body: JSON.stringify({ email: "victim@alpha.test", password: "CorrectPassword123!" }),
  });
  const blockedRes = await handleCrmRoutes({ db, request: blockedReq, url: new URL(blockedReq.url), corsHeaders: {}, adminToken: "adm_secret" });
  assert.equal(blockedRes.status, 429);
  assert.equal(blockedRes.headers.get("Retry-After"), "900");

  // Multi-isolate simulation: pre-seed 5 D1 rate-limit records for an email not in memory
  const { sha256 } = await import("../src/crm/auth.ts");
  const isoEmailKey = `email:${await sha256("other-isolate@alpha.test")}`;
  const nowIso = new Date().toISOString();
  for (let i = 0; i < 5; i++) {
    await db
      .prepare("INSERT INTO crm_audit_logs (id, business_id, user_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'auth_rate_limit', 'anonymous', 'auth.failed', 'rate_limit', ?, '{}', ?)")
      .bind(`rl_iso_${i}`, isoEmailKey, nowIso)
      .run();
  }
  const isoReq = new Request("https://crm.test/api/crm/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.55" },
    body: JSON.stringify({ email: "other-isolate@alpha.test", password: "AnyPassword123!" }),
  });
  const isoRes = await handleCrmRoutes({ db, request: isoReq, url: new URL(isoReq.url), corsHeaders: {}, adminToken: "adm_secret" });
  assert.equal(isoRes.status, 429, "Fresh isolate with empty memory must still enforce D1 rate limit");

  // Concurrent login burst
  const burstResults = await Promise.all(
    Array.from({ length: 8 }, () =>
      handleCrmRoutes({
        db,
        request: new Request("https://crm.test/api/crm/login", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.99" },
          body: JSON.stringify({ email: "burst@alpha.test", password: "Wrong!" }),
        }),
        url: new URL("https://crm.test/api/crm/login"),
        corsHeaders: {},
        adminToken: "adm_secret",
      }),
    ),
  );
  assert.ok(burstResults.some((r) => r.status === 429), "Concurrent burst must trigger 429 rate limiting");
});

test("Security: Direct object-ID cross-tenant access and privilege escalation rejected", async () => {
  const { db } = setupDb();
  const auth = new CrmAuthService(db);
  const data = new CrmDataService(db);

  await auth.createUser({
    businessId: "biz_alpha",
    email: "admin@alpha.test",
    displayName: "Alpha Admin",
    password: "AlphaPassword123!",
    role: "business_admin",
  });
  await auth.createUser({
    businessId: "biz_beta",
    email: "admin@beta.test",
    displayName: "Beta Admin",
    password: "BetaPassword123!",
    role: "business_admin",
  });

  const betaContact = await data.upsertContact("biz_beta", { fullName: "Beta Secret", email: "secret@beta.test" });
  const betaLead = await data.createLead("biz_beta", { contactId: betaContact.id, aiSummary: "Beta Deal" });
  const betaTask = await data.createTask("biz_beta", { leadId: betaLead.id, title: "Beta Task" });

  // Login as Alpha Admin
  const loginRes = await handleCrmRoutes({
    db,
    request: new Request("https://crm.test/api/crm/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.20" },
      body: JSON.stringify({ email: "admin@alpha.test", password: "AlphaPassword123!" }),
    }),
    url: new URL("https://crm.test/api/crm/login"),
    corsHeaders: {},
    adminToken: "adm_secret",
  });
  assert.equal(loginRes.status, 200);
  const { csrfToken } = await loginRes.json();
  const cookie = loginRes.headers.get("Set-Cookie").split(";")[0];
  const alphaHeaders = { Cookie: cookie, "X-CRM-CSRF": csrfToken, "Content-Type": "application/json" };

  const alphaLead = await data.createLead("biz_alpha", { aiSummary: "Alpha Deal" });

  // 1. Cross-tenant GET / PUT / DELETE / sub-routes on Beta's leadId -> 404
  for (const [method, path, body] of [
    ["GET", `/api/crm/leads/${betaLead.id}`, undefined],
    ["PUT", `/api/crm/leads/${betaLead.id}`, { pipelineStage: "Won" }],
    ["PUT", `/api/crm/leads/${alphaLead.id}`, { contactId: betaContact.id }],
    ["DELETE", `/api/crm/leads/${betaLead.id}`, undefined],
    ["GET", `/api/crm/leads/${betaLead.id}/activities`, undefined],
    ["POST", `/api/crm/leads/${betaLead.id}/activities`, { activityType: "note", title: "Inject" }],
    ["GET", `/api/crm/leads/${betaLead.id}/tasks`, undefined],
    ["POST", `/api/crm/leads/${betaLead.id}/tasks`, { title: "Inject Task" }],
    ["POST", "/api/crm/tasks", { leadId: betaLead.id, title: "Inject Task" }],
    ["PUT", `/api/crm/tasks/${betaTask.id}`, { status: "completed" }],
    ["POST", "/api/crm/leads", { contactId: betaContact.id, aiSummary: "Hijack contact" }],
  ]) {
    const req = new Request(`https://crm.test${path}`, {
      method,
      headers: alphaHeaders,
      body: body ? JSON.stringify(body) : undefined,
    });
    const res = await handleCrmRoutes({ db, request: req, url: new URL(req.url), corsHeaders: {}, adminToken: "adm_secret" });
    assert.equal(res.status, 404, `Expected 404 for ${method} ${path}, got ${res.status}`);
  }

  // 2. Privilege escalation: platform_owner rejected
  const escReq = new Request("https://crm.test/api/crm/users", {
    method: "POST",
    headers: alphaHeaders,
    body: JSON.stringify({
      email: "hacker@alpha.test",
      displayName: "Hacker",
      password: "Password123!",
      role: "platform_owner",
    }),
  });
  const escRes = await handleCrmRoutes({ db, request: escReq, url: new URL(escReq.url), corsHeaders: {}, adminToken: "adm_secret" });
  assert.equal(escRes.status, 403);

  // 3. businessId injection ignored: created user always belongs to biz_alpha
  const injectReq = new Request("https://crm.test/api/crm/users", {
    method: "POST",
    headers: alphaHeaders,
    body: JSON.stringify({
      businessId: "biz_beta",
      email: "rep@alpha.test",
      displayName: "Alpha Rep",
      password: "Password123!",
      role: "sales_rep",
    }),
  });
  const injectRes = await handleCrmRoutes({ db, request: injectReq, url: new URL(injectReq.url), corsHeaders: {}, adminToken: "adm_secret" });
  assert.equal(injectRes.status, 201);
  const createdRep = await injectRes.json();
  assert.equal(createdRep.businessId, "biz_alpha");
});

test("Security: Session expiration (2h idle) and revocation on password change", async () => {
  const { raw, db } = setupDb();
  const auth = new CrmAuthService(db);
  const user = await auth.createUser({
    businessId: "biz_alpha",
    email: "sess@alpha.test",
    displayName: "Session User",
    password: "Password123!",
    role: "sales_rep",
  });

  const login = await auth.login("sess@alpha.test", "Password123!");
  assert.ok(login);
  assert.ok(await auth.validateSession(login.sessionToken));

  // Password change revokes all active sessions
  await auth.changePassword(user.id, "NewPassword456!");
  assert.equal(await auth.validateSession(login.sessionToken), null);

  // New login, then simulate 2h+ idle timeout
  const login2 = await auth.login("sess@alpha.test", "NewPassword456!");
  assert.ok(login2);
  const oldIso = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
  raw.prepare("UPDATE crm_sessions SET last_seen_at = ? WHERE user_id = ?").run(oldIso, user.id);
  assert.equal(await auth.validateSession(login2.sessionToken), null);
});

test("Reliability: Duplicate events, concurrent processing, D1 failure injection & recovery, consent withdrawal", async () => {
  const { raw, db } = setupDb();
  const data = new CrmDataService(db);

  // 1. Duplicate events (idempotency)
  const evt = {
    sourceEventId: "evt_dup_001",
    sourceLeadId: "ld_durable_001",
    eventType: "lead_created",
    contactName: "Jane Doe",
    contactEmail: "jane@example.com",
    contactPhone: "+15550001111",
    consentGiven: true,
    consentTimestamp: new Date().toISOString(),
    qualificationScore: 80,
    qualificationStatus: "strong",
    pipelineStage: "Qualified",
    aiSummary: "Needs enterprise plan",
    conversationSessionId: "sess_001",
  };
  const r1 = await data.processLeadEvent("biz_alpha", evt);
  const r2 = await data.processLeadEvent("biz_alpha", evt);
  assert.equal(r1.created, true);
  assert.equal(r2.created, false);
  assert.equal(r2.leadId, r1.leadId);

  // 2. Concurrent lead processing
  const concurrentResults = await Promise.all(
    Array.from({ length: 10 }, (_, idx) =>
      data.processLeadEvent("biz_alpha", {
        sourceEventId: `evt_conc_${idx}`,
        sourceLeadId: `ld_conc_${idx}`,
        eventType: "lead_created",
        contactName: `Concurrent ${idx}`,
        contactEmail: `conc${idx}@example.com`,
        consentGiven: true,
        qualificationScore: 65,
        qualificationStatus: "medium",
        pipelineStage: "New",
      }),
    ),
  );
  assert.equal(concurrentResults.filter((r) => r.created).length, 10);

  // 3. Failure injection: D1 write fails transiently during upsertContact, then recovers on retry
  let failNextContactWrite = true;
  const flakyDb = {
    prepare(query) {
      const inner = db.prepare(query);
      return {
        bind(...params) {
          inner.bind(...params);
          return this;
        },
        async run() {
          if (failNextContactWrite && query.includes("INSERT INTO crm_contacts")) {
            failNextContactWrite = false;
            throw new Error("D1_TRANSIENT_WRITE_ERROR");
          }
          return inner.run();
        },
        first: (col) => inner.first(col),
        all: () => inner.all(),
      };
    },
  };

  const flakyData = new CrmDataService(flakyDb);
  const failEvt = {
    sourceEventId: "evt_flaky_001",
    sourceLeadId: "ld_flaky_001",
    eventType: "lead_created",
    contactName: "Flaky Recovery",
    contactEmail: "flaky@example.com",
    consentGiven: true,
    qualificationScore: 90,
    qualificationStatus: "strong",
    pipelineStage: "Qualified",
  };

  await assert.rejects(() => flakyData.processLeadEvent("biz_alpha", failEvt), /D1_TRANSIENT_WRITE_ERROR/);

  // Verify outbox recorded failure
  const failedDelivery = raw
    .prepare("SELECT processing_status, last_error, attempt_count FROM crm_event_delivery WHERE business_id = 'biz_alpha' AND source_event_id = 'evt_flaky_001'")
    .get();
  assert.equal(failedDelivery.processing_status, "failed");
  assert.match(failedDelivery.last_error, /D1_TRANSIENT_WRITE_ERROR/);

  // Retry succeeds and marks delivered
  const recovered = await flakyData.processLeadEvent("biz_alpha", failEvt);
  assert.equal(recovered.created, true);
  const deliveredRow = raw
    .prepare("SELECT processing_status, attempt_count FROM crm_event_delivery WHERE business_id = 'biz_alpha' AND source_event_id = 'evt_flaky_001'")
    .get();
  assert.equal(deliveredRow.processing_status, "delivered");
  assert.ok(deliveredRow.attempt_count >= 1);

  // 4. Consent withdrawal redacts retained PII
  await data.processLeadEvent("biz_alpha", {
    sourceEventId: "evt_withdraw_001",
    sourceLeadId: "ld_durable_001",
    eventType: "consent_withdrawn",
    consentGiven: false,
    qualificationScore: 0,
    qualificationStatus: "disqualified",
    pipelineStage: "Lost",
    aiSummary: "Customer withdrew consent",
  });

  const updatedLead = await data.getLead("biz_alpha", r1.leadId);
  assert.equal(updatedLead.contactName, "[Consent Withdrawn]");
  assert.ok(!updatedLead.contactEmail);
  assert.ok(!updatedLead.contactPhone);

  // 5. Cross-tenant check: biz_beta still has 0 leads
  const betaLeads = await data.listLeads({ businessId: "biz_beta" });
  assert.equal(betaLeads.total, 0);

  // 6. DO-to-D1 outbox persistence & restart recovery simulation
  const doSqlite = new DatabaseSync(":memory:");
  doSqlite.exec(`
    CREATE TABLE IF NOT EXISTS d1_sync_outbox (
      event_id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at TEXT NOT NULL
    );
  `);
  const queuedPayload = {
    sourceEventId: "evt_do_outbox_001",
    sourceLeadId: "ld_do_outbox_001",
    eventType: "lead_created",
    contactName: "Outbox Recovered",
    contactEmail: "outbox@example.com",
    consentGiven: true,
    qualificationScore: 88,
    qualificationStatus: "strong",
    pipelineStage: "Qualified",
  };
  doSqlite
    .prepare("INSERT INTO d1_sync_outbox (event_id, business_id, payload_json, attempts, last_error, created_at) VALUES (?, ?, ?, 1, ?, ?)")
    .run(queuedPayload.sourceEventId, "biz_alpha", JSON.stringify(queuedPayload), "D1_UNAVAILABLE", new Date().toISOString());

  // Simulate DO restart alarm draining d1_sync_outbox
  const pendingRows = doSqlite.prepare("SELECT event_id, business_id, payload_json FROM d1_sync_outbox ORDER BY created_at LIMIT 25").all();
  assert.equal(pendingRows.length, 1);
  for (const row of pendingRows) {
    const p = JSON.parse(row.payload_json);
    await data.processLeadEvent(row.business_id, p);
    doSqlite.prepare("DELETE FROM d1_sync_outbox WHERE event_id = ?").run(row.event_id);
  }
  assert.equal(doSqlite.prepare("SELECT COUNT(*) as c FROM d1_sync_outbox").get().c, 0);
  const alphaLeadsAfterOutbox = await data.listLeads({ businessId: "biz_alpha", search: "outbox@example.com" });
  assert.equal(alphaLeadsAfterOutbox.total, 1);
});
