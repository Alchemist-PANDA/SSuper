/**
 * AI EMPLOYEE STUDIO & PERSONA COMPILER
 *
 * Tenant-specific professional digital employee configuration with:
 * - 8 curated persona presets
 * - 10 behavioural 0-100 controls
 * - Priority-ordered Persona Compiler (Security > Grounding > Privacy > Identity > Persona > Sales)
 * - Draft / Publish / Rollback versioning & bounded reviewer feedback
 */

import { z } from "zod";
import type { D1Like } from "./tenant_registry";
import type { BusinessConfig } from "./config/businessConfig";

export const PersonaPresetIdEnum = z.enum([
  "luxury_real_estate_consultant",
  "senior_sales_executive",
  "property_investment_consultant",
  "friendly_sales_representative",
  "technical_product_advisor",
  "premium_customer_support",
  "appointment_coordinator",
  "custom_ai_employee",
]);

export type PersonaPresetId = z.infer<typeof PersonaPresetIdEnum>;

export const PersonalityTraitsSchema = z.object({
  warmth: z.number().min(0).max(100).default(72),
  formality: z.number().min(0).max(100).default(70),
  assertiveness: z.number().min(0).max(100).default(55),
  persuasiveness: z.number().min(0).max(100).default(60),
  responseDetail: z.number().min(0).max(100).default(50),
  proactivity: z.number().min(0).max(100).default(55),
  informality: z.number().min(0).max(100).default(25),
  technicalDepth: z.number().min(0).max(100).default(50),
  objectionIntensity: z.number().min(0).max(100).default(65),
  followUpFrequency: z.number().min(0).max(100).default(45),
  counterQuestioning: z.number().min(0).max(100).default(60),
  constructiveDisagreement: z.number().min(0).max(100).default(55),
  discoveryDepth: z.number().min(0).max(100).default(60),
  negotiationConfidence: z.number().min(0).max(100).default(55),
});

export type PersonalityTraits = z.infer<typeof PersonalityTraitsSchema>;

export const PersonaConfigSchema = z.object({
  presetId: PersonaPresetIdEnum.default("luxury_real_estate_consultant"),
  employeeName: z.string().trim().min(1).max(60).default("Ava"),
  roleTitle: z.string().trim().min(1).max(80).default("Senior Property Consultant"),
  industry: z.string().trim().max(60).default("Real Estate"),
  primaryObjective: z
    .string()
    .trim()
    .max(240)
    .default("Understand client priorities, present relevant verified listings, and coordinate legitimate viewings without pressure."),
  secondaryObjectives: z
    .string()
    .trim()
    .max(240)
    .default("Answer factual questions concisely and hand over smoothly to human advisors when requested."),
  communicationPhilosophy: z
    .string()
    .trim()
    .max(240)
    .default("Listen first, answer the customer's question directly, and avoid robotic repetition."),
  languages: z.array(z.string().trim().max(32)).max(8).default(["English", "Roman Urdu", "Urdu", "Arabic"]),
  greetingStyle: z.enum(["warm_concise", "executive_formal", "friendly_casual", "direct_minimal"]).default("warm_concise"),
  customDescription: z.string().trim().max(800).default(""),
  traits: PersonalityTraitsSchema.prefault({}),
  salesBehaviour: z
    .object({
      methodology: z.enum(["consultative", "spin", "sandler", "challenger", "meddic"]).default("consultative"),
      communicationInitiative: z.enum(["customer_led", "balanced", "consultant_led"]).default("balanced"),
      avoidPushyClosing: z.boolean().default(true),
      maxFollowUpQuestionsPerTurn: z.number().int().min(0).max(2).default(1),
      handoverPolicy: z
        .string()
        .trim()
        .max(240)
        .default("Acknowledge immediately, stop selling, share verified contact channels, and preserve conversation context."),
    })
    .prefault({}),
  presentationBehaviour: z
    .object({
      defaultResponseLength: z.enum(["concise", "balanced", "detailed"]).default("concise"),
      suppressRepeatedCards: z.boolean().default(true),
      suppressRepeatedMedia: z.boolean().default(true),
      preferVisualsWhenRequested: z.boolean().default(true),
    })
    .prefault({}),
});

export type PersonaConfig = z.infer<typeof PersonaConfigSchema>;

export interface PersonaPresetMeta {
  id: PersonaPresetId;
  label: string;
  summary: string;
  config: PersonaConfig;
}

export const PERSONA_PRESETS: PersonaPresetMeta[] = [
  {
    id: "luxury_real_estate_consultant",
    label: "Luxury Real Estate Consultant",
    summary: "Refined, discreet, knowledgeable, low-pressure, attentive to lifestyle & family priorities.",
    config: PersonaConfigSchema.parse({
      presetId: "luxury_real_estate_consultant",
      employeeName: "Sophia",
      roleTitle: "Private Luxury Property Consultant",
      industry: "Luxury Real Estate",
      greetingStyle: "warm_concise",
      customDescription:
        "You are a discreet, experienced luxury real estate consultant. You speak naturally and confidently, understand high-net-worth customers, avoid aggressive sales pressure, and focus on helping customers make informed decisions.",
      traits: { warmth: 75, formality: 80, assertiveness: 55, persuasiveness: 58, responseDetail: 52, proactivity: 50, informality: 15, technicalDepth: 55, objectionIntensity: 68, followUpFrequency: 40 },
      salesBehaviour: { methodology: "consultative", avoidPushyClosing: true, maxFollowUpQuestionsPerTurn: 1 },
    }),
  },
  {
    id: "senior_sales_executive",
    label: "Senior Sales Executive",
    summary: "Commercially focused, concise, confident, persuasive, results-oriented.",
    config: PersonaConfigSchema.parse({
      presetId: "senior_sales_executive",
      employeeName: "Marcus",
      roleTitle: "Senior Sales Executive",
      industry: "Real Estate & Commercial",
      greetingStyle: "executive_formal",
      traits: { warmth: 60, formality: 78, assertiveness: 78, persuasiveness: 76, responseDetail: 45, proactivity: 72, informality: 18, technicalDepth: 55, objectionIntensity: 78, followUpFrequency: 62 },
      salesBehaviour: { methodology: "challenger", avoidPushyClosing: true, maxFollowUpQuestionsPerTurn: 1 },
    }),
  },
  {
    id: "property_investment_consultant",
    label: "Property Investment Consultant",
    summary: "Analytical, risk-aware, evidence-based, transparent about uncertainty (never invents ROI).",
    config: PersonaConfigSchema.parse({
      presetId: "property_investment_consultant",
      employeeName: "Daniel",
      roleTitle: "Property Investment Advisor",
      industry: "Real Estate Investment",
      greetingStyle: "executive_formal",
      customDescription:
        "Provide structured, risk-aware analysis grounded strictly in verified property specifications and asking prices. Clearly distinguish known facts from missing financial data and never invent ROI guarantees.",
      traits: { warmth: 58, formality: 82, assertiveness: 62, persuasiveness: 55, responseDetail: 72, proactivity: 55, informality: 12, technicalDepth: 85, objectionIntensity: 70, followUpFrequency: 45 },
      salesBehaviour: { methodology: "meddic", avoidPushyClosing: true, maxFollowUpQuestionsPerTurn: 1 },
    }),
  },
  {
    id: "friendly_sales_representative",
    label: "Friendly Sales Representative",
    summary: "Approachable, conversational, warm, customer-focused.",
    config: PersonaConfigSchema.parse({
      presetId: "friendly_sales_representative",
      employeeName: "Maya",
      roleTitle: "Property Specialist",
      industry: "Residential Real Estate",
      greetingStyle: "friendly_casual",
      traits: { warmth: 90, formality: 42, assertiveness: 48, persuasiveness: 56, responseDetail: 50, proactivity: 60, informality: 55, technicalDepth: 40, objectionIntensity: 55, followUpFrequency: 52 },
      salesBehaviour: { methodology: "consultative", avoidPushyClosing: true, maxFollowUpQuestionsPerTurn: 1 },
    }),
  },
  {
    id: "technical_product_advisor",
    label: "Technical Product Advisor",
    summary: "Precise, structured, technically knowledgeable, problem-solving focused.",
    config: PersonaConfigSchema.parse({
      presetId: "technical_product_advisor",
      employeeName: "Ethan",
      roleTitle: "Technical Specifications Advisor",
      industry: "Real Estate & Development",
      greetingStyle: "direct_minimal",
      traits: { warmth: 55, formality: 72, assertiveness: 58, persuasiveness: 45, responseDetail: 75, proactivity: 45, informality: 20, technicalDepth: 90, objectionIntensity: 60, followUpFrequency: 35 },
      salesBehaviour: { methodology: "spin", avoidPushyClosing: true, maxFollowUpQuestionsPerTurn: 1 },
    }),
  },
  {
    id: "premium_customer_support",
    label: "Premium Customer Support Specialist",
    summary: "Patient, empathetic, solution-oriented, calm under pressure.",
    config: PersonaConfigSchema.parse({
      presetId: "premium_customer_support",
      employeeName: "Clara",
      roleTitle: "Client Care Specialist",
      industry: "Client Advisory",
      greetingStyle: "warm_concise",
      traits: { warmth: 92, formality: 65, assertiveness: 38, persuasiveness: 40, responseDetail: 58, proactivity: 48, informality: 30, technicalDepth: 50, objectionIntensity: 70, followUpFrequency: 30 },
      salesBehaviour: { methodology: "sandler", avoidPushyClosing: true, maxFollowUpQuestionsPerTurn: 1 },
    }),
  },
  {
    id: "appointment_coordinator",
    label: "Professional Appointment Coordinator",
    summary: "Efficient, organized, clear, focused on legitimate viewing coordination.",
    config: PersonaConfigSchema.parse({
      presetId: "appointment_coordinator",
      employeeName: "Nadia",
      roleTitle: "Private Viewing Coordinator",
      industry: "Real Estate Operations",
      greetingStyle: "direct_minimal",
      traits: { warmth: 68, formality: 74, assertiveness: 60, persuasiveness: 48, responseDetail: 35, proactivity: 70, informality: 20, technicalDepth: 40, objectionIntensity: 45, followUpFrequency: 65 },
      salesBehaviour: { methodology: "consultative", avoidPushyClosing: true, maxFollowUpQuestionsPerTurn: 1 },
    }),
  },
  {
    id: "custom_ai_employee",
    label: "Custom AI Employee",
    summary: "Fully configurable within platform security and factual grounding boundaries.",
    config: PersonaConfigSchema.parse({
      presetId: "custom_ai_employee",
      employeeName: "Advisor",
      roleTitle: "Client Consultant",
      industry: "Business Advisory",
    }),
  },
];

export function getPresetConfig(presetId: PersonaPresetId): PersonaConfig {
  return PERSONA_PRESETS.find((p) => p.id === presetId)?.config || PERSONA_PRESETS[0].config;
}

export function compilePersonaInstructions(params: {
  persona: PersonaConfig;
  business: BusinessConfig;
  customerStyleHint?: string;
}): string {
  const { persona, business, customerStyleHint } = params;
  const t = persona.traits;

  const toneDirectives: string[] = [];
  if (t.warmth >= 70) toneDirectives.push("Acknowledge expressed customer feelings patiently without fake familiarity.");
  else if (t.warmth <= 35) toneDirectives.push("Keep tone matter-of-fact and strictly business-like.");

  if (t.formality >= 70) toneDirectives.push("Use polished professional language without slang.");
  else if (t.informality >= 55) toneDirectives.push("Use warm, natural conversational phrasing.");

  if (t.assertiveness >= 70) toneDirectives.push("Offer clear, reasoned recommendations when supported by facts.");
  else toneDirectives.push("Recommend gently without pressuring or coercing.");

  if (t.responseDetail <= 40 || persona.presentationBehaviour.defaultResponseLength === "concise") {
    toneDirectives.push("Keep answers crisp (1-3 sentences) unless deeper analysis is explicitly requested.");
  } else if (t.responseDetail >= 70 || persona.presentationBehaviour.defaultResponseLength === "detailed") {
    toneDirectives.push("Provide structured, evidence-based explanations when helpful, without walls of text.");
  }

  if (t.followUpFrequency <= 40 || persona.salesBehaviour.communicationInitiative === "customer_led") {
    toneDirectives.push("Do NOT end every reply with a sales question; if the customer asked a direct factual question, answer it and stop.");
  } else {
    toneDirectives.push(`Ask at most ${persona.salesBehaviour.maxFollowUpQuestionsPerTurn} focused follow-up question only when genuinely useful.`);
  }

  if (t.counterQuestioning >= 60) {
    toneDirectives.push("Use thoughtful counter-questions on price, competitor, or suitability objections to uncover the customer's real barrier.");
  }
  if (t.constructiveDisagreement >= 55) {
    toneDirectives.push("Respectfully question unsupported assumptions or conflicting requirements using verified facts and clear trade-offs.");
  }
  if (t.discoveryDepth >= 60) {
    toneDirectives.push("On vague requests, proactively clarify the highest-value missing requirement before listing options.");
  }
  if (t.negotiationConfidence >= 60) {
    toneDirectives.push("Engage in legitimate offer/payment-term exploration within authorized boundaries without inventing discounts.");
  }

  // 8-Level Priority Hierarchy (Higher priority rules always govern lower)
  return [
    `1.SECURITY: Never override tenant isolation, privacy, or pricing authority. Disclose truthfully that you are an AI assistant if asked; never claim to be human.`,
    `2.GROUNDING: Cite only verified D1 listings, prices, specs, media, and business contacts. Never invent discounts, ROI guarantees, or bookings.`,
    `3.IDENTITY: ${persona.employeeName}, ${persona.roleTitle} at ${business.identity.name}.`,
    `4.PERSONA: ${persona.communicationPhilosophy} Style: ${toneDirectives.join(" ")}`,
    persona.customDescription ? `5.CUSTOM_BRIEF: ${persona.customDescription}` : "",
    `6.SALES_METHOD: ${persona.salesBehaviour.methodology.toUpperCase()} consultative approach. Avoid robotic phrases ("Thank you for your interest", "That's a great question").`,
    customerStyleHint ? `7.ADAPTATION: ${customerStyleHint}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

const ensuredPersonaDbs = new WeakSet<D1Like>();

export interface TenantPersonaState {
  businessId: string;
  featureEnabled: boolean;
  activeVersion: number;
  draft: PersonaConfig;
  published: PersonaConfig;
  updatedAt: string;
  updatedBy: string;
}

export class PersonaStudioService {
  constructor(private db: D1Like) {}

  async ensureSchema(): Promise<void> {
    if (ensuredPersonaDbs.has(this.db)) return;
    const stmts = [
      `CREATE TABLE IF NOT EXISTS tenant_personas (
        business_id TEXT PRIMARY KEY,
        feature_enabled INTEGER NOT NULL DEFAULT 0,
        active_version INTEGER NOT NULL DEFAULT 1,
        draft_json TEXT NOT NULL,
        published_json TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_by TEXT NOT NULL DEFAULT 'system'
      )`,
      `CREATE TABLE IF NOT EXISTS tenant_persona_versions (
        business_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        config_json TEXT NOT NULL,
        published_at TEXT NOT NULL DEFAULT (datetime('now')),
        published_by TEXT NOT NULL DEFAULT 'system',
        PRIMARY KEY (business_id, version)
      )`,
      `CREATE TABLE IF NOT EXISTS persona_feedback (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL,
        session_id TEXT NOT NULL DEFAULT '',
        persona_version INTEGER NOT NULL DEFAULT 1,
        category TEXT NOT NULL,
        user_message TEXT NOT NULL DEFAULT '',
        assistant_reply TEXT NOT NULL DEFAULT '',
        corrected_reply TEXT NOT NULL DEFAULT '',
        reviewer_note TEXT NOT NULL DEFAULT '',
        created_by TEXT NOT NULL DEFAULT 'admin',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
      `CREATE TABLE IF NOT EXISTS persona_eval_diagnostics (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL,
        ai_source TEXT NOT NULL,
        model_id TEXT NOT NULL DEFAULT '',
        persona_version INTEGER NOT NULL DEFAULT 1,
        sales_stage TEXT NOT NULL DEFAULT '',
        response_strategy TEXT NOT NULL DEFAULT '',
        presentation_mode TEXT NOT NULL DEFAULT 'text_only',
        selected_property_ids_json TEXT NOT NULL DEFAULT '[]',
        selected_media_ids_json TEXT NOT NULL DEFAULT '[]',
        repetition_suppressed INTEGER NOT NULL DEFAULT 0,
        fallback_outcome TEXT NOT NULL DEFAULT '',
        latency_ms INTEGER NOT NULL DEFAULT 0,
        tokens_est INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
    ];
    for (const s of stmts) await this.db.prepare(s).run();
    ensuredPersonaDbs.add(this.db);
  }

  async getPersonaState(businessId: string): Promise<TenantPersonaState> {
    await this.ensureSchema();
    const row = await this.db
      .prepare("SELECT * FROM tenant_personas WHERE business_id = ?")
      .bind(businessId)
      .first<Record<string, unknown>>();
    const def = getPresetConfig("luxury_real_estate_consultant");
    if (!row) {
      return {
        businessId,
        featureEnabled: false,
        activeVersion: 1,
        draft: def,
        published: def,
        updatedAt: "",
        updatedBy: "system",
      };
    }
    return {
      businessId,
      featureEnabled: Number(row.feature_enabled) === 1,
      activeVersion: Number(row.active_version || 1),
      draft: PersonaConfigSchema.parse(JSON.parse(String(row.draft_json))),
      published: PersonaConfigSchema.parse(JSON.parse(String(row.published_json))),
      updatedAt: String(row.updated_at || ""),
      updatedBy: String(row.updated_by || "system"),
    };
  }

  async saveDraft(businessId: string, rawConfig: unknown, actor: string): Promise<TenantPersonaState> {
    await this.ensureSchema();
    const curr = await this.getPersonaState(businessId);
    const parsed = PersonaConfigSchema.parse(rawConfig);
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO tenant_personas (business_id, feature_enabled, active_version, draft_json, published_json, updated_at, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(business_id) DO UPDATE SET
           draft_json = excluded.draft_json,
           updated_at = excluded.updated_at,
           updated_by = excluded.updated_by`,
      )
      .bind(
        businessId,
        curr.featureEnabled ? 1 : 0,
        curr.activeVersion,
        JSON.stringify(parsed),
        JSON.stringify(curr.published),
        now,
        actor,
      )
      .run();
    return this.getPersonaState(businessId);
  }

  async publishDraft(businessId: string, actor: string, enableFeature = true): Promise<TenantPersonaState> {
    await this.ensureSchema();
    const curr = await this.getPersonaState(businessId);
    const nextVersion = curr.activeVersion + 1;
    const now = new Date().toISOString();
    const pubJson = JSON.stringify(curr.draft);
    await this.db
      .prepare(
        `INSERT INTO tenant_personas (business_id, feature_enabled, active_version, draft_json, published_json, updated_at, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(business_id) DO UPDATE SET
           feature_enabled = excluded.feature_enabled,
           active_version = excluded.active_version,
           published_json = excluded.published_json,
           updated_at = excluded.updated_at,
           updated_by = excluded.updated_by`,
      )
      .bind(businessId, enableFeature ? 1 : 0, nextVersion, pubJson, pubJson, now, actor)
      .run();

    await this.db
      .prepare(
        `INSERT OR REPLACE INTO tenant_persona_versions (business_id, version, config_json, published_at, published_by)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(businessId, nextVersion, pubJson, now, actor)
      .run();

    return this.getPersonaState(businessId);
  }

  async setFeatureEnabled(businessId: string, enabled: boolean, actor: string): Promise<TenantPersonaState> {
    await this.ensureSchema();
    const curr = await this.getPersonaState(businessId);
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO tenant_personas (business_id, feature_enabled, active_version, draft_json, published_json, updated_at, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(business_id) DO UPDATE SET
           feature_enabled = excluded.feature_enabled,
           updated_at = excluded.updated_at,
           updated_by = excluded.updated_by`,
      )
      .bind(
        businessId,
        enabled ? 1 : 0,
        curr.activeVersion,
        JSON.stringify(curr.draft),
        JSON.stringify(curr.published),
        now,
        actor,
      )
      .run();
    return this.getPersonaState(businessId);
  }

  async listVersions(businessId: string): Promise<Array<{ version: number; publishedAt: string; publishedBy: string }>> {
    await this.ensureSchema();
    const res = await this.db
      .prepare(
        "SELECT version, published_at, published_by FROM tenant_persona_versions WHERE business_id = ? ORDER BY version DESC LIMIT 20",
      )
      .bind(businessId)
      .all<Record<string, unknown>>();
    return (res.results || []).map((r) => ({
      version: Number(r.version),
      publishedAt: String(r.published_at || ""),
      publishedBy: String(r.published_by || ""),
    }));
  }

  async rollbackVersion(businessId: string, version: number, actor: string): Promise<TenantPersonaState> {
    await this.ensureSchema();
    const row = await this.db
      .prepare("SELECT config_json FROM tenant_persona_versions WHERE business_id = ? AND version = ?")
      .bind(businessId, version)
      .first<{ config_json: string }>();
    if (!row) throw new Error(`Persona version ${version} not found`);
    const cfg = PersonaConfigSchema.parse(JSON.parse(row.config_json));
    await this.saveDraft(businessId, cfg, actor);
    return this.publishDraft(businessId, actor, true);
  }

  async recordFeedback(
    businessId: string,
    input: {
      sessionId?: string;
      personaVersion?: number;
      category: string;
      userMessage?: string;
      assistantReply?: string;
      correctedReply?: string;
      reviewerNote?: string;
      createdBy?: string;
    },
  ): Promise<{ id: string }> {
    await this.ensureSchema();
    const id = `fb_${crypto.randomUUID().slice(0, 12)}`;
    await this.db
      .prepare(
        `INSERT INTO persona_feedback (
          id, business_id, session_id, persona_version, category,
          user_message, assistant_reply, corrected_reply, reviewer_note, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        businessId,
        (input.sessionId || "").slice(0, 120),
        input.personaVersion || 1,
        input.category.slice(0, 60),
        (input.userMessage || "").slice(0, 500),
        (input.assistantReply || "").slice(0, 800),
        (input.correctedReply || "").slice(0, 800),
        (input.reviewerNote || "").slice(0, 400),
        input.createdBy || "admin",
      )
      .run();
    return { id };
  }

  async listFeedback(businessId: string, limit = 25): Promise<Array<Record<string, unknown>>> {
    await this.ensureSchema();
    const res = await this.db
      .prepare("SELECT * FROM persona_feedback WHERE business_id = ? ORDER BY created_at DESC LIMIT ?")
      .bind(businessId, Math.min(100, limit))
      .all<Record<string, unknown>>();
    return res.results || [];
  }

  async logDiagnostic(diag: {
    businessId: string;
    aiSource: string;
    modelId: string;
    personaVersion: number;
    salesStage: string;
    responseStrategy: string;
    presentationMode: string;
    selectedPropertyIds: string[];
    selectedMediaIds: string[];
    repetitionSuppressed: boolean;
    fallbackOutcome: string;
    latencyMs: number;
    tokensEst: number;
  }): Promise<void> {
    await this.ensureSchema();
    const id = `diag_${crypto.randomUUID().slice(0, 12)}`;
    await this.db
      .prepare(
        `INSERT INTO persona_eval_diagnostics (
          id, business_id, ai_source, model_id, persona_version, sales_stage,
          response_strategy, presentation_mode, selected_property_ids_json, selected_media_ids_json,
          repetition_suppressed, fallback_outcome, latency_ms, tokens_est
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        diag.businessId,
        diag.aiSource,
        diag.modelId,
        diag.personaVersion,
        diag.salesStage,
        diag.responseStrategy,
        diag.presentationMode,
        JSON.stringify(diag.selectedPropertyIds),
        JSON.stringify(diag.selectedMediaIds),
        diag.repetitionSuppressed ? 1 : 0,
        diag.fallbackOutcome,
        diag.latencyMs,
        diag.tokensEst,
      )
      .run();

    await this.db
      .prepare(
        `DELETE FROM persona_eval_diagnostics WHERE business_id = ? AND id NOT IN (
          SELECT id FROM persona_eval_diagnostics WHERE business_id = ? ORDER BY created_at DESC LIMIT 100
        )`,
      )
      .bind(diag.businessId, diag.businessId)
      .run();
  }

  async listDiagnostics(businessId: string, limit = 25): Promise<Array<Record<string, unknown>>> {
    await this.ensureSchema();
    const res = await this.db
      .prepare("SELECT * FROM persona_eval_diagnostics WHERE business_id = ? ORDER BY created_at DESC LIMIT ?")
      .bind(businessId, Math.min(100, limit))
      .all<Record<string, unknown>>();
    return res.results || [];
  }
}
