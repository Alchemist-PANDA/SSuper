/**
 * TWO-SOURCE INTELLIGENT AI ROUTER
 *
 * Source 1: OpenRouter (https://openrouter.ai/api/v1) with up to 6 separately owned
 *           and authorized contributor credentials, strict free-only price guards,
 *           account/org/app quota scopes, Retry-After cooldowns, and model discovery.
 * Source 2: Cloudflare Workers AI (@cf/zai-org/glm-4.7-flash) native fallback.
 *
 * No other direct AI providers, no proxy servers, no circular fallbacks.
 */

import type { ModelMessage } from "ai";
import type { D1Like } from "./tenant_registry";
import { decryptApiKey, encryptApiKey, type AIProviderAdapter, type AIResult } from "./ai_provider";
import { ResourceGovernor, estimateNeuronsFromTokens } from "./resource_governor";

export const OPENROUTER_OFFICIAL_BASE_URL = "https://openrouter.ai/api/v1";
export const OPENROUTER_FREE_ONLY_DEFAULT = true;
export const MAX_CREDENTIAL_SLOTS = 6;
export const DEFAULT_APP_RPM_CAP = 20;
export const DEFAULT_APP_RPD_CAP = 200;
export const DEFAULT_CREDENTIAL_CONCURRENCY_CAP = 2;

export type RoutingMode = "automatic" | "preferred_model" | "cloudflare_only";
export type TaskCategory =
  | "general_conversation"
  | "complex_sales_reasoning"
  | "structured_intelligence"
  | "tool_compatible";

export type AuthorizationStatus = "pending_authorization" | "authorized" | "revoked" | "invalid";
export type CredentialHealthStatus =
  | "unvalidated"
  | "healthy"
  | "degraded"
  | "temporarily_unavailable"
  | "rate_limited"
  | "auth_failure"
  | "billing_restricted"
  | "unauthorized"
  | "disabled";

export type QuotaScopeType = "credential" | "account" | "organization" | "application";
export type QuotaPrecision = "confirmed" | "estimated" | "unknown";

export interface OpenRouterRoutingSettings {
  openrouterEnabled: boolean;
  cloudflareEnabled: boolean;
  routingMode: RoutingMode;
  freeOnly: boolean;
  preferredModelId: string;
  preferredModelsByTask: Partial<Record<TaskCategory, string>>;
  maxAttempts: number;
  totalDeadlineMs: number;
  updatedAt: string;
  updatedBy: string;
}

export interface OpenRouterCredentialPublic {
  id: string;
  slotIndex: number;
  contributorName: string;
  ownerId: string;
  accountScopeId: string;
  organizationId: string;
  label: string;
  maskedKey: string;
  authorizationStatus: AuthorizationStatus;
  sharedUsagePermitted: boolean;
  enabled: boolean;
  freeOnly: boolean;
  approvedModels: string[];
  quotaScope: QuotaScopeType;
  healthStatus: CredentialHealthStatus;
  cooldownUntil: string | null;
  lastValidatedAt: string | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  observedRequestsToday: number;
  observedTokensToday: number;
  observedDateUtc: string;
  confirmedLimitRemaining: number | null;
  confirmedLimitReset: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OpenRouterModelRecord {
  id: string;
  name: string;
  contextLength: number;
  inputModalities: string[];
  outputModalities: string[];
  supportsTools: boolean;
  supportsStructured: boolean;
  supportsStreaming: boolean;
  promptPrice: string;
  completionPrice: string;
  isVerifiedFree: boolean;
  discoveryStatus: "discovered" | "configured" | "tested" | "approved" | "temporarily_unavailable";
  healthStatus: string;
  enabled: boolean;
  priority: number;
  avgLatencyMs: number;
  successCount: number;
  failureCount: number;
  cooldownUntil: string | null;
  lastValidatedAt: string | null;
  updatedAt: string;
}

export interface OpenRouterRoutingEvent {
  id: string;
  businessId: string;
  taskCategory: TaskCategory;
  sourceSelected: "openrouter" | "cloudflare" | "deterministic";
  modelId: string;
  credentialId: string;
  credentialLabel: string;
  outcome: string;
  httpStatus: number | null;
  latencyMs: number;
  tokensEst: number;
  detail: string;
  createdAt: string;
}

const ROUTER_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS openrouter_routing_settings (
    id TEXT PRIMARY KEY,
    openrouter_enabled INTEGER NOT NULL DEFAULT 0,
    cloudflare_enabled INTEGER NOT NULL DEFAULT 1,
    routing_mode TEXT NOT NULL DEFAULT 'automatic',
    free_only INTEGER NOT NULL DEFAULT 1,
    preferred_model_id TEXT NOT NULL DEFAULT '',
    preferred_models_by_task_json TEXT NOT NULL DEFAULT '{}',
    max_attempts INTEGER NOT NULL DEFAULT 2,
    total_deadline_ms INTEGER NOT NULL DEFAULT 14000,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_by TEXT NOT NULL DEFAULT 'system'
  )`,
  `CREATE TABLE IF NOT EXISTS openrouter_credentials (
    id TEXT PRIMARY KEY,
    slot_index INTEGER NOT NULL UNIQUE,
    contributor_name TEXT NOT NULL,
    owner_id TEXT NOT NULL DEFAULT '',
    account_scope_id TEXT NOT NULL,
    organization_id TEXT NOT NULL DEFAULT '',
    label TEXT NOT NULL,
    encrypted_api_key TEXT NOT NULL,
    masked_key TEXT NOT NULL,
    authorization_status TEXT NOT NULL DEFAULT 'pending_authorization',
    shared_usage_permitted INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 0,
    free_only INTEGER NOT NULL DEFAULT 1,
    approved_models_json TEXT NOT NULL DEFAULT '[]',
    quota_scope TEXT NOT NULL DEFAULT 'account',
    health_status TEXT NOT NULL DEFAULT 'unvalidated',
    cooldown_until TEXT DEFAULT NULL,
    last_validated_at TEXT DEFAULT NULL,
    last_success_at TEXT DEFAULT NULL,
    last_failure_at TEXT DEFAULT NULL,
    last_error_code TEXT DEFAULT NULL,
    last_error_message TEXT DEFAULT NULL,
    observed_requests_today INTEGER NOT NULL DEFAULT 0,
    observed_tokens_today INTEGER NOT NULL DEFAULT 0,
    observed_date_utc TEXT NOT NULL DEFAULT '',
    confirmed_limit_remaining INTEGER DEFAULT NULL,
    confirmed_limit_reset TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS openrouter_quota_scopes (
    scope_key TEXT PRIMARY KEY,
    scope_type TEXT NOT NULL,
    date_utc TEXT NOT NULL,
    minute_bucket TEXT NOT NULL DEFAULT '',
    requests_minute INTEGER NOT NULL DEFAULT 0,
    requests_day INTEGER NOT NULL DEFAULT 0,
    tokens_day INTEGER NOT NULL DEFAULT 0,
    active_concurrency INTEGER NOT NULL DEFAULT 0,
    confirmed_remaining INTEGER DEFAULT NULL,
    confirmed_reset_at TEXT DEFAULT NULL,
    quota_precision TEXT NOT NULL DEFAULT 'estimated',
    cooldown_until TEXT DEFAULT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS openrouter_models (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    context_length INTEGER NOT NULL DEFAULT 8192,
    input_modalities_json TEXT NOT NULL DEFAULT '["text"]',
    output_modalities_json TEXT NOT NULL DEFAULT '["text"]',
    supports_tools INTEGER NOT NULL DEFAULT 0,
    supports_structured INTEGER NOT NULL DEFAULT 0,
    supports_streaming INTEGER NOT NULL DEFAULT 1,
    prompt_price TEXT NOT NULL DEFAULT '',
    completion_price TEXT NOT NULL DEFAULT '',
    is_verified_free INTEGER NOT NULL DEFAULT 0,
    discovery_status TEXT NOT NULL DEFAULT 'discovered',
    health_status TEXT NOT NULL DEFAULT 'unvalidated',
    enabled INTEGER NOT NULL DEFAULT 0,
    priority INTEGER NOT NULL DEFAULT 100,
    avg_latency_ms INTEGER NOT NULL DEFAULT 0,
    success_count INTEGER NOT NULL DEFAULT 0,
    failure_count INTEGER NOT NULL DEFAULT 0,
    cooldown_until TEXT DEFAULT NULL,
    last_validated_at TEXT DEFAULT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS openrouter_routing_events (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL DEFAULT '',
    task_category TEXT NOT NULL DEFAULT 'general_conversation',
    source_selected TEXT NOT NULL,
    model_id TEXT NOT NULL DEFAULT '',
    credential_id TEXT NOT NULL DEFAULT '',
    credential_label TEXT NOT NULL DEFAULT '',
    outcome TEXT NOT NULL,
    http_status INTEGER DEFAULT NULL,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    tokens_est INTEGER NOT NULL DEFAULT 0,
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
];

const ensuredDbs = new WeakSet<D1Like>();

export function maskOpenRouterKey(rawKey: string): string {
  const k = rawKey.trim();
  if (k.length <= 10) return "****";
  return `${k.slice(0, 7)}...${k.slice(-4)}`;
}

export function isVerifiedZeroPrice(promptPrice: unknown, completionPrice: unknown): boolean {
  const p = Number.parseFloat(String(promptPrice ?? ""));
  const c = Number.parseFloat(String(completionPrice ?? ""));
  return Number.isFinite(p) && Number.isFinite(c) && p === 0 && c === 0;
}

export function classifyTaskCategory(
  userMessage: string,
  opts?: { isComplexMultiIntent?: boolean; requiresStructured?: boolean; requiresTools?: boolean },
): TaskCategory {
  if (opts?.requiresTools) return "tool_compatible";
  if (opts?.requiresStructured) return "structured_intelligence";
  if (opts?.isComplexMultiIntent) return "complex_sales_reasoning";
  const lower = userMessage.toLowerCase();
  if (
    /\b(compare|versus|vs|difference|which is better|budget|instead|however|but|wife|husband|family|roi|invest)\b/i.test(
      lower,
    ) ||
    userMessage.length > 180
  ) {
    return "complex_sales_reasoning";
  }
  return "general_conversation";
}

function parseRetryAfterSeconds(headers: Headers): number {
  const ra = headers.get("retry-after");
  if (ra) {
    const secs = Number.parseInt(ra, 10);
    if (Number.isFinite(secs) && secs > 0) return Math.min(secs, 3600);
    const ts = Date.parse(ra);
    if (Number.isFinite(ts)) {
      return Math.max(5, Math.min(3600, Math.ceil((ts - Date.now()) / 1000)));
    }
  }
  const reset = headers.get("x-ratelimit-reset");
  if (reset) {
    const num = Number.parseInt(reset, 10);
    if (Number.isFinite(num)) {
      const ms = num > 1_000_000_000_000 ? num : num * 1000;
      const diff = Math.ceil((ms - Date.now()) / 1000);
      if (diff > 0) return Math.min(diff, 3600);
    }
  }
  return 60;
}

export class OpenRouterRouterService {
  constructor(private db: D1Like) {}

  async ensureSchema(): Promise<void> {
    if (ensuredDbs.has(this.db)) return;
    for (const stmt of ROUTER_SCHEMA_STATEMENTS) {
      await this.db.prepare(stmt).run();
    }
    ensuredDbs.add(this.db);
  }

  private todayUtc(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private minuteBucket(): string {
    return new Date().toISOString().slice(0, 16);
  }

  async getSettings(): Promise<OpenRouterRoutingSettings> {
    await this.ensureSchema();
    const row = await this.db
      .prepare("SELECT * FROM openrouter_routing_settings WHERE id = 'default'")
      .first<Record<string, unknown>>();
    if (!row) {
      return {
        openrouterEnabled: false,
        cloudflareEnabled: true,
        routingMode: "automatic",
        freeOnly: OPENROUTER_FREE_ONLY_DEFAULT,
        preferredModelId: "",
        preferredModelsByTask: {},
        maxAttempts: 2,
        totalDeadlineMs: 14000,
        updatedAt: "",
        updatedBy: "system",
      };
    }
    let byTask: Partial<Record<TaskCategory, string>> = {};
    try {
      byTask = JSON.parse(String(row.preferred_models_by_task_json || "{}"));
    } catch {
      byTask = {};
    }
    return {
      openrouterEnabled: Number(row.openrouter_enabled) === 1,
      cloudflareEnabled: Number(row.cloudflare_enabled) !== 0,
      routingMode: (String(row.routing_mode || "automatic") as RoutingMode),
      freeOnly: Number(row.free_only) !== 0,
      preferredModelId: String(row.preferred_model_id || ""),
      preferredModelsByTask: byTask,
      maxAttempts: Math.max(1, Math.min(3, Number(row.max_attempts || 2))),
      totalDeadlineMs: Math.max(4000, Math.min(25000, Number(row.total_deadline_ms || 14000))),
      updatedAt: String(row.updated_at || ""),
      updatedBy: String(row.updated_by || "system"),
    };
  }

  async updateSettings(
    patch: Partial<OpenRouterRoutingSettings>,
    actor: string,
  ): Promise<OpenRouterRoutingSettings> {
    await this.ensureSchema();
    const curr = await this.getSettings();
    const next: OpenRouterRoutingSettings = {
      ...curr,
      ...patch,
      preferredModelsByTask: patch.preferredModelsByTask ?? curr.preferredModelsByTask,
      maxAttempts: Math.max(1, Math.min(3, patch.maxAttempts ?? curr.maxAttempts)),
      totalDeadlineMs: Math.max(4000, Math.min(25000, patch.totalDeadlineMs ?? curr.totalDeadlineMs)),
      updatedAt: new Date().toISOString(),
      updatedBy: actor || "admin",
    };
    await this.db
      .prepare(
        `INSERT INTO openrouter_routing_settings (
          id, openrouter_enabled, cloudflare_enabled, routing_mode, free_only,
          preferred_model_id, preferred_models_by_task_json, max_attempts, total_deadline_ms,
          updated_at, updated_by
        ) VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          openrouter_enabled = excluded.openrouter_enabled,
          cloudflare_enabled = excluded.cloudflare_enabled,
          routing_mode = excluded.routing_mode,
          free_only = excluded.free_only,
          preferred_model_id = excluded.preferred_model_id,
          preferred_models_by_task_json = excluded.preferred_models_by_task_json,
          max_attempts = excluded.max_attempts,
          total_deadline_ms = excluded.total_deadline_ms,
          updated_at = excluded.updated_at,
          updated_by = excluded.updated_by`,
      )
      .bind(
        next.openrouterEnabled ? 1 : 0,
        next.cloudflareEnabled ? 1 : 0,
        next.routingMode,
        next.freeOnly ? 1 : 0,
        next.preferredModelId,
        JSON.stringify(next.preferredModelsByTask || {}),
        next.maxAttempts,
        next.totalDeadlineMs,
        next.updatedAt,
        next.updatedBy,
      )
      .run();
    return next;
  }

  private mapCredentialRow(row: Record<string, unknown>): OpenRouterCredentialPublic {
    let approved: string[] = [];
    try {
      approved = JSON.parse(String(row.approved_models_json || "[]"));
    } catch {
      approved = [];
    }
    const today = this.todayUtc();
    const isToday = String(row.observed_date_utc || "") === today;
    return {
      id: String(row.id),
      slotIndex: Number(row.slot_index),
      contributorName: String(row.contributor_name || ""),
      ownerId: String(row.owner_id || ""),
      accountScopeId: String(row.account_scope_id || ""),
      organizationId: String(row.organization_id || ""),
      label: String(row.label || ""),
      maskedKey: String(row.masked_key || "****"),
      authorizationStatus: String(row.authorization_status || "pending_authorization") as AuthorizationStatus,
      sharedUsagePermitted: Number(row.shared_usage_permitted) === 1,
      enabled: Number(row.enabled) === 1,
      freeOnly: Number(row.free_only) !== 0,
      approvedModels: approved,
      quotaScope: String(row.quota_scope || "account") as QuotaScopeType,
      healthStatus: String(row.health_status || "unvalidated") as CredentialHealthStatus,
      cooldownUntil: row.cooldown_until ? String(row.cooldown_until) : null,
      lastValidatedAt: row.last_validated_at ? String(row.last_validated_at) : null,
      lastSuccessAt: row.last_success_at ? String(row.last_success_at) : null,
      lastFailureAt: row.last_failure_at ? String(row.last_failure_at) : null,
      lastErrorCode: row.last_error_code ? String(row.last_error_code) : null,
      lastErrorMessage: row.last_error_message ? String(row.last_error_message) : null,
      observedRequestsToday: isToday ? Number(row.observed_requests_today || 0) : 0,
      observedTokensToday: isToday ? Number(row.observed_tokens_today || 0) : 0,
      observedDateUtc: String(row.observed_date_utc || ""),
      confirmedLimitRemaining:
        row.confirmed_limit_remaining !== null && row.confirmed_limit_remaining !== undefined
          ? Number(row.confirmed_limit_remaining)
          : null,
      confirmedLimitReset: row.confirmed_limit_reset ? String(row.confirmed_limit_reset) : null,
      createdAt: String(row.created_at || ""),
      updatedAt: String(row.updated_at || ""),
    };
  }

  async listCredentials(): Promise<OpenRouterCredentialPublic[]> {
    await this.ensureSchema();
    const res = await this.db
      .prepare("SELECT * FROM openrouter_credentials ORDER BY slot_index ASC")
      .all<Record<string, unknown>>();
    return (res.results || []).map((r) => this.mapCredentialRow(r));
  }

  async addOrReplaceCredential(
    input: {
      slotIndex?: number;
      contributorName: string;
      ownerId?: string;
      accountScopeId: string;
      organizationId?: string;
      label: string;
      apiKey: string;
      authorizationStatus?: AuthorizationStatus;
      sharedUsagePermitted?: boolean;
      enabled?: boolean;
      freeOnly?: boolean;
      approvedModels?: string[];
      quotaScope?: QuotaScopeType;
    },
    encryptionSecret: string,
  ): Promise<OpenRouterCredentialPublic> {
    await this.ensureSchema();
    const rawKey = input.apiKey.trim();
    if (!rawKey || rawKey.length < 12) {
      throw new Error("A valid OpenRouter API key is required.");
    }
    const existing = await this.listCredentials();
    let slot = input.slotIndex;
    if (!slot) {
      const used = new Set(existing.map((c) => c.slotIndex));
      for (let i = 1; i <= MAX_CREDENTIAL_SLOTS; i++) {
        if (!used.has(i)) {
          slot = i;
          break;
        }
      }
    }
    if (!slot || slot < 1 || slot > MAX_CREDENTIAL_SLOTS) {
      throw new Error(`All ${MAX_CREDENTIAL_SLOTS} contributor slots are occupied or slotIndex is invalid.`);
    }

    const encrypted = await encryptApiKey(rawKey, encryptionSecret);
    const masked = maskOpenRouterKey(rawKey);
    const now = new Date().toISOString();
    const id = `or_cred_slot_${slot}`;
    const authStatus: AuthorizationStatus = input.authorizationStatus || "pending_authorization";
    const enabled = input.enabled && authStatus === "authorized" ? 1 : 0;

    await this.db
      .prepare(
        `INSERT INTO openrouter_credentials (
          id, slot_index, contributor_name, owner_id, account_scope_id, organization_id,
          label, encrypted_api_key, masked_key, authorization_status, shared_usage_permitted,
          enabled, free_only, approved_models_json, quota_scope, health_status,
          cooldown_until, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unvalidated', NULL, ?, ?)
        ON CONFLICT(slot_index) DO UPDATE SET
          contributor_name = excluded.contributor_name,
          owner_id = excluded.owner_id,
          account_scope_id = excluded.account_scope_id,
          organization_id = excluded.organization_id,
          label = excluded.label,
          encrypted_api_key = excluded.encrypted_api_key,
          masked_key = excluded.masked_key,
          authorization_status = excluded.authorization_status,
          shared_usage_permitted = excluded.shared_usage_permitted,
          enabled = excluded.enabled,
          free_only = excluded.free_only,
          approved_models_json = excluded.approved_models_json,
          quota_scope = excluded.quota_scope,
          health_status = 'unvalidated',
          cooldown_until = NULL,
          updated_at = excluded.updated_at`,
      )
      .bind(
        id,
        slot,
        input.contributorName.trim(),
        (input.ownerId || input.contributorName).trim(),
        input.accountScopeId.trim(),
        (input.organizationId || "").trim(),
        input.label.trim(),
        encrypted,
        masked,
        authStatus,
        input.sharedUsagePermitted ? 1 : 0,
        enabled,
        input.freeOnly === false ? 0 : 1,
        JSON.stringify(input.approvedModels || []),
        input.quotaScope || "account",
        now,
        now,
      )
      .run();

    const row = await this.db
      .prepare("SELECT * FROM openrouter_credentials WHERE id = ?")
      .bind(id)
      .first<Record<string, unknown>>();
    return this.mapCredentialRow(row!);
  }

  async updateCredentialMeta(
    id: string,
    patch: {
      contributorName?: string;
      label?: string;
      enabled?: boolean;
      authorizationStatus?: AuthorizationStatus;
      sharedUsagePermitted?: boolean;
      freeOnly?: boolean;
      approvedModels?: string[];
    },
  ): Promise<OpenRouterCredentialPublic | null> {
    await this.ensureSchema();
    const row = await this.db
      .prepare("SELECT * FROM openrouter_credentials WHERE id = ?")
      .bind(id)
      .first<Record<string, unknown>>();
    if (!row) return null;
    const curr = this.mapCredentialRow(row);
    const nextAuth = patch.authorizationStatus ?? curr.authorizationStatus;
    const nextEnabled =
      nextAuth === "revoked" || nextAuth === "invalid"
        ? false
        : patch.enabled !== undefined
          ? patch.enabled && nextAuth === "authorized"
          : curr.enabled;
    const nextHealth =
      nextAuth === "revoked"
        ? "unauthorized"
        : !nextEnabled
          ? "disabled"
          : curr.healthStatus === "disabled"
            ? "unvalidated"
            : curr.healthStatus;
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `UPDATE openrouter_credentials SET
          contributor_name = ?,
          label = ?,
          authorization_status = ?,
          shared_usage_permitted = ?,
          enabled = ?,
          free_only = ?,
          approved_models_json = ?,
          health_status = ?,
          updated_at = ?
        WHERE id = ?`,
      )
      .bind(
        patch.contributorName?.trim() || curr.contributorName,
        patch.label?.trim() || curr.label,
        nextAuth,
        (patch.sharedUsagePermitted ?? curr.sharedUsagePermitted) ? 1 : 0,
        nextEnabled ? 1 : 0,
        (patch.freeOnly ?? curr.freeOnly) ? 1 : 0,
        JSON.stringify(patch.approvedModels ?? curr.approvedModels),
        nextHealth,
        now,
        id,
      )
      .run();

    const updated = await this.db
      .prepare("SELECT * FROM openrouter_credentials WHERE id = ?")
      .bind(id)
      .first<Record<string, unknown>>();
    return updated ? this.mapCredentialRow(updated) : null;
  }

  async revokeCredential(id: string): Promise<OpenRouterCredentialPublic | null> {
    return this.updateCredentialMeta(id, {
      authorizationStatus: "revoked",
      enabled: false,
    });
  }

  async deleteCredential(id: string): Promise<boolean> {
    await this.ensureSchema();
    const res = await this.db
      .prepare("DELETE FROM openrouter_credentials WHERE id = ?")
      .bind(id)
      .run();
    return Boolean(res);
  }

  async validateCredential(
    id: string,
    encryptionSecret: string,
  ): Promise<{
    ok: boolean;
    source: "internal" | "upstream";
    status: number;
    code: string;
    message: string;
    recommendedAction: string;
    lastValidatedAt: string;
    credential: OpenRouterCredentialPublic | null;
  }> {
    await this.ensureSchema();
    const now = new Date().toISOString();
    const row = await this.db
      .prepare("SELECT * FROM openrouter_credentials WHERE id = ?")
      .bind(id)
      .first<Record<string, unknown>>();
    if (!row) {
      return {
        ok: false,
        source: "internal",
        status: 404,
        code: "not_found",
        message: "Credential slot not found.",
        recommendedAction: "Refresh the dashboard and select a valid slot.",
        lastValidatedAt: now,
        credential: null,
      };
    }

    let apiKey = "";
    try {
      apiKey = await decryptApiKey(String(row.encrypted_api_key), encryptionSecret);
    } catch {
      await this.db
        .prepare(
          `UPDATE openrouter_credentials SET
            health_status = 'auth_failure',
            last_validated_at = ?,
            last_error_code = 'decryption_failed',
            last_error_message = 'Could not decrypt stored API key with current Worker secret.',
            updated_at = ?
          WHERE id = ?`,
        )
        .bind(now, now, id)
        .run();
      const updated = await this.db
        .prepare("SELECT * FROM openrouter_credentials WHERE id = ?")
        .bind(id)
        .first<Record<string, unknown>>();
      return {
        ok: false,
        source: "internal",
        status: 500,
        code: "decryption_failed",
        message: "Could not decrypt stored API key with current Worker secret.",
        recommendedAction: "Verify SESSION_SECRET has not changed, or re-enter the API key in this slot.",
        lastValidatedAt: now,
        credential: updated ? this.mapCredentialRow(updated) : null,
      };
    }

    let status = 0;
    try {
      // Official OpenRouter key metadata endpoint (zero inference cost)
      const res = await fetch(`${OPENROUTER_OFFICIAL_BASE_URL}/key`, {
        method: "GET",
        redirect: "manual",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "HTTP-Referer": "https://ai-10-business.local",
          "X-Title": "AI-10-BUSINESS",
        },
        signal: AbortSignal.timeout(8000),
      });
      if (res.status >= 300 && res.status < 400) {
        throw new Error(`Unexpected redirect (HTTP ${res.status}) blocked for credential security`);
      }
      status = res.status;
      if (res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          data?: { limit_remaining?: number | null; is_free_tier?: boolean; label?: string };
        };
        const remaining =
          typeof body.data?.limit_remaining === "number" ? body.data.limit_remaining : null;
        await this.db
          .prepare(
            `UPDATE openrouter_credentials SET
              health_status = 'healthy',
              last_validated_at = ?,
              last_error_code = NULL,
              last_error_message = NULL,
              confirmed_limit_remaining = ?,
              updated_at = ?
            WHERE id = ?`,
          )
          .bind(now, remaining, now, id)
          .run();
        const updated = await this.db
          .prepare("SELECT * FROM openrouter_credentials WHERE id = ?")
          .bind(id)
          .first<Record<string, unknown>>();
        return {
          ok: true,
          source: "upstream",
          status,
          code: "valid",
          message: `OpenRouter HTTP ${status}: Credential validated${remaining !== null ? ` (Key USD spend limit remaining: $${remaining} — not free request count)` : ""}.`,
          recommendedAction: "Ready for authorized routing.",
          lastValidatedAt: now,
          credential: updated ? this.mapCredentialRow(updated) : null,
        };
      }

      const errBody = await res.text().catch(() => "");
      const sanitizedDetail = errBody.replace(/sk-or-[^\s"']+/gi, "[redacted]").slice(0, 140);
      const health: CredentialHealthStatus =
        status === 401
          ? "auth_failure"
          : status === 402
            ? "billing_restricted"
            : status === 403
              ? "unauthorized"
              : status === 429
                ? "rate_limited"
                : "temporarily_unavailable";
      const recommendedAction =
        status === 401
          ? "Replace this API key with a valid active OpenRouter key."
          : status === 402
            ? "Account has a billing restriction; keep free-only enabled or check OpenRouter account standing."
            : status === 403
              ? "Key lacks permission for this endpoint; check OpenRouter key settings."
              : status === 429
                ? "Rate limit reached on this scope; wait for cooldown or use Cloudflare fallback."
                : "Temporary upstream OpenRouter error; retry shortly.";
      const authStatusPatch = status === 401 ? ", authorization_status = 'invalid', enabled = 0" : "";
      const errMsg = `OpenRouter HTTP ${status}${sanitizedDetail ? `: ${sanitizedDetail}` : ""}`;
      await this.db
        .prepare(
          `UPDATE openrouter_credentials SET
            health_status = ?,
            last_validated_at = ?,
            last_error_code = ?,
            last_error_message = ?${authStatusPatch},
            updated_at = ?
          WHERE id = ?`,
        )
        .bind(health, now, String(status), errMsg.slice(0, 180), now, id)
        .run();
      const updated = await this.db
        .prepare("SELECT * FROM openrouter_credentials WHERE id = ?")
        .bind(id)
        .first<Record<string, unknown>>();
      return {
        ok: false,
        source: "upstream",
        status,
        code: `http_${status}`,
        message: errMsg,
        recommendedAction,
        lastValidatedAt: now,
        credential: updated ? this.mapCredentialRow(updated) : null,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Validation request failed";
      await this.db
        .prepare(
          `UPDATE openrouter_credentials SET
            health_status = 'temporarily_unavailable',
            last_validated_at = ?,
            last_error_code = 'network',
            last_error_message = ?,
            updated_at = ?
          WHERE id = ?`,
        )
        .bind(now, msg.slice(0, 180), now, id)
        .run();
      const updated = await this.db
        .prepare("SELECT * FROM openrouter_credentials WHERE id = ?")
        .bind(id)
        .first<Record<string, unknown>>();
      return {
        ok: false,
        source: "internal",
        status: 503,
        code: "network_or_runtime_error",
        message: msg,
        recommendedAction: "Check Worker outbound network connectivity or retry shortly.",
        lastValidatedAt: now,
        credential: updated ? this.mapCredentialRow(updated) : null,
      };
    }
  }

  async refreshModels(opts?: { freeOnlyFilter?: boolean }): Promise<{
    totalDiscovered: number;
    freeCount: number;
    models: OpenRouterModelRecord[];
  }> {
    await this.ensureSchema();
    const res = await fetch(`${OPENROUTER_OFFICIAL_BASE_URL}/models`, {
      method: "GET",
      redirect: "manual",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    });
    if (res.status >= 300 && res.status < 400) {
      throw new Error(`Unexpected redirect (HTTP ${res.status}) blocked`);
    }
    if (!res.ok) {
      throw new Error(`OpenRouter model catalogue returned HTTP ${res.status}`);
    }
    const payload = (await res.json()) as {
      data?: Array<{
        id: string;
        name?: string;
        context_length?: number;
        architecture?: { input_modalities?: string[]; output_modalities?: string[] };
        supported_parameters?: string[];
        pricing?: { prompt?: string; completion?: string; request?: string };
      }>;
    };
    const rawModels = Array.isArray(payload.data) ? payload.data : [];
    const now = new Date().toISOString();
    let freeCount = 0;

    // Keep bounded top 120 relevant text models (prioritizing verified-free models first)
    const sorted = [...rawModels].sort((a, b) => {
      const af = isVerifiedZeroPrice(a.pricing?.prompt, a.pricing?.completion) ? 0 : 1;
      const bf = isVerifiedZeroPrice(b.pricing?.prompt, b.pricing?.completion) ? 0 : 1;
      return af - bf;
    });

    for (const m of sorted.slice(0, 120)) {
      const verifiedFree =
        isVerifiedZeroPrice(m.pricing?.prompt, m.pricing?.completion) &&
        (!m.pricing?.request || Number.parseFloat(m.pricing.request) === 0);
      if (verifiedFree) freeCount += 1;
      if (opts?.freeOnlyFilter && !verifiedFree) continue;

      const params = Array.isArray(m.supported_parameters) ? m.supported_parameters : [];
      const supportsTools = params.includes("tools") ? 1 : 0;
      const supportsStructured =
        params.includes("structured_outputs") || params.includes("response_format") ? 1 : 0;
      const inputMods = m.architecture?.input_modalities || ["text"];
      const outputMods = m.architecture?.output_modalities || ["text"];

      await this.db
        .prepare(
          `INSERT INTO openrouter_models (
            id, name, context_length, input_modalities_json, output_modalities_json,
            supports_tools, supports_structured, supports_streaming,
            prompt_price, completion_price, is_verified_free,
            discovery_status, health_status, enabled, priority, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'discovered', 'unvalidated', 0, 100, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            context_length = excluded.context_length,
            input_modalities_json = excluded.input_modalities_json,
            output_modalities_json = excluded.output_modalities_json,
            supports_tools = excluded.supports_tools,
            supports_structured = excluded.supports_structured,
            prompt_price = excluded.prompt_price,
            completion_price = excluded.completion_price,
            is_verified_free = excluded.is_verified_free,
            updated_at = excluded.updated_at`,
        )
        .bind(
          m.id,
          m.name || m.id,
          m.context_length || 8192,
          JSON.stringify(inputMods),
          JSON.stringify(outputMods),
          supportsTools,
          supportsStructured,
          String(m.pricing?.prompt ?? ""),
          String(m.pricing?.completion ?? ""),
          verifiedFree ? 1 : 0,
          now,
        )
        .run();
    }

    const models = await this.listModels();
    return { totalDiscovered: rawModels.length, freeCount, models };
  }

  private mapModelRow(r: Record<string, unknown>): OpenRouterModelRecord {
    return {
      id: String(r.id),
      name: String(r.name || r.id),
      contextLength: Number(r.context_length || 8192),
      inputModalities: JSON.parse(String(r.input_modalities_json || '["text"]')),
      outputModalities: JSON.parse(String(r.output_modalities_json || '["text"]')),
      supportsTools: Number(r.supports_tools) === 1,
      supportsStructured: Number(r.supports_structured) === 1,
      supportsStreaming: Number(r.supports_streaming) !== 0,
      promptPrice: String(r.prompt_price || ""),
      completionPrice: String(r.completion_price || ""),
      isVerifiedFree: Number(r.is_verified_free) === 1,
      discoveryStatus: String(r.discovery_status || "discovered") as OpenRouterModelRecord["discoveryStatus"],
      healthStatus: String(r.health_status || "unvalidated"),
      enabled: Number(r.enabled) === 1,
      priority: Number(r.priority ?? 100),
      avgLatencyMs: Number(r.avg_latency_ms || 0),
      successCount: Number(r.success_count || 0),
      failureCount: Number(r.failure_count || 0),
      cooldownUntil: r.cooldown_until ? String(r.cooldown_until) : null,
      lastValidatedAt: r.last_validated_at ? String(r.last_validated_at) : null,
      updatedAt: String(r.updated_at || ""),
    };
  }

  async listModels(opts?: { freeOnly?: boolean }): Promise<OpenRouterModelRecord[]> {
    await this.ensureSchema();
    const where = opts?.freeOnly ? "WHERE is_verified_free = 1" : "";
    const res = await this.db
      .prepare(`SELECT * FROM openrouter_models ${where} ORDER BY enabled DESC, priority ASC, is_verified_free DESC, id ASC`)
      .all<Record<string, unknown>>();
    return (res.results || []).map((r) => this.mapModelRow(r));
  }

  async updateModelConfig(
    id: string,
    patch: {
      enabled?: boolean;
      priority?: number;
      discoveryStatus?: OpenRouterModelRecord["discoveryStatus"];
      healthStatus?: string;
    },
  ): Promise<OpenRouterModelRecord | null> {
    await this.ensureSchema();
    const row = await this.db
      .prepare("SELECT * FROM openrouter_models WHERE id = ?")
      .bind(id)
      .first<Record<string, unknown>>();
    if (!row) return null;
    const curr = this.mapModelRow(row);
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `UPDATE openrouter_models SET
          enabled = ?,
          priority = ?,
          discovery_status = ?,
          health_status = ?,
          updated_at = ?
        WHERE id = ?`,
      )
      .bind(
        (patch.enabled ?? curr.enabled) ? 1 : 0,
        patch.priority ?? curr.priority,
        patch.discoveryStatus ?? curr.discoveryStatus,
        patch.healthStatus ?? curr.healthStatus,
        now,
        id,
      )
      .run();
    const updated = await this.db
      .prepare("SELECT * FROM openrouter_models WHERE id = ?")
      .bind(id)
      .first<Record<string, unknown>>();
    return updated ? this.mapModelRow(updated) : null;
  }

  private async isScopeEligible(scopeKey: string, maxRpm: number, maxRpd: number): Promise<boolean> {
    const row = await this.db
      .prepare("SELECT * FROM openrouter_quota_scopes WHERE scope_key = ?")
      .bind(scopeKey)
      .first<Record<string, unknown>>();
    if (!row) return true;
    const nowIso = new Date().toISOString();
    if (row.cooldown_until && String(row.cooldown_until) > nowIso) return false;
    const today = this.todayUtc();
    const minute = this.minuteBucket();
    if (String(row.date_utc) === today && Number(row.requests_day || 0) >= maxRpd) return false;
    if (String(row.minute_bucket) === minute && Number(row.requests_minute || 0) >= maxRpm) return false;
    if (row.confirmed_remaining !== null && row.confirmed_remaining !== undefined && Number(row.confirmed_remaining) <= 0) {
      return false;
    }
    return true;
  }

  private async reserveQuotaScopes(scopeKeys: Array<{ key: string; type: QuotaScopeType }>): Promise<void> {
    const today = this.todayUtc();
    const minute = this.minuteBucket();
    const now = new Date().toISOString();
    for (const s of scopeKeys) {
      await this.db
        .prepare(
          `INSERT INTO openrouter_quota_scopes (
            scope_key, scope_type, date_utc, minute_bucket, requests_minute, requests_day,
            tokens_day, active_concurrency, quota_precision, updated_at
          ) VALUES (?, ?, ?, ?, 1, 1, 0, 1, 'estimated', ?)
          ON CONFLICT(scope_key) DO UPDATE SET
            requests_minute = CASE WHEN openrouter_quota_scopes.minute_bucket = excluded.minute_bucket THEN openrouter_quota_scopes.requests_minute + 1 ELSE 1 END,
            minute_bucket = excluded.minute_bucket,
            requests_day = CASE WHEN openrouter_quota_scopes.date_utc = excluded.date_utc THEN openrouter_quota_scopes.requests_day + 1 ELSE 1 END,
            tokens_day = CASE WHEN openrouter_quota_scopes.date_utc = excluded.date_utc THEN openrouter_quota_scopes.tokens_day ELSE 0 END,
            date_utc = excluded.date_utc,
            active_concurrency = openrouter_quota_scopes.active_concurrency + 1,
            updated_at = excluded.updated_at`,
        )
        .bind(s.key, s.type, today, minute, now)
        .run();
    }
  }

  private async releaseQuotaScopes(scopeKeys: string[], tokensUsed: number): Promise<void> {
    const now = new Date().toISOString();
    for (const key of scopeKeys) {
      await this.db
        .prepare(
          `UPDATE openrouter_quota_scopes SET
            active_concurrency = MAX(0, active_concurrency - 1),
            tokens_day = tokens_day + ?,
            updated_at = ?
          WHERE scope_key = ?`,
        )
        .bind(Math.max(0, tokensUsed), now, key)
        .run();
    }
  }

  private async applyScopeCooldown(scopeKey: string, scopeType: QuotaScopeType, cooldownSeconds: number): Promise<void> {
    const until = new Date(Date.now() + cooldownSeconds * 1000).toISOString();
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO openrouter_quota_scopes (
          scope_key, scope_type, date_utc, cooldown_until, updated_at
        ) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(scope_key) DO UPDATE SET
          cooldown_until = excluded.cooldown_until,
          updated_at = excluded.updated_at`,
      )
      .bind(scopeKey, scopeType, this.todayUtc(), until, now)
      .run();
  }

  async logRoutingEvent(ev: Omit<OpenRouterRoutingEvent, "id" | "createdAt">): Promise<void> {
    await this.ensureSchema();
    const id = `evt_or_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO openrouter_routing_events (
          id, business_id, task_category, source_selected, model_id,
          credential_id, credential_label, outcome, http_status, latency_ms, tokens_est, detail, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        ev.businessId,
        ev.taskCategory,
        ev.sourceSelected,
        ev.modelId,
        ev.credentialId,
        ev.credentialLabel,
        ev.outcome,
        ev.httpStatus,
        ev.latencyMs,
        ev.tokensEst,
        ev.detail.slice(0, 240),
        now,
      )
      .run();

    // Keep bounded retention (latest 100 events)
    await this.db
      .prepare(
        `DELETE FROM openrouter_routing_events WHERE id NOT IN (
          SELECT id FROM openrouter_routing_events ORDER BY created_at DESC LIMIT 100
        )`,
      )
      .run();
  }

  async listRecentEvents(limit = 30): Promise<OpenRouterRoutingEvent[]> {
    await this.ensureSchema();
    const res = await this.db
      .prepare("SELECT * FROM openrouter_routing_events ORDER BY created_at DESC LIMIT ?")
      .bind(Math.min(100, limit))
      .all<Record<string, unknown>>();
    return (res.results || []).map((r) => ({
      id: String(r.id),
      businessId: String(r.business_id || ""),
      taskCategory: String(r.task_category || "general_conversation") as TaskCategory,
      sourceSelected: String(r.source_selected || "cloudflare") as OpenRouterRoutingEvent["sourceSelected"],
      modelId: String(r.model_id || ""),
      credentialId: String(r.credential_id || ""),
      credentialLabel: String(r.credential_label || ""),
      outcome: String(r.outcome || ""),
      httpStatus: r.http_status !== null && r.http_status !== undefined ? Number(r.http_status) : null,
      latencyMs: Number(r.latency_ms || 0),
      tokensEst: Number(r.tokens_est || 0),
      detail: String(r.detail || ""),
      createdAt: String(r.created_at || ""),
    }));
  }

  async getUsageAndHealthSummary(): Promise<{
    todayUtc: string;
    openrouterRequestsToday: number;
    openrouterTokensToday: number;
    quotaScopes: Array<Record<string, unknown>>;
    estimatedExpenditureUsd: number;
    unknownExpenditureCount: number;
  }> {
    await this.ensureSchema();
    const today = this.todayUtc();
    const scopes = await this.db
      .prepare("SELECT * FROM openrouter_quota_scopes WHERE date_utc = ? ORDER BY requests_day DESC")
      .bind(today)
      .all<Record<string, unknown>>();
    const appScope = (scopes.results || []).find((s) => s.scope_key === "app:openrouter");
    return {
      todayUtc: today,
      openrouterRequestsToday: Number(appScope?.requests_day || 0),
      openrouterTokensToday: Number(appScope?.tokens_day || 0),
      quotaScopes: scopes.results || [],
      estimatedExpenditureUsd: 0,
      unknownExpenditureCount: 0,
    };
  }

  private async selectEligibleCandidates(params: {
    taskCategory: TaskCategory;
    settings: OpenRouterRoutingSettings;
    requiresStructured?: boolean;
    requiresTools?: boolean;
  }): Promise<{
    models: OpenRouterModelRecord[];
    credentials: Array<{ cred: OpenRouterCredentialPublic; encryptedKey: string }>;
  }> {
    const nowIso = new Date().toISOString();
    const allModels = await this.listModels({ freeOnly: params.settings.freeOnly });
    let eligibleModels = allModels.filter(
      (m) =>
        m.enabled &&
        (!params.settings.freeOnly || m.isVerifiedFree) &&
        m.healthStatus !== "disabled" &&
        (!m.cooldownUntil || m.cooldownUntil <= nowIso) &&
        (!params.requiresTools || m.supportsTools) &&
        (!params.requiresStructured || m.supportsStructured || m.discoveryStatus === "approved" || m.discoveryStatus === "tested"),
    );

    if (params.settings.routingMode === "preferred_model" && params.settings.preferredModelId) {
      const pref = eligibleModels.find((m) => m.id === params.settings.preferredModelId);
      if (pref) {
        eligibleModels = [pref, ...eligibleModels.filter((m) => m.id !== pref.id)];
      }
    } else {
      const taskPrefId = params.settings.preferredModelsByTask[params.taskCategory];
      if (taskPrefId) {
        const tp = eligibleModels.find((m) => m.id === taskPrefId);
        if (tp) eligibleModels = [tp, ...eligibleModels.filter((m) => m.id !== tp.id)];
      }
    }

    const credRows = await this.db
      .prepare("SELECT * FROM openrouter_credentials ORDER BY slot_index ASC")
      .all<Record<string, unknown>>();
    const rawCreds = credRows.results || [];

    // Count how many enabled credentials share each account_scope_id
    const accountCounts = new Map<string, number>();
    for (const r of rawCreds) {
      if (Number(r.enabled) === 1) {
        const acc = String(r.account_scope_id);
        accountCounts.set(acc, (accountCounts.get(acc) || 0) + 1);
      }
    }

    const appOk = await this.isScopeEligible("app:openrouter", DEFAULT_APP_RPM_CAP, DEFAULT_APP_RPD_CAP);
    if (!appOk) {
      return { models: eligibleModels, credentials: [] };
    }

    const eligibleCreds: Array<{ cred: OpenRouterCredentialPublic; encryptedKey: string }> = [];
    for (const r of rawCreds) {
      const c = this.mapCredentialRow(r);
      if (!c.enabled || c.authorizationStatus !== "authorized") continue;
      if (c.healthStatus === "auth_failure" || c.healthStatus === "billing_restricted" || c.healthStatus === "unauthorized" || c.healthStatus === "disabled") {
        continue;
      }
      if (c.cooldownUntil && c.cooldownUntil > nowIso) continue;
      if (params.settings.freeOnly && !c.freeOnly) continue;
      if ((accountCounts.get(c.accountScopeId) || 0) > 1 && !c.sharedUsagePermitted) continue;

      const accScopeOk = await this.isScopeEligible(`account:${c.accountScopeId}`, DEFAULT_APP_RPM_CAP, DEFAULT_APP_RPD_CAP);
      if (!accScopeOk) continue;

      if (c.organizationId) {
        const orgScopeOk = await this.isScopeEligible(`org:${c.organizationId}`, DEFAULT_APP_RPM_CAP, DEFAULT_APP_RPD_CAP);
        if (!orgScopeOk) continue;
      }

      eligibleCreds.push({ cred: c, encryptedKey: String(r.encrypted_api_key) });
    }

    return { models: eligibleModels, credentials: eligibleCreds };
  }

  async routeAndGenerate(params: {
    businessId: string;
    system: string;
    messages: ModelMessage[];
    userMessage: string;
    taskCategory?: TaskCategory;
    encryptionSecret: string;
    cloudflareAdapter: AIProviderAdapter;
    governor: ResourceGovernor;
    dailyAiLimit: number;
    maxOutputTokens?: number;
    sessionAffinity?: string;
    deterministicFallbackText: string;
  }): Promise<AIResult & { source: "openrouter" | "cloudflare" | "deterministic"; routerOverheadMs: number }> {
    const routerStart = Date.now();
    const settings = await this.getSettings();
    const taskCategory = params.taskCategory || classifyTaskCategory(params.userMessage);

    // 1. Try OpenRouter if enabled and not in cloudflare_only mode
    if (settings.openrouterEnabled && settings.routingMode !== "cloudflare_only") {
      const { models, credentials } = await this.selectEligibleCandidates({
        taskCategory,
        settings,
      });

      if (models.length > 0 && credentials.length > 0) {
        const deadlineAt = Date.now() + settings.totalDeadlineMs;
        let attempts = 0;

        for (const model of models) {
          if (attempts >= settings.maxAttempts || Date.now() >= deadlineAt) break;
          const eligibleForModel = credentials.find(
            ({ cred }) => cred.approvedModels.length === 0 || cred.approvedModels.includes(model.id),
          );
          if (!eligibleForModel) continue;

          attempts += 1;
          const { cred, encryptedKey } = eligibleForModel;
          const scopeKeys: Array<{ key: string; type: QuotaScopeType }> = [
            { key: "app:openrouter", type: "application" },
            { key: `account:${cred.accountScopeId}`, type: "account" },
            { key: `cred:${cred.id}`, type: "credential" },
          ];
          if (cred.organizationId) {
            scopeKeys.push({ key: `org:${cred.organizationId}`, type: "organization" });
          }

          await this.reserveQuotaScopes(scopeKeys);
          const reqStart = Date.now();
          let tokensUsed = 0;
          try {
            const apiKey = await decryptApiKey(encryptedKey, params.encryptionSecret);
            const remainingMs = Math.max(2000, deadlineAt - Date.now());
            const bodyPayload: Record<string, unknown> = {
              model: model.id,
              messages: [
                { role: "system", content: params.system },
                ...params.messages.map((m) => ({ role: m.role, content: String(m.content || "") })),
              ],
              max_tokens: Math.min(params.maxOutputTokens || 220, 400),
              temperature: 0.3,
              ...(settings.freeOnly ? { provider: { max_price: { prompt: 0, completion: 0 } } } : {}),
            };

            const res = await fetch(`${OPENROUTER_OFFICIAL_BASE_URL}/chat/completions`, {
              method: "POST",
              redirect: "manual",
              headers: {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json",
                "HTTP-Referer": "https://ai-10-business.local",
                "X-Title": "AI-10-BUSINESS",
              },
              body: JSON.stringify(bodyPayload),
              signal: AbortSignal.timeout(remainingMs),
            });
            if (res.status >= 300 && res.status < 400) {
              throw new Error(`Unexpected redirect (HTTP ${res.status}) blocked for credential security`);
            }

            const latencyMs = Date.now() - reqStart;
            if (res.ok) {
              const json = (await res.json()) as {
                choices?: Array<{ message?: { content?: string } }>;
                usage?: { prompt_tokens?: number; completion_tokens?: number };
              };
              const text = json.choices?.[0]?.message?.content?.trim() || "";
              if (!text) throw new Error("empty_openrouter_response");

              const inputTokens = json.usage?.prompt_tokens ?? 280;
              const outputTokens = json.usage?.completion_tokens ?? Math.max(20, Math.ceil(text.length / 4));
              tokensUsed = inputTokens + outputTokens;

              const now = new Date().toISOString();
              const today = this.todayUtc();
              await this.db
                .prepare(
                  `UPDATE openrouter_credentials SET
                    health_status = 'healthy',
                    last_success_at = ?,
                    observed_requests_today = CASE WHEN observed_date_utc = ? THEN observed_requests_today + 1 ELSE 1 END,
                    observed_tokens_today = CASE WHEN observed_date_utc = ? THEN observed_tokens_today + ? ELSE ? END,
                    observed_date_utc = ?,
                    updated_at = ?
                  WHERE id = ?`,
                )
                .bind(now, today, today, tokensUsed, tokensUsed, today, now, cred.id)
                .run();

              await this.db
                .prepare(
                  `UPDATE openrouter_models SET
                    health_status = 'healthy',
                    discovery_status = 'approved',
                    success_count = success_count + 1,
                    avg_latency_ms = CASE WHEN avg_latency_ms = 0 THEN ? ELSE CAST((avg_latency_ms + ?) / 2 AS INTEGER) END,
                    last_validated_at = ?,
                    updated_at = ?
                  WHERE id = ?`,
                )
                .bind(latencyMs, latencyMs, now, now, model.id)
                .run();

              await this.logRoutingEvent({
                businessId: params.businessId,
                taskCategory,
                sourceSelected: "openrouter",
                modelId: model.id,
                credentialId: cred.id,
                credentialLabel: cred.label,
                outcome: "success",
                httpStatus: res.status,
                latencyMs,
                tokensEst: tokensUsed,
                detail: "OpenRouter primary success",
              });

              return {
                text,
                provider: "openrouter",
                model: model.id,
                inputTokens,
                outputTokens,
                source: "openrouter",
                routerOverheadMs: Date.now() - routerStart - latencyMs,
              };
            }

            // Normalized OpenRouter HTTP error handling
            const status = res.status;
            const now = new Date().toISOString();
            if (status === 401) {
              await this.db
                .prepare(
                  `UPDATE openrouter_credentials SET health_status = 'auth_failure', authorization_status = 'invalid', enabled = 0, last_failure_at = ?, last_error_code = '401', updated_at = ? WHERE id = ?`,
                )
                .bind(now, now, cred.id)
                .run();
            } else if (status === 402) {
              await this.db
                .prepare(
                  `UPDATE openrouter_credentials SET health_status = 'billing_restricted', last_failure_at = ?, last_error_code = '402', updated_at = ? WHERE id = ?`,
                )
                .bind(now, now, cred.id)
                .run();
            } else if (status === 403) {
              await this.db
                .prepare(
                  `UPDATE openrouter_credentials SET health_status = 'unauthorized', last_failure_at = ?, last_error_code = '403', updated_at = ? WHERE id = ?`,
                )
                .bind(now, now, cred.id)
                .run();
            } else if (status === 429) {
              const retrySec = parseRetryAfterSeconds(res.headers);
              const cooldownUntil = new Date(Date.now() + retrySec * 1000).toISOString();
              const errText = await res.text().catch(() => "");
              const sanitizedErr = errText.replace(/sk-or-[^\s"']+/gi, "[redacted]").slice(0, 180);
              const isUpstreamModelLimit =
                /upstream|provider returned error|temporarily rate-limited upstream/i.test(sanitizedErr) &&
                !/free-models-per-min|free-models-per-day|key limit|account|credits/i.test(sanitizedErr);

              if (isUpstreamModelLimit) {
                await this.db
                  .prepare(
                    `UPDATE openrouter_models SET health_status = 'rate_limited', failure_count = failure_count + 1, cooldown_until = ?, updated_at = ? WHERE id = ?`,
                  )
                  .bind(cooldownUntil, now, model.id)
                  .run();
                await this.logRoutingEvent({
                  businessId: params.businessId,
                  taskCategory,
                  sourceSelected: "openrouter",
                  modelId: model.id,
                  credentialId: cred.id,
                  credentialLabel: cred.label,
                  outcome: "model_rate_limited_cooldown",
                  httpStatus: 429,
                  latencyMs,
                  tokensEst: 0,
                  detail: `Model upstream 429 (${retrySec}s): ${sanitizedErr || "rate-limited"}`,
                });
                continue; // Try next eligible approved free model without hopping credentials
              }

              // Conservative account/app-wide scope cooldown: never hop keys to evade account/app-wide 429!
              await this.applyScopeCooldown("app:openrouter", "application", retrySec);
              await this.applyScopeCooldown(`account:${cred.accountScopeId}`, "account", retrySec);
              await this.db
                .prepare(
                  `UPDATE openrouter_credentials SET health_status = 'rate_limited', cooldown_until = ?, last_failure_at = ?, last_error_code = '429', last_error_message = ?, updated_at = ? WHERE id = ?`,
                )
                .bind(cooldownUntil, now, sanitizedErr || "HTTP 429", now, cred.id)
                .run();
              await this.logRoutingEvent({
                businessId: params.businessId,
                taskCategory,
                sourceSelected: "openrouter",
                modelId: model.id,
                credentialId: cred.id,
                credentialLabel: cred.label,
                outcome: "rate_limited_cooldown",
                httpStatus: 429,
                latencyMs,
                tokensEst: 0,
                detail: `Scope 429 (${retrySec}s): ${sanitizedErr || "falling back to Cloudflare"}`,
              });
              break; // Do NOT hop credentials on account/app 429; fall back to Cloudflare immediately
            } else {
              const modelCooldown = new Date(Date.now() + 60_000).toISOString();
              await this.db
                .prepare(
                  `UPDATE openrouter_models SET health_status = 'temporarily_unavailable', failure_count = failure_count + 1, cooldown_until = ?, updated_at = ? WHERE id = ?`,
                )
                .bind(modelCooldown, now, model.id)
                .run();
            }

            await this.logRoutingEvent({
              businessId: params.businessId,
              taskCategory,
              sourceSelected: "openrouter",
              modelId: model.id,
              credentialId: cred.id,
              credentialLabel: cred.label,
              outcome: `http_${status}`,
              httpStatus: status,
              latencyMs,
              tokensEst: 0,
              detail: `OpenRouter returned HTTP ${status}`,
            });
          } catch (err) {
            const latencyMs = Date.now() - reqStart;
            const msg = err instanceof Error ? err.message : "timeout_or_network_error";
            tokensUsed = 250; // Conservative accounting on timeout/abort
            await this.logRoutingEvent({
              businessId: params.businessId,
              taskCategory,
              sourceSelected: "openrouter",
              modelId: model.id,
              credentialId: cred.id,
              credentialLabel: cred.label,
              outcome: "error_or_timeout",
              httpStatus: null,
              latencyMs,
              tokensEst: tokensUsed,
              detail: msg,
            });
          } finally {
            await this.releaseQuotaScopes(
              scopeKeys.map((s) => s.key),
              tokensUsed,
            );
          }
        }
      }
    }

    // 2. Source 2: Cloudflare Workers AI (@cf/zai-org/glm-4.7-flash)
    if (settings.cloudflareEnabled) {
      const cfDecision = await params.governor.checkAndReserveAI(params.businessId, params.dailyAiLimit);
      if (!cfDecision.degradeToFallback) {
        const cfStart = Date.now();
        try {
          const cfRes = await params.cloudflareAdapter.generate({
            system: params.system,
            messages: params.messages,
            sessionAffinity: params.sessionAffinity,
          });
          const cfLatency = Date.now() - cfStart;
          await params.governor.recordAIUsage(params.businessId, cfRes.inputTokens, cfRes.outputTokens);
          await this.logRoutingEvent({
            businessId: params.businessId,
            taskCategory,
            sourceSelected: "cloudflare",
            modelId: cfRes.model,
            credentialId: "",
            credentialLabel: "Workers AI",
            outcome: settings.openrouterEnabled && settings.routingMode !== "cloudflare_only" ? "cloudflare_fallback_success" : "cloudflare_primary_success",
            httpStatus: 200,
            latencyMs: cfLatency,
            tokensEst: cfRes.inputTokens + cfRes.outputTokens,
            detail: "Cloudflare GLM-4.7-Flash",
          });
          return {
            ...cfRes,
            source: "cloudflare",
            routerOverheadMs: Math.max(0, Date.now() - routerStart - cfLatency),
          };
        } catch (err) {
          const cfLatency = Date.now() - cfStart;
          await params.governor.recordAIUsage(params.businessId, 350, 50).catch(() => undefined);
          await this.logRoutingEvent({
            businessId: params.businessId,
            taskCategory,
            sourceSelected: "cloudflare",
            modelId: "@cf/zai-org/glm-4.7-flash",
            credentialId: "",
            credentialLabel: "Workers AI",
            outcome: "cloudflare_error_deterministic_fallback",
            httpStatus: null,
            latencyMs: cfLatency,
            tokensEst: estimateNeuronsFromTokens(350, 50),
            detail: err instanceof Error ? err.message : "cloudflare_error",
          });
        }
      }
    }

    // 3. Final Deterministic Fallback
    await this.logRoutingEvent({
      businessId: params.businessId,
      taskCategory,
      sourceSelected: "deterministic",
      modelId: "consultative-engine",
      credentialId: "",
      credentialLabel: "",
      outcome: "deterministic_fallback",
      httpStatus: null,
      latencyMs: 0,
      tokensEst: 0,
      detail: "All AI sources unavailable or budget exhausted",
    });

    return {
      text: params.deterministicFallbackText,
      provider: "deterministic",
      model: "consultative-engine",
      inputTokens: 0,
      outputTokens: 0,
      source: "deterministic",
      routerOverheadMs: Date.now() - routerStart,
    };
  }
}
