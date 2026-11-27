import test from "node:test";
import assert from "node:assert/strict";
import {
  validateAccountOutput,
  validateDeployOutput,
  validateStagingConfig,
} from "../scripts/staging_guard.mjs";

const valid = {
  account_id: "79035b9e8ef2ec2993eec4c5dd11c62d",
  targetEnvironment: "staging",
  name: "ai-super-sales-agent-staging",
  workers_dev: true,
  vars: {
    CRM_PROVIDER: "sheets",
    GOOGLE_SHEET_ID: "1rkprszdvfQJt433_U6fRkelnqzz9pdk0MNPp4WBReAM",
    GOOGLE_LEADS_TAB: "Leads",
    GOOGLE_EVENTS_TAB: "Sales Events",
    AI_PROVIDER: "cloudflare",
    AI_MODEL: "@cf/zai-org/glm-4.7-flash",
  },
  ai: { binding: "AI", remote: true },
  durable_objects: {
    bindings: [{ name: "ChatAgent", class_name: "ChatAgent" }],
  },
  main: "index.js",
  assets: { directory: "../client" },
  routes: [],
};

test("accepts the exact staging target", () => assert.equal(validateStagingConfig(valid), true));

for (const [label, mutate] of [
  ["missing environment", (c) => delete c.targetEnvironment],
  ["malformed config", (c) => (c.vars = undefined)],
  ["mismatched Worker", (c) => (c.name = "other-worker")],
  ["production Worker", (c) => (c.name = "ai-super-sales-agent")],
  ["wrong Sheet", (c) => (c.vars.GOOGLE_SHEET_ID = "production-sheet")],
  ["wrong Leads tab", (c) => (c.vars.GOOGLE_LEADS_TAB = "Prospects")],
  ["wrong Events tab", (c) => (c.vars.GOOGLE_EVENTS_TAB = "Events")],
  ["wrong AI model", (c) => (c.vars.AI_MODEL = "@cf/meta/llama")],
  ["wrong Durable Object class", (c) => (c.durable_objects.bindings[0].class_name = "OtherAgent")],
  ["wrong Durable Object binding", (c) => (c.durable_objects.bindings[0].name = "OtherAgent")],
  ["wrong generated entry", (c) => (c.main = "src/server.ts")],
  ["wrong generated assets", (c) => (c.assets.directory = "./public")],
  ["custom production route", (c) => (c.routes = [{ pattern: "example.com/*" }])],
]) {
  test(`rejects ${label}`, () => {
    const candidate = structuredClone(valid);
    mutate(candidate);
    assert.throws(() => validateStagingConfig(candidate));
  });
}

test("rejects account drift", () => {
  assert.throws(() => validateAccountOutput("Account ID: not-the-staging-account"));
  assert.doesNotThrow(() => validateAccountOutput("Account ID: 79035b9e8ef2ec2993eec4c5dd11c62d"));
});

test("rejects production deployment output", () => {
  assert.throws(() => validateDeployOutput("Uploaded ai-super-sales-agent (100%)"));
  assert.doesNotThrow(() => validateDeployOutput("Uploaded ai-super-sales-agent-staging (100%)"));
});
