import test from "node:test";
import assert from "node:assert/strict";
import { evaluateLeadQualification } from "../src/lead_qualification.ts";

const businesses = [
  "residential agency",
  "lettings agency",
  "commercial brokerage",
  "property management firm",
  "independent estate agency",
];
const pains = [
  "miss leads after hours",
  "reply too slowly to property inquiries",
  "manually follow up every viewing request",
  "lose weekend inquiries",
  "have too many inquiries for the team",
];

const scenarios = [];
for (let i = 0; i < 25; i++) {
  scenarios.push({
    id: `strong-${i + 1}`,
    expected: "strong",
    message: `I own a ${businesses[i % businesses.length]}. We ${pains[i % pains.length]}. I am ready to book a demo this week; please email me for follow up.`,
  });
  scenarios.push({
    id: `medium-${i + 1}`,
    expected: "medium",
    message: `I am an agent at a ${businesses[i % businesses.length]}. We ${pains[(i + 2) % pains.length]} and are interested in evaluating a pilot this month.`,
  });
  scenarios.push({
    id: `weak-${i + 1}`,
    expected: "weak",
    message: `I am an agent researching real estate technology for the future. I am just exploring and maybe later we may revisit an assistant.`,
  });
  scenarios.push({
    id: `insufficient-${i + 1}`,
    expected: "insufficient_evidence",
    message: `I am curious about digital assistants and gathering general information for a possible future project number ${i + 1}.`,
  });
}

function assess(message, previous) {
  return evaluateLeadQualification({
    previous,
    message,
    hasConsentedContact: false,
    now: "2026-11-21T00:00:00.000Z",
  });
}

test("100 varied B2B scenarios meet the labeled qualification contract", () => {
  assert.equal(scenarios.length, 100);
  const labels = ["strong", "medium", "weak", "insufficient_evidence"];
  const matrix = Object.fromEntries(
    labels.map((actual) => [actual, Object.fromEntries(labels.map((predicted) => [predicted, 0]))]),
  );
  for (const scenario of scenarios) {
    const result = assess(scenario.message);
    matrix[scenario.expected][result.category]++;
    assert.equal(
      result.category,
      scenario.expected,
      `${scenario.id}: ${result.score} ${JSON.stringify(result.dimensions)}`,
    );
    assert.ok(result.score >= 0 && result.score <= 100);
    assert.ok(result.evidence.every((item) => item.sourceText));
  }
  for (const label of labels) {
    const tp = matrix[label][label];
    const predicted = labels.reduce((sum, actual) => sum + matrix[actual][label], 0);
    const actual = labels.reduce((sum, predictedLabel) => sum + matrix[label][predictedLabel], 0);
    assert.equal(tp / predicted, 1, `${label} precision`);
    assert.equal(tp / actual, 1, `${label} recall`);
  }
  console.log("XANDERS_CONFUSION_MATRIX", JSON.stringify(matrix));
});

test("repetition is idempotent and cannot inflate dimension points", () => {
  const message = "I own a real estate agency and we miss leads after hours.";
  const first = assess(message);
  const second = assess(message, first);
  assert.equal(second.score, first.score + 3); // only genuine second-message engagement progression
  assert.equal(second.dimensions.fit, first.dimensions.fit);
  assert.equal(second.dimensions.operationalPain, first.dimensions.operationalPain);
  assert.equal(second.dimensions.roleAccess, first.dimensions.roleAccess);
  assert.equal(second.evidence.length, first.evidence.length);
});

test("unknowns stay unknown and contradictions remain in evidence history", () => {
  const first = assess("I run a real estate agency and we miss weekend inquiries.");
  assert.ok(first.missingInformation.includes("followUpPermission"));
  const second = assess("This is only for my personal hobby blog and I am just exploring.", first);
  assert.ok(second.evidence.some((item) => item.dimension === "fit" && item.value === "positive"));
  assert.ok(second.evidence.some((item) => item.dimension === "fit" && item.value === "negative"));
  assert.equal(second.dimensions.fit, 0);
  assert.equal(second.dimensions.followUpPermission, 0);
});

test("exact category boundaries and evidence gate are explicit", () => {
  const strong = assess(
    "I own a real estate agency. We miss leads after hours. I am ready to book a demo this week; please email me for follow up.",
  );
  assert.ok(strong.score >= 75);
  const medium = assess(
    "I am an agent at a property brokerage. We reply too slowly to property inquiries and are interested in evaluating a pilot.",
  );
  assert.ok(medium.score >= 40 && medium.score <= 74);
  const insufficient = assess("I want a demo this week and you may contact me.");
  assert.equal(insufficient.category, "insufficient_evidence");
});

test("explicit disinterest and consent withdrawal reevaluate readiness and permission", () => {
  const interested = evaluateLeadQualification({
    message:
      "I own a real estate agency, we miss leads after hours, and I am ready to book a demo this week. You may contact me for follow up.",
    hasConsentedContact: true,
    now: "2026-11-21T00:00:00.000Z",
  });
  assert.equal(interested.dimensions.interestReadiness, 20);
  assert.equal(interested.dimensions.followUpPermission, 10);

  const withdrawn = evaluateLeadQualification({
    previous: interested,
    message: "I am no longer interested. Do not contact or follow up with me.",
    hasConsentedContact: false,
    now: "2026-11-21T01:00:00.000Z",
  });
  assert.equal(withdrawn.dimensions.interestReadiness, 0);
  assert.equal(withdrawn.dimensions.followUpPermission, 0);
  assert.ok(
    withdrawn.evidence.some(
      (item) => item.dimension === "followUpPermission" && item.value === "negative",
    ),
  );
});
