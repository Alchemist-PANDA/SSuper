/**
 * PROACTIVE CONVERSATIONAL INTELLIGENCE, COUNTER-QUESTIONING & PROFESSIONAL DEBATE ENGINE
 *
 * Adapts proven principles from:
 * - SalesGPT (MIT): stage-aware conversational progression
 * - Ax (Apache-2.0): structured dialogue turn planning
 * - Letta (Apache-2.0): persistent customer knowledge, answered vs declined vs unanswered tracking
 * - Anthropic Knowledge Work Plugins (Apache-2.0): consultative discovery, objection exploration, negotiation
 * - SPIN, Socratic Questioning, Challenger Sales & Principled Negotiation
 */

import type { BusinessConfig } from "./config/salesRulebook";
import type { PersonaConfig } from "./persona_studio";
import type { PropertyRecord } from "./property_retrieval";
import type { WorkingMemory } from "./intelligence";

export type DialogueAction =
  | "answer_directly"
  | "ask_discovery_question"
  | "ask_clarifying_question"
  | "ask_counter_question"
  | "explore_objection"
  | "challenge_assumption"
  | "explain_tradeoff"
  | "recommend_alternative"
  | "suggest_next_step"
  | "conclude_without_question";

export type QuestionCategory =
  | "discovery"
  | "clarification"
  | "diagnostic"
  | "counter_question"
  | "reflective"
  | "comparative"
  | "priority_identification"
  | "hypothetical"
  | "objection_exploration"
  | "decision_making"
  | "negotiation"
  | "conversion"
  | "confirmation"
  | "none";

export type ConversationStrategy =
  | "consultative"
  | "analytical"
  | "persuasive"
  | "customer_led"
  | "negotiation_oriented";

export interface ContradictionFinding {
  kind: "budget_vs_target_property" | "privacy_vs_central_bustle" | "budget_vs_max_specs";
  summary: string;
  gapAmount?: number;
  currency?: string;
}

export interface DialogueSignals {
  isDirectFactualQuestion: boolean;
  isVagueDiscoveryRequest: boolean;
  isDirectAnswerOnlyRequest: boolean;
  isContactRefusal: boolean;
  isEndingConversation: boolean;
  isNegativeFeedbackWithAlternative: boolean;
  competitorClaim: boolean;
  suitabilityDoubt: boolean;
  discountOrOfferIntent: boolean;
  priceObjection: boolean;
  trustOrQualityConcern: boolean;
  assumptionType: "cheapest_best_investment" | "roi_guarantee" | "unsupported_generalization" | null;
  contradictions: ContradictionFinding[];
  requiresAiReasoning: boolean;
}

export interface KnowledgeGapSummary {
  knownFields: string[];
  missingFields: string[];
  topGap: string | null;
}

export interface DialogueTurnPlan {
  strategy: ConversationStrategy;
  dialogueAction: DialogueAction;
  questionCategory: QuestionCategory;
  questionTopic: string | null;
  followUpAllowed: boolean;
  directAnswerRequired: boolean;
  constructiveChallengeRequired: boolean;
  suppressMediaOnNegativeFeedback: boolean;
  knowledgeGaps: KnowledgeGapSummary;
  contradictions: ContradictionFinding[];
  proposedFollowUpQuestion: string | null;
  promptGuidance: string;
}

export function detectDialogueSignals(params: {
  userMessage: string;
  memory: WorkingMemory;
  currentProperty?: PropertyRecord | null;
}): DialogueSignals {
  const { userMessage, memory, currentProperty } = params;
  const lower = userMessage.toLowerCase().trim();

  const isDirectAnswerOnlyRequest =
    /\b(just\s+answer\s+(my|the)\s+questions?|stop\s+asking\s+(me\s+)?questions?|no\s+(more\s+)?questions?|don'?t\s+ask\s+(me\s+)?questions?|only\s+answer\s+what\s+i\s+ask|sirf\s+jawab\s+de[in]?)\b/i.test(
      lower,
    );

  const isContactRefusal =
    /\b(don'?t\s+want\s+to\s+(share|give)\s+(my\s+)?(phone|number|email|contact|details)|won'?t\s+share\s+(my\s+)?(phone|number|email|contact)|prefer\s+not\s+to\s+(share|give)\s+(my\s+)?(phone|number|email|contact)|no\s+phone\s+number|number\s+nahi\s+de\s+sakta|phone\s+nahi\s+dunga)\b/i.test(
      lower,
    );

  const isEndingConversation =
    /^\s*(thanks,?\s*(that'?s\s+all|bye|goodbye)|that'?s\s+all\s+for\s+now|we'?re\s+done|bye|goodbye|allah\s+hafiz|khuda\s+hafiz|shukriya,?\s*bas)\b/i.test(
      lower,
    );

  const isNegativeFeedbackWithAlternative =
    /\b(don'?t\s+like\s+(the\s+)?(interior|exterior|layout|design|kitchen|view|style)|not\s+a\s+fan\s+of|dislike\s+(the\s+)?(interior|exterior|layout)|interior\s+pasand\s+nahi)\b/i.test(
      lower,
    ) ||
    (/\b(alternatives?|something\s+else|other\s+options?|koi\s+aur\s+option)\b/i.test(lower) &&
      /\b(don'?t\s+like|not\s+happy|too\s+|pasand\s+nahi|nahi\s+chahiye)\b/i.test(lower));

  const isDirectFactualQuestion =
    /\b(how\s+many\s+(bedrooms?|beds?|bathrooms?|baths?|floors?|parking)|what\s+is\s+the\s+(price|size|area|sq\s*ft|location|address)|where\s+is\s+(it|this|the\s+property)\s+located|does\s+it\s+have\s+(a\s+)?(pool|garden|garage|parking)|kitn[aeiy]\s+(bedrooms?|kamr[ey]|qeemat|price))\b/i.test(
      lower,
    );

  const isVagueDiscoveryRequest =
    /\b(i\s+want\s+a\s+good\s+property|i\s+need\s+a\s+luxury\s+villa|i\s+don'?t\s+know\s+what\s+i\s+want|help\s+me\s+choose|not\s+sure\s+what\s+(to\s+buy|i\s+want)|looking\s+for\s+something\s+nice|kuch\s+acha\s+dikhao|samajh\s+nahi\s+aa\s+raha)\b/i.test(
      lower,
    );

  const competitorClaim =
    /\b(competitor|other\s+(agency|agencies|agent|broker|developer)s?|elsewhere)\b/i.test(lower) &&
    /\b(better|cheaper|less\s+expensive|faster|more\s+reliable|sasta|behtar)\b/i.test(lower);

  const suitabilityDoubt =
    /\b(don'?t\s+think\s+(this|that|it)\s+(?:[a-z]+\s+)?(is|will\s+be|feels?)\s+(suitable|right|good|worth)|not\s+sure\s+(this|it)\s+(?:[a-z]+\s+)?(fits|suits|is\s+right)|mushkil\s+lag\s+raha\s+hai)\b/i.test(
      lower,
    );

  const discountOrOfferIntent =
    /\b(discount|offer|negotiate|lower\s+the\s+price|best\s+price|final\s+price|knock\s+off|payment\s+plan|installment|kam\s+kar\s+sakt[ey]|riayat)\b/i.test(
      lower,
    );

  const priceObjection =
    /\b(overpriced|too\s+expensive|way\s+too\s+much|price\s+(feels?\s+)?(too\s+)?high|cheaper|above\s+budget|out\s+of\s+budget|bohat\s+mehnga|mehngi)\b/i.test(
      lower,
    );

  const trustOrQualityConcern =
    /\b(don'?t\s+trust|burned\s+before|bad\s+experience|hidden\s+fees?|pushy|quality\s+concern|maintenance\s+issue|bharosa\s+nahi)\b/i.test(
      lower,
    );

  let assumptionType: DialogueSignals["assumptionType"] = null;
  if (/\b(cheapest|lowest\s+price)\b.*\b(always|best\s+investment|best\s+value|guarantee)\b/i.test(lower)) {
    assumptionType = "cheapest_best_investment";
  } else if (/\b(guarantee|always\s+goes\s+up|100%\s+safe|risk[- ]free)\b.*\b(roi|return|profit|investment)\b/i.test(lower)) {
    assumptionType = "roi_guarantee";
  } else if (/\b(always\s+better|never\s+worth\s+it|all\s+.*\s+overpriced)\b/i.test(lower)) {
    assumptionType = "unsupported_generalization";
  }

  const contradictions: ContradictionFinding[] = [];

  // Contradiction 1: stated budget vs target property price
  if (
    memory.statedBudget?.amount &&
    currentProperty?.price &&
    currentProperty.price > memory.statedBudget.amount * 1.05 &&
    (/\b(only\s+want\s+(this|that)|want\s+this\s+(villa|property|one)|still\s+want\s+this)\b/i.test(lower) ||
      priceObjection)
  ) {
    const gap = Math.round(currentProperty.price - memory.statedBudget.amount);
    contradictions.push({
      kind: "budget_vs_target_property",
      summary: `Stated budget (${memory.statedBudget.currency || currentProperty.currency} ${memory.statedBudget.amount.toLocaleString()}) is ${currentProperty.currency} ${gap.toLocaleString()} below ${currentProperty.name} (${currentProperty.currency} ${currentProperty.price.toLocaleString()}).`,
      gapAmount: gap,
      currency: currentProperty.currency,
    });
  }

  // Contradiction 2: maximum privacy vs walking distance to every major attraction
  if (
    /\b(maximum\s+privacy|complete\s+seclusion|quiet\s+secluded|totally\s+private)\b/i.test(lower) &&
    /\b(walking\s+distance|every\s+major\s+attraction|busy\s+downtown|nightlife|center\s+of\s+everything)\b/i.test(lower)
  ) {
    contradictions.push({
      kind: "privacy_vs_central_bustle",
      summary: "Maximum seclusion/privacy often conflicts with being steps away from high-footfall attractions.",
    });
  }

  const requiresAiReasoning = Boolean(
    isVagueDiscoveryRequest ||
      isNegativeFeedbackWithAlternative ||
      competitorClaim ||
      suitabilityDoubt ||
      discountOrOfferIntent ||
      priceObjection ||
      trustOrQualityConcern ||
      assumptionType ||
      contradictions.length > 0,
  );

  return {
    isDirectFactualQuestion,
    isVagueDiscoveryRequest,
    isDirectAnswerOnlyRequest,
    isContactRefusal,
    isEndingConversation,
    isNegativeFeedbackWithAlternative,
    competitorClaim,
    suitabilityDoubt,
    discountOrOfferIntent,
    priceObjection,
    trustOrQualityConcern,
    assumptionType,
    contradictions,
    requiresAiReasoning,
  };
}

export function detectKnowledgeGaps(
  memory: WorkingMemory,
  _userMessage: string,
  _industry = "Real Estate",
): KnowledgeGapSummary {
  const knownFields: string[] = [];
  const missingFields: string[] = [];
  const asked = new Set(memory.questionsAsked || []);
  const declined = new Set(memory.declinedTopics || []);

  const checks: [string, boolean][] = [
    ["objective", Boolean(memory.investmentVsResidential || memory.buyingVsRenting)],
    ["budget", Boolean(memory.statedBudget?.amount)],
    ["location", (memory.preferredLocations || []).length > 0],
    ["property_type", (memory.preferredPropertyTypes || []).length > 0],
    ["bedrooms", Boolean(memory.bedroomRequirement)],
    ["timeline", Boolean(memory.timeline)],
    ["amenities", (memory.amenities || []).length > 0],
    ["decision_criteria", (memory.decisionCriteria || []).length > 0],
  ];

  for (const [field, isKnown] of checks) {
    if (isKnown) {
      knownFields.push(field);
    } else if (!declined.has(field) && !asked.has(field)) {
      missingFields.push(field);
    }
  }

  return {
    knownFields,
    missingFields,
    topGap: missingFields[0] || null,
  };
}

export function selectConversationStrategy(params: {
  persona?: PersonaConfig | null;
  memory: WorkingMemory;
  signals: DialogueSignals;
}): ConversationStrategy {
  const { persona, memory, signals } = params;
  if (memory.customerLedMode || signals.isDirectAnswerOnlyRequest) {
    return "customer_led";
  }
  if (persona?.salesBehaviour?.communicationInitiative === "customer_led") {
    return "customer_led";
  }
  if (signals.discountOrOfferIntent || memory.salesStage === "NEGOTIATE") {
    return "negotiation_oriented";
  }
  if (signals.assumptionType || signals.contradictions.length > 0 || persona?.salesBehaviour?.methodology === "challenger") {
    return "analytical";
  }
  if (signals.priceObjection || signals.competitorClaim || signals.trustOrQualityConcern) {
    return "persuasive";
  }
  return "consultative";
}

function buildFollowUpForGap(topic: string | null): string | null {
  switch (topic) {
    case "objective":
      return "Are you mainly considering this for personal living or as an investment?";
    case "budget":
      return "What price range feels comfortable for you so I can focus on the right matches?";
    case "location":
      return "Which neighborhood or area do you prefer most?";
    case "property_type":
      return "Are you leaning toward a villa, apartment, or townhouse?";
    case "bedrooms":
      return "How many bedrooms would work best for your household?";
    case "timeline":
      return "What kind of timeframe are you hoping to move or decide within?";
    default:
      return null;
  }
}

export function planDialogueTurn(params: {
  userMessage: string;
  memory: WorkingMemory;
  persona?: PersonaConfig | null;
  currentProperty?: PropertyRecord | null;
  business: BusinessConfig;
}): DialogueTurnPlan {
  const { userMessage, memory, persona, currentProperty } = params;
  const signals = detectDialogueSignals({ userMessage, memory, currentProperty });
  const knowledgeGaps = detectKnowledgeGaps(memory, userMessage);
  const strategy = selectConversationStrategy({ persona, memory, signals });

  const customerLed =
    memory.customerLedMode ||
    signals.isDirectAnswerOnlyRequest ||
    persona?.salesBehaviour?.communicationInitiative === "customer_led" ||
    persona?.salesBehaviour?.maxFollowUpQuestionsPerTurn === 0;

  const counterWeight = persona?.traits?.counterQuestioning ?? 60;
  const challengeWeight = persona?.traits?.constructiveDisagreement ?? 55;
  const discoveryWeight = persona?.traits?.discoveryDepth ?? 60;

  let dialogueAction: DialogueAction = "answer_directly";
  let questionCategory: QuestionCategory = "none";
  let questionTopic: string | null = null;
  let followUpAllowed = !customerLed && !signals.isEndingConversation;
  let proposedFollowUpQuestion: string | null = null;
  let constructiveChallengeRequired = false;

  if (signals.isEndingConversation) {
    dialogueAction = "conclude_without_question";
    followUpAllowed = false;
  } else if (signals.isDirectAnswerOnlyRequest) {
    dialogueAction = "answer_directly";
    followUpAllowed = false;
  } else if (signals.contradictions.length > 0) {
    dialogueAction = "explain_tradeoff";
    questionCategory = "priority_identification";
    questionTopic = "priority_tradeoff";
    constructiveChallengeRequired = true;
    proposedFollowUpQuestion =
      signals.contradictions[0].kind === "budget_vs_target_property"
        ? "Would you prefer to explore alternatives within your stated budget, or revisit that budget ceiling?"
        : "Between those two priorities, which one matters more to you?";
  } else if (signals.assumptionType && challengeWeight >= 30) {
    dialogueAction = "challenge_assumption";
    questionCategory = "reflective";
    questionTopic = "decision_criteria";
    constructiveChallengeRequired = true;
    proposedFollowUpQuestion =
      signals.assumptionType === "cheapest_best_investment"
        ? "Are you optimizing mainly for initial purchase price, or for long-term net value and resale demand?"
        : "What evidence or criteria would make you confident in that comparison?";
  } else if (signals.competitorClaim && counterWeight >= 30) {
    dialogueAction = "ask_counter_question";
    questionCategory = "counter_question";
    questionTopic = "competitor_comparison";
    proposedFollowUpQuestion = "What specifically did they offer that you feel is missing from our current option?";
  } else if (signals.discountOrOfferIntent) {
    dialogueAction = "ask_counter_question";
    questionCategory = "negotiation";
    questionTopic = "target_offer";
    proposedFollowUpQuestion = "Is there a specific price or payment structure at which this property would become a serious option for you?";
  } else if (signals.priceObjection && counterWeight >= 30) {
    dialogueAction = "ask_counter_question";
    questionCategory = "objection_exploration";
    questionTopic = "price_concern";
    proposedFollowUpQuestion = "Is your main concern that the price exceeds your budget, or that comparable options seem to offer better value?";
  } else if (signals.suitabilityDoubt) {
    dialogueAction = "ask_counter_question";
    questionCategory = "diagnostic";
    questionTopic = "suitability_barrier";
    proposedFollowUpQuestion = "Which specific aspect makes it feel unsuitable for you?";
  } else if (signals.isNegativeFeedbackWithAlternative) {
    dialogueAction = "recommend_alternative";
    questionCategory = "clarification";
    questionTopic = "preferred_style";
    proposedFollowUpQuestion = "What style or layout would feel much closer to what you have in mind?";
  } else if (signals.trustOrQualityConcern) {
    dialogueAction = "explore_objection";
    questionCategory = "objection_exploration";
    questionTopic = "trust_concern";
    proposedFollowUpQuestion = "What happened previously so I can make sure we avoid that here?";
  } else if (signals.isDirectFactualQuestion) {
    dialogueAction = "answer_directly";
    if (followUpAllowed && discoveryWeight >= 55 && knowledgeGaps.topGap && !signals.isContactRefusal) {
      questionCategory = "clarification";
      questionTopic = knowledgeGaps.topGap;
      proposedFollowUpQuestion = buildFollowUpForGap(knowledgeGaps.topGap);
    } else {
      followUpAllowed = false;
    }
  } else if (signals.isVagueDiscoveryRequest) {
    dialogueAction = "ask_discovery_question";
    questionCategory = "discovery";
    questionTopic = knowledgeGaps.topGap || "objective";
    proposedFollowUpQuestion = buildFollowUpForGap(questionTopic);
  } else if (followUpAllowed && discoveryWeight >= 50 && knowledgeGaps.topGap && !(memory.questionsAsked || []).includes(knowledgeGaps.topGap)) {
    dialogueAction = "ask_discovery_question";
    questionCategory = "discovery";
    questionTopic = knowledgeGaps.topGap;
    proposedFollowUpQuestion = buildFollowUpForGap(knowledgeGaps.topGap);
  } else {
    followUpAllowed = false;
  }

  if (!followUpAllowed) {
    questionCategory = "none";
    proposedFollowUpQuestion = null;
  }

  const promptGuidance = [
    `DIALOGUE_PLAN: strategy=${strategy}; action=${dialogueAction}; directAnswerFirst=${signals.isDirectFactualQuestion}; followUpAllowed=${followUpAllowed}.`,
    signals.contradictions.length > 0
      ? `CONTRADICTION_DETECTED: ${signals.contradictions.map((c) => c.summary).join(" ")} Address the trade-off respectfully without pressuring budget.`
      : "",
    constructiveChallengeRequired
      ? "CONSTRUCTIVE_CHALLENGE: Respectfully test unsupported assumptions using verified facts and clear financial/practical considerations. Never invent ROI or discounts."
      : "",
    signals.isContactRefusal
      ? "CONTACT_REFUSAL: Customer declined sharing contact details. Do NOT ask for phone/email/name again."
      : "",
    customerLed
      ? "CUSTOMER_LED: Answer directly and concisely with ZERO follow-up questions."
      : proposedFollowUpQuestion
        ? `SINGLE_FOCUSED_QUESTION (${questionCategory}): Ask at most ONE natural question adapted to the customer's language, e.g. "${proposedFollowUpQuestion}".`
        : "NO_QUESTION_NEEDED: Conclude naturally without appending a generic question.",
  ]
    .filter(Boolean)
    .join(" ");

  return {
    strategy,
    dialogueAction,
    questionCategory,
    questionTopic,
    followUpAllowed,
    directAnswerRequired: signals.isDirectFactualQuestion,
    constructiveChallengeRequired,
    suppressMediaOnNegativeFeedback: signals.isNegativeFeedbackWithAlternative,
    knowledgeGaps,
    contradictions: signals.contradictions,
    proposedFollowUpQuestion,
    promptGuidance,
  };
}

export function buildProactiveDeterministicReply(params: {
  userMessage: string;
  plan: DialogueTurnPlan;
  business: BusinessConfig;
  currentProperty?: PropertyRecord | null;
  alternatives?: PropertyRecord[];
}): { handled: boolean; text: string } {
  const { plan, business, currentProperty, alternatives = [] } = params;
  const sig = detectDialogueSignals({ userMessage: params.userMessage, memory: { recentPropertyIds: [], displayedPropertyCardIds: [], displayedMediaIds: [], rejectedPropertyIds: [], buyerScopes: {}, statedRequirements: [], preferredLocations: [], preferredPropertyTypes: [], amenities: [], objections: [], statedPreferences: [], inferredPreferences: [], preferenceUpdates: [], questionsAsked: [], unansweredQuestions: [], declinedTopics: [], confirmedPriorities: [], inferredPriorities: [], decisionCriteria: [], unresolvedObjections: [], recentDialogueActions: [], customerLedMode: false }, currentProperty });

  if (plan.dialogueAction === "conclude_without_question") {
    return {
      handled: true,
      text: `You're welcome. Feel free to reach out anytime if you'd like more details from **${business.identity.name}**.`,
    };
  }

  if (plan.directAnswerRequired && currentProperty) {
    const lowerMsg = params.userMessage.toLowerCase();
    const facts: string[] = [];
    if (/\b(bedroom|bedrooms|bed|beds|kamr[ey])\b/i.test(lowerMsg) && currentProperty.bedrooms !== null) {
      facts.push(`**${currentProperty.bedrooms} bedrooms**`);
    }
    if (/\b(bathroom|bathrooms|bath|baths)\b/i.test(lowerMsg) && currentProperty.bathrooms !== null) {
      facts.push(`**${currentProperty.bathrooms} bathrooms**`);
    }
    if (/\b(price|cost|how much|qeemat)\b/i.test(lowerMsg) && currentProperty.price !== null) {
      facts.push(`**${currentProperty.currency} ${Number(currentProperty.price).toLocaleString()}**`);
    }
    if (/\b(where|location|address)\b/i.test(lowerMsg) && currentProperty.location) {
      facts.push(`located in **${currentProperty.location}**`);
    }
    if (/\b(size|area|sq\s*ft)\b/i.test(lowerMsg) && currentProperty.areaSqft !== null) {
      facts.push(`**${Number(currentProperty.areaSqft).toLocaleString()} sq ft**`);
    }
    if (facts.length > 0) {
      return {
        handled: true,
        text: `**${currentProperty.name}** has ${facts.join(", ")}.${plan.followUpAllowed && plan.proposedFollowUpQuestion ? ` ${plan.proposedFollowUpQuestion}` : ""}`,
      };
    }
  }

  if (plan.contradictions.length > 0) {
    const c = plan.contradictions[0];
    if (c.kind === "budget_vs_target_property" && currentProperty) {
      return {
        handled: true,
        text: `${c.summary} I don't want to push you beyond a comfortable ceiling — would you prefer to see alternatives within your stated budget, or are you considering stretching the budget for **${currentProperty.name}**?`,
      };
    }
    return {
      handled: true,
      text: `Maximum privacy and being steps from busy major attractions often pull in opposite directions — central hubs bring higher footfall and noise, while secluded areas trade away walkability. Which of the two matters more for your day-to-day priority?`,
    };
  }

  if (sig.assumptionType === "cheapest_best_investment") {
    return {
      handled: true,
      text: `A lower purchase price helps upfront, but it isn't automatically the strongest investment — ongoing maintenance, location demand, and long-term resale appeal all affect overall value. Are you comparing mainly on initial entry price or overall long-term outcome?`,
    };
  }

  if (sig.competitorClaim) {
    return {
      handled: true,
      text: `Fair question — comparing options makes complete sense. What did the competitor offer that you feel is missing or priced differently compared to what we've looked at?`,
    };
  }

  if (sig.suitabilityDoubt) {
    return {
      handled: true,
      text: `That's completely fair to flag early. Which specific aspect feels unsuitable for your needs — the layout, location, or budget fit?`,
    };
  }

  if (sig.isNegativeFeedbackWithAlternative) {
    const altText =
      alternatives.length > 0
        ? `Here are alternative options in our portfolio: ${alternatives
            .slice(0, 2)
            .map((a) => `**${a.name}** (${a.location || a.propertyType})`)
            .join(", ")}.`
        : "Let's set this style aside and look for a better match.";
    return {
      handled: true,
      text: `Understood — if the interior doesn't match your taste, there's no reason to force it. ${altText}${plan.followUpAllowed && plan.proposedFollowUpQuestion ? ` ${plan.proposedFollowUpQuestion}` : ""}`,
    };
  }

  if (sig.isVagueDiscoveryRequest) {
    return {
      handled: true,
      text: `I'd be glad to narrow this down with you so you don't have to sift through irrelevant listings. ${plan.proposedFollowUpQuestion || "Are you mainly looking for a home to live in or an investment?"}`,
    };
  }

  return { handled: false, text: "" };
}
