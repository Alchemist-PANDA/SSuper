import { z } from "zod";
import type { ProductTier, BusinessConfig } from "../config/businessConfig";

export type BusinessStatus = "onboarding" | "active" | "paused" | "suspended";

export interface BusinessSummary {
  id: string;
  slug: string;
  publicUrl?: string;
  previousUrls?: string[];
  name: string;
  category: string;
  status: BusinessStatus;
  timezone: string;
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface TenantConfig {
  businessId: string;
  version: number;
  mode: {
    isDemoMode: boolean;
    notice: string;
  };
  identity: {
    name: string;
    tagline: string;
    description: string;
    websiteUrl: string;
    logoUrl?: string;
    currency: string;
    currencySymbol: string;
    bookingUrl: string;
    humanEmail: string;
    humanPhone: string;
    whatsappNumber: string;
    whatsappSupportUrl: string;
  };
  welcome: {
    defaultMessage: string;
    campaignWelcome: Record<string, string>;
  };
  tiers: ProductTier[];
  discounts: {
    code: string;
    percentOff: number;
    description: string;
    condition: string;
  }[];
  policies: {
    trialPeriodDays: number;
    moneyBackGuaranteeDays: number;
    cancellationPolicy: string;
    setupFee: number;
    dataPrivacyStatement: string;
  };
  faqs: {
    question: string;
    answer: string;
    category: "general" | "pricing" | "technical" | "whatsapp";
  }[];
  qualification: {
    budgetRanges: {
      id: string;
      label: string;
      min: number;
      max: number;
      score: number;
    }[];
    urgencyLevels: { id: string; label: string; score: number }[];
    needsCategories: { id: string; label: string; recommendedTierId: string }[];
    minScoreToQualify: number;
  };
  objections: {
    topic: string;
    keywords: string[];
    talkingPoints: string[];
  }[];
  crm: {
    provider: "sheets" | "local";
    spreadsheetId?: string;
    leadsTab: string;
    eventsTab: string;
    maxRows: number;
  };
  ai: {
    provider: "cloudflare" | "openai-compatible";
    model: string;
    baseUrl?: string;
    fallbackEnabled: boolean;
    maxConcurrency: number;
    queueTimeoutMs: number;
    callsPerDay: number;
  };
  limits: {
    sessionsPerMinute: number;
    messagesPerDay: number;
    syncBatchesPerMinute: number;
  };
}

export interface ConfigVersionRecord {
  id: string;
  businessId: string;
  version: number;
  config: TenantConfig;
  changedBy: string;
  changeSummary: string;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  businessId?: string;
  actor: string;
  action: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
  createdAt: string;
}

// Zod Validation Schemas
export const SlugRegex = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
export const SpreadsheetIdRegex = /^[A-Za-z0-9_-]{15,100}$/;

export const ProductTierSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  priceMonthly: z.number().nonnegative(),
  priceAnnual: z.number().nonnegative(),
  description: z.string(),
  targetAudience: z.string(),
  features: z.array(z.string()),
  conversationsPerMonth: z.union([z.number().positive(), z.literal("unlimited")]),
  isPopular: z.boolean().optional(),
});

export const TenantIdentitySchema = z.object({
  name: z.string().min(2, "Business name must be at least 2 characters").max(100),
  tagline: z.string().max(200).default(""),
  description: z.string().max(2000).default(""),
  websiteUrl: z.string().url("Valid website URL required").or(z.literal("")),
  logoUrl: z.string().url().optional().or(z.literal("")),
  currency: z.string().default("USD"),
  currencySymbol: z.string().default("$"),
  bookingUrl: z.string().url("Valid booking URL required").or(z.literal("")),
  humanEmail: z.string().email("Valid email required").or(z.literal("")),
  humanPhone: z.string().default(""),
  whatsappNumber: z.string().default(""),
  whatsappSupportUrl: z.string().default(""),
});

export const CreateBusinessInputSchema = z.object({
  name: z.string().min(2).max(100),
  slug: z
    .string()
    .regex(SlugRegex, "Slug must be lowercase alphanumeric with hyphens (e.g. apex-realty)")
    .optional(),
  publicUrl: z.string().min(2).max(63).optional(),
  category: z.string().min(1),
  templateId: z.string().optional(),
  identity: TenantIdentitySchema.optional(),
  googleSheetId: z
    .string()
    .regex(SpreadsheetIdRegex, "Invalid Google Spreadsheet ID")
    .optional()
    .or(z.literal("")),
  ai: z
    .object({
      provider: z.enum(["cloudflare", "openai-compatible"]).optional(),
      model: z.string().optional(),
      fallbackEnabled: z.boolean().optional(),
      maxConcurrency: z.number().int().min(1).max(20).optional(),
      callsPerDay: z.number().int().min(50).max(100000).optional(),
    })
    .optional(),
});

export type CreateBusinessInput = z.infer<typeof CreateBusinessInputSchema>;

export const UpdateBusinessConfigSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  slug: z.string().regex(SlugRegex).optional(),
  status: z.enum(["onboarding", "active", "paused", "suspended"]).optional(),
  category: z.string().optional(),
  timezone: z.string().optional(),
  identity: TenantIdentitySchema.partial().optional(),
  welcome: z
    .object({
      defaultMessage: z.string().min(10),
      campaignWelcome: z.record(z.string(), z.string()).default({}),
    })
    .optional(),
  tiers: z.array(ProductTierSchema).optional(),
  crm: z
    .object({
      provider: z.enum(["sheets", "local"]),
      spreadsheetId: z.string().regex(SpreadsheetIdRegex).optional().or(z.literal("")),
      leadsTab: z.string().default("Leads"),
      eventsTab: z.string().default("Sales Events"),
      maxRows: z.number().int().min(2).max(100000).default(1000),
    })
    .optional(),
  ai: z
    .object({
      provider: z.enum(["cloudflare", "openai-compatible"]).default("cloudflare"),
      model: z.string().default("@cf/zai-org/glm-4.7-flash"),
      baseUrl: z.string().url().optional(),
      fallbackEnabled: z.boolean().default(true),
      maxConcurrency: z.number().int().min(1).max(20).default(5),
      queueTimeoutMs: z.number().int().min(1000).max(180000).default(60000),
      callsPerDay: z.number().int().min(0).max(100000).default(1000),
    })
    .optional(),
  limits: z
    .object({
      sessionsPerMinute: z.number().int().min(1).max(1000).default(60),
      messagesPerDay: z.number().int().min(1).max(100000).default(5000),
      syncBatchesPerMinute: z.number().int().min(1).max(30).default(30),
    })
    .optional(),
  changeSummary: z.string().max(200).default("Updated business configuration"),
});

export type UpdateBusinessConfigInput = z.infer<typeof UpdateBusinessConfigSchema>;

/**
 * Adapter converting TenantConfig into the existing BusinessConfig format
 * expected by the consultative engine and chat UI.
 */
export function toSalesBusinessConfig(tenant: TenantConfig): BusinessConfig {
  return {
    mode: tenant.mode,
    identity: {
      ...tenant.identity,
      founderContext:
        (tenant.identity as { founderContext?: string }).founderContext ??
        tenant.identity.description,
    },
    welcome: tenant.welcome,
    tiers: tenant.tiers,
    discounts: tenant.discounts,
    policies: tenant.policies,
    faqs: tenant.faqs,
    qualification: tenant.qualification,
    objections: tenant.objections,
  };
}
