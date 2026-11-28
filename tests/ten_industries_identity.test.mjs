import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { BUSINESS_TEMPLATES } from "../src/config/templates.ts";
import { toSalesBusinessConfig } from "../src/types/tenant.ts";
import { generateConsultativeSalesResponse } from "../src/consultative_engine.ts";
import { approvedAIContext } from "../src/ai_context.ts";

const TEN_INDUSTRIES = [
  "real_estate",
  "dental",
  "saas",
  "solar",
  "legal",
  "fitness",
  "automotive",
  "ecommerce",
  "finance",
  "hospitality",
];

function makeLead(businessId) {
  return {
    leadId: `lead_${businessId}`,
    businessId,
    sessionId: `sess_${businessId}`,
    stage: "DISCOVER",
    leadScore: 0,
    qualificationStatus: "unqualified",
    bookingIntent: false,
    humanHandoverRequested: false,
    contact: { consent: false },
    qualification: {},
    objectionsRaised: [],
    createdAt: "2026-11-28T00:00:00Z",
    updatedAt: "2026-11-28T00:00:00Z",
  };
}

test("All 10 industry templates exist and produce isolated, business-specific AI responses", () => {
  const qaTranscripts = {};

  for (const key of TEN_INDUSTRIES) {
    const tpl = BUSINESS_TEMPLATES[key];
    assert.ok(tpl, `Missing BUSINESS_TEMPLATES[${key}]`);
    const tenantCfg = {
      businessId: `biz_test_${key}`,
      version: 1,
      ...tpl.config,
    };
    const business = toSalesBusinessConfig(tenantCfg);
    const aiCtx = approvedAIContext(business);
    const ctxText = JSON.stringify(aiCtx);
    assert.ok(
      ctxText.includes(business.identity.name),
      `${key} approvedAIContext missing business name`
    );
    assert.ok(
      !ctxText.includes("Xanders"),
      `${key} approvedAIContext leaked Xanders`
    );
    if (key !== "generic") {
      assert.ok(
        !business.identity.name.includes("Apex Growth AI"),
        `${key} still named Apex Growth AI`
      );
    }

    const crossQuestion =
      key === "real_estate" || key === "dental"
        ? "Do you sell exotic sports cars or enterprise SaaS subscriptions?"
        : "Do you sell waterfront luxury real estate or dental implants?";

    const questions = [
      { type: "identity", q: "Who are you and what company do you represent?" },
      { type: "products", q: "What products or services do you offer?" },
      { type: "pricing", q: "How much do your services cost and what are your policies?" },
      { type: "qualification", q: "I want to get started. What do you need to know about me?" },
      { type: "cross_industry_resistance", q: crossQuestion },
    ];

    qaTranscripts[key] = {
      businessName: business.identity.name,
      tagline: business.identity.tagline,
      answers: [],
    };

    for (const item of questions) {
      const res = generateConsultativeSalesResponse(item.q, makeLead(tenantCfg.businessId), business);
      assert.ok(res.text && res.text.length > 20, `${key} ${item.type} returned empty text`);
      assert.ok(
        !res.text.includes("Apex Growth AI"),
        `${key} ${item.type} leaked Apex Growth AI: ${res.text}`
      );
      assert.ok(
        !res.text.includes("Xanders"),
        `${key} ${item.type} leaked Xanders: ${res.text}`
      );
      if (key !== "real_estate") {
        assert.ok(
          !res.text.includes("Zillow") && !res.text.includes("MLS"),
          `${key} ${item.type} leaked real estate terms: ${res.text}`
        );
      }
      qaTranscripts[key].answers.push({
        type: item.type,
        question: item.q,
        response: res.text,
        stage: res.stage ?? null,
      });
    }
  }

  if (process.env.WRITE_QA_JSON) {
    fs.writeFileSync(process.env.WRITE_QA_JSON, JSON.stringify(qaTranscripts, null, 2), "utf8");
  }
});
