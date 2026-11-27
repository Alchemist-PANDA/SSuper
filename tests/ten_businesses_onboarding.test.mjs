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
    assert.ok(
      url.pathname.includes(expectedSpreadsheetId),
      `Cross-sheet write violation! Expected ${expectedSpreadsheetId} but got ${url.pathname}`,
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

test("TEN-BUSINESS ACCEPTANCE TEST: Complete 10-Tenant Platform Validation", async () => {
  // 1. Initialize Authoritative D1 Tenant Registry
  const d1Db = new DatabaseSync(":memory:");
  const d1 = SQLiteD1Adapter.initSchema(d1Db);
  const registry = new TenantRegistry(d1);

  // Specifications for 10 independent businesses
  const TEN_BUSINESS_SPECS = [
    {
      name: "Apex Realty Group",
      slug: "apex-realty",
      category: "real_estate",
      templateId: "real_estate",
      sheetId: "Sheet_01_ApexRealty_11111111",
    },
    {
      name: "SmileCraft Dental Spa",
      slug: "smile-dental",
      category: "dental",
      templateId: "dental",
      sheetId: "Sheet_02_SmileDental_22222222",
    },
    {
      name: "OmniScale Growth Agency",
      slug: "omniscale-agency",
      category: "agency",
      templateId: "agency",
      sheetId: "Sheet_03_OmniScale_33333333",
    },
    {
      name: "CloudMetrics AI",
      slug: "cloudmetrics-saas",
      category: "generic",
      templateId: "generic",
      sheetId: "Sheet_04_CloudMetrics_44444444",
    },
    {
      name: "CodeMasters Institute",
      slug: "codemasters-academy",
      category: "generic",
      templateId: "generic",
      sheetId: "Sheet_05_CodeMasters_55555555",
    },
    {
      name: "Prestige Exotic Motors",
      slug: "prestige-motors",
      category: "real_estate",
      templateId: "real_estate",
      sheetId: "Sheet_06_PrestigeMotors_66666666",
    },
    {
      name: "Zenith Fitness & Wellness",
      slug: "zenith-fitness",
      category: "dental",
      templateId: "dental",
      sheetId: "Sheet_07_ZenithFitness_77777777",
    },
    {
      name: "Solaris Legal Partners",
      slug: "solaris-legal",
      category: "agency",
      templateId: "agency",
      sheetId: "Sheet_08_SolarisLegal_88888888",
    },
    {
      name: "Nova Wealth Advisory",
      slug: "nova-wealth",
      category: "generic",
      templateId: "generic",
      sheetId: "Sheet_09_NovaWealth_99999999",
    },
    {
      name: "Paws & Claws Veterinary Hospital",
      slug: "paws-claws-vet",
      category: "dental",
      templateId: "dental",
      sheetId: "Sheet_10_PawsClawsVet_10101010",
    },
  ];

  // 2. Provision Businesses 1 through 10 via Configuration (Zero Code Changes)
  const provisioned = [];
  for (const spec of TEN_BUSINESS_SPECS) {
    const created = await registry.createBusiness(
      {
        name: spec.name,
        slug: spec.slug,
        category: spec.category,
        templateId: spec.templateId,
        googleSheetId: spec.sheetId,
      },
      "platform_admin",
    );
    provisioned.push(created);
  }

  assert.equal(provisioned.length, 10);
  const allInRegistry = await registry.listBusinesses();
  assert.equal(allInRegistry.length, 10);

  // Verify unique immutable IDs and slugs
  const allIds = new Set(provisioned.map((p) => p.business.id));
  const allSlugs = new Set(provisioned.map((p) => p.business.slug));
  assert.equal(allIds.size, 10, "All 10 business IDs must be distinct and unique");
  assert.equal(allSlugs.size, 10, "All 10 slugs must be distinct and unique");

  // 3. Setup 10 Independent Mock Google Sheets & 10 Dedicated CRM Coordinators
  const crmInstances = [];
  const storages = [];
  const mockSheets = [];

  for (let i = 0; i < 10; i++) {
    const biz = provisioned[i];
    const spec = TEN_BUSINESS_SPECS[i];
    const mockSheet = mockGoogleSheet(spec.sheetId);
    mockSheets.push(mockSheet);

    const storage = createMockStorage();
    storages.push(storage);

    const salesConfig = toSalesBusinessConfig(biz.config);
    const crmRuntimeConfig = {
      business: salesConfig,
      crm: biz.config.crm,
      limits: {
        sessionsPerMinute: 60,
        messagesPerDay: 5000,
        aiCallsPerDay: 1000,
        syncBatchesPerMinute: 30,
      },
      ai: biz.config.ai,
    };

    const adapter = new SheetsAdapter(
      crmRuntimeConfig.crm,
      `token_${biz.business.id}`,
      mockSheet.transport,
    );
    const crm = new CentralCRM(storage, crmRuntimeConfig, {}, { adapter: async () => adapter });
    crmInstances.push({ biz, crm, mockSheet, spec, salesConfig });
  }

  // 4. Concurrently simulate active customer conversations across all 10 businesses
  const conversationResults = await Promise.all(
    crmInstances.map(async ({ biz, salesConfig, spec }, idx) => {
      const leadState = {
        stage: "ENGAGE",
        qualification: {},
        contact: { consent: false },
        leadScore: 10,
      };
      const response = generateConsultativeSalesResponse(
        "What are your services and pricing packages?",
        leadState,
        salesConfig,
      );
      return { idx, biz, response, spec };
    }),
  );

  // Verify sales intelligence fidelity per business
  for (const { biz, response, spec } of conversationResults) {
    assert.match(response.text.toLowerCase(), new RegExp(biz.business.name.toLowerCase()));
  }

  // 5. Concurrently ingest and synchronize leads for all 10 businesses
  const sessionSecret = "multi-tenant-test-secret-at-least-16-bytes";
  const events = [];

  for (let i = 0; i < 10; i++) {
    const { biz, crm, spec } = crmInstances[i];
    const leadRecord = Object.fromEntries(GOOGLE_SHEETS_CONFIG.columns.map((k) => [k, ""]));
    Object.assign(leadRecord, {
      lead_id: `lead_tenant_${i + 1}`,
      visitor_id: `vis_tenant_${i + 1}`,
      campaign_source: "web_search",
      lead_score: 75 + i,
      qualification_status: "qualified",
      current_stage: "QUALIFY",
    });

    const sessionId = `prospect~${biz.business.id}~${Date.now()}~${crypto.randomUUID()}`;
    const token = await signSessionId(sessionId, sessionSecret);

    // Cryptographic validation
    assert.equal(await verifySessionToken(sessionId, token, sessionSecret), true);

    const event = {
      id: `event_tenant_${i + 1}`,
      leadId: `lead_tenant_${i + 1}`,
      visitorId: `vis_tenant_${i + 1}`,
      sessionId,
      version: 1,
      type: "lead_qualified",
      timestamp: new Date().toISOString(),
      record: leadRecord,
    };

    events.push({ crm, event, spec, index: i });
  }

  // Enqueue all 10 events
  for (const { crm, event } of events) {
    crm.enqueue(event);
  }

  // Concurrently drain all 10 CRM coordinators
  await Promise.all(crmInstances.map(({ crm }) => crm.drain()));

  // 6. Verify Strict Destination Isolation Across All 10 Google Sheets
  for (let i = 0; i < 10; i++) {
    const { mockSheet, spec } = crmInstances[i];
    assert.equal(mockSheet.leads.size, 1, `Sheet ${spec.sheetId} must have exactly 1 lead`);
    assert.equal(mockSheet.events.size, 1, `Sheet ${spec.sheetId} must have exactly 1 sales event`);

    const storedLead = mockSheet.leads.get(2);
    assert.equal(
      storedLead[0],
      `lead_tenant_${i + 1}`,
      `Lead ID on sheet ${spec.sheetId} must match tenant ${i + 1}`,
    );

    const storedEvent = mockSheet.events.get(2);
    assert.equal(storedEvent[0], `event_tenant_${i + 1}`);
  }

  // 7. Verify Negative Security: Cross-Tenant Session Hijacking Across All 10 Tenants
  for (let i = 0; i < 10; i++) {
    const nextIdx = (i + 1) % 10;
    const sessionI = events[i].event.sessionId;
    const tokenNext = await signSessionId(events[nextIdx].event.sessionId, sessionSecret);

    // Token for tenant (i+1) must NEVER authenticate session for tenant i
    assert.equal(
      await verifySessionToken(sessionI, tokenNext, sessionSecret),
      false,
      `Cross-tenant token leak between tenant ${i} and tenant ${nextIdx}`,
    );
  }

  // 8. Test Business Pausing & Activation Behavior
  // Pause Business 4 (CloudMetrics AI)
  const pausedBiz = await registry.setBusinessStatus(
    provisioned[3].business.id,
    "paused",
    "ops_admin",
  );
  assert.equal(pausedBiz.status, "paused");

  const resolvedPaused = await registry.resolveTenant(provisioned[3].business.slug);
  assert.equal(resolvedPaused?.summary.status, "paused");

  // Businesses 1, 2, 3, 5-10 remain active
  const resolvedActive = await registry.resolveTenant(provisioned[0].business.slug);
  assert.equal(resolvedActive?.summary.status, "active");

  // Re-activate Business 4
  const reactivated = await registry.setBusinessStatus(
    provisioned[3].business.id,
    "active",
    "ops_admin",
  );
  assert.equal(reactivated.status, "active");

  // 9. Clean up test databases
  for (const s of storages) s.db.close();
  d1Db.close();
});
