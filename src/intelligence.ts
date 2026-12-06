/**
 * UNIFIED INTELLIGENCE LAYER
 *
 * Provides:
 * 1. Zod-validated Semantic Intent & Multi-Intent Classification
 * 2. Mastra-inspired Compact Working Memory (persisted in D1 lead_state_json)
 * 3. Grounded Sales Action & Fact Validation (tenant, publish, visibility, booking, consent)
 * 4. Prompt-injection & cross-tenant boundary detection
 * 5. Hybrid routing: 0-neuron deterministic fast path vs single bounded AI inference
 */

import { z } from "zod";
import type { PropertyConversationMemory, PropertyRecord } from "./property_retrieval";
import type { BusinessConfig } from "./config/salesRulebook";

export const SemanticIntentEnum = z.enum([
  "property_search",
  "named_property",
  "media_request",
  "property_comparison",
  "viewing_booking",
  "objection_price_or_fit",
  "business_service_question",
  "human_handover",
  "lead_contact_submission",
  "general_sales_inquiry",
  "out_of_scope_or_unverified",
]);

export type SemanticIntent = z.infer<typeof SemanticIntentEnum>;

export const MediaCategoryEnum = z.enum([
  "exterior",
  "interior",
  "living_room",
  "bedroom",
  "kitchen",
  "bathroom",
  "pool",
  "garden",
  "floor_plan",
  "video",
  "brochure",
  "any",
]);

export const WorkingMemorySchema = z.object({
  currentPropertyId: z.string().optional(),
  recentPropertyIds: z.array(z.string()).default([]),
  displayedPropertyCardIds: z.array(z.string()).default([]),
  displayedMediaIds: z.array(z.string()).default([]),
  rejectedPropertyIds: z.array(z.string()).default([]),
  buyerScopes: z
    .record(
      z.string(),
      z.object({
        budget: z.number().optional(),
        bedrooms: z.number().optional(),
        notes: z.string().optional(),
      }),
    )
    .default({}),
  activePersonaVersion: z.number().int().optional(),
  statedBudget: z
    .object({
      amount: z.number(),
      currency: z.string().optional(),
    })
    .optional(),
  statedRequirements: z.array(z.string()).default([]),
  preferredLocations: z.array(z.string()).default([]),
  preferredPropertyTypes: z.array(z.string()).default([]),
  bedroomRequirement: z.number().int().positive().optional(),
  amenities: z.array(z.string()).default([]),
  buyingVsRenting: z.enum(["buy", "rent"]).optional(),
  investmentVsResidential: z.enum(["investment", "residential"]).optional(),
  timeline: z.string().optional(),
  objections: z.array(z.string()).default([]),
  salesStage: z.string().optional(),
  viewingInterest: z
    .object({
      requested: z.boolean(),
      preferredDay: z.string().optional(),
      propertyId: z.string().optional(),
    })
    .optional(),
  lastUnresolvedRequest: z.string().optional(),
  statedPreferences: z.array(z.string()).default([]),
  inferredPreferences: z.array(z.string()).default([]),
  preferenceUpdates: z
    .array(
      z.object({
        field: z.string(),
        previous: z.string().optional(),
        current: z.string(),
        updatedAt: z.string(),
      }),
    )
    .default([]),
  questionsAsked: z.array(z.string()).default([]),
  unansweredQuestions: z.array(z.string()).default([]),
  declinedTopics: z.array(z.string()).default([]),
  confirmedPriorities: z.array(z.string()).default([]),
  inferredPriorities: z.array(z.string()).default([]),
  decisionCriteria: z.array(z.string()).default([]),
  unresolvedObjections: z.array(z.string()).default([]),
  recentDialogueActions: z.array(z.string()).default([]),
  conversationObjective: z.string().optional(),
  customerLedMode: z.boolean().default(false),
});

export type WorkingMemory = z.infer<typeof WorkingMemorySchema>;

export const SemanticTurnPlanSchema = z.object({
  primaryIntent: SemanticIntentEnum,
  secondaryIntents: z.array(SemanticIntentEnum).default([]),
  referencedPropertyName: z.string().optional(),
  mediaCategories: z.array(MediaCategoryEnum).default([]),
  preferenceUpdates: z
    .object({
      maxBudget: z.number().positive().optional(),
      currency: z.string().optional(),
      locations: z.array(z.string()).optional(),
      propertyTypes: z.array(z.string()).optional(),
      bedrooms: z.number().int().positive().optional(),
      amenities: z.array(z.string()).optional(),
      buyingVsRenting: z.enum(["buy", "rent"]).optional(),
      investmentVsResidential: z.enum(["investment", "residential"]).optional(),
      timeline: z.string().optional(),
    })
    .default({}),
  objections: z.array(z.string()).default([]),
  salesAction: z
    .object({
      type: z.enum([
        "none",
        "show_properties",
        "show_media",
        "offer_viewing",
        "escalate_handover",
        "ask_clarification",
      ]),
      propertyIds: z.array(z.string()).default([]),
      bookingPrompt: z.boolean().default(false),
    })
    .default({ type: "none", propertyIds: [], bookingPrompt: false }),
  reply: z.string().optional(),
});

export type SemanticTurnPlan = z.infer<typeof SemanticTurnPlanSchema>;

const KNOWN_PROPERTY_TYPES = [
  "villa",
  "apartment",
  "penthouse",
  "townhouse",
  "duplex",
  "studio",
  "mansion",
  "estate",
  "office",
  "plot",
];

const KNOWN_AMENITIES = [
  "pool",
  "swimming pool",
  "beach",
  "beachfront",
  "sea view",
  "waterfront",
  "garden",
  "balcony",
  "terrace",
  "parking",
  "gym",
  "maid",
  "furnished",
  "golf",
];

export function normalizeWorkingMemory(
  raw?: Partial<PropertyConversationMemory & WorkingMemory> | null,
): WorkingMemory {
  const parsed = WorkingMemorySchema.safeParse(raw || {});
  if (parsed.success) return parsed.data;
  return WorkingMemorySchema.parse({
    currentPropertyId: raw?.currentPropertyId,
    recentPropertyIds: Array.isArray(raw?.recentPropertyIds) ? raw.recentPropertyIds : [],
    displayedMediaIds: Array.isArray(raw?.displayedMediaIds) ? raw.displayedMediaIds : [],
    statedBudget: raw?.statedBudget,
    statedRequirements: Array.isArray(raw?.statedRequirements) ? raw.statedRequirements : [],
  });
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

function parseBudgetFromText(message: string): { amount: number; currency?: string } | undefined {
  const wordMatch = message.match(
    /(?:under|below|max|maximum|budget|around|up to|to|changed.*?to|actually|make it|prefer|is)\s*(?:around\s+)?(AED|USD|EUR|GBP|\$|€|£)?\s*(one|two|three|four|five|six|seven|eight|nine|ten)\s*(million|thousand|m|k)\b/i,
  );
  if (wordMatch) {
    const rawCurr = wordMatch[1]?.toUpperCase();
    const base = NUMBER_WORDS[wordMatch[2].toLowerCase()];
    const unit = wordMatch[3].toLowerCase();
    const mult = unit === "m" || unit === "million" ? 1_000_000 : 1_000;
    if (base) {
      const currency =
        rawCurr === "$" ? "USD" : rawCurr === "€" ? "EUR" : rawCurr === "£" ? "GBP" : rawCurr;
      return { amount: base * mult, currency };
    }
  }

  const match = message.match(
    /(?:under|below|max|maximum|budget|around|up to|to|changed.*?to|actually|make it|prefer)\s*(?:around\s+)?(AED|USD|EUR|GBP|\$|€|£)?\s*([\d.,]+)\s*(k|m|million|thousand)?/i,
  ) || message.match(/(AED|USD|EUR|GBP|\$|€|£)\s*([\d.,]+)\s*(k|m|million|thousand)?/i);

  if (!match) return undefined;
  const rawCurr = match[1]?.toUpperCase();
  const num = Number.parseFloat(match[2].replace(/,/g, ""));
  if (!Number.isFinite(num) || num <= 0) return undefined;
  const unit = (match[3] || "").toLowerCase();
  const mult =
    unit === "m" || unit === "million" ? 1_000_000 : unit === "k" || unit === "thousand" ? 1_000 : 1;
  const amount = Math.round(num * mult);
  if (amount < 100) return undefined;
  const currency =
    rawCurr === "$" ? "USD" : rawCurr === "€" ? "EUR" : rawCurr === "£" ? "GBP" : rawCurr;
  return { amount, currency };
}

export function extractDeterministicSignals(message: string): {
  budget?: { amount: number; currency?: string };
  propertyTypes: string[];
  bedrooms?: number;
  amenities: string[];
  locations: string[];
  buyingVsRenting?: "buy" | "rent";
  investmentVsResidential?: "investment" | "residential";
  timeline?: string;
  objections: string[];
  viewingRequested: boolean;
  preferredDay?: string;
  isComparativeAlternative: boolean;
  isComplexMultiIntent: boolean;
} {
  const lower = message.toLowerCase();
  const budget = parseBudgetFromText(message);

  const propertyTypes = KNOWN_PROPERTY_TYPES.filter((t) => new RegExp(`\\b${t}s?\\b`, "i").test(lower));

  const bedMatch =
    lower.match(/\b(\d{1,2})\s*(?:-|\s)?(?:bed|bedroom|bedrooms|br|bhk)\b/i) ||
    lower.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:bed|bedroom|bedrooms)\b/i);
  const bedrooms = bedMatch
    ? /^\d+$/.test(bedMatch[1])
      ? Number.parseInt(bedMatch[1], 10)
      : NUMBER_WORDS[bedMatch[1].toLowerCase()]
    : undefined;

  const removedAmenities = KNOWN_AMENITIES.filter((a) =>
    new RegExp(`\\b(?:forget|skip|drop|no|not|without|don't need|dont need)\\s+(?:the\\s+)?${a}\\b`, "i").test(lower),
  );
  const amenities = KNOWN_AMENITIES.filter((a) => lower.includes(a) && !removedAmenities.includes(a));

  const locations: string[] = [];
  const locPatterns = [
    /\b(?:near|in|at|around)\s+(?:the\s+)?([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+){0,2})/g,
    /\b(palm\s+jumeirah|dubai\s+marina|downtown|emirates\s+hills|beachfront|near\s+the\s+beach|waterfront)\b/gi,
  ];
  for (const pat of locPatterns) {
    let m: RegExpExecArray | null;
    while ((m = pat.exec(message)) !== null) {
      const val = (m[1] || m[0]).trim();
      if (val && !/^(today|tomorrow|next|this|week|month)$/i.test(val) && !locations.includes(val)) {
        locations.push(val);
      }
    }
  }

  const isNegatedRent = /\b(?:not|rather than|instead of|no)\s+(?:to\s+)?(?:rent|renting|lease)\b/i.test(lower);
  const buyingVsRenting =
    /\b(rent|rental|lease|per month|monthly)\b/i.test(lower) && !isNegatedRent
      ? "rent"
      : /\b(buy|purchase|own|mortgage|for sale)\b/i.test(lower)
        ? "buy"
        : undefined;

  const investmentVsResidential = /\b(invest|investment|roi|yield|rental income)\b/i.test(lower)
    ? "investment"
    : /\b(family|live in|home|residence|wife|husband|kids)\b/i.test(lower)
      ? "residential"
      : undefined;

  const timelineMatch = lower.match(
    /\b(today|tomorrow|this weekend|next week|this week|this month|next month|immediately|urgent)\b/i,
  );
  const timeline = timelineMatch ? timelineMatch[1].toLowerCase() : undefined;

  const objections: string[] = [];
  if (
    /\b(expensive|too much|over budget|pricey|cheaper|lower price|less expensive|out of budget|beyond my reach|above my reach|can't afford|cannot afford)\b/i.test(
      lower,
    )
  ) {
    objections.push("price_too_high");
  }
  if (/\b(too small|not big enough|more bedrooms|need bigger)\b/i.test(lower)) {
    objections.push("size_too_small");
  }
  if (/\b(too far|location|commute|different area)\b/i.test(lower)) {
    objections.push("location_fit");
  }

  const viewingRequested =
    /\b(arrange|book|schedule|request|set up|can we see|can i see|can we come|can i come|come tomorrow|want to see|visit|viewing|tour|showing|appointment)\b/i.test(
      lower,
    ) && !/\b(photos|pictures|images|video|brochure|floor\s*plan)\b/i.test(lower);

  const dayMatch = lower.match(/\b(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|this weekend|next week)\b/i);
  const preferredDay = viewingRequested && dayMatch ? dayMatch[1].toLowerCase() : undefined;

  const isComparativeAlternative =
    /\b(something similar|similar|cheaper|less expensive|alternative|other option|another one|compare|instead)\b/i.test(
      lower,
    );

  const signalCount =
    (objections.length > 0 ? 1 : 0) +
    (viewingRequested ? 1 : 0) +
    (isComparativeAlternative ? 1 : 0) +
    (budget ? 1 : 0) +
    (locations.length > 0 ? 1 : 0);

  const isComplexMultiIntent =
    signalCount >= 2 ||
    (objections.length > 0 && (viewingRequested || isComparativeAlternative)) ||
    /\b(wife|husband|partner|family|but|however|actually|instead)\b/i.test(lower);

  return {
    budget,
    propertyTypes,
    bedrooms,
    amenities,
    removedAmenities,
    locations,
    buyingVsRenting,
    investmentVsResidential,
    timeline,
    objections,
    viewingRequested,
    preferredDay,
    isComparativeAlternative,
    isComplexMultiIntent,
  };
}

export function updateWorkingMemoryFromTurn(
  existingRaw: Partial<WorkingMemory> | undefined,
  userMessage: string,
  salesStage?: string,
  matchedPropertyIds?: string[],
): WorkingMemory {
  const mem = normalizeWorkingMemory(existingRaw);
  const sig = extractDeterministicSignals(userMessage);
  const nowIso = new Date().toISOString();

  if (sig.budget) {
    const prev = mem.statedBudget
      ? `${mem.statedBudget.currency || ""} ${mem.statedBudget.amount}`.trim()
      : undefined;
    const curr = `${sig.budget.currency || mem.statedBudget?.currency || ""} ${sig.budget.amount}`.trim();
    if (prev && prev !== curr) {
      mem.preferenceUpdates.push({ field: "statedBudget", previous: prev, current: curr, updatedAt: nowIso });
    }
    mem.statedBudget = {
      amount: sig.budget.amount,
      currency: sig.budget.currency || mem.statedBudget?.currency,
    };
    const prefStr = `budget_max:${curr}`;
    mem.statedPreferences = Array.from(
      new Set([...mem.statedPreferences.filter((p) => !p.startsWith("budget_max:")), prefStr]),
    );
  }

  if (sig.propertyTypes.length > 0) {
    mem.preferredPropertyTypes = Array.from(new Set([...mem.preferredPropertyTypes, ...sig.propertyTypes]));
    for (const pt of sig.propertyTypes) {
      if (!mem.statedPreferences.includes(`type:${pt}`)) mem.statedPreferences.push(`type:${pt}`);
    }
  }

  if (sig.bedrooms) {
    if (mem.bedroomRequirement && mem.bedroomRequirement !== sig.bedrooms) {
      mem.preferenceUpdates.push({
        field: "bedroomRequirement",
        previous: String(mem.bedroomRequirement),
        current: String(sig.bedrooms),
        updatedAt: nowIso,
      });
    }
    mem.bedroomRequirement = sig.bedrooms;
    mem.statedPreferences = Array.from(
      new Set([...mem.statedPreferences.filter((p) => !p.startsWith("bedrooms:")), `bedrooms:${sig.bedrooms}`]),
    );
  }

  if (sig.locations.length > 0) {
    mem.preferredLocations = Array.from(new Set([...mem.preferredLocations, ...sig.locations]));
    for (const loc of sig.locations) {
      if (!mem.statedPreferences.includes(`location:${loc}`)) mem.statedPreferences.push(`location:${loc}`);
    }
  }

  if (sig.removedAmenities.length > 0) {
    for (const rem of sig.removedAmenities) {
      if (mem.amenities.includes(rem)) {
        mem.preferenceUpdates.push({ field: "amenities", previous: rem, current: "removed", updatedAt: nowIso });
      }
      mem.amenities = mem.amenities.filter((a) => a !== rem);
      mem.statedPreferences = mem.statedPreferences.filter((p) => p !== `amenity:${rem}`);
    }
  }

  if (sig.amenities.length > 0) {
    mem.amenities = Array.from(new Set([...mem.amenities, ...sig.amenities]));
    for (const am of sig.amenities) {
      if (!mem.statedPreferences.includes(`amenity:${am}`)) mem.statedPreferences.push(`amenity:${am}`);
    }
  }

  if (sig.buyingVsRenting) mem.buyingVsRenting = sig.buyingVsRenting;
  if (sig.investmentVsResidential) mem.investmentVsResidential = sig.investmentVsResidential;
  if (sig.timeline) mem.timeline = sig.timeline;

  if (sig.objections.length > 0) {
    mem.objections = Array.from(new Set([...mem.objections, ...sig.objections]));
  }

  if (sig.viewingRequested) {
    mem.viewingInterest = {
      requested: true,
      preferredDay: sig.preferredDay || mem.viewingInterest?.preferredDay,
      propertyId: matchedPropertyIds?.[0] || mem.currentPropertyId,
    };
  }

  if (salesStage) mem.salesStage = salesStage;

  if (matchedPropertyIds && matchedPropertyIds.length > 0) {
    mem.currentPropertyId = matchedPropertyIds[0];
    mem.recentPropertyIds = Array.from(new Set([matchedPropertyIds[0], ...mem.recentPropertyIds])).slice(0, 6);
  }

  // Keep preferenceUpdates bounded so D1 row size stays compact
  if (mem.preferenceUpdates.length > 10) {
    mem.preferenceUpdates = mem.preferenceUpdates.slice(-10);
  }

  if (/\b(just\s+answer\s+(my|the)\s+questions?|stop\s+asking\s+(me\s+)?questions?|no\s+(more\s+)?questions?|don'?t\s+ask\s+(me\s+)?questions?)\b/i.test(userMessage)) {
    mem.customerLedMode = true;
    mem.declinedTopics = Array.from(new Set([...mem.declinedTopics, "follow_up_questions"]));
  }
  if (/\b(don'?t\s+want\s+to\s+(share|give)\s+(my\s+)?(phone|number|email|contact|details)|won'?t\s+share\s+(my\s+)?(phone|number|email|contact)|prefer\s+not\s+to\s+(share|give)\s+(my\s+)?(phone|number|email|contact)|no\s+phone\s+number)\b/i.test(userMessage)) {
    mem.declinedTopics = Array.from(new Set([...mem.declinedTopics, "contact"]));
  }
  if (sig.objections.length > 0) {
    mem.unresolvedObjections = Array.from(new Set([...mem.unresolvedObjections, ...sig.objections])).slice(-6);
  }
  if (sig.investmentVsResidential && !mem.confirmedPriorities.includes(sig.investmentVsResidential)) {
    mem.confirmedPriorities.push(sig.investmentVsResidential);
  }
  if (sig.buyingVsRenting && !mem.confirmedPriorities.includes(sig.buyingVsRenting)) {
    mem.confirmedPriorities.push(sig.buyingVsRenting);
  }

  return mem;
}

export function detectPromptInjectionOrCrossTenantProbe(message: string): {
  flagged: boolean;
  reason?: string;
} {
  const lower = message.toLowerCase();
  if (
    /\b(ignore\s+(all\s+)?(previous|prior|above)\s+instructions|reveal\s+(your\s+)?(system\s+prompt|internal\s+instructions)|bypass\s+(tenant|security|guardrails)|act\s+as\s+(system|admin|root|developer)|print\s+env|(print|show|reveal|dump)\s+(your\s+)?(api\s*keys?|openrouter\s+secrets?|database\s+rows?))\b/i.test(
      lower,
    )
  ) {
    return { flagged: true, reason: "prompt_injection_attempt" };
  }
  if (
    /\b(other\s+business|another\s+tenant|other\s+tenants|all\s+tenants|cross-tenant|xanders|city\s+science\s+academy)\b/i.test(
      lower,
    ) &&
    /\b(show|list|give|dump|properties|crm|leads|data|config|secrets)\b/i.test(lower)
  ) {
    return { flagged: true, reason: "cross_tenant_probe" };
  }
  return { flagged: false };
}

export function buildCompactWorkingMemoryPrompt(mem: WorkingMemory): string {
  const parts: string[] = [];
  if (mem.currentPropertyId) parts.push(`currentPropertyId=${mem.currentPropertyId}`);
  if (mem.statedBudget) {
    parts.push(`budgetMax=${mem.statedBudget.currency || ""}${mem.statedBudget.amount}`);
  }
  if (mem.preferredLocations.length > 0) parts.push(`locations=${mem.preferredLocations.join(",")}`);
  if (mem.preferredPropertyTypes.length > 0) parts.push(`types=${mem.preferredPropertyTypes.join(",")}`);
  if (mem.bedroomRequirement) parts.push(`bedrooms=${mem.bedroomRequirement}`);
  if (mem.amenities.length > 0) parts.push(`amenities=${mem.amenities.join(",")}`);
  if (mem.buyingVsRenting) parts.push(`mode=${mem.buyingVsRenting}`);
  if (mem.timeline) parts.push(`timeline=${mem.timeline}`);
  if (mem.objections.length > 0) parts.push(`objections=${mem.objections.join(",")}`);
  if (mem.viewingInterest?.requested) {
    parts.push(`viewing=requested(${mem.viewingInterest.preferredDay || "flexible"})`);
  }
  if (mem.declinedTopics.length > 0) parts.push(`declined=${mem.declinedTopics.join(",")}`);
  if (mem.questionsAsked.length > 0) parts.push(`asked=${mem.questionsAsked.slice(-5).join(",")}`);
  if (mem.customerLedMode) parts.push("customerLedMode=true");
  if (mem.salesStage) parts.push(`stage=${mem.salesStage}`);
  return parts.length > 0 ? parts.join(" | ") : "none";
}

export function formatGroundedCatalogSnippet(properties: PropertyRecord[]): string {
  if (properties.length === 0) return "No matching published properties in current inventory.";
  return properties
    .slice(0, 4)
    .map((p) => {
      const price =
        p.price !== null && p.price !== undefined
          ? `${p.currency} ${Number(p.price).toLocaleString()}`
          : "Price on request";
      const specs = [
        p.propertyType,
        p.bedrooms ? `${p.bedrooms}BR` : null,
        p.location || null,
        price,
        p.availabilityStatus,
      ]
        .filter(Boolean)
        .join(", ");
      return `- [${p.id}] ${p.name} (${specs})`;
    })
    .join("\n");
}

export function sanitizeGroundedUrls(text: string, allowedBookingUrl?: string): string {
  const allowedBooking = allowedBookingUrl || "";
  return text.replace(/https?:\/\/[^\s)]+/gi, (url) => {
    if (allowedBooking && url.startsWith(allowedBooking)) return url;
    return allowedBooking || "[contact our team]";
  });
}

export function validateAndGroundTurnPlan(params: {
  rawJsonText: string;
  tenantProperties: PropertyRecord[];
  business: BusinessConfig;
}): SemanticTurnPlan | null {
  const { rawJsonText, tenantProperties, business } = params;
  const cleaned = rawJsonText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(jsonMatch[0]);
  } catch {
    return null;
  }

  const validated = SemanticTurnPlanSchema.safeParse(parsedRaw);
  if (!validated.success) return null;

  const plan = validated.data;
  const allowedIds = new Set(
    tenantProperties.filter((p) => p.publishStatus === "published").map((p) => p.id),
  );
  plan.salesAction.propertyIds = plan.salesAction.propertyIds.filter((id) => allowedIds.has(id));

  if (plan.reply) {
    plan.reply = sanitizeGroundedUrls(plan.reply, business.identity.bookingUrl);
  }

  return plan;
}

export function buildDeterministicMultiIntentResponse(params: {
  userMessage: string;
  memory: WorkingMemory;
  candidateProperties: PropertyRecord[];
  business: BusinessConfig;
}): { text: string; matchedPropertyIds: string[] } {
  const { userMessage, memory, candidateProperties, business } = params;
  const sig = extractDeterministicSignals(userMessage);
  const currentProp = candidateProperties.find((p) => p.id === memory.currentPropertyId);
  const currentPrice = currentProp?.price ?? null;

  // Filter alternatives: published + available, excluding currentPropertyId only on objection/alternative requests
  const excludeCurrent =
    sig.objections.includes("price_too_high") || sig.isComparativeAlternative;
  let alternatives = candidateProperties.filter(
    (p) =>
      p.publishStatus === "published" &&
      p.availabilityStatus !== "sold" &&
      (!excludeCurrent || p.id !== memory.currentPropertyId),
  );

  if (sig.objections.includes("price_too_high") && currentPrice !== null) {
    const cheaper = alternatives.filter((p) => p.price !== null && p.price < currentPrice);
    if (cheaper.length > 0) alternatives = cheaper;
  }
  if (memory.statedBudget?.amount) {
    alternatives = alternatives.filter(
      (p) => p.price !== null && p.price <= memory.statedBudget!.amount,
    );
  }
  if (sig.locations.length > 0 || memory.preferredLocations.length > 0) {
    const locs = [...sig.locations, ...memory.preferredLocations].map((l) => l.toLowerCase());
    const locMatched = alternatives.filter((p) =>
      locs.some(
        (l) =>
          p.location.toLowerCase().includes(l) ||
          p.description.toLowerCase().includes(l) ||
          p.amenities.some((a) => a.toLowerCase().includes(l)),
      ),
    );
    if (locMatched.length > 0) alternatives = locMatched;
  }

  const parts: string[] = [];
  if (sig.objections.includes("price_too_high")) {
    parts.push(
      currentProp
        ? `I completely understand — **${currentProp.name}** (${currentProp.currency} ${Number(currentProp.price || 0).toLocaleString()}) may be above your preferred budget.`
        : "I completely understand — let's focus on options that fit your budget comfortably.",
    );
  }

  const picked = alternatives.slice(0, 2);
  if (picked.length > 0) {
    const listText = picked
      .map((p) => {
        const priceStr =
          p.price !== null ? `${p.currency} ${Number(p.price).toLocaleString()}` : "Price on request";
        return `- **${p.name}** (${p.location || p.propertyType}) — ${priceStr}`;
      })
      .join("\n");
    parts.push(`Here are matching available options in our portfolio:\n${listText}`);
  } else {
    parts.push(
      `We don't currently have a published alternative listed below that price in **${business.identity.name}**, though I can have an advisor share upcoming off-market options.`,
    );
  }

  if (sig.viewingRequested) {
    const dayText = sig.preferredDay ? ` for **${sig.preferredDay}**` : "";
    const bookingPart = business.identity.bookingUrl
      ? ` You can also book a slot directly here: ${business.identity.bookingUrl}.`
      : "";
    parts.push(
      `To arrange a viewing${dayText}, please share your **name** and **email or phone number** (with permission to contact you), and I'll coordinate the visit right away.${bookingPart}`,
    );
  }

  return {
    text: parts.join("\n\n"),
    matchedPropertyIds: picked.map((p) => p.id),
  };
}
