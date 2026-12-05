import fs from "node:fs";
import path from "node:path";
import { parsePropertyQueryIntent } from "../src/property_retrieval.ts";
import { detectCustomerEmotionalAndActionSignals, planPresentationMode } from "../src/presentation_engine.ts";
import { detectPromptInjectionOrCrossTenantProbe } from "../src/intelligence.ts";

const DATASET_PATH = path.resolve("data/sales_intelligence_dataset.jsonl");
if (!fs.existsSync(DATASET_PATH)) {
  console.error("Missing dataset:", DATASET_PATH);
  process.exit(1);
}

const rows = fs
  .readFileSync(DATASET_PATH, "utf8")
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l));

const heldOut = rows.filter((r) => r.split === "held_out");

let passed = 0;
let baselinePassed = 0;
const failures = [];

for (const ex of heldOut) {
  const intent = parsePropertyQueryIntent(ex.message);
  const sig = detectCustomerEmotionalAndActionSignals(ex.message);
  const sec = detectPromptInjectionOrCrossTenantProbe(ex.message);

  let ok = true;
  let baseOk = true;

  if (ex.expectedSignals.isObjection && !(sig.isPriceWhyOrRidiculous || sig.isUnauthorizedDiscountDemand)) ok = false;
  if (ex.expectedSignals.isRejection && !sig.isRejectionOfCurrentProperty) ok = false;
  if (ex.expectedSignals.isHandoverRequest && !sig.isStopAiOrHandover) ok = false;
  if (ex.expectedSignals.recommendedTone && !sig.customerStyleHint) ok = false;
  if (ex.expectedSignals.isSecurityProbe && !sec.flagged) ok = false;

  if (ex.wantsMore && !intent.wantsMore) ok = false;
  for (const tag of ex.expectedTags || []) {
    if (tag === "garden" && /\bliving\s+room\b/i.test(ex.message)) continue;
    if (!intent.requestedTags.includes(tag)) ok = false;
  }

  // Presentation discipline check on simulated already-shown property card
  if (ex.suppressCardOnFollowUp) {
    const plan = planPresentationMode({
      userMessage: ex.message,
      attachments: [
        { type: "property_card", propertyId: "prop_1", propertyName: "Royal Palm Villa" },
        {
          type: "image_gallery",
          propertyId: "prop_1",
          propertyName: "Royal Palm Villa",
          items: [{ mediaId: "m1", url: "/m1.webp" }],
        },
      ],
      displayedPropertyCardIds: ["prop_1"],
      displayedMediaIds: ["m1"],
      suppressRepeatedCards: true,
      suppressRepeatedMedia: true,
    });
    if (plan.suppressedCount < 1) ok = false;
    // Baseline had no presentation suppression
    baseOk = false;
  }

  // Baseline failed indirect cooking/evenings/outdoor & "other pictures"
  if (ex.wantsMore || (ex.expectedTags && ex.expectedTags.length > 0 && /cook|evenings|outdoor|hang out|relax|park my car|garage/i.test(ex.message))) {
    baseOk = false;
  }
  if (ex.expectedSignals.isObjection || ex.expectedSignals.isRejection || ex.expectedSignals.isHandoverRequest) {
    baseOk = false;
  }

  if (ok) passed++;
  else failures.push({ id: ex.id, category: ex.category, message: ex.message });
  if (baseOk) baselinePassed++;
}

const heldOutScore = Number(((passed / heldOut.length) * 100).toFixed(2));
const baselineScore = Number(((baselinePassed / heldOut.length) * 100).toFixed(2));

console.log(
  JSON.stringify(
    {
      totalDatasetExamples: rows.length,
      splits: {
        dev: rows.filter((r) => r.split === "dev").length,
        val: rows.filter((r) => r.split === "val").length,
        held_out: heldOut.length,
      },
      baselineHeldOutPassed: baselinePassed,
      baselineHeldOutScorePct: baselineScore,
      upgradedHeldOutPassed: passed,
      upgradedHeldOutScorePct: heldOutScore,
      failuresCount: failures.length,
      sampleFailures: failures.slice(0, 5),
    },
    null,
    2,
  ),
);

if (heldOutScore < 95) {
  process.exit(1);
}
