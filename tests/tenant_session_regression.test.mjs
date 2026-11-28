import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  resolveTenantSessionEndpoint,
  isProspectSession,
  getBusinessIdFromSession,
} from "../src/runtimeConfig.ts";
import { TenantRegistry } from "../src/tenant_registry.ts";
import { SQLiteD1Adapter } from "../src/db/sqlite_adapter.ts";
import { signSessionId, verifySessionToken } from "../src/security.ts";

test("1. /b/:slug pages resolve to /api/b/:slug/session and safely parse & encode slugs", () => {
  assert.equal(
    resolveTenantSessionEndpoint("/b/prod-realty-0696"),
    "/api/b/prod-realty-0696/session",
  );
  assert.equal(resolveTenantSessionEndpoint("/b/smile-dental/chat"), "/api/b/smile-dental/session");
  assert.equal(
    resolveTenantSessionEndpoint("/b/apex%20realty"),
    "/api/b/apex%20realty/session",
    "Already encoded slugs must not be double-encoded",
  );
  assert.equal(resolveTenantSessionEndpoint("/b/invalid slug!"), "/api/b/invalid%20slug!/session");
  assert.equal(resolveTenantSessionEndpoint("/"), "/api/session");
  assert.equal(resolveTenantSessionEndpoint("/b/"), "/api/session");
});

test("2. Malformed percent-encoded slug does not throw and safely encodes", () => {
  const endpoint = resolveTenantSessionEndpoint("/b/%E0%A4%A");
  assert.ok(endpoint.startsWith("/api/b/"));
  assert.ok(endpoint.endsWith("/session"));
});

test("3. Invalid slugs produce null (404) on server tenant validation", async () => {
  const db = new DatabaseSync(":memory:");
  const d1 = SQLiteD1Adapter.initSchema(db);
  const registry = new TenantRegistry(d1);

  const missing = await registry.resolveTenant("nonexistent-slug-999");
  assert.equal(missing, null);

  const injectionSlug = await registry.resolveTenant("../etc/passwd");
  assert.equal(injectionSlug, null);

  db.close();
});

test("4. Existing session restoration and cookies remain strictly tenant-specific", async () => {
  const db = new DatabaseSync(":memory:");
  const d1 = SQLiteD1Adapter.initSchema(db);
  const registry = new TenantRegistry(d1);
  const secret = "tenant-regression-test-secret-32-bytes";

  const bizA = await registry.createBusiness({
    name: "Alpha Realty",
    slug: "alpha-realty",
    category: "real_estate",
  });
  const bizB = await registry.createBusiness({
    name: "Beta Dental",
    slug: "beta-dental",
    category: "dental",
  });

  const sessionA = `prospect~${bizA.business.id}~${Date.now()}~${crypto.randomUUID()}`;
  const sessionB = `prospect~${bizB.business.id}~${Date.now()}~${crypto.randomUUID()}`;

  assert.equal(isProspectSession(sessionA), true);
  assert.equal(getBusinessIdFromSession(sessionA), bizA.business.id);
  assert.equal(getBusinessIdFromSession(sessionB), bizB.business.id);

  const tokenA = await signSessionId(sessionA, secret);
  assert.equal(await verifySessionToken(sessionA, tokenA, secret), true);
  assert.equal(
    await verifySessionToken(sessionB, tokenA, secret),
    false,
    "Tenant A cookie/token must be rejected for Tenant B",
  );

  db.close();
});

test("5. Frontend src/app.tsx uses resolveTenantSessionEndpoint and avoids infinite retry loops", () => {
  const appSrc = readFileSync(new URL("../src/app.tsx", import.meta.url), "utf8");
  assert.match(appSrc, /resolveTenantSessionEndpoint\(window\.location\.pathname\)/);
  assert.match(appSrc, /if \(!response\.ok\)/);
  assert.match(appSrc, /setSessionLoading\(false\)/);
  assert.equal(
    appSrc.includes('fetch("/api/session"'),
    false,
    "Frontend must not hardcode /api/session",
  );
});

test("6. Multi-tenant Workers AI prompt uses UNIVERSAL_SAFETY_CONSTRAINTS without Xanders ETHICS_CONSTRAINTS", () => {
  const serverSrc = readFileSync(new URL("../src/server.ts", import.meta.url), "utf8");
  assert.match(serverSrc, /UNIVERSAL_SAFETY_CONSTRAINTS/);
  assert.equal(serverSrc.includes("ETHICS_CONSTRAINTS"), false);
});

test("7. Legacy /api/session in multi-tenant mode returns controlled 404 instead of 500 on missing GOOGLE_SHEET_ID", () => {
  const serverSrc = readFileSync(new URL("../src/server.ts", import.meta.url), "utf8");
  assert.match(serverSrc, /else if \(env\.DB && !env\.GOOGLE_SHEET_ID\)/);
  assert.match(serverSrc, /No business selected\. Please open a valid business link/);
  assert.match(serverSrc, /Tenant configuration unavailable for \$\{businessId\}/);
});

test("8. Root / renders PlatformHomepage without initializing /api/session", () => {
  const appSrc = readFileSync(new URL("../src/app.tsx", import.meta.url), "utf8");
  assert.match(appSrc, /if \(path === "\/" \|\| path === ""\) \{\s*return <PlatformHomepage \/>;/);
  assert.match(appSrc, /href="\/admin"/);
  assert.match(appSrc, /AI-10-Sales/);
});
