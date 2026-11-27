import type {
  LeadQualificationAssessment,
  QualificationDimension,
  QualificationEvidenceItem,
} from "./types/sales";

export const QUALIFICATION_WEIGHTS: Record<QualificationDimension, number> = {
  fit: 20,
  operationalPain: 25,
  roleAccess: 15,
  interestReadiness: 20,
  engagement: 10,
  followUpPermission: 10,
};

const DIMS = Object.keys(QUALIFICATION_WEIGHTS) as QualificationDimension[];

const patterns = {
  fit: /\b(real[ -]?estate|realtor|realty|property|properties|property management|residential agency|commercial brokerage|lettings?|estate agency|estate agent|estates?|agency|agencies|brokerage|broker|agents?|listing|landlord|tenant|viewings?)\b/i,
  nonFit: /\b(hobby blog|gaming clan|restaurant menu|school homework|personal diary)\b/i,
  pain: /\b(miss(?:ed|ing)? (?:buyer |tenant |new )?(?:leads?|inquir(?:y|ies))|biggest pain|pain point|slow (?:reply|response)|after[ -]?hours|out of hours|after [0-9]|lead follow[ -]?up|follow[ -]?up|too many inquiries|manual(?:ly)? (?:reply|qualif)|leads? (?:go|going) cold|can't respond|cannot respond|24\/7|round the clock|weekends?|sundays?)\b/i,
  roleStrong:
    /\b(i (?:own|run|founded)|i'm (?:the )?(?:owner|founder|director|managing director|decision maker)|i am (?:the )?(?:owner|founder|director|decision maker)|my agency|our agency|our brokerage)\b/i,
  roleAccess:
    /\b(i'm (?:an? )?(?:agent|broker|manager)|i am (?:an? )?(?:agent|broker|manager)|our (?:owner|director|team)|speak to (?:the )?(?:owner|director)|decision[- ]maker)\b/i,
  readyStrong:
    /\b(book|start|set up|setup|try|demo|demonstration|pilot).{0,24}\b(today|now|this week|as soon as possible|asap)\b|\bready to (?:start|try|book|proceed)|\bseven[- ]day (?:demo|demonstration)\b/i,
  readyMedium:
    /\b(interested|evaluat(?:e|ing|ion)|this month|next few weeks|see (?:a )?(?:demo|demonstration)|try it|pilot|actively evaluating|evaluating a (?:demo|demonstration))\b/i,
  readyLow:
    /\b(just (?:looking|researching|exploring|browsing)|gathering information|maybe later|future|curious|early research)\b/i,
  disinterest:
    /\b(?:not interested|no thanks|stop asking|do not want|don.t want|no longer interested)\b/i,
  permission:
    /\b(you (?:can|may) (?:email|call|contact|follow up)|please (?:email|call|contact|follow up)|i (?:consent|agree) to (?:be )?contacted|follow up with me)\b/i,
  permissionWithdrawal:
    /\b(?:do not|don.t|never|stop|no longer|withdraw|revoke)\b.{0,35}\b(?:contact(?:ing)?|email(?:ing)?|call(?:ing)?|consent|agree|permission|follow[ -]?up)\b/i,
  objection:
    /\b(?:concerned|worry|worried|expensive|privacy|security|not sure|already use|don't trust|do not trust|hallucinat|need to ask|need approval)\b/i,
};

function evidenceId(dimension: QualificationDimension, value: string, detail: string) {
  const input = `${dimension}|${value}|${detail.toLowerCase()}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `qe_${(hash >>> 0).toString(16)}`;
}

function add(
  items: QualificationEvidenceItem[],
  dimension: QualificationDimension,
  value: "positive" | "negative",
  detail: string,
  sourceText: string,
  now: string,
) {
  const item = {
    id: evidenceId(dimension, value, detail),
    dimension,
    value,
    detail,
    sourceText: sourceText.slice(0, 500),
    observedAt: now,
  };
  if (!items.some((existing) => existing.id === item.id)) items.push(item);
}

export function extractQualificationEvidence(message: string, now = new Date().toISOString()) {
  const evidence: QualificationEvidenceItem[] = [];
  const text = message.trim();
  if (!text) return { evidence, needs: [], objections: [] };
  if (patterns.fit.test(text))
    add(evidence, "fit", "positive", "Works in or serves the real-estate sector", text, now);
  if (patterns.nonFit.test(text))
    add(
      evidence,
      "fit",
      "negative",
      "Described use case is outside the verified real-estate audience",
      text,
      now,
    );
  if (patterns.pain.test(text))
    add(
      evidence,
      "operationalPain",
      "positive",
      "Described a lead-response or follow-up operational problem",
      text,
      now,
    );
  if (patterns.roleStrong.test(text))
    add(
      evidence,
      "roleAccess",
      "positive",
      "Identified as an owner, founder, director, or decision-maker",
      text,
      now,
    );
  else if (patterns.roleAccess.test(text))
    add(
      evidence,
      "roleAccess",
      "positive",
      "Identified real-estate role or access to a decision-maker",
      text,
      now,
    );
  if (patterns.readyStrong.test(text))
    add(
      evidence,
      "interestReadiness",
      "positive",
      "Requested a near-term demonstration or start",
      text,
      now,
    );
  else if (patterns.readyMedium.test(text))
    add(
      evidence,
      "interestReadiness",
      "positive",
      "Expressed active evaluation interest",
      text,
      now,
    );
  else if (patterns.readyLow.test(text))
    add(
      evidence,
      "interestReadiness",
      "negative",
      "Explicitly described early or deferred research",
      text,
      now,
    );
  if (patterns.disinterest.test(text))
    add(
      evidence,
      "interestReadiness",
      "negative",
      "Explicitly declined or withdrew interest",
      text,
      now,
    );
  if (text.split(/\s+/).length >= 8)
    add(evidence, "engagement", "positive", "Provided a substantive response", text, now);
  if (patterns.permission.test(text))
    add(
      evidence,
      "followUpPermission",
      "positive",
      "Explicitly permitted follow-up contact",
      text,
      now,
    );
  if (patterns.permissionWithdrawal.test(text))
    add(
      evidence,
      "followUpPermission",
      "negative",
      "Explicitly withdrew or refused follow-up permission",
      text,
      now,
    );
  const needs = patterns.pain.test(text) ? ["Improve lead response and follow-up coverage"] : [];
  const objections = patterns.objection.test(text) ? [text.slice(0, 240)] : [];
  return { evidence, needs, objections };
}

function scoreDimension(
  dimension: QualificationDimension,
  evidence: QualificationEvidenceItem[],
  messageCount: number,
) {
  const positive = evidence.some(
    (item) => item.dimension === dimension && item.value === "positive",
  );
  const negative = evidence.some(
    (item) => item.dimension === dimension && item.value === "negative",
  );
  if (positive && negative) return 0;
  if (dimension === "engagement")
    return positive ? Math.min(10, messageCount >= 3 ? 10 : messageCount * 3) : 0;
  if (negative && !positive) return 0;
  if (!positive) return 0;
  if (dimension === "roleAccess") {
    const strong = evidence.some(
      (item) =>
        item.dimension === dimension &&
        /^Identified as an (?:owner|founder|director|decision-maker)/.test(item.detail),
    );
    return strong ? 15 : 10;
  }
  if (dimension === "interestReadiness") {
    const strong = evidence.some(
      (item) => item.dimension === dimension && /near-term/.test(item.detail),
    );
    return strong ? 20 : 14;
  }
  return QUALIFICATION_WEIGHTS[dimension];
}

export function evaluateLeadQualification(args: {
  previous?: LeadQualificationAssessment;
  message: string;
  hasConsentedContact: boolean;
  now?: string;
}): LeadQualificationAssessment {
  const now = args.now || new Date().toISOString();
  const extracted = extractQualificationEvidence(args.message, now);
  const evidence = [...(args.previous?.evidence || [])];
  for (const item of extracted.evidence)
    if (!evidence.some((existing) => existing.id === item.id)) evidence.push(item);
  if (args.hasConsentedContact)
    add(
      evidence,
      "followUpPermission",
      "positive",
      "Explicit consent and a validated contact channel are present",
      "[validated contact consent]",
      now,
    );
  const messageCount = (args.previous?.messageCount || 0) + (args.message.trim() ? 1 : 0);
  const dimensions = Object.fromEntries(
    DIMS.map((dimension) => [dimension, scoreDimension(dimension, evidence, messageCount)]),
  ) as Record<QualificationDimension, number>;
  const score = DIMS.reduce((total, dimension) => total + dimensions[dimension], 0);
  const observed = DIMS.filter((dimension) =>
    evidence.some((item) => item.dimension === dimension),
  );
  const missingInformation = DIMS.filter((dimension) => !observed.includes(dimension));
  const hasFitEvidence = observed.includes("fit");
  const enoughEvidence = hasFitEvidence && observed.length >= 3;
  const category = !enoughEvidence
    ? "insufficient_evidence"
    : score >= 75
      ? "strong"
      : score >= 40
        ? "medium"
        : "weak";
  const confidence = observed.length >= 5 ? "high" : observed.length >= 3 ? "medium" : "low";
  const needs = [...new Set([...(args.previous?.needs || []), ...extracted.needs])].slice(-10);
  const objections = [
    ...new Set([...(args.previous?.objections || []), ...extracted.objections]),
  ].slice(-10);
  const handoffRecommendation =
    category === "strong"
      ? "human_review"
      : category === "medium"
        ? "offer_demo"
        : category === "weak"
          ? "nurture"
          : "none";
  const nextAction =
    category === "strong"
      ? "Offer the free seven-day demonstration and ask whether human follow-up is wanted"
      : category === "medium"
        ? `Clarify ${missingInformation[0] || "timing"} before offering the demonstration`
        : category === "weak"
          ? "Answer the immediate question and leave a low-pressure path to return"
          : `Ask one concise question about ${missingInformation[0] || "their real-estate workflow"}`;
  return {
    version: 1,
    score,
    category,
    confidence,
    dimensions,
    evidence,
    missingInformation,
    needs,
    objections,
    nextAction,
    handoffRecommendation,
    messageCount,
    evaluatedAt: now,
  };
}
