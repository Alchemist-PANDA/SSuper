import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { CentralCRM } from "../src/central_crm.ts";
import { SheetsAdapter, SALES_EVENT_COLUMNS, retryDelay } from "../src/sheets.ts";
import { OpenAICompatibleAdapter } from "../src/ai_provider.ts";
import { GOOGLE_SHEETS_CONFIG, SalesAutomationService } from "../src/automation.ts";
import { BUSINESS_CONFIG } from "../src/config/businessConfig.ts";
import { getRuntimeConfig, freshSession, isProspectSession } from "../src/runtimeConfig.ts";
import {
  signSessionId,
  verifySessionToken,
  parseCookies,
  validateSessionAccess,
  constantTimeEqual,
} from "../src/security.ts";
import { extractVerifiedContactInfo } from "../src/contact.ts";
import { generateConsultativeSalesResponse } from "../src/consultative_engine.ts";

function storage() {
  const db = new DatabaseSync(":memory:");
  return {
    db,
    sql: {
      exec(sql, ...args) {
        if (!args.length && sql.split(";").filter((x) => x.trim()).length > 1) {
          db.exec(sql);
          return { toArray: () => [] };
        }
        const rows = db.prepare(sql).all(...args);
        return { toArray: () => rows };
      },
    },
    transactionSync(fn) {
      db.exec("BEGIN");
      try {
        const out = fn();
        db.exec("COMMIT");
        return out;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
const config = getRuntimeConfig({
  CRM_PROVIDER: "sheets",
  GOOGLE_SHEET_ID: "sheet",
  AI_CALLS_PER_DAY: "100",
  SYNC_BATCHES_PER_MINUTE: "30",
});
const record = Object.fromEntries(GOOGLE_SHEETS_CONFIG.columns.map((key) => [key, ""]));
Object.assign(record, {
  lead_id: "lead1",
  visitor_id: "visitor1",
  campaign_source: "direct",
  phone: "+1-415-555-0188",
  lead_score: 70,
  qualification_status: "qualified",
  current_stage: "QUALIFY",
});
const event = {
  id: "event1",
  leadId: "lead1",
  visitorId: "visitor1",
  sessionId: `prospect~${Date.now()}~${crypto.randomUUID()}`,
  version: 1,
  type: "lead_qualified",
  timestamp: new Date().toISOString(),
  record,
};

function mockGoogle() {
  const leads = new Map(),
    events = new Map();
  let writes = 0,
    failure = 0,
    uncertain = false;
  const transport = async (input, init = {}) => {
    const url = new URL(input);
    if (url.pathname.endsWith(":batchGet"))
      return Response.json({
        valueRanges: url.searchParams.getAll("ranges").map((range) => {
          const eventsTab = range.startsWith("'Sales Events'");
          const cells = range.split("!")[1];
          if (cells === "A1:X1") return { values: [GOOGLE_SHEETS_CONFIG.columns] };
          if (cells === "A1:K1") return { values: [SALES_EVENT_COLUMNS] };
          const grid = eventsTab ? events : leads;
          const nums = cells.match(/\d+/g).map(Number),
            values = [];
          for (let n = nums[0]; n <= nums.at(-1); n++)
            values.push(grid.has(n) ? [grid.get(n)[0]] : []);
          while (values.length && !values.at(-1).length) values.pop();
          return { values };
        }),
      });
    writes++;
    if (failure)
      return new Response("", {
        status: failure,
        headers: { "Retry-After": "60" },
      });
    const body = JSON.parse(init.body);
    assert.equal(body.valueInputOption, "RAW");
    for (const item of body.data) {
      const grid = item.range.startsWith("'Sales Events'") ? events : leads;
      grid.set(Number(item.range.split("!")[1].match(/\d+/)[0]), item.values[0]);
    }
    if (uncertain) {
      uncertain = false;
      throw new Error("response lost after commit");
    }
    return Response.json({ totalUpdatedRows: body.data.length });
  };
  return {
    leads,
    events,
    transport,
    get writes() {
      return writes;
    },
    set failure(v) {
      failure = v;
    },
    set uncertain(v) {
      uncertain = v;
    },
  };
}
function crmWith(mock, s = storage()) {
  const adapter = new SheetsAdapter(config.crm, "fake", mock.transport);
  return {
    s,
    crm: new CentralCRM(s, config, {}, { adapter: async () => adapter }),
  };
}

test("session tokens and one-business prospect IDs fail closed", async () => {
  const secret = "s".repeat(32),
    session = `prospect~${Date.now()}~${crypto.randomUUID()}`,
    token = await signSessionId(session, secret);
  assert.equal(isProspectSession(session), true);
  assert.equal(freshSession(session), true);
  assert.equal(await verifySessionToken(session, token, secret), true);
  assert.equal(await verifySessionToken(session + "x", token, secret), false);
  assert.equal(isProspectSession(`tenant~${Date.now()}~${crypto.randomUUID()}`), false);
  assert.doesNotThrow(() => parseCookies("x=%ZZ"));
  assert.equal(await constantTimeEqual("owner-secret", "owner-secret"), true);
  assert.equal(await constantTimeEqual("owner-secret", "wrong"), false);
  assert.equal(
    (
      await validateSessionAccess(
        new Request(`https://example.test/agents/chat-agent/${session}?token=${token}`),
        session,
        secret,
      )
    ).allowed,
    false,
  );
});

test("owner index includes non-Sheets leads and admin sessions expire safely", () => {
  const mock = mockGoogle(),
    { s, crm } = crmWith(mock);
  const indexed = {
    ...event,
    id: "index1",
    type: "lead_indexed",
    sheetEligible: false,
    record: {
      ...record,
      contact_consent: false,
      customer_name: "",
      email: "",
      phone: "",
      lead_score: 12,
      qualification_status: "insufficient_evidence",
    },
  };
  crm.enqueue(indexed);
  assert.equal(s.sql.exec("SELECT count(*) n FROM crm_leads").toArray()[0].n, 0);
  assert.equal(s.sql.exec("SELECT count(*) n FROM crm_events").toArray()[0].n, 0);
  const listed = crm.ownerLeads({ category: "insufficient_evidence" });
  assert.equal(listed.total, 1);
  assert.equal(listed.leads[0].syncStatus, "not_eligible");
  assert.equal(crm.setOwnerFollowUp("lead1", "follow_up"), true);
  assert.equal(crm.ownerLeadIndex("lead1").followUpStatus, "follow_up");

  crm.createAdminSession("hash", "csrf", 1_000_000);
  assert.deepEqual(crm.validateAdminSession("hash", 1_000_001), {
    csrfToken: "csrf",
  });
  assert.equal(crm.validateAdminSession("hash", 1_000_000 + 31 * 60 * 1000), null);
  s.db.close();
});

test("consent negation, withdrawal and contact validation", () => {
  assert.notEqual(
    extractVerifiedContactInfo("Do not contact me at test@example.com").consent,
    true,
  );
  assert.deepEqual(
    extractVerifiedContactInfo("Stop emailing me", {
      consent: true,
      email: "a@example.com",
    }),
    { consent: false },
  );
  const yes = extractVerifiedContactInfo(
    "My name is Alice Smith. Please contact me at alice@example.com. Phone: +1-415-555-0188",
  );
  assert.equal(yes.email, "alice@example.com");
  assert.equal(yes.phone, "+1-415-555-0188");
  assert.equal(yes.consent, true);
});

test("RAW direct Sheets mapping preserves formula-like customer values on both tabs", async () => {
  const mock = mockGoogle(),
    adapter = new SheetsAdapter(config.crm, "fake", mock.transport);
  const lead = GOOGLE_SHEETS_CONFIG.columns.map(() => "");
  lead[0] = "lead1";
  lead[8] = "=1+1\nعلی";
  const salesEvent = Array(SALES_EVENT_COLUMNS.length).fill("");
  salesEvent[0] = "event1";
  salesEvent[1] = "lead1";
  await adapter.write([
    { tab: "leads", row: 2, id: "lead1", values: lead },
    { tab: "events", row: 2, id: "event1", values: salesEvent },
  ]);
  assert.equal(mock.leads.get(2)[8], "=1+1\nعلی");
  assert.equal(mock.events.get(2)[0], "event1");
});

test("idempotent lead upsert and Sales Events dedup use stable reserved rows", async () => {
  const mock = mockGoogle(),
    { s, crm } = crmWith(mock);
  crm.enqueue(event);
  crm.enqueue(event);
  await Promise.all(
    Array.from({ length: 10 }, () => Promise.resolve().then(() => crm.enqueue(event))),
  );
  assert.equal(s.sql.exec("SELECT count(*) n FROM crm_events").toArray()[0].n, 1);
  await crm.drain();
  assert.equal(mock.leads.size, 1);
  assert.equal(mock.events.size, 1);
  crm.enqueue({
    ...event,
    id: "event2",
    version: 2,
    timestamp: new Date().toISOString(),
    record: { ...record, lead_score: 90 },
  });
  await crm.drain();
  assert.equal(mock.leads.size, 1);
  assert.equal(mock.events.size, 2);
  assert.equal(mock.leads.get(2)[14], 90);
  s.db.close();
});

test("uncertain acknowledgement and 429 recover without duplicate rows", async () => {
  const mock = mockGoogle(),
    { s, crm } = crmWith(mock);
  crm.enqueue(event);
  mock.uncertain = true;
  await crm.drain();
  assert.equal(mock.leads.size, 1);
  assert.equal(mock.events.size, 1);
  s.sql.exec("UPDATE crm_events SET next_retry=0");
  await crm.drain();
  assert.equal(mock.leads.size, 1);
  assert.equal(mock.events.size, 1);
  assert.equal(s.sql.exec("SELECT status FROM crm_events").toArray()[0].status, "delivered");
  crm.enqueue({ ...event, id: "event2", version: 2 });
  mock.failure = 429;
  await crm.drain();
  assert.equal(
    s.sql.exec("SELECT status FROM crm_events WHERE event_id='event2'").toArray()[0].status,
    "pending",
  );
  assert.ok(retryDelay(50, () => 1) <= 3600000);
  s.db.close();
});

test("OpenAI-compatible adapter switches provider without sales-logic changes", async () => {
  const adapter = new OpenAICompatibleAdapter(
    "https://mock.example/v1",
    "secret",
    "mock-model",
    async (_url, init) => {
      const request = JSON.parse(init.body);
      assert.equal(request.messages[0].role, "system");
      return Response.json({
        model: "mock-model",
        choices: [{ message: { content: "Provider-neutral reply" } }],
        usage: { prompt_tokens: 10, completion_tokens: 3 },
      });
    },
  );
  const result = await adapter.generate({
    system: "same sales rules",
    messages: [{ role: "user", content: "hello" }],
  });
  assert.equal(result.text, "Provider-neutral reply");
  assert.equal(result.provider, "openai-compatible");
  assert.equal(result.inputTokens, 10);
});

test("booking and handover never become verified conversions", () => {
  const lead = {
    stage: "ENGAGE",
    qualification: {},
    contact: { consent: false },
  };
  const response = generateConsultativeSalesResponse("talk to a human", lead, BUSINESS_CONFIG);
  assert.equal(response.stage, "HUMAN_HANDOVER");
  assert.equal(response.leadUpdate.converted, undefined);
  assert.match(response.text, /does not confirm/);
  const service = new SalesAutomationService();
  assert.equal(
    service.toCRMRecord(
      {
        ...lead,
        leadId: "l",
        visitorId: "v",
        sessionId: "s",
        campaignSource: "direct",
        leadScore: 1,
        qualificationStatus: "unqualified",
        objectionsHandled: [],
        bookingIntent: false,
        humanHandoverRequested: false,
        converted: false,
        nextAction: "x",
        createdAt: "x",
        lastActivity: "x",
      },
      "x",
      undefined,
      true,
    ).verified_conversion,
    false,
  );
});
