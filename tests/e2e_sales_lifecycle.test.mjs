import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { SQLiteD1Adapter } from "../src/db/sqlite_adapter.ts";
import { TenantRegistry } from "../src/tenant_registry.ts";
import { CRM_MIGRATION_SQL, parseMigrationStatements } from "../src/crm/schema.ts";
import { CrmAuthService } from "../src/crm/auth.ts";
import { CrmDataService } from "../src/crm/data.ts";
import { extractVerifiedContactInfo } from "../src/contact.ts";
import { generateConsultativeSalesResponse } from "../src/consultative_engine.ts";
import { SalesAutomationService } from "../src/automation.ts";
import { toSalesBusinessConfig } from "../src/types/tenant.ts";
import { BUSINESS_TEMPLATES } from "../src/config/templates.ts";

function setupLifecycleEnv() {
  const db = new DatabaseSync(":memory:");
  const d1 = SQLiteD1Adapter.initSchema(db);
  for (const stmt of parseMigrationStatements(CRM_MIGRATION_SQL)) {
    d1.prepare(stmt).run();
  }
  const registry = new TenantRegistry(d1);
  const auth = new CrmAuthService(d1);
  const data = new CrmDataService(d1);
  return { db, d1, registry, auth, data };
}

test("E2E Sales Lifecycle: Conversation -> Qualification -> Consent -> D1 CRM -> Assignment -> Activity -> Task -> Automation", async () => {
  const { registry, auth, data } = setupLifecycleEnv();

  // 1. Provision SaaS business & sales rep for round-robin assignment
  const { business, config } = await registry.createBusiness(
    {
      name: "NovaFlow SaaS",
      slug: "novaflow-e2e",
      category: "saas",
      templateId: "saas",
    },
    "owner:test",
  );
  await data.ensurePipelineStages(business.id);

  const rep = await auth.createUser({
    businessId: business.id,
    email: "rep1@novaflow.example",
    displayName: "Rep One",
    password: "RepPassword123!",
    role: "sales_rep",
  });

  const salesConfig = toSalesBusinessConfig(config);

  // 2. Simulate customer conversation turns (qualification + multilingual consent + human handover)
  const leadState = {
    recordVersion: 0,
    leadId: "lead_e2e_001",
    visitorId: "vis_e2e_001",
    sessionId: `prospect~${business.id}~${Date.now()}~uuid1`,
    campaignSource: "linkedin",
    stage: "DISCOVER",
    leadScore: 20,
    qualificationStatus: "cold",
    qualification: {},
    contact: {},
    objections: [],
    bookingIntent: false,
    bookingUrlClicked: false,
    humanHandoverRequested: false,
    converted: false,
    nextAction: "Qualify prospect",
    lastActivity: new Date().toISOString(),
  };

  // Turn 1: Qualification & needs
  const msg1 = "We need a B2B SaaS workflow automation platform for 30 reps this month.";
  const r1 = generateConsultativeSalesResponse(msg1, leadState, salesConfig);
  assert.ok(r1.text.length > 10);

  // Turn 2: Multilingual Spanish consented contact capture
  const msg2 = "Me llamo Carlos Mendez. Contáctame por favor a carlos.mendez@acme.example o +1-555-234-5678.";
  const extracted = extractVerifiedContactInfo(msg2, leadState.contact);
  assert.equal(extracted.email, "carlos.mendez@acme.example");
  assert.equal(extracted.phone, "+1-555-234-5678");
  assert.equal(extracted.consent, true, "Spanish consent phrase must grant explicit consent");
  leadState.contact = { ...leadState.contact, ...extracted, consentTimestamp: new Date().toISOString() };

  // Turn 3: Multilingual human escalation
  const msg3 = "Quiero hablar con un humano por favor.";
  const r3 = generateConsultativeSalesResponse(msg3, leadState, salesConfig);
  assert.equal(r3.stage, "HUMAN_HANDOVER");
  assert.equal(r3.leadUpdate?.humanHandoverRequested, true);
  assert.equal(r3.triggerWebhook, "human_handover");

  leadState.stage = r3.stage;
  leadState.humanHandoverRequested = true;
  leadState.leadScore = 85;
  leadState.qualificationStatus = "hot_lead";

  // 3. Durable DO-to-D1 Native CRM ingestion
  const eventId = `evt_${Date.now()}_e2e`;
  const syncRes = await data.processLeadEvent(business.id, {
    sourceEventId: eventId,
    sourceLeadId: leadState.leadId,
    eventType: "human_handover",
    contactName: "Carlos Mendez",
    contactEmail: leadState.contact.email,
    contactPhone: leadState.contact.phone,
    consentGiven: true,
    consentTimestamp: leadState.contact.consentTimestamp,
    qualificationScore: leadState.leadScore,
    qualificationStatus: leadState.qualificationStatus,
    pipelineStage: "HUMAN_HANDOVER",
    aiSummary: "30-rep SaaS automation inquiry; Spanish consent captured; human handover requested.",
    conversationSessionId: leadState.sessionId,
    source: "linkedin",
    bookingIntent: false,
    humanHandoverRequested: true,
  });

  assert.ok(syncRes.leadId);
  assert.equal(syncRes.assignedTo, rep.id, "Lead must be round-robin assigned to sales rep");
  assert.equal(syncRes.autoTaskCreated, true, "Urgent follow-up task must be auto-created");

  // 4. Verify Lead, Contact, Activity, and Task in D1 Native CRM
  const storedLead = await data.getLead(business.id, syncRes.leadId);
  assert.ok(storedLead);
  assert.equal(storedLead.priority, "urgent");
  assert.equal(storedLead.assignedTo, rep.id);

  const activities = await data.getActivities(business.id, syncRes.leadId);
  assert.ok(activities.length >= 1, "Sales activity must be recorded");

  const tasks = await data.listTasks(business.id, { leadId: syncRes.leadId });
  assert.ok(tasks.length >= 1, "Follow-up task must exist");
  assert.match(tasks[0].title, /Human handover requested/i);

  // 5. Authorized Automation Webhook Dispatch (with HMAC verification & explicit execution state)
  let capturedHeaders = null;
  let capturedBody = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    capturedHeaders = init.headers;
    capturedBody = JSON.parse(init.body);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  try {
    const automation = new SalesAutomationService("https://activepieces.example/webhook/test", "super-secret-hmac-key");
    const autoRes = await automation.dispatchTenantAutomation({
      businessId: business.id,
      eventId,
      automationType: "human_handover_alert",
      payload: {
        leadId: syncRes.leadId,
        assignedTo: syncRes.assignedTo,
        qualificationScore: leadState.leadScore,
      },
    });
    assert.equal(autoRes.state, "executed");
    assert.equal(autoRes.httpStatus, 200);
    assert.ok(capturedHeaders["X-Signature-SHA256"], "HMAC SHA-256 signature header must be present");
    assert.equal(capturedHeaders["X-Business-Id"], business.id);
    assert.equal(capturedBody.automationType, "human_handover_alert");

    await data.recordAutomationExecution(business.id, {
      eventId,
      automationType: "human_handover_alert",
      executionState: autoRes.state,
      leadId: syncRes.leadId,
      httpStatus: autoRes.httpStatus,
      message: autoRes.message,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  const executions = await data.listAutomationExecutions(business.id);
  assert.equal(executions.length, 1);
  assert.equal(executions[0].executionState, "executed");

  // 6. Consent withdrawal redacts PII in D1 Native CRM
  const withdrawExtracted = extractVerifiedContactInfo("No me contacten, retiro mi consentimiento.", leadState.contact);
  assert.equal(withdrawExtracted.consent, false);

  await data.processLeadEvent(business.id, {
    sourceEventId: `${eventId}_withdraw`,
    sourceLeadId: leadState.leadId,
    eventType: "consent_withdrawn",
    consentGiven: false,
    qualificationScore: leadState.leadScore,
  });

  const redactedContact = await data.getContact(business.id, syncRes.contactId);
  assert.equal(redactedContact.fullName, "[Consent Withdrawn]");
  assert.equal(redactedContact.email, "");
  assert.equal(redactedContact.phone, "");
  assert.equal(redactedContact.consentGiven, false);
});
