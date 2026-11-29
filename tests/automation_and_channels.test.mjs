/**
 * Sales Automation, Missed Follow-Up Detection & Channel Integration Tests
 */

import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { CRM_MIGRATION_SQL, parseMigrationStatements } from "../src/crm/schema.ts";
import { CrmAuthService } from "../src/crm/auth.ts";
import { CrmDataService } from "../src/crm/data.ts";
import { handleCrmRoutes } from "../src/crm/routes.ts";
import { SalesAutomationService } from "../src/automation.ts";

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
  raw.exec("INSERT INTO businesses (id, slug, name) VALUES ('biz_one', 'one', 'Business One')");
  raw.exec("INSERT INTO businesses (id, slug, name) VALUES ('biz_two', 'two', 'Business Two')");
  return { raw, db: createTestD1(raw) };
}

test("Automation: Round-robin rep assignment, auto follow-up tasks, and missed follow-up escalation", async () => {
  const { raw, db } = setupDb();
  const auth = new CrmAuthService(db);
  const data = new CrmDataService(db);

  const rep1 = await auth.createUser({
    businessId: "biz_one",
    email: "rep1@one.test",
    displayName: "Rep One",
    password: "RepPassword123!",
    role: "sales_rep",
  });
  const rep2 = await auth.createUser({
    businessId: "biz_one",
    email: "rep2@one.test",
    displayName: "Rep Two",
    password: "RepPassword123!",
    role: "sales_rep",
  });

  // Event 1: Qualified lead -> auto-assigned to rep1 + auto follow-up task
  const res1 = await data.processLeadEvent("biz_one", {
    sourceEventId: "evt_auto_1",
    sourceLeadId: "ld_auto_1",
    eventType: "lead_created",
    contactName: "Prospect One",
    contactEmail: "p1@example.com",
    consentGiven: true,
    qualificationScore: 82,
    qualificationStatus: "strong",
    pipelineStage: "Qualified",
    aiSummary: "Needs 20 seats",
  });
  assert.equal(res1.created, true);
  assert.equal(res1.assignedTo, rep1.id);
  assert.equal(res1.autoTaskCreated, true);

  // Event 2: Handover lead -> round-robin assigns to rep2 + urgent handover task
  const res2 = await data.processLeadEvent("biz_one", {
    sourceEventId: "evt_auto_2",
    sourceLeadId: "ld_auto_2",
    eventType: "handover_requested",
    contactName: "Prospect Two",
    contactEmail: "p2@example.com",
    consentGiven: true,
    qualificationScore: 76,
    qualificationStatus: "strong",
    pipelineStage: "Qualified",
    humanHandoverRequested: true,
  });
  assert.equal(res2.assignedTo, rep2.id);
  assert.equal(res2.autoTaskCreated, true);

  // Re-delivering same lead should not create duplicate task
  const res2Dup = await data.processLeadEvent("biz_one", {
    sourceEventId: "evt_auto_2_upd",
    sourceLeadId: "ld_auto_2",
    eventType: "lead_updated",
    contactName: "Prospect Two",
    contactEmail: "p2@example.com",
    consentGiven: true,
    qualificationScore: 78,
    qualificationStatus: "strong",
    pipelineStage: "Qualified",
    humanHandoverRequested: true,
  });
  assert.equal(res2Dup.created, false);
  assert.equal(res2Dup.autoTaskCreated, false);

  // Missed follow-up detection: backdate a task due_date and verify escalation
  const tasks = await data.listTasks("biz_one");
  assert.equal(tasks.length, 2);
  const pastDue = new Date(Date.now() - 3600 * 1000).toISOString();
  raw.prepare("UPDATE crm_tasks SET due_date = ?, priority = 'medium' WHERE id = ?").run(pastDue, tasks[0].id);

  const missed = await data.detectMissedFollowUps("biz_one");
  assert.equal(missed.overdueTasks.length, 1);
  assert.equal(missed.escalatedCount, 1);

  const escalatedTask = await data.getTask("biz_one", tasks[0].id);
  assert.equal(escalatedTask.priority, "urgent");

  // Biz Two remains isolated
  const bizTwoTasks = await data.listTasks("biz_two");
  assert.equal(bizTwoTasks.length, 0);
});

test("Automation: Explicit webhook execution states (cancelled, executed, failed) and HMAC signing", async () => {
  // 1. No webhook URL -> cancelled (never falsely claims executed)
  const unconfigured = new SalesAutomationService(undefined, undefined);
  const cancelRes = await unconfigured.dispatchTenantAutomation({
    businessId: "biz_one",
    eventId: "evt_wh_0",
    automationType: "qualified_lead_notification",
    payload: { score: 85 },
  });
  assert.equal(cancelRes.state, "cancelled");

  // 2. Successful HTTP 200 webhook with HMAC signature verification
  const originalFetch = globalThis.fetch;
  let capturedHeaders = null;
  let capturedBody = null;
  try {
    globalThis.fetch = async (_url, init) => {
      capturedHeaders = init.headers;
      capturedBody = init.body;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };
    const svc = new SalesAutomationService("https://hooks.example.test/ap", "super-secret-hmac-key");
    const okRes = await svc.dispatchTenantAutomation({
      businessId: "biz_one",
      eventId: "evt_wh_1",
      automationType: "human_handover_alert",
      payload: { leadId: "ld_123" },
    });
    assert.equal(okRes.state, "executed");
    assert.equal(okRes.httpStatus, 200);
    assert.equal(capturedHeaders["X-Business-Id"], "biz_one");
    assert.equal(capturedHeaders["X-Idempotency-Key"], "evt_wh_1");
    assert.ok(capturedHeaders["X-Signature-SHA256"] && capturedHeaders["X-Signature-SHA256"].length === 64);
    assert.ok(capturedBody.includes("human_handover_alert"));

    // 3. Failing HTTP 500 webhook -> failed
    globalThis.fetch = async () => new Response("Down", { status: 500 });
    const failRes = await svc.dispatchTenantAutomation({
      businessId: "biz_one",
      eventId: "evt_wh_2",
      automationType: "appointment_request",
      payload: { leadId: "ld_123" },
    });
    assert.equal(failRes.state, "failed");
    assert.equal(failRes.httpStatus, 500);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Automation API routes: /api/crm/automations and /check-followups enforce auth and tenancy", async () => {
  const { db } = setupDb();
  const auth = new CrmAuthService(db);
  const data = new CrmDataService(db);

  await auth.createUser({
    businessId: "biz_one",
    email: "admin@one.test",
    displayName: "One Admin",
    password: "Password123!",
    role: "business_admin",
  });
  await data.recordAutomationExecution("biz_one", {
    eventId: "evt_a1",
    automationType: "qualified_lead_notification",
    executionState: "executed",
    message: "Delivered",
  });
  await data.recordAutomationExecution("biz_two", {
    eventId: "evt_b1",
    automationType: "qualified_lead_notification",
    executionState: "failed",
    message: "Secret Biz Two Failure",
  });

  const loginRes = await handleCrmRoutes({
    db,
    request: new Request("https://crm.test/api/crm/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.77" },
      body: JSON.stringify({ email: "admin@one.test", password: "Password123!" }),
    }),
    url: new URL("https://crm.test/api/crm/login"),
    corsHeaders: {},
    adminToken: "adm_secret",
  });
  const { csrfToken } = await loginRes.json();
  const cookie = loginRes.headers.get("Set-Cookie").split(";")[0];

  const listRes = await handleCrmRoutes({
    db,
    request: new Request("https://crm.test/api/crm/automations", { headers: { Cookie: cookie } }),
    url: new URL("https://crm.test/api/crm/automations"),
    corsHeaders: {},
    adminToken: "adm_secret",
  });
  assert.equal(listRes.status, 200);
  const listData = await listRes.json();
  assert.equal(listData.executions.length, 1);
  assert.equal(listData.executions[0].eventId, "evt_a1");

  const checkRes = await handleCrmRoutes({
    db,
    request: new Request("https://crm.test/api/crm/automations/check-followups", {
      method: "POST",
      headers: { Cookie: cookie, "X-CRM-CSRF": csrfToken },
    }),
    url: new URL("https://crm.test/api/crm/automations/check-followups"),
    corsHeaders: {},
    adminToken: "adm_secret",
  });
  assert.equal(checkRes.status, 200);
});
