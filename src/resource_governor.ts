/**
 * ZERO-COST RESOURCE GOVERNOR
 *
 * Enforces strict $0/month Cloudflare Free Tier budgets across 10 businesses
 * with fair-share per-tenant allocation, conservative usage estimates,
 * 80% warning thresholds, graceful AI fallback degradation, and automatic
 * 00:00 UTC daily recovery.
 *
 * Official Cloudflare Free Tier Limits:
 * - Durable Objects: 100,000 requests/day, 5,000,000+ SQLite rows read/day, 100,000 SQLite rows written/day
 * - D1: 5,000,000 rows read/day, 100,000 rows written/day
 * - Workers AI: 10,000 Neurons/day (resets 00:00 UTC)
 */

import type { D1Like } from "./tenant_registry";

export const CLOUDFLARE_FREE_TIER_LIMITS = {
  doRequestsPerDay: 100_000,
  doRowsReadPerDay: 5_000_000,
  doRowsWrittenPerDay: 100_000,
  d1RowsReadPerDay: 5_000_000,
  d1RowsWrittenPerDay: 100_000,
  workersAiNeuronsPerDay: 10_000,
} as const;

export const GOVERNOR_SAFETY_CAPS = {
  accountDoRequestsPerDay: 85_000, // 85% of 100k
  accountDoRowsWrittenPerDay: 85_000, // 85% of 100k
  accountNeuronsPerDay: 9_000, // 90% of 10k (1,000 neuron safety buffer)
  defaultTenantCount: 10,
  perTenantSessionsPerDay: 100,
  perTenantMessagesPerDay: 500,
  perTenantAiCallsPerDay: 100,
  perTenantNeuronsPerDay: 900, // Fair share: 9,000 / 10 businesses
  warningThresholdRatio: 0.8,
} as const;

export interface DailyUsageBucket {
  dateUtc: string;
  scope: string; // "__account__" or businessId
  sessions: number;
  messages: number;
  aiCalls: number;
  neuronsEst: number;
  fallbackCalls: number;
  doRequestsEst: number;
  doRowsReadEst: number;
  doRowsWrittenEst: number;
  quotaRejections: number;
}

export interface GovernorDecision {
  allowed: boolean;
  degradeToFallback?: boolean;
  warning?: string;
  reason?: string;
  retryAfterSeconds?: number;
  remaining?: {
    tenantNeurons: number;
    accountNeurons: number;
    tenantMessages: number;
    accountDoRequests: number;
  };
}

export function currentUtcDateKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function secondsUntilUtcMidnight(nowMs = Date.now()): number {
  const now = new Date(nowMs);
  const nextMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0);
  return Math.max(60, Math.ceil((nextMidnight - nowMs) / 1000));
}

export function estimateNeuronsFromTokens(inputTokens: number, outputTokens: number): number {
  // Conservative neuron estimate for small/medium Workers AI models (~15-60 neurons per turn)
  if (inputTokens <= 0 && outputTokens <= 0) return 35;
  return Math.max(15, Math.ceil((inputTokens + outputTokens * 2.5) / 25));
}

export const RESOURCE_GOVERNOR_SQL = `
CREATE TABLE IF NOT EXISTS resource_usage_daily (
  date_utc TEXT NOT NULL,
  scope TEXT NOT NULL,
  sessions INTEGER NOT NULL DEFAULT 0,
  messages INTEGER NOT NULL DEFAULT 0,
  ai_calls INTEGER NOT NULL DEFAULT 0,
  neurons_est INTEGER NOT NULL DEFAULT 0,
  fallback_calls INTEGER NOT NULL DEFAULT 0,
  do_requests_est INTEGER NOT NULL DEFAULT 0,
  do_rows_read_est INTEGER NOT NULL DEFAULT 0,
  do_rows_written_est INTEGER NOT NULL DEFAULT 0,
  quota_rejections INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (date_utc, scope)
);
`;

export class ResourceGovernor {
  private static schemaReady = false;
  // In-memory hot cache per isolate to minimize D1 reads/writes
  private static cache = new Map<string, DailyUsageBucket>();

  constructor(private db?: D1Like) {}

  private getOrInitMemoryBucket(dateUtc: string, scope: string): DailyUsageBucket {
    const key = `${dateUtc}:${scope}`;
    // Evict stale dates automatically on UTC midnight rollover
    for (const [k, v] of ResourceGovernor.cache.entries()) {
      if (v.dateUtc !== dateUtc) ResourceGovernor.cache.delete(k);
    }
    let bucket = ResourceGovernor.cache.get(key);
    if (!bucket) {
      bucket = {
        dateUtc,
        scope,
        sessions: 0,
        messages: 0,
        aiCalls: 0,
        neuronsEst: 0,
        fallbackCalls: 0,
        doRequestsEst: 0,
        doRowsReadEst: 0,
        doRowsWrittenEst: 0,
        quotaRejections: 0,
      };
      ResourceGovernor.cache.set(key, bucket);
    }
    return bucket;
  }

  private async ensureSchema(): Promise<void> {
    if (!this.db || ResourceGovernor.schemaReady) return;
    try {
      await this.db.prepare(RESOURCE_GOVERNOR_SQL.trim()).run();
      ResourceGovernor.schemaReady = true;
    } catch {
      // ignore if table creation is concurrently handled
    }
  }

  private async loadBucket(dateUtc: string, scope: string): Promise<DailyUsageBucket> {
    const mem = this.getOrInitMemoryBucket(dateUtc, scope);
    if (!this.db) return mem;
    await this.ensureSchema();
    try {
      const row = await this.db
        .prepare("SELECT * FROM resource_usage_daily WHERE date_utc = ? AND scope = ?")
        .bind(dateUtc, scope)
        .first<{
          sessions: number;
          messages: number;
          ai_calls: number;
          neurons_est: number;
          fallback_calls: number;
          do_requests_est: number;
          do_rows_read_est: number;
          do_rows_written_est: number;
          quota_rejections: number;
        }>();
      if (row) {
        mem.sessions = Math.max(mem.sessions, Number(row.sessions || 0));
        mem.messages = Math.max(mem.messages, Number(row.messages || 0));
        mem.aiCalls = Math.max(mem.aiCalls, Number(row.ai_calls || 0));
        mem.neuronsEst = Math.max(mem.neuronsEst, Number(row.neurons_est || 0));
        mem.fallbackCalls = Math.max(mem.fallbackCalls, Number(row.fallback_calls || 0));
        mem.doRequestsEst = Math.max(mem.doRequestsEst, Number(row.do_requests_est || 0));
        mem.doRowsReadEst = Math.max(mem.doRowsReadEst, Number(row.do_rows_read_est || 0));
        mem.doRowsWrittenEst = Math.max(mem.doRowsWrittenEst, Number(row.do_rows_written_est || 0));
        mem.quotaRejections = Math.max(mem.quotaRejections, Number(row.quota_rejections || 0));
      }
    } catch {
      // fall back to in-memory bucket
    }
    return mem;
  }

  private async incrementD1(
    dateUtc: string,
    scope: string,
    deltas: Partial<Omit<DailyUsageBucket, "dateUtc" | "scope">>,
  ): Promise<void> {
    const mem = this.getOrInitMemoryBucket(dateUtc, scope);
    mem.sessions += deltas.sessions || 0;
    mem.messages += deltas.messages || 0;
    mem.aiCalls += deltas.aiCalls || 0;
    mem.neuronsEst += deltas.neuronsEst || 0;
    mem.fallbackCalls += deltas.fallbackCalls || 0;
    mem.doRequestsEst += deltas.doRequestsEst || 0;
    mem.doRowsReadEst += deltas.doRowsReadEst || 0;
    mem.doRowsWrittenEst += deltas.doRowsWrittenEst || 0;
    mem.quotaRejections += deltas.quotaRejections || 0;

    if (!this.db) return;
    await this.ensureSchema();
    try {
      await this.db
        .prepare(
          `INSERT INTO resource_usage_daily (
            date_utc, scope, sessions, messages, ai_calls, neurons_est, fallback_calls,
            do_requests_est, do_rows_read_est, do_rows_written_est, quota_rejections, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
          ON CONFLICT(date_utc, scope) DO UPDATE SET
            sessions = sessions + excluded.sessions,
            messages = messages + excluded.messages,
            ai_calls = ai_calls + excluded.ai_calls,
            neurons_est = neurons_est + excluded.neurons_est,
            fallback_calls = fallback_calls + excluded.fallback_calls,
            do_requests_est = do_requests_est + excluded.do_requests_est,
            do_rows_read_est = do_rows_read_est + excluded.do_rows_read_est,
            do_rows_written_est = do_rows_written_est + excluded.do_rows_written_est,
            quota_rejections = quota_rejections + excluded.quota_rejections,
            updated_at = datetime('now')`,
        )
        .bind(
          dateUtc,
          scope,
          deltas.sessions || 0,
          deltas.messages || 0,
          deltas.aiCalls || 0,
          deltas.neuronsEst || 0,
          deltas.fallbackCalls || 0,
          deltas.doRequestsEst || 0,
          deltas.doRowsReadEst || 0,
          deltas.doRowsWrittenEst || 0,
          deltas.quotaRejections || 0,
        )
        .run();
    } catch {
      // non-fatal
    }
  }

  async checkAndConsumeSession(
    businessId: string,
    perTenantSessionCap: number = GOVERNOR_SAFETY_CAPS.perTenantSessionsPerDay,
  ): Promise<GovernorDecision> {
    const dateUtc = currentUtcDateKey();
    const [acct, tenant] = await Promise.all([
      this.loadBucket(dateUtc, "__account__"),
      this.loadBucket(dateUtc, businessId),
    ]);

    if (acct.doRequestsEst >= GOVERNOR_SAFETY_CAPS.accountDoRequestsPerDay) {
      await this.incrementD1(dateUtc, businessId, { quotaRejections: 1 });
      await this.incrementD1(dateUtc, "__account__", { quotaRejections: 1 });
      return {
        allowed: false,
        reason: "Account daily Durable Object request safety budget reached. Resets at 00:00 UTC.",
        retryAfterSeconds: secondsUntilUtcMidnight(),
      };
    }

    if (tenant.sessions >= perTenantSessionCap) {
      await this.incrementD1(dateUtc, businessId, { quotaRejections: 1 });
      return {
        allowed: false,
        reason: "Daily session budget reached for this business. Resets at 00:00 UTC.",
        retryAfterSeconds: secondsUntilUtcMidnight(),
      };
    }

    const deltas = { sessions: 1, doRequestsEst: 1, doRowsReadEst: 15, doRowsWrittenEst: 5 };
    await Promise.all([
      this.incrementD1(dateUtc, businessId, deltas),
      this.incrementD1(dateUtc, "__account__", deltas),
    ]);

    const warning =
      tenant.sessions / perTenantSessionCap >= GOVERNOR_SAFETY_CAPS.warningThresholdRatio
        ? "approaching_tenant_session_limit"
        : undefined;

    return { allowed: true, warning };
  }

  async checkAndConsumeMessage(
    businessId: string,
    perTenantMessageCap: number = GOVERNOR_SAFETY_CAPS.perTenantMessagesPerDay,
  ): Promise<GovernorDecision> {
    const dateUtc = currentUtcDateKey();
    const [acct, tenant] = await Promise.all([
      this.loadBucket(dateUtc, "__account__"),
      this.loadBucket(dateUtc, businessId),
    ]);

    if (
      acct.doRequestsEst >= GOVERNOR_SAFETY_CAPS.accountDoRequestsPerDay ||
      acct.doRowsWrittenEst >= GOVERNOR_SAFETY_CAPS.accountDoRowsWrittenPerDay
    ) {
      await this.incrementD1(dateUtc, businessId, { quotaRejections: 1 });
      return {
        allowed: false,
        reason: "Daily free-tier platform request/write safety budget reached. Resets at 00:00 UTC.",
        retryAfterSeconds: secondsUntilUtcMidnight(),
      };
    }

    if (tenant.messages >= perTenantMessageCap) {
      await this.incrementD1(dateUtc, businessId, { quotaRejections: 1 });
      return {
        allowed: false,
        reason: "Daily message budget reached for this business. Resets at 00:00 UTC.",
        retryAfterSeconds: secondsUntilUtcMidnight(),
      };
    }

    const deltas = { messages: 1, doRequestsEst: 2, doRowsReadEst: 25, doRowsWrittenEst: 8 };
    await Promise.all([
      this.incrementD1(dateUtc, businessId, deltas),
      this.incrementD1(dateUtc, "__account__", deltas),
    ]);

    const warning =
      tenant.messages / perTenantMessageCap >= GOVERNOR_SAFETY_CAPS.warningThresholdRatio
        ? "approaching_tenant_message_limit"
        : undefined;

    return { allowed: true, warning };
  }

  async checkAndReserveAI(
    businessId: string,
    perTenantAiCallsCap: number = GOVERNOR_SAFETY_CAPS.perTenantAiCallsPerDay,
    perTenantNeuronsCap: number = GOVERNOR_SAFETY_CAPS.perTenantNeuronsPerDay,
  ): Promise<GovernorDecision> {
    const dateUtc = currentUtcDateKey();
    const [acct, tenant] = await Promise.all([
      this.loadBucket(dateUtc, "__account__"),
      this.loadBucket(dateUtc, businessId),
    ]);

    const remainingAcctNeurons = Math.max(0, GOVERNOR_SAFETY_CAPS.accountNeuronsPerDay - acct.neuronsEst);
    const remainingTenantNeurons = Math.max(0, perTenantNeuronsCap - tenant.neuronsEst);

    if (
      remainingAcctNeurons < 15 ||
      remainingTenantNeurons < 15 ||
      tenant.aiCalls >= perTenantAiCallsCap
    ) {
      await Promise.all([
        this.incrementD1(dateUtc, businessId, { fallbackCalls: 1 }),
        this.incrementD1(dateUtc, "__account__", { fallbackCalls: 1 }),
      ]);
      return {
        allowed: true,
        degradeToFallback: true,
        reason: "Daily Workers AI free-tier budget reached; degrading gracefully to deterministic sales engine.",
        retryAfterSeconds: secondsUntilUtcMidnight(),
        remaining: {
          tenantNeurons: remainingTenantNeurons,
          accountNeurons: remainingAcctNeurons,
          tenantMessages: Math.max(0, GOVERNOR_SAFETY_CAPS.perTenantMessagesPerDay - tenant.messages),
          accountDoRequests: Math.max(0, GOVERNOR_SAFETY_CAPS.accountDoRequestsPerDay - acct.doRequestsEst),
        },
      };
    }

    const warning =
      tenant.neuronsEst / perTenantNeuronsCap >= GOVERNOR_SAFETY_CAPS.warningThresholdRatio ||
      acct.neuronsEst / GOVERNOR_SAFETY_CAPS.accountNeuronsPerDay >= GOVERNOR_SAFETY_CAPS.warningThresholdRatio
        ? "approaching_ai_neuron_limit"
        : undefined;

    return {
      allowed: true,
      degradeToFallback: false,
      warning,
      remaining: {
        tenantNeurons: remainingTenantNeurons,
        accountNeurons: remainingAcctNeurons,
        tenantMessages: Math.max(0, GOVERNOR_SAFETY_CAPS.perTenantMessagesPerDay - tenant.messages),
        accountDoRequests: Math.max(0, GOVERNOR_SAFETY_CAPS.accountDoRequestsPerDay - acct.doRequestsEst),
      },
    };
  }

  async recordAIUsage(businessId: string, inputTokens: number, outputTokens: number): Promise<number> {
    const dateUtc = currentUtcDateKey();
    const neurons = estimateNeuronsFromTokens(inputTokens, outputTokens);
    await Promise.all([
      this.incrementD1(dateUtc, businessId, { aiCalls: 1, neuronsEst: neurons }),
      this.incrementD1(dateUtc, "__account__", { aiCalls: 1, neuronsEst: neurons }),
    ]);
    return neurons;
  }

  async getReport(activeBusinessCount = 10): Promise<{
    dateUtc: string;
    resetsInSeconds: number;
    freeTierLimits: typeof CLOUDFLARE_FREE_TIER_LIMITS;
    safetyCaps: typeof GOVERNOR_SAFETY_CAPS;
    account: DailyUsageBucket;
    tenants: DailyUsageBucket[];
    warnings: string[];
    sustainableDailyCapacity: {
      neuronsPerConversationEst: number;
      maxAiConversationsPerDayAccount: number;
      maxAiConversationsPerTenantPerDay: number;
      totalMessagesWithFallbackPerDay: number;
    };
  }> {
    const dateUtc = currentUtcDateKey();
    const account = await this.loadBucket(dateUtc, "__account__");
    const tenants: DailyUsageBucket[] = [];
    if (this.db) {
      await this.ensureSchema();
      try {
        const { results } = await this.db
          .prepare("SELECT * FROM resource_usage_daily WHERE date_utc = ? AND scope != '__account__' ORDER BY neurons_est DESC LIMIT 50")
          .bind(dateUtc)
          .all<{
            date_utc: string;
            scope: string;
            sessions: number;
            messages: number;
            ai_calls: number;
            neurons_est: number;
            fallback_calls: number;
            do_requests_est: number;
            do_rows_read_est: number;
            do_rows_written_est: number;
            quota_rejections: number;
          }>();
        for (const r of results || []) {
          tenants.push({
            dateUtc: r.date_utc,
            scope: r.scope,
            sessions: Number(r.sessions || 0),
            messages: Number(r.messages || 0),
            aiCalls: Number(r.ai_calls || 0),
            neuronsEst: Number(r.neurons_est || 0),
            fallbackCalls: Number(r.fallback_calls || 0),
            doRequestsEst: Number(r.do_requests_est || 0),
            doRowsReadEst: Number(r.do_rows_read_est || 0),
            doRowsWrittenEst: Number(r.do_rows_written_est || 0),
            quotaRejections: Number(r.quota_rejections || 0),
          });
        }
      } catch {
        // ignore
      }
    }

    const warnings: string[] = [];
    if (account.neuronsEst >= GOVERNOR_SAFETY_CAPS.accountNeuronsPerDay * GOVERNOR_SAFETY_CAPS.warningThresholdRatio) {
      warnings.push("Account Workers AI neuron usage >= 80% of daily safety cap");
    }
    if (account.doRequestsEst >= GOVERNOR_SAFETY_CAPS.accountDoRequestsPerDay * GOVERNOR_SAFETY_CAPS.warningThresholdRatio) {
      warnings.push("Account DO request usage >= 80% of daily safety cap");
    }
    if (account.doRowsWrittenEst >= GOVERNOR_SAFETY_CAPS.accountDoRowsWrittenPerDay * GOVERNOR_SAFETY_CAPS.warningThresholdRatio) {
      warnings.push("Account DO SQLite write usage >= 80% of daily safety cap");
    }

    // Based on live observed Workers AI consumption (~77 neurons/turn * 3 turns = ~231 neurons/conversation)
    const neuronsPerConv = 231;
    const maxAiConvsAccount = Math.floor(GOVERNOR_SAFETY_CAPS.accountNeuronsPerDay / neuronsPerConv);
    const divisor = Math.max(1, activeBusinessCount);

    return {
      dateUtc,
      resetsInSeconds: secondsUntilUtcMidnight(),
      freeTierLimits: CLOUDFLARE_FREE_TIER_LIMITS,
      safetyCaps: GOVERNOR_SAFETY_CAPS,
      account,
      tenants,
      warnings,
      sustainableDailyCapacity: {
        neuronsPerConversationEst: neuronsPerConv,
        maxAiConversationsPerDayAccount: maxAiConvsAccount,
        maxAiConversationsPerTenantPerDay: Math.floor(maxAiConvsAccount / divisor),
        totalMessagesWithFallbackPerDay: GOVERNOR_SAFETY_CAPS.perTenantMessagesPerDay * divisor,
      },
    };
  }
}
