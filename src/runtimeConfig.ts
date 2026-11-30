import { BUSINESS_CONFIG, type BusinessConfig } from "./config/businessConfig";
import { RESERVED_PUBLIC_URLS } from "./url_aliases";

export type CRMProvider = "local" | "sheets" | "activepieces";

export interface RuntimeEnv {
  CRM_PROVIDER?: string;
  GOOGLE_CLOUD_CREDENTIALS?: string;
  GOOGLE_SHEET_ID?: string;
  GOOGLE_LEADS_TAB?: string;
  GOOGLE_EVENTS_TAB?: string;
  CRM_MAX_ROWS?: string;
  ADMIN_TOKEN?: string;
  SESSIONS_PER_MINUTE?: string;
  MESSAGES_PER_DAY?: string;
  AI_CALLS_PER_DAY?: string;
  SYNC_BATCHES_PER_MINUTE?: string;
  AI_PROVIDER?: string;
  AI_MODEL?: string;
  AI_BASE_URL?: string;
  AI_API_KEY?: string;
  AI_FALLBACK_ENABLED?: string;
  AI_MAX_CONCURRENCY?: string;
  AI_QUEUE_TIMEOUT_MS?: string;
}

export interface RuntimeConfig {
  business: BusinessConfig;
  crm: {
    provider: CRMProvider;
    spreadsheetId?: string;
    leadsTab: string;
    eventsTab: string;
    maxRows: number;
  };
  limits: {
    sessionsPerMinute: number;
    messagesPerDay: number;
    aiCallsPerDay: number;
    syncBatchesPerMinute: number;
  };
  adminToken?: string;
  ai: {
    provider: "cloudflare" | "openai-compatible";
    model: string;
    baseUrl?: string;
    fallbackEnabled: boolean;
    maxConcurrency: number;
    queueTimeoutMs: number;
  };
}

function boundedInt(value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`Invalid numeric runtime configuration: ${value}`);
  }
  return parsed;
}

export function getRuntimeConfig(env: RuntimeEnv): RuntimeConfig {
  const provider = (env.CRM_PROVIDER || "local") as CRMProvider;
  if (!(["local", "sheets", "activepieces"] as string[]).includes(provider)) {
    throw new Error("CRM_PROVIDER must be local, sheets, or activepieces");
  }
  if (provider === "sheets" && !env.GOOGLE_SHEET_ID) {
    throw new Error("GOOGLE_SHEET_ID is required for direct Sheets delivery");
  }
  if (env.GOOGLE_SHEET_ID && !/^[A-Za-z0-9_-]+$/.test(env.GOOGLE_SHEET_ID)) {
    throw new Error("Invalid GOOGLE_SHEET_ID");
  }
  const aiProvider = env.AI_PROVIDER || "cloudflare";
  if (aiProvider !== "cloudflare" && aiProvider !== "openai-compatible")
    throw new Error("AI_PROVIDER must be cloudflare or openai-compatible");
  if (aiProvider === "openai-compatible" && !env.AI_BASE_URL)
    throw new Error("AI_BASE_URL is required for an OpenAI-compatible provider");
  return {
    business: BUSINESS_CONFIG,
    crm: {
      provider,
      spreadsheetId: env.GOOGLE_SHEET_ID,
      leadsTab: env.GOOGLE_LEADS_TAB || "Leads",
      eventsTab: env.GOOGLE_EVENTS_TAB || "Sales Events",
      maxRows: boundedInt(env.CRM_MAX_ROWS, 1000, 2, 100000),
    },
    limits: {
      sessionsPerMinute: boundedInt(env.SESSIONS_PER_MINUTE, 60, 1, 1000),
      messagesPerDay: boundedInt(env.MESSAGES_PER_DAY, 2000, 1, 100000),
      aiCallsPerDay: boundedInt(env.AI_CALLS_PER_DAY, 1000, 0, 100000),
      syncBatchesPerMinute: boundedInt(env.SYNC_BATCHES_PER_MINUTE, 2, 1, 30),
    },
    adminToken: env.ADMIN_TOKEN,
    ai: {
      provider: aiProvider,
      model: env.AI_MODEL || "@cf/zai-org/glm-4.7-flash",
      baseUrl: env.AI_BASE_URL,
      fallbackEnabled: env.AI_FALLBACK_ENABLED === "true",
      maxConcurrency: boundedInt(env.AI_MAX_CONCURRENCY, 5, 1, 20),
      queueTimeoutMs: boundedInt(env.AI_QUEUE_TIMEOUT_MS, 60000, 1000, 180000),
    },
  };
}

export function isProspectSession(name: string): boolean {
  return (
    /^prospect~[0-9]+~[a-f0-9-]{36}$/.test(name) ||
    /^prospect~[A-Za-z0-9_-]+~[0-9]+~[a-f0-9-]{36}$/.test(name)
  );
}

export function getBusinessIdFromSession(name: string, fallback = "default"): string {
  const parts = name.split("~");
  if (parts.length === 4) {
    return parts[1];
  }
  return fallback;
}

export function freshSession(name: string, now = Date.now()): boolean {
  if (!isProspectSession(name)) return false;
  const parts = name.split("~");
  const issuedStr = parts.length === 4 ? parts[2] : parts[1];
  const issued = Number(issuedStr);
  return Number.isFinite(issued) && issued <= now + 60000 && now - issued < 30 * 86400000;
}

/**
 * Safely extracts the tenant alias from either /b/:slug or root-level /:alias paths.
 * Returns null for /, reserved system routes (/admin, /crm, /api, etc.).
 */
export function resolveTenantAliasFromPath(pathname: string): string | null {
  if (!pathname || pathname === "/") return null;

  const legacyMatch = pathname.match(/^\/b\/([^/?#]+)/);
  if (legacyMatch && legacyMatch[1]) {
    let rawSlug = legacyMatch[1];
    try {
      rawSlug = decodeURIComponent(rawSlug);
    } catch {
      // Keep raw segment if malformed percent-encoding
    }
    return rawSlug.trim() || null;
  }

  const rootMatch = pathname.match(/^\/([^/?#]+)/);
  if (rootMatch && rootMatch[1]) {
    let rawAlias = rootMatch[1];
    try {
      rawAlias = decodeURIComponent(rawAlias);
    } catch {
      // Keep raw segment if malformed percent-encoding
    }
    const trimmed = rawAlias.trim();
    if (!trimmed || RESERVED_PUBLIC_URLS.has(trimmed.toLowerCase())) {
      return null;
    }
    return trimmed;
  }

  return null;
}

/**
 * Safely resolves the session initialization API endpoint from a browser pathname.
 * Maps /:alias and /b/:slug to /api/b/:encodedAlias/session, falling back to /api/session.
 */
export function resolveTenantSessionEndpoint(pathname: string): string {
  const alias = resolveTenantAliasFromPath(pathname);
  if (!alias) {
    return "/api/session";
  }
  return `/api/b/${encodeURIComponent(alias)}/session`;
}
