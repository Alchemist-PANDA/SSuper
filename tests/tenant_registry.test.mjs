import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { TenantRegistry } from "../src/tenant_registry.ts";
import { SQLiteD1Adapter } from "../src/db/sqlite_adapter.ts";
import { signSessionId, verifySessionToken } from "../src/security.ts";
import { isProspectSession, getBusinessIdFromSession, freshSession } from "../src/runtimeConfig.ts";

function createTestRegistry() {
  const db = new DatabaseSync(":memory:");
  const d1 = SQLiteD1Adapter.initSchema(db);
  const registry = new TenantRegistry(d1);
  return { db, d1, registry };
}

test("TenantRegistry creates business from template with version 1 and audit log", async () => {
  const { registry, db } = createTestRegistry();

  const result = await registry.createBusiness(
    {
      name: "Apex Realty Group",
      slug: "apex-realty",
      category: "real_estate",
      googleSheetId: "1AbCdEfGhIjKlMnOpQrStUvWxYz_1234567890",
    },
    "admin_user_1",
  );

  assert.ok(result.business.id.startsWith("biz_"));
  assert.equal(result.business.slug, "apex-realty");
  assert.equal(result.business.name, "Apex Realty Group");
  assert.equal(result.business.category, "real_estate");
  assert.equal(result.business.status, "active");
  assert.equal(result.business.currentVersion, 1);

  // Verify config
  assert.equal(result.config.businessId, result.business.id);
  assert.equal(result.config.version, 1);
  assert.equal(result.config.identity.name, "Apex Realty Group");
  assert.equal(result.config.crm.spreadsheetId, "1AbCdEfGhIjKlMnOpQrStUvWxYz_1234567890");
  assert.equal(result.config.tiers.length, 3);

  // Verify audit log
  const auditLogs = await registry.getAuditLogs(result.business.id);
  assert.equal(auditLogs.length, 1);
  assert.equal(auditLogs[0].action, "business.create");
  assert.equal(auditLogs[0].actor, "admin_user_1");

  db.close();
});

test("TenantRegistry prevents duplicate slugs and validates slug format", async () => {
  const { registry, db } = createTestRegistry();

  await registry.createBusiness({
    name: "Business One",
    slug: "biz-one",
    category: "generic",
  });

  // Attempt duplicate slug
  await assert.rejects(async () => {
    await registry.createBusiness({
      name: "Business Two",
      slug: "biz-one",
      category: "generic",
    });
  }, /already exists/);

  // Attempt invalid slug format
  await assert.rejects(async () => {
    await registry.createBusiness({
      name: "Invalid Slug",
      slug: "INVALID SLUG!",
      category: "generic",
    });
  }, /Slug must be lowercase alphanumeric/);

  db.close();
});

test("TenantRegistry updates config with version increment, audit log, and rollback", async () => {
  const { registry, db } = createTestRegistry();

  const { business } = await registry.createBusiness({
    name: "SmileCraft Dental",
    slug: "smile-dental",
    category: "dental",
  });

  // Update config
  const updated = await registry.updateBusinessConfig(
    business.id,
    {
      name: "SmileCraft Dental Spa",
      crm: {
        provider: "sheets",
        spreadsheetId: "DentalSheetId_12345678901234567890",
        leadsTab: "Patient Leads",
        eventsTab: "Patient Events",
        maxRows: 2000,
      },
      changeSummary: "Updated clinic name and spreadsheet ID",
    },
    "admin_dr_smith",
  );

  assert.equal(updated.version, 2);
  assert.equal(updated.identity.name, "SmileCraft Dental Spa");
  assert.equal(updated.crm.leadsTab, "Patient Leads");
  assert.equal(updated.crm.maxRows, 2000);

  // Verify version history
  const history = await registry.getConfigHistory(business.id);
  assert.equal(history.length, 2);
  assert.equal(history[0].version, 2);
  assert.equal(history[1].version, 1);

  // Verify rollback to version 1
  const rolledBack = await registry.rollbackConfig(business.id, 1, "admin_rollback");
  assert.equal(rolledBack.version, 3); // creates new version 3 with v1 content
  assert.equal(rolledBack.identity.name, "SmileCraft Dental");
  assert.equal(rolledBack.crm.leadsTab, "Leads"); // restored original

  db.close();
});

test("TenantRegistry status management: pausing and activating", async () => {
  const { registry, db } = createTestRegistry();

  const { business } = await registry.createBusiness({
    name: "Tech Agency",
    slug: "tech-agency",
    category: "agency",
  });

  const paused = await registry.setBusinessStatus(business.id, "paused", "billing_admin");
  assert.equal(paused.status, "paused");

  const resolved = await registry.resolveTenant(business.slug);
  assert.equal(resolved?.summary.status, "paused");

  const activated = await registry.setBusinessStatus(business.id, "active", "billing_admin");
  assert.equal(activated.status, "active");

  db.close();
});

test("TenantRegistry wizard draft persistence and retrieval", async () => {
  const { registry, db } = createTestRegistry();

  const draftId = "draft_user123_temp";
  await registry.saveDraft(draftId, 2, {
    name: "Draft Academy",
    category: "education",
    step1Done: true,
  });

  const draft = await registry.getDraft(draftId);
  assert.ok(draft);
  assert.equal(draft.step, 2);
  assert.equal(draft.data.name, "Draft Academy");

  await registry.deleteDraft(draftId);
  const deleted = await registry.getDraft(draftId);
  assert.equal(deleted, null);

  db.close();
});

test("Multi-tenant session isolation: session tokens are strictly scoped by businessId", async () => {
  const secret = "super-secret-key-16-bytes-min!";
  const biz1Session = `prospect~biz_01_apex~${Date.now()}~${crypto.randomUUID()}`;
  const biz2Session = `prospect~biz_02_dental~${Date.now()}~${crypto.randomUUID()}`;

  assert.equal(isProspectSession(biz1Session), true);
  assert.equal(isProspectSession(biz2Session), true);
  assert.equal(freshSession(biz1Session), true);
  assert.equal(freshSession(biz2Session), true);

  assert.equal(getBusinessIdFromSession(biz1Session), "biz_01_apex");
  assert.equal(getBusinessIdFromSession(biz2Session), "biz_02_dental");

  // Sign session 1
  const token1 = await signSessionId(biz1Session, secret);
  // Sign session 2
  const token2 = await signSessionId(biz2Session, secret);

  // Session 1 verifies with token 1
  assert.equal(await verifySessionToken(biz1Session, token1, secret), true);
  // Session 2 verifies with token 2
  assert.equal(await verifySessionToken(biz2Session, token2, secret), true);

  // Negative test: Token from Business 1 CANNOT authenticate Session from Business 2
  assert.equal(await verifySessionToken(biz2Session, token1, secret), false);
  assert.equal(await verifySessionToken(biz1Session, token2, secret), false);

  // Forged businessId in session is detected
  const forgedSession = `prospect~biz_02_dental~${Date.now()}~${biz1Session.split("~")[3]}`;
  assert.equal(await verifySessionToken(forgedSession, token1, secret), false);
});
