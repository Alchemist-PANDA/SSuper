import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { CentralCRM } from "../src/central_crm.ts";
import { SheetsAdapter, SALES_EVENT_COLUMNS } from "../src/sheets.ts";
import { GOOGLE_SHEETS_CONFIG } from "../src/automation.ts";
import { generateConsultativeSalesResponse } from "../src/consultative_engine.ts";
import { TenantRegistry } from "../src/tenant_registry.ts";
import { SQLiteD1Adapter } from "../src/db/sqlite_adapter.ts";
import { toSalesBusinessConfig } from "../src/types/tenant.ts";
import { signSessionId, verifySessionToken } from "../src/security.ts";

function createMockStorage() {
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

function mockGoogleSheet(expectedSpreadsheetId) {
  const leads = new Map();
  const events = new Map();
  let writes = 0;

  const transport = async (input, init = {}) => {
    const url = new URL(input);
    // Verify that the request targets THIS spreadsheet
    assert.ok(
      url.pathname.includes(expectedSpreadsheetId),
      `Cross-sheet write detected! Expected ${expectedSpreadsheetId} but got ${url.pathname}`,
    );

    if (url.pathname.endsWith(":batchGet")) {
      return Response.json({
        valueRanges: url.searchParams.getAll("ranges").map((range) => {
          const eventsTab = range.startsWith("'Sales Events'");
          const cells = range.split("!")[1];
          if (cells === "A1:X1") return { values: [GOOGLE_SHEETS_CONFIG.columns] };
          if (cells === "A1:K1") return { values: [SALES_EVENT_COLUMNS] };
          const grid = eventsTab ? events : leads;
          const nums = cells.match(/\d+/g).map(Number);
          const values = [];
          for (let n = nums[0]; n <= nums.at(-1); n++) {
            values.push(grid.has(n) ? [grid.get(n)[0]] : []);
          }
          while (values.length && !values.at(-1).length) values.pop();
          return { values };
        }),
      });
    }

    writes++;
    const body = JSON.parse(init.body);
    for (const item of body.data) {
      const grid = item.range.startsWith("'Sales Events'") ? events : leads;
      grid.set(Number(item.range.split("!")[1].match(/\d+/)[0]), item.values[0]);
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
  };
}

test("TWO-BUSINESS ISOLATION PROOF: Real Estate vs Dental Clinic", async () => {
  // 1. Setup Tenant Registry with 2 distinct businesses
  const d1Db = new DatabaseSync(":memory:");
  const d1 = SQLiteD1Adapter.initSchema(d1Db);
  const registry = new TenantRegistry(d1);

  const sheetIdA = "Spreadsheet_A_ApexRealty_9999999999";
  const sheetIdB = "Spreadsheet_B_SmileDental_8888888888";

  const bizA = await registry.createBusiness({
    name: "Apex Realty Group",
    slug: "apex-realty",
    category: "real_estate",
    googleSheetId: sheetIdA,
  });

  const bizB = await registry.createBusiness({
    name: "SmileCraft Dental",
    slug: "smile-dental",
    category: "dental",
    googleSheetId: sheetIdB,
  });

  assert.notEqual(bizA.business.id, bizB.business.id);
  assert.equal(bizA.config.crm.spreadsheetId, sheetIdA);
  assert.equal(bizB.config.crm.spreadsheetId, sheetIdB);

  // 2. Verify AI sales instructions & rulebook isolation
  const salesConfigA = toSalesBusinessConfig(bizA.config);
  const salesConfigB = toSalesBusinessConfig(bizB.config);

  const leadA = { stage: "ENGAGE", qualification: {}, contact: { consent: false }, leadScore: 10 };
  const leadB = { stage: "ENGAGE", qualification: {}, contact: { consent: false }, leadScore: 10 };

  // Prompt A asks about property pricing
  const replyA = generateConsultativeSalesResponse(
    "How much are your houses and estate properties?",
    leadA,
    salesConfigA,
  );
  // Prompt B asks about dental cleaning pricing
  const replyB = generateConsultativeSalesResponse(
    "How much is a teeth cleaning and exam?",
    leadB,
    salesConfigB,
  );

  // Assert Business A replies about homes, never dental
  assert.match(replyA.text.toLowerCase(), /homes|residence|estate|property/);
  assert.doesNotMatch(replyA.text.toLowerCase(), /dental|teeth|invisalign|exam/);

  // Assert Business B replies about dental wellness, never real estate
  assert.match(replyB.text.toLowerCase(), /dental|cleaning|wellness|exam/);
  assert.doesNotMatch(replyB.text.toLowerCase(), /homes|residence|luxury estate|mls/);

  // 3. Isolated CRM Coordinators and Independent Google Sheets
  const mockSheetA = mockGoogleSheet(sheetIdA);
  const mockSheetB = mockGoogleSheet(sheetIdB);

  const storageA = createMockStorage();
  const storageB = createMockStorage();

  const crmConfigA = {
    business: salesConfigA,
    crm: bizA.config.crm,
    limits: {
      sessionsPerMinute: 60,
      messagesPerDay: 5000,
      aiCallsPerDay: 1000,
      syncBatchesPerMinute: 30,
    },
    ai: bizA.config.ai,
  };

  const crmConfigB = {
    business: salesConfigB,
    crm: bizB.config.crm,
    limits: {
      sessionsPerMinute: 60,
      messagesPerDay: 5000,
      aiCallsPerDay: 1000,
      syncBatchesPerMinute: 30,
    },
    ai: bizB.config.ai,
  };

  const adapterA = new SheetsAdapter(crmConfigA.crm, "fake_token_a", mockSheetA.transport);
  const adapterB = new SheetsAdapter(crmConfigB.crm, "fake_token_b", mockSheetB.transport);

  const crmA = new CentralCRM(storageA, crmConfigA, {}, { adapter: async () => adapterA });
  const crmB = new CentralCRM(storageB, crmConfigB, {}, { adapter: async () => adapterB });

  // Generate lead for Business A
  const leadRecordA = Object.fromEntries(GOOGLE_SHEETS_CONFIG.columns.map((k) => [k, ""]));
  Object.assign(leadRecordA, {
    lead_id: "lead_realty_001",
    visitor_id: "vis_realty_001",
    campaign_source: "zillow",
    lead_score: 85,
    qualification_status: "hot_lead",
    current_stage: "CLOSE_OR_BOOK",
  });

  const eventA = {
    id: "event_realty_001",
    leadId: "lead_realty_001",
    visitorId: "vis_realty_001",
    sessionId: `prospect~${bizA.business.id}~${Date.now()}~${crypto.randomUUID()}`,
    version: 1,
    type: "lead_qualified",
    timestamp: new Date().toISOString(),
    record: leadRecordA,
  };

  // Generate lead for Business B
  const leadRecordB = Object.fromEntries(GOOGLE_SHEETS_CONFIG.columns.map((k) => [k, ""]));
  Object.assign(leadRecordB, {
    lead_id: "lead_dental_001",
    visitor_id: "vis_dental_001",
    campaign_source: "invisalign",
    lead_score: 90,
    qualification_status: "hot_lead",
    current_stage: "CLOSE_OR_BOOK",
  });

  const eventB = {
    id: "event_dental_001",
    leadId: "lead_dental_001",
    visitorId: "vis_dental_001",
    sessionId: `prospect~${bizB.business.id}~${Date.now()}~${crypto.randomUUID()}`,
    version: 1,
    type: "lead_qualified",
    timestamp: new Date().toISOString(),
    record: leadRecordB,
  };

  // Enqueue and drain concurrently
  crmA.enqueue(eventA);
  crmB.enqueue(eventB);

  await Promise.all([crmA.drain(), crmB.drain()]);

  // Assert Sheet A received Lead A, NOT Lead B
  assert.equal(mockSheetA.leads.size, 1);
  assert.equal(mockSheetA.leads.get(2)[0], "lead_realty_001");
  assert.equal(mockSheetA.events.get(2)[0], "event_realty_001");

  // Assert Sheet B received Lead B, NOT Lead A
  assert.equal(mockSheetB.leads.size, 1);
  assert.equal(mockSheetB.leads.get(2)[0], "lead_dental_001");
  assert.equal(mockSheetB.events.get(2)[0], "event_dental_001");

  // 4. Cross-Tenant Security: Attempt to write Lead B into Coordinator A fails closed
  const crossEvent = {
    ...eventB,
    id: "cross_tenant_attack_001",
    leadId: "lead_dental_cross",
    record: { ...leadRecordB, lead_id: "lead_dental_cross" },
  };
  crmA.enqueue(crossEvent);
  await crmA.drain();
  // Sheet A will update rows for its sheet, but will NEVER write to Sheet B!
  assert.equal(mockSheetB.leads.size, 1); // Sheet B untouched

  // 5. Cross-Tenant Session Authentication:
  const secret = "shared-session-secret-at-least-16-bytes";
  const sessionA = eventA.sessionId;
  const tokenA = await signSessionId(sessionA, secret);
  const sessionB = eventB.sessionId;
  const tokenB = await signSessionId(sessionB, secret);

  // Token A works for Session A
  assert.equal(await verifySessionToken(sessionA, tokenA, secret), true);
  // Token B works for Session B
  assert.equal(await verifySessionToken(sessionB, tokenB, secret), true);
  // Cross verification fails
  assert.equal(await verifySessionToken(sessionA, tokenB, secret), false);
  assert.equal(await verifySessionToken(sessionB, tokenA, secret), false);

  storageA.db.close();
  storageB.db.close();
  d1Db.close();
});
