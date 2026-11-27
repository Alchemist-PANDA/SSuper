import { z } from "zod";
import { BUSINESS_CONFIG, type BusinessConfig } from "./config/businessConfig";

const httpsUrl = z
  .string()
  .url()
  .refine((v) => new URL(v).protocol === "https:");
const tenantSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]{1,40}$/),
  hosts: z.array(z.string().regex(/^[a-z0-9.-]+(?::[0-9]+)?$/)).min(1),
  business: z.object({
    mode: z.object({ isDemoMode: z.boolean(), notice: z.string() }),
    identity: z.object({
      name: z.string().min(1),
      tagline: z.string(),
      description: z.string(),
      websiteUrl: httpsUrl,
      currency: z.string(),
      currencySymbol: z.string(),
      bookingUrl: httpsUrl,
      humanEmail: z.string().email(),
      humanPhone: z.string(),
      whatsappNumber: z.string(),
      whatsappSupportUrl: httpsUrl,
    }),
    welcome: z.object({
      defaultMessage: z.string(),
      campaignWelcome: z.record(z.string(), z.string()),
    }),
    tiers: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        priceMonthly: z.number().nonnegative(),
        priceAnnual: z.number().nonnegative(),
        description: z.string(),
        targetAudience: z.string(),
        features: z.array(z.string()),
        conversationsPerMonth: z.number().positive(),
        isPopular: z.boolean().optional(),
      }),
    ),
    discounts: z.array(
      z.object({
        code: z.string(),
        percentOff: z.number(),
        description: z.string(),
        condition: z.string(),
      }),
    ),
    policies: z.object({
      trialPeriodDays: z.number(),
      moneyBackGuaranteeDays: z.number(),
      cancellationPolicy: z.string(),
      setupFee: z.number(),
      dataPrivacyStatement: z.string(),
    }),
    faqs: z.array(
      z.object({
        question: z.string(),
        answer: z.string(),
        category: z.enum(["general", "pricing", "technical", "whatsapp"]),
      }),
    ),
    qualification: z.object({
      budgetRanges: z.array(
        z.object({
          id: z.string(),
          label: z.string(),
          min: z.number(),
          max: z.number(),
          score: z.number(),
        }),
      ),
      urgencyLevels: z.array(z.object({ id: z.string(), label: z.string(), score: z.number() })),
      needsCategories: z.array(
        z.object({ id: z.string(), label: z.string(), recommendedTierId: z.string() }),
      ),
      minScoreToQualify: z.number(),
    }),
    objections: z.array(
      z.object({
        topic: z.string(),
        keywords: z.array(z.string()),
        talkingPoints: z.array(z.string()),
      }),
    ),
  }),
  crm: z
    .object({
      provider: z.enum(["local", "sheets", "activepieces"]).default("local"),
      spreadsheetId: z
        .string()
        .regex(/^[a-zA-Z0-9_-]+$/)
        .optional(),
      tab: z.string().min(1).default("Leads"),
      credentialId: z.string().optional(),
      maxRows: z.number().int().min(2).max(100000).default(1000),
    })
    .default({ provider: "local", tab: "Leads", maxRows: 1000 }),
  limits: z
    .object({
      sessionsPerMinute: z.number().int().positive().default(60),
      messagesPerDay: z.number().int().positive().default(1000),
      aiCallsPerDay: z.number().int().nonnegative().default(0),
      syncBatchesPerMinute: z.number().int().min(1).max(30).default(2),
    })
    .default({
      sessionsPerMinute: 60,
      messagesPerDay: 1000,
      aiCallsPerDay: 0,
      syncBatchesPerMinute: 2,
    }),
  adminToken: z.string().min(32).optional(),
});
export type Tenant = Omit<z.infer<typeof tenantSchema>, "business"> & { business: BusinessConfig };
export interface TenantEnv {
  TENANTS_JSON?: string;
  CRM_PROVIDER?: string;
  GOOGLE_CREDENTIALS_JSON?: string;
}
export function tenants(env: TenantEnv): Tenant[] {
  if (!env.TENANTS_JSON)
    return [
      {
        id: "apex",
        hosts: [
          "ai-super-sales-agent.city-science-academy-digital-campus.workers.dev",
          "localhost:5173",
          "127.0.0.1:5173",
        ],
        business: BUSINESS_CONFIG,
        crm: {
          provider: env.CRM_PROVIDER === "activepieces" ? "activepieces" : "local",
          tab: "Leads",
          maxRows: 1000,
        },
        limits: {
          sessionsPerMinute: 60,
          messagesPerDay: 1000,
          aiCallsPerDay: 0,
          syncBatchesPerMinute: 2,
        },
      },
    ];
  const list = z.array(tenantSchema).min(1).max(100).parse(JSON.parse(env.TENANTS_JSON));
  const ids = new Set<string>(),
    hosts = new Set<string>(),
    destinations = new Set<string>();
  for (const t of list) {
    if (ids.has(t.id)) throw new Error("Duplicate tenant");
    ids.add(t.id);
    for (const h of t.hosts) {
      if (hosts.has(h)) throw new Error("Duplicate host");
      hosts.add(h);
    }
    if (t.crm.provider === "sheets") {
      if (!t.crm.spreadsheetId || !t.crm.credentialId)
        throw new Error("Missing Sheets configuration");
      // One owner per spreadsheet prevents cross-tenant access through a shared document.
      if (destinations.has(t.crm.spreadsheetId)) throw new Error("Shared spreadsheet forbidden");
      destinations.add(t.crm.spreadsheetId);
    }
  }
  return list;
}
export function tenantForHost(env: TenantEnv, host: string): Tenant | undefined {
  return tenants(env).find((t) => t.hosts.includes(host));
}
export function tenantForSession(env: TenantEnv, name: string): Tenant {
  const id = name.startsWith("__tenant_")
    ? name.slice(9)
    : name.startsWith("ses_")
      ? "apex"
      : name.split("~")[0];
  const tenant = tenants(env).find((t) => t.id === id);
  if (!tenant) throw new Error("Unknown tenant");
  return tenant;
}
export function ownsSession(tenant: Tenant, name: string): boolean {
  return (
    new RegExp(`^${tenant.id}~[0-9]+~[a-f0-9-]{36}$`).test(name) ||
    (tenant.id === "apex" && /^ses_[a-f0-9-]{36}$/.test(name))
  );
}
export function freshSession(name: string, now = Date.now()): boolean {
  if (name.startsWith("ses_")) return false; // legacy tokens must be exchanged for an expiring session
  const issued = Number(name.split("~")[1]);
  return Number.isFinite(issued) && issued <= now + 60000 && now - issued < 30 * 86400000;
}
