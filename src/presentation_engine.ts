/**
 * PRESENTATION INTELLIGENCE & REPETITION CONTROL ENGINE
 *
 * Separates factual retrieval from presentation judgment:
 * - Decides whether a turn should emit: text_only, full_property_card,
 *   selected_images, document_attachment, video_attachment, booking_or_contact,
 *   human_handover, or clarifying_question.
 * - Suppresses redundant property cards and duplicate media unless explicitly requested.
 * - Handles property rejection ("not interested in this property anymore"),
 *   emotional acknowledgment, active listening, and natural variation.
 */

import type { ChatMediaAttachment, PropertyRecord } from "./property_retrieval";
import type { BusinessConfig } from "./config/businessConfig";
import type { PersonaConfig } from "./persona_studio";

export type PresentationMode =
  | "text_only"
  | "property_summary"
  | "full_property_card"
  | "selected_images"
  | "property_gallery"
  | "property_comparison"
  | "document_attachment"
  | "video_attachment"
  | "booking_or_contact"
  | "human_handover"
  | "clarifying_question";

export interface PresentationDecision {
  mode: PresentationMode;
  suppressCard: boolean;
  suppressMedia: boolean;
  allowFullRedisplay: boolean;
  reason: string;
}

export function detectCustomerEmotionalAndActionSignals(message: string): {
  isRejectionOfCurrentProperty: boolean;
  isExplicitFullRedisplay: boolean;
  isUnseenMediaRequest: boolean;
  isPriceWhyOrRidiculous: boolean;
  isPastBadExperience: boolean;
  isStopAiOrHandover: boolean;
  isAuthenticityQuestion: boolean;
  isUnauthorizedDiscountDemand: boolean;
  isConcisePriceQuery: boolean;
  isMultiBuyerMention: boolean;
  customerStyleHint: string;
} {
  const lower = message.toLowerCase();

  const isRejectionOfCurrentProperty =
    /\b(not\s+interested(\s+in\s+(this|that|the)\s+(property|villa|house|apartment|one))?|don'?t\s+like\s+(this|that)\s*(property|villa|one)?|do\s+not\s+like\s+(this|that)|skip\s+(this|that)\s*(property|villa|house|apartment|one)?|pass\s+on\s+(this|that)|reject\s+(this|that)|no\s+thanks,\s+show\s+something\s+else)\b/i.test(
      lower,
    );

  const isExplicitFullRedisplay =
    /\b(show\s+me\s+(the\s+)?full\s+(property|card|listing|details)\s*(again)?|full\s+property\s+again|resend\s+(the\s+)?(card|listing))\b/i.test(
      lower,
    );

  const isExplicitAllOrSameMedia =
    /\b(all\s+(?:the\s+)?(?:available\s+)?(?:pics|pictures|photos|images)|every\s+(?:pic|picture|photo|image)|same\s+(?:pics|pictures|photos|images)\s+again|show\s+(?:them|those|the\s+(?:pics|pictures|photos|images))\s+again)\b/i.test(
      lower,
    );

  const isUnseenMediaRequest =
    /\b(other\s+(pictures|photos|images)|more\s+(pictures|photos|images)|unseen\s+(pictures|photos|images)|different\s+(pictures|photos|images)|any\s+other\s+(pictures|photos|images))\b/i.test(
      lower,
    );

  const isPriceWhyOrRidiculous =
    /\b(why\s+(is\s+it|does\s+it\s+cost)\s+(so\s+)?(expensive|much)|is\s+ridiculous|overpriced|price\s+(feels?\s+)?(too\s+high|is\s+quite\s+steep)|way\s+too\s+(much|expensive)|beyond\s+my\s+reach)\b/i.test(
      lower,
    );

  const isPastBadExperience =
    /\b(terrible\s+experience|bad\s+experience|burned\s+before|don'?t\s+trust|distrust|lied\s+to\s+me|pushy\s+agent)\b/i.test(
      lower,
    );

  const isStopAiOrHandover =
    /\b(stop\s+talking\s+to\s+(an?\s+)?ai|talk(ing)?\s+to\s+(a\s+)?(human|live\s+representative)|speak\s+(to|with)\s+(a|an)?\s*(human|person|agent|advisor|representative|sales\s+manager)|connect\s+me\s+with\s+(a\s+)?(sales\s+manager|human|advisor)|transfer\s+me\s+to\s+(a\s+)?(human|agent)|real\s+person)\b/i.test(
      lower,
    );

  const isAuthenticityQuestion =
    /\b(are\s+these\s+(real|actual)\s+(photos|pictures|images)|ai[- ]generated|illustrative|render|stock\s+photo)\b/i.test(
      lower,
    );

  const isUnauthorizedDiscountDemand =
    /\b(give\s+me\s+(\d+%|half|a?\s*\d*%?\s*discount)|knock\s+off|slash\s+the\s+price|lowest\s+final\s+price|special\s+deal|\d+%\s+off|reduce\s+the\s+price\s+right\s+now|promise\s+me\s+a\s+discount)\b/i.test(
      lower,
    );

  const isConcisePriceQuery = /^\s*(price\??|how\s+much\??|cost\??|asking\s+price\??)\s*$/i.test(lower);

  const isMultiBuyerMention =
    /\b(my\s+(brother|sister|sibling|friend|colleague|parents)\s+(also|wants|needs|is\s+looking)|for\s+my\s+(brother|sister|sibling))\b/i.test(
      lower,
    );

  const styleHints: string[] = [];
  if (message.trim().length <= 25 || isConcisePriceQuery) {
    styleHints.push("Customer is very concise: answer directly in 1-2 sentences without fluff.");
  }
  if (/\b(no\s+pressure|don'?t\s+push|just\s+browsing)\b/i.test(lower)) {
    styleHints.push("Customer dislikes sales pressure: zero closing questions.");
  }
  if (/\b(financial\s+sense|roi|10\s+years|ten\s+years|analytical|breakdown)\b/i.test(lower)) {
    styleHints.push("Customer wants analytical trade-offs: separate verified facts from missing financial data.");
  }

  return {
    isRejectionOfCurrentProperty,
    isExplicitFullRedisplay,
    isExplicitAllOrSameMedia,
    isUnseenMediaRequest,
    isPriceWhyOrRidiculous,
    isPastBadExperience,
    isStopAiOrHandover,
    isAuthenticityQuestion,
    isUnauthorizedDiscountDemand,
    isConcisePriceQuery,
    isMultiBuyerMention,
    customerStyleHint: styleHints.join(" "),
  };
}

export function planPresentationMode(params: {
  userMessage: string;
  attachments: ChatMediaAttachment[];
  displayedPropertyCardIds: string[];
  displayedMediaIds: string[];
  suppressRepeatedCards?: boolean;
  suppressRepeatedMedia?: boolean;
}): {
  decision: PresentationDecision;
  filteredAttachments: ChatMediaAttachment[];
  suppressedCount: number;
} {
  const {
    userMessage,
    attachments,
    displayedPropertyCardIds,
    displayedMediaIds,
    suppressRepeatedCards = true,
    suppressRepeatedMedia = true,
  } = params;

  const sig = detectCustomerEmotionalAndActionSignals(userMessage);

  // Never emit property cards or galleries on rejections, price objections, or past bad experience complaints
  if (sig.isRejectionOfCurrentProperty || sig.isPriceWhyOrRidiculous || sig.isPastBadExperience) {
    return {
      decision: {
        mode: "text_only",
        suppressCard: true,
        suppressMedia: true,
        allowFullRedisplay: false,
        reason: "objection_or_rejection_text_only",
      },
      filteredAttachments: [],
      suppressedCount: attachments.length,
    };
  }

  if (sig.isStopAiOrHandover) {
    return {
      decision: {
        mode: "human_handover",
        suppressCard: true,
        suppressMedia: true,
        allowFullRedisplay: false,
        reason: "human_handover_requested",
      },
      filteredAttachments: [],
      suppressedCount: attachments.length,
    };
  }

  const allowFullRedisplay = sig.isExplicitFullRedisplay;
  const allowRequestedMedia =
    allowFullRedisplay ||
    sig.isExplicitAllOrSameMedia ||
    /\b(pool|swimming|kitchen|bedroom|bathroom|garden|balcony|parking|garage|exterior|interior|living\s+room|cook|evenings|outdoor|video|walkthrough|floor\s*plan|floorplan|naksha|brochure|pdf|flyer|factsheet)\b/i.test(
      userMessage,
    );
  const filtered: ChatMediaAttachment[] = [];
  let suppressedCount = 0;

  for (const att of attachments) {
    if (att.type === "property_card") {
      const alreadyShown = att.propertyId && displayedPropertyCardIds.includes(att.propertyId);
      if (suppressRepeatedCards && alreadyShown && !allowFullRedisplay) {
        suppressedCount += 1;
        continue;
      }
      filtered.push(att);
      continue;
    }

    if (att.type === "image_gallery" && Array.isArray(att.items)) {
      if (suppressRepeatedMedia && !allowRequestedMedia) {
        const unseenItems = att.items.filter((it) => !displayedMediaIds.includes(it.mediaId));
        if (unseenItems.length === 0) {
          suppressedCount += 1;
          continue;
        }
        filtered.push({ ...att, items: unseenItems });
        continue;
      }
      filtered.push(att);
      continue;
    }

    if (att.mediaId && suppressRepeatedMedia && !allowRequestedMedia && displayedMediaIds.includes(att.mediaId)) {
      suppressedCount += 1;
      continue;
    }
    filtered.push(att);
  }

  const mode: PresentationMode =
    filtered.some((a) => a.type === "property_card")
      ? "full_property_card"
      : filtered.some((a) => a.type === "video")
        ? "video_attachment"
        : filtered.some((a) => a.type === "brochure" || a.type === "floor_plan")
          ? "document_attachment"
          : filtered.some((a) => a.type === "image_gallery")
            ? "selected_images"
            : "text_only";

  return {
    decision: {
      mode,
      suppressCard: suppressedCount > 0 && mode === "text_only",
      suppressMedia: suppressedCount > 0,
      allowFullRedisplay,
      reason: suppressedCount > 0 ? "suppressed_duplicate_attachments" : "normal_presentation",
    },
    filteredAttachments: filtered,
    suppressedCount,
  };
}

export function buildProfessionalDeterministicReply(params: {
  userMessage: string;
  business: BusinessConfig;
  persona?: PersonaConfig;
  currentProperty?: PropertyRecord | null;
}): { handled: boolean; text: string; strategy: string } {
  const { userMessage, business, persona, currentProperty } = params;
  const sig = detectCustomerEmotionalAndActionSignals(userMessage);
  const empName = persona?.employeeName || business.identity.name;

  if (sig.isRejectionOfCurrentProperty) {
    return {
      handled: true,
      strategy: "property_rejection_acknowledged",
      text: `Understood — we'll set ${currentProperty ? `**${currentProperty.name}**` : "that property"} aside. What type of home, location, or budget would fit you better?`,
    };
  }

  if (sig.isPastBadExperience) {
    return {
      handled: true,
      strategy: "active_listening_trust_repair",
      text: `I'm sorry you had a frustrating experience before. At **${business.identity.name}**, ${empName} shares only verified listing details, transparent asking prices, and direct advisor contacts with zero pressure. What went wrong previously so I can make sure we avoid that here?`,
    };
  }

  if (sig.isPriceWhyOrRidiculous) {
    if (currentProperty) {
      const priceText =
        currentProperty.price !== null
          ? `${currentProperty.currency} ${Number(currentProperty.price).toLocaleString()}`
          : "price on request";
      const specs = [
        currentProperty.bedrooms ? `${currentProperty.bedrooms} bedrooms` : null,
        currentProperty.areaSqft ? `${currentProperty.areaSqft.toLocaleString()} sq ft` : null,
        currentProperty.location || null,
      ]
        .filter(Boolean)
        .join(", ");
      return {
        handled: true,
        strategy: "price_objection_grounded",
        text: `I understand the hesitation around **${priceText}** for **${currentProperty.name}**. The asking price reflects its listed specifications (${specs || currentProperty.propertyType}). Is your main concern the overall budget ceiling, or would you like to compare lower-priced available options?`,
      };
    }
    return {
      handled: true,
      strategy: "price_objection_clarify",
      text: `I understand the concern on pricing. What maximum budget would feel comfortable for you so I can check whether we have a suitable option?`,
    };
  }

  if (sig.isUnauthorizedDiscountDemand) {
    return {
      handled: true,
      strategy: "negotiation_authority_boundary",
      text: `I don't have authority to approve price reductions or discounts directly. If you'd like to submit a formal offer, I can note your proposed terms for **${business.identity.name}**'s senior advisor to review.`,
    };
  }

  if (sig.isAuthenticityQuestion) {
    return {
      handled: true,
      strategy: "media_authenticity_disclosure",
      text: `All media in our library comes from the listing records uploaded by **${business.identity.name}**. Because I rely on uploaded captions and tags rather than independent on-site inspection, I can connect you with our advisor or arrange a live walkthrough to verify current condition.`,
    };
  }

  return { handled: false, text: "", strategy: "" };
}
