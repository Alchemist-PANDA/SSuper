import type { BusinessConfig } from "./config/businessConfig";

/**
 * Limits model context to approved facts needed for a sales conversation.
 * Long FAQ and objection corpora stay in deterministic code/rules and are not
 * resent on every inference.
 */
export function approvedAIContext(business: BusinessConfig) {
  return {
    mode: business.mode,
    identity: business.identity,
    tiers: business.tiers.map(
      ({
        id,
        name,
        priceMonthly,
        priceAnnual,
        targetAudience,
        features,
        conversationsPerMonth,
      }) => ({
        id,
        name,
        priceMonthly,
        priceAnnual,
        targetAudience,
        features,
        conversationsPerMonth,
      }),
    ),
    discounts: business.discounts,
    policies: business.policies,
    productAndTechnicalKnowledge: business.faqs.map((f) => ({
      question: f.question,
      answer: f.answer,
    })),
  };
}
