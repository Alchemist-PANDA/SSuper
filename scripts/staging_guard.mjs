import assert from "node:assert/strict";

export const STAGING_ACCOUNT_ID = "79035b9e8ef2ec2993eec4c5dd11c62d";
export const STAGING_WORKER_NAME = "ai-super-sales-agent-x-staging";
export const PRODUCTION_WORKER_NAME = "chat";
export const LEGACY_PRODUCTION_WORKER_NAME = "ai-super-sales-agent-x-production";
export const XANDERS_PRODUCTION_WORKER = "ai-super-sales-agent";
export const XANDERS_STAGING_WORKER = "ai-super-sales-agent-staging";
export const XANDERS_PRODUCTION_SHEET_ID = "1rkprszdvfQJt433_U6fRkelnqzz9pdk0MNPp4WBReAM";
export const STAGING_D1_DATABASE_ID = "a3cc7e89-6d6e-493d-9413-efccd958a1ab";
export const STAGING_ENVIRONMENT = "staging";

export function validateStagingConfig(config) {
  assert.equal(config?.account_id, STAGING_ACCOUNT_ID, "Cloudflare account mismatch");
  assert.equal(config?.targetEnvironment, STAGING_ENVIRONMENT, "staging environment is required");
  assert.equal(config?.name, STAGING_WORKER_NAME, "staging Worker name mismatch");
  assert.notEqual(config?.name, PRODUCTION_WORKER_NAME, "production Worker target rejected");
  assert.notEqual(config?.name, LEGACY_PRODUCTION_WORKER_NAME, "legacy production Worker target rejected");
  assert.notEqual(config?.name, XANDERS_PRODUCTION_WORKER, "Xanders production Worker rejected");
  assert.notEqual(config?.name, XANDERS_STAGING_WORKER, "Xanders staging Worker rejected");
  assert.equal(config?.workers_dev, true, "staging workers_dev target required");
  assert.equal(config?.vars?.CRM_PROVIDER, "sheets", "staging CRM provider mismatch");
  assert.notEqual(
    config?.vars?.GOOGLE_SHEET_ID,
    XANDERS_PRODUCTION_SHEET_ID,
    "Xanders production Google Sheet ID rejected",
  );
  assert.equal(config?.vars?.GOOGLE_LEADS_TAB, "Leads", "Leads tab mismatch");
  assert.equal(config?.vars?.GOOGLE_EVENTS_TAB, "Sales Events", "Sales Events tab mismatch");
  assert.equal(config?.vars?.AI_PROVIDER, "cloudflare", "staging AI provider mismatch");
  assert.equal(config?.vars?.AI_MODEL, "@cf/zai-org/glm-4.7-flash", "staging AI model mismatch");
  assert.equal(config?.ai?.binding, "AI", "Workers AI binding missing");
  assert.equal(config?.ai?.remote, true, "remote Workers AI binding required");
  assert.equal(config?.d1_databases?.[0]?.binding, "DB", "D1 database binding missing");
  assert.equal(
    config?.d1_databases?.[0]?.database_id,
    STAGING_D1_DATABASE_ID,
    "D1 staging database ID mismatch",
  );
  assert.equal(
    config?.durable_objects?.bindings?.[0]?.name,
    "ChatAgent",
    "ChatAgent binding missing",
  );
  assert.equal(
    config?.durable_objects?.bindings?.[0]?.class_name,
    "ChatAgent",
    "ChatAgent class mismatch",
  );
  assert.equal(config?.main, "index.js", "generated Worker entry mismatch");
  assert.equal(config?.assets?.directory, "../client", "generated client asset directory mismatch");
  assert.ok(
    !Array.isArray(config?.routes) || config.routes.length === 0,
    "custom or production routes rejected",
  );
  return true;
}

export function validateAccountOutput(output) {
  assert.match(String(output), new RegExp(STAGING_ACCOUNT_ID), "Cloudflare account mismatch");
  return true;
}

export function validateDeployOutput(output) {
  const text = String(output);
  assert.match(
    text,
    new RegExp(`Uploaded ${STAGING_WORKER_NAME}\\b`),
    "staging Worker was not uploaded",
  );
  assert.doesNotMatch(
    text,
    new RegExp(`Uploaded ${PRODUCTION_WORKER_NAME}(?:\\s|\\(|$)`),
    "production Worker target rejected",
  );
  assert.doesNotMatch(
    text,
    new RegExp(`Uploaded ${XANDERS_PRODUCTION_WORKER}(?:\\s|\\(|$)`),
    "Xanders production Worker target rejected",
  );
  return true;
}
