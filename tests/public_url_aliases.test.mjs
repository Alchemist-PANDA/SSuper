import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { TenantRegistry } from "../src/tenant_registry.ts";
import { SQLiteD1Adapter } from "../src/db/sqlite_adapter.ts";
import { CrmDataService } from "../src/crm/data.ts";
import { validatePublicUrlAlias, RESERVED_PUBLIC_URLS } from "../src/url_aliases.ts";
import { resolveTenantAliasFromPath, resolveTenantSessionEndpoint } from "../src/runtimeConfig.ts";

function createTestRegistry() {
  const sqlite = new DatabaseSync(":memory:");
  const db = SQLiteD1Adapter.initSchema(sqlite);
  sqlite.exec(readFileSync("migrations/0003_native_crm_schema.sql", "utf8"));
  const registry = new TenantRegistry(db);
  return { db, registry };
}

test("1. URL validation normalizes valid inputs and rejects reserved or unsafe paths", () => {
  const valid = validatePublicUrlAlias("  WhatsApp  ");
  assert.equal(valid.valid, true);
  assert.equal(valid.normalized, "whatsapp");

  const withSpaces = validatePublicUrlAlias("Property Deals");
  assert.equal(withSpaces.valid, true);
  assert.equal(withSpaces.normalized, "property-deals");

  for (const reserved of ["admin", "crm", "api", "login", "logout", "register", "assets", "health", "static", "settings", "dashboard", "auth", "b", "robots.txt", "sitemap.xml"]) {
    assert.ok(RESERVED_PUBLIC_URLS.has(reserved));
    const res = validatePublicUrlAlias(reserved);
    assert.equal(res.valid, false, `Expected ${reserved} to be rejected`);
    assert.equal(res.reason, "reserved");
  }

  for (const bad of ["", "a", "../admin", "foo/bar", "bad%20url", "bad?query=1", "bad#hash", "-leading", "trailing-", "bad$char"]) {
    const res = validatePublicUrlAlias(bad);
    assert.equal(res.valid, false, `Expected "${bad}" to be rejected`);
  }
});

test("2. Creating business with independent custom publicUrl (Faxzus -> whatsapp)", async () => {
  const { registry } = createTestRegistry();
  const created = await registry.createBusiness({
    name: "Faxzus",
    publicUrl: "whatsapp",
    category: "saas",
  }, "owner@test.local");

  assert.equal(created.business.name, "Faxzus");
  assert.equal(created.business.publicUrl, "whatsapp");

  const resolved = await registry.resolveTenant("whatsapp");
  assert.ok(resolved);
  assert.equal(resolved.summary.id, created.business.id);
  assert.equal(resolved.summary.publicUrl, "whatsapp");
});

test("3. Duplicate and simultaneous publicUrl creation requests are atomically rejected", async () => {
  const { registry } = createTestRegistry();

  const results = await Promise.allSettled([
    registry.createBusiness({ name: "Company One", publicUrl: "consultation", category: "saas" }),
    registry.createBusiness({ name: "Company Two", publicUrl: "consultation", category: "saas" }),
  ]);

  const fulfilled = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter((r) => r.status === "rejected");
  assert.equal(fulfilled.length, 1, "Exactly one concurrent request must succeed");
  assert.equal(rejected.length, 1, "Exactly one concurrent request must fail");

  const avail = await registry.checkPublicUrlAvailability("consultation");
  assert.equal(avail.available, false);
  assert.equal(avail.status, "taken");
});

test("4. Updating publicUrl preserves tenant ID, CRM records, previous alias, and blocks hijacking", async () => {
  const { db, registry } = createTestRegistry();
  const created = await registry.createBusiness({
    name: "Faxzus",
    publicUrl: "faxzus",
    category: "saas",
  }, "owner@test.local");

  const crm = new CrmDataService(db);
  await crm.ensurePipelineStages(created.business.id);
  const lead = await crm.createLead(created.business.id, {
    leadName: "Alice Faxzus",
    email: "alice@faxzus.example",
  });

  // Update publicUrl from faxzus -> whatsapp
  const updated = await registry.updatePublicUrl(created.business.id, "whatsapp", "owner@test.local", "127.0.0.1");
  assert.equal(updated.business.id, created.business.id);
  assert.equal(updated.previousUrl, "faxzus");
  assert.equal(updated.newUrl, "whatsapp");
  assert.deepEqual(updated.previousUrls, ["faxzus"]);

  // Both canonical and previous alias resolve to the same business ID
  const byNew = await registry.resolveTenant("whatsapp");
  const byOld = await registry.resolveTenant("faxzus");
  assert.equal(byNew?.summary.id, created.business.id);
  assert.equal(byOld?.summary.id, created.business.id);
  assert.equal(byOld?.summary.publicUrl, "whatsapp");

  // CRM records remain intact under immutable business ID
  const leads = await crm.listLeads({ businessId: created.business.id });
  assert.equal(leads.total, 1);
  assert.equal(leads.leads[0].id, lead.id);

  // Another business cannot hijack the old alias "faxzus"
  const hijackCheck = await registry.checkPublicUrlAvailability("faxzus");
  assert.equal(hijackCheck.available, false);
  assert.equal(hijackCheck.status, "taken");
  await assert.rejects(
    registry.createBusiness({ name: "Hijacker", publicUrl: "faxzus", category: "saas" }),
  );

  // Audit log recorded the URL change
  const logs = await registry.getAuditLogs(created.business.id, 10);
  const urlLog = logs.find((l) => l.action === "business.public_url_updated");
  assert.ok(urlLog);
  assert.equal(urlLog.details?.previousUrl, "faxzus");
  assert.equal(urlLog.details?.newUrl, "whatsapp");
});

test("5. Frontend path resolution supports root /:alias, legacy /b/:slug, and ignores reserved routes", () => {
  assert.equal(resolveTenantAliasFromPath("/whatsapp"), "whatsapp");
  assert.equal(resolveTenantSessionEndpoint("/whatsapp"), "/api/b/whatsapp/session");
  assert.equal(resolveTenantSessionEndpoint("/b/faxzus"), "/api/b/faxzus/session");
  assert.equal(resolveTenantSessionEndpoint("/"), "/api/session");
  assert.equal(resolveTenantSessionEndpoint("/admin"), "/api/session");
  assert.equal(resolveTenantSessionEndpoint("/crm"), "/api/session");
  assert.equal(resolveTenantSessionEndpoint("/login"), "/api/session");
  assert.equal(resolveTenantSessionEndpoint("/%E0%A4%A"), "/api/b/%25E0%25A4%25A/session");
});
