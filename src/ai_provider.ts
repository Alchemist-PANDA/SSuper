import { createWorkersAI } from "workers-ai-provider";
import { generateText, type ModelMessage } from "ai";
import type { RuntimeConfig, RuntimeEnv } from "./runtimeConfig";
import type { D1Like } from "./tenant_registry";
import { getEffectiveSecret } from "./security";

export type AIProviderCapabilities = {
  streaming: boolean;
  toolCalls: boolean;
  structuredOutputs: boolean;
  cancellation: boolean;
};

export type AIResult = {
  text: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
};

export type AIRequest = {
  system: string;
  messages: ModelMessage[];
  abortSignal?: AbortSignal;
  sessionAffinity?: string;
};

export interface AIProviderAdapter {
  readonly id: string;
  readonly capabilities: AIProviderCapabilities;
  generate(request: AIRequest): Promise<AIResult>;
}

export type AIProviderPresetId =
  | "cloudflare"
  | "openai"
  | "gemini"
  | "deepseek"
  | "groq"
  | "openrouter"
  | "custom";

export interface AIProviderPreset {
  id: AIProviderPresetId;
  label: string;
  baseUrl: string;
  defaultModel: string;
  supportsModelDiscovery: boolean;
  requiresApiKey: boolean;
  keyPrefixHint?: string;
  notes?: string;
}

export const AI_PROVIDER_PRESETS: AIProviderPreset[] = [
  {
    id: "cloudflare",
    label: "Cloudflare Workers AI (Default)",
    baseUrl: "",
    defaultModel: "@cf/zai-org/glm-4.7-flash",
    supportsModelDiscovery: false,
    requiresApiKey: false,
    notes: "Built-in edge inference using Worker AI binding ($0/month free tier).",
  },
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    supportsModelDiscovery: true,
    requiresApiKey: true,
    keyPrefixHint: "sk-",
  },
  {
    id: "gemini",
    label: "Google Gemini (OpenAI-Compatible)",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-2.5-flash",
    supportsModelDiscovery: true,
    requiresApiKey: true,
    keyPrefixHint: "AIza",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    supportsModelDiscovery: true,
    requiresApiKey: true,
    keyPrefixHint: "sk-",
  },
  {
    id: "groq",
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
    supportsModelDiscovery: true,
    requiresApiKey: true,
    keyPrefixHint: "gsk_",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-4o-mini",
    supportsModelDiscovery: true,
    requiresApiKey: true,
    keyPrefixHint: "sk-or-",
  },
  {
    id: "custom",
    label: "Custom OpenAI-Compatible (HTTPS)",
    baseUrl: "",
    defaultModel: "",
    supportsModelDiscovery: true,
    requiresApiKey: true,
    notes: "Any HTTPS /v1/chat/completions endpoint. Native Anthropic Messages API is unsupported directly (use OpenRouter or a compatible proxy).",
  },
];

export function suggestProviderFromKeyPrefix(
  rawKey: string,
): { suggestedProvider?: AIProviderPresetId; unsupportedMessage?: string } {
  const k = rawKey.trim();
  if (!k) return {};
  if (k.startsWith("sk-ant-")) {
    return {
      unsupportedMessage:
        "Anthropic native API keys (sk-ant-) use the Anthropic Messages API, which is not natively supported by this OpenAI-compatible connector. Use OpenRouter or a compatible endpoint instead.",
    };
  }
  if (k.startsWith("sk-or-")) return { suggestedProvider: "openrouter" };
  if (k.startsWith("gsk_")) return { suggestedProvider: "groq" };
  if (k.startsWith("AIza")) return { suggestedProvider: "gemini" };
  if (k.startsWith("sk-")) return { suggestedProvider: "openai" };
  return {};
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h === "0.0.0.0" ||
    h === "::" ||
    h === "::1"
  ) {
    return true;
  }
  if (
    h.startsWith("fe80:") ||
    h.startsWith("fc00:") ||
    h.startsWith("fd") ||
    h.startsWith("::ffff:")
  ) {
    return true;
  }
  const ipv4Match = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true; // Cloud metadata / link-local
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  }
  return false;
}

export function validateProviderBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) throw new Error("API base URL is required");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid API base URL format");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Only HTTPS API endpoints are permitted");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Embedded credentials in URL are not permitted");
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    throw new Error("Private, loopback, or internal network addresses are not permitted");
  }
  return parsed.toString().replace(/\/+$/, "");
}

export function clampMaxOutputTokens(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 220;
  return Math.min(4096, Math.max(50, Math.round(n)));
}

export function clampTimeoutMs(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 12000;
  return Math.min(30000, Math.max(2000, Math.round(n)));
}

export class CloudflareAIAdapter implements AIProviderAdapter {
  readonly id = "cloudflare";
  readonly capabilities = {
    streaming: false,
    toolCalls: false,
    structuredOutputs: false,
    cancellation: true,
  };
  constructor(
    private binding: Ai,
    private model: string,
  ) {}
  async generate(request: AIRequest): Promise<AIResult> {
    const provider = createWorkersAI({ binding: this.binding });
    const timeout = AbortSignal.timeout(12000);
    const signal = request.abortSignal ? AbortSignal.any([request.abortSignal, timeout]) : timeout;
    const result = await generateText({
      model: provider(this.model, {
        sessionAffinity: request.sessionAffinity,
        reasoning_effort: null,
        chat_template_kwargs: { enable_thinking: false },
      }),
      system: request.system,
      messages: request.messages,
      maxOutputTokens: 220,
      abortSignal: signal,
    });
    if (!result.text.trim()) throw new Error("ai_empty_response");
    return {
      text: result.text,
      provider: this.id,
      model: this.model,
      inputTokens: result.usage.inputTokens || 0,
      outputTokens: result.usage.outputTokens || 0,
    };
  }
}

export class OpenAICompatibleAdapter implements AIProviderAdapter {
  readonly id: string;
  readonly capabilities = {
    streaming: false,
    toolCalls: false,
    structuredOutputs: false,
    cancellation: true,
  };
  private safeBaseUrl: string;
  private maxOutputTokens: number;
  private timeoutMs: number;

  constructor(
    private baseUrl: string,
    private apiKey: string,
    private model: string,
    private transport: typeof fetch = (input, init) => fetch(input, init),
    options?: { providerId?: string; maxOutputTokens?: number; timeoutMs?: number },
  ) {
    this.id = options?.providerId || "openai-compatible";
    this.safeBaseUrl = validateProviderBaseUrl(this.baseUrl);
    this.maxOutputTokens = clampMaxOutputTokens(options?.maxOutputTokens);
    this.timeoutMs = clampTimeoutMs(options?.timeoutMs);
  }

  async generate(request: AIRequest): Promise<AIResult> {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const signal = request.abortSignal ? AbortSignal.any([request.abortSignal, timeout]) : timeout;
    const response = await this.transport(`${this.safeBaseUrl}/chat/completions`, {
      method: "POST",
      redirect: "manual",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.model,
        messages: [{ role: "system", content: request.system }, ...request.messages],
        max_tokens: this.maxOutputTokens,
        stream: false,
      }),
      signal,
    });
    if (response.status >= 300 && response.status < 400) {
      throw new Error("ai_redirect_blocked");
    }
    if (!response.ok) throw new Error(`ai_http_${response.status}`);
    const body = (await response.json()) as {
      choices?: { message?: { content?: string | Array<{ text?: string }> } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      model?: string;
    };
    const rawContent = body.choices?.[0]?.message?.content;
    const text =
      typeof rawContent === "string"
        ? rawContent.trim()
        : Array.isArray(rawContent)
          ? rawContent
              .map((p) => (typeof p?.text === "string" ? p.text : ""))
              .join("")
              .trim()
          : "";
    if (!text) throw new Error("ai_invalid_response");
    return {
      text,
      provider: this.id,
      model: body.model || this.model,
      inputTokens: body.usage?.prompt_tokens || 0,
      outputTokens: body.usage?.completion_tokens || 0,
    };
  }
}

export async function discoverModelsFromEndpoint(params: {
  baseUrl: string;
  apiKey: string;
  transport?: typeof fetch;
}): Promise<{ supported: boolean; models: string[]; error?: string }> {
  const safeUrl = validateProviderBaseUrl(params.baseUrl);
  const doFetch = params.transport || ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  try {
    const res = await doFetch(`${safeUrl}/models`, {
      method: "GET",
      redirect: "manual",
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (res.status >= 300 && res.status < 400) {
      return { supported: false, models: [], error: "Redirect blocked for credential security." };
    }
    if (res.status === 404 || res.status === 405 || res.status === 501) {
      return {
        supported: false,
        models: [],
        error: "Model listing endpoint is not supported by this provider; enter a model ID manually.",
      };
    }
    if (!res.ok) {
      return {
        supported: false,
        models: [],
        error: `Model discovery returned HTTP ${res.status}`,
      };
    }
    const json = (await res.json()) as { data?: Array<{ id?: string }> };
    const models = Array.isArray(json?.data)
      ? Array.from(
          new Set(
            json.data
              .map((m) => (typeof m?.id === "string" ? m.id.trim() : ""))
              .filter(Boolean),
          ),
        ).sort()
      : [];
    return { supported: true, models };
  } catch (err) {
    return {
      supported: false,
      models: [],
      error: err instanceof Error ? err.message : "Model discovery failed",
    };
  }
}

export async function testOpenAICompatibleConnection(params: {
  baseUrl: string;
  apiKey: string;
  model?: string;
  timeoutMs?: number;
  transport?: typeof fetch;
}): Promise<{ ok: boolean; latencyMs: number; discoveredModels?: string[]; error?: string }> {
  const started = Date.now();
  const safeUrl = validateProviderBaseUrl(params.baseUrl);
  const doFetch = params.transport || ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));

  // Try lightweight /models first if no specific model probe is required or to verify auth
  const disc = await discoverModelsFromEndpoint({
    baseUrl: safeUrl,
    apiKey: params.apiKey,
    transport: doFetch,
  });
  if (disc.supported && disc.models.length > 0 && !params.model?.trim()) {
    return { ok: true, latencyMs: Date.now() - started, discoveredModels: disc.models };
  }
  if (params.model?.trim()) {
    try {
      const adapter = new OpenAICompatibleAdapter(safeUrl, params.apiKey, params.model.trim(), doFetch, {
        maxOutputTokens: 16,
        timeoutMs: clampTimeoutMs(params.timeoutMs),
      });
      await adapter.generate({
        system: "Reply with OK.",
        messages: [{ role: "user", content: "ping" }],
      });
      return {
        ok: true,
        latencyMs: Date.now() - started,
        ...(disc.models.length > 0 ? { discoveredModels: disc.models } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : "Connection test failed",
      };
    }
  }
  return {
    ok: disc.supported,
    latencyMs: Date.now() - started,
    ...(disc.models.length > 0 ? { discoveredModels: disc.models } : {}),
    ...(disc.error ? { error: disc.error } : {}),
  };
}

// ---- Authenticated AES-256-GCM Credential Encryption ----

async function deriveAesKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function encryptApiKey(plaintext: string, secret: string): Promise<string> {
  const key = await deriveAesKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  return `v1:${toBase64(iv)}:${toBase64(new Uint8Array(cipherBuf))}`;
}

export async function decryptApiKey(stored: string, secret: string): Promise<string> {
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "v1") throw new Error("invalid_encrypted_key_format");
  const iv = fromBase64(parts[1]);
  const cipherBytes = fromBase64(parts[2]);
  const key = await deriveAesKey(secret);
  const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipherBytes);
  return new TextDecoder().decode(plainBuf);
}

export interface GlobalAISettingsPublic {
  provider: AIProviderPresetId;
  baseUrl: string;
  model: string;
  maxOutputTokens: number;
  timeoutMs: number;
  hasApiKey: boolean;
  keyLast4: string;
  isActive: boolean;
  updatedAt: string;
  updatedBy: string;
}

const DEFAULT_PUBLIC_SETTINGS: GlobalAISettingsPublic = {
  provider: "cloudflare",
  baseUrl: "",
  model: "@cf/zai-org/glm-4.7-flash",
  maxOutputTokens: 220,
  timeoutMs: 12000,
  hasApiKey: false,
  keyLast4: "",
  isActive: true,
  updatedAt: "",
  updatedBy: "system",
};

interface CachedGlobalAISettings {
  publicSettings: GlobalAISettingsPublic;
  encryptedApiKey: string;
  expiresAt: number;
}

const GLOBAL_AI_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS global_ai_settings (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'cloudflare',
  base_url TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '@cf/zai-org/glm-4.7-flash',
  max_output_tokens INTEGER NOT NULL DEFAULT 220,
  timeout_ms INTEGER NOT NULL DEFAULT 12000,
  encrypted_api_key TEXT NOT NULL DEFAULT '',
  key_last4 TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by TEXT NOT NULL DEFAULT 'system'
)`;

export class GlobalAISettingsService {
  private static cache = new WeakMap<D1Like, CachedGlobalAISettings>();

  constructor(private db: D1Like) {}

  static invalidateCache(db: D1Like): void {
    GlobalAISettingsService.cache.delete(db);
  }

  private async ensureSchema(): Promise<void> {
    await this.db.prepare(GLOBAL_AI_TABLE_SQL.trim()).run();
  }

  private async loadRow(): Promise<{ publicSettings: GlobalAISettingsPublic; encryptedApiKey: string }> {
    const hit = GlobalAISettingsService.cache.get(this.db);
    if (hit && hit.expiresAt > Date.now()) {
      return { publicSettings: hit.publicSettings, encryptedApiKey: hit.encryptedApiKey };
    }
    try {
      await this.ensureSchema();
      const row = await this.db
        .prepare("SELECT * FROM global_ai_settings WHERE id = 'default' LIMIT 1")
        .first<Record<string, unknown>>();
      if (!row) {
        const empty = { publicSettings: { ...DEFAULT_PUBLIC_SETTINGS }, encryptedApiKey: "" };
        GlobalAISettingsService.cache.set(this.db, { ...empty, expiresAt: Date.now() + 10_000 });
        return empty;
      }
      const pub: GlobalAISettingsPublic = {
        provider: (String(row.provider || "cloudflare") as AIProviderPresetId) || "cloudflare",
        baseUrl: String(row.base_url || ""),
        model: String(row.model || "@cf/zai-org/glm-4.7-flash"),
        maxOutputTokens: clampMaxOutputTokens(row.max_output_tokens),
        timeoutMs: clampTimeoutMs(row.timeout_ms),
        hasApiKey: Boolean(row.encrypted_api_key && String(row.encrypted_api_key).length > 0),
        keyLast4: String(row.key_last4 || ""),
        isActive: Number(row.is_active ?? 1) === 1,
        updatedAt: String(row.updated_at || ""),
        updatedBy: String(row.updated_by || "system"),
      };
      const enc = String(row.encrypted_api_key || "");
      GlobalAISettingsService.cache.set(this.db, {
        publicSettings: pub,
        encryptedApiKey: enc,
        expiresAt: Date.now() + 10_000,
      });
      return { publicSettings: pub, encryptedApiKey: enc };
    } catch {
      return { publicSettings: { ...DEFAULT_PUBLIC_SETTINGS }, encryptedApiKey: "" };
    }
  }

  async getPublicSettings(): Promise<GlobalAISettingsPublic> {
    const { publicSettings } = await this.loadRow();
    return publicSettings;
  }

  async getDecryptedApiKey(encryptionSecret: string): Promise<string | null> {
    const { encryptedApiKey } = await this.loadRow();
    if (!encryptedApiKey) return null;
    return decryptApiKey(encryptedApiKey, getEffectiveSecret(encryptionSecret));
  }

  async saveAndActivate(
    input: {
      provider: AIProviderPresetId;
      baseUrl?: string;
      apiKey?: string;
      model: string;
      maxOutputTokens?: number;
      timeoutMs?: number;
    },
    encryptionSecret: string,
    actor: string,
  ): Promise<GlobalAISettingsPublic> {
    await this.ensureSchema();
    const provider = input.provider || "cloudflare";
    const model = (input.model || "").trim();
    const maxOutputTokens = clampMaxOutputTokens(input.maxOutputTokens);
    const timeoutMs = clampTimeoutMs(input.timeoutMs);

    if (provider === "cloudflare") {
      return this.restoreDefault(actor);
    }

    const preset = AI_PROVIDER_PRESETS.find((p) => p.id === provider);
    if (!preset) throw new Error("Unsupported provider preset");

    const rawBaseUrl = provider === "custom" ? input.baseUrl || "" : preset.baseUrl || input.baseUrl || "";
    const safeBaseUrl = validateProviderBaseUrl(rawBaseUrl);
    if (!model) throw new Error("Model identifier is required");

    const existing = await this.loadRow();
    let encryptedKey = existing.encryptedApiKey;
    let keyLast4 = existing.publicSettings.keyLast4;

    const trimmedKey = (input.apiKey || "").trim();
    if (trimmedKey) {
      encryptedKey = await encryptApiKey(trimmedKey, getEffectiveSecret(encryptionSecret));
      keyLast4 = trimmedKey.slice(-4);
    } else if (!encryptedKey || existing.publicSettings.provider !== provider) {
      throw new Error("API key is required when activating an external AI provider");
    }

    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO global_ai_settings
          (id, provider, base_url, model, max_output_tokens, timeout_ms, encrypted_api_key, key_last4, is_active, updated_at, updated_by)
         VALUES ('default', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
          provider = excluded.provider,
          base_url = excluded.base_url,
          model = excluded.model,
          max_output_tokens = excluded.max_output_tokens,
          timeout_ms = excluded.timeout_ms,
          encrypted_api_key = excluded.encrypted_api_key,
          key_last4 = excluded.key_last4,
          is_active = 1,
          updated_at = excluded.updated_at,
          updated_by = excluded.updated_by`,
      )
      .bind(provider, safeBaseUrl, model, maxOutputTokens, timeoutMs, encryptedKey, keyLast4, now, actor)
      .run();

    GlobalAISettingsService.invalidateCache(this.db);
    return this.getPublicSettings();
  }

  async restoreDefault(actor: string): Promise<GlobalAISettingsPublic> {
    await this.ensureSchema();
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO global_ai_settings
          (id, provider, base_url, model, max_output_tokens, timeout_ms, encrypted_api_key, key_last4, is_active, updated_at, updated_by)
         VALUES ('default', 'cloudflare', '', '@cf/zai-org/glm-4.7-flash', 220, 12000, '', '', 1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
          provider = 'cloudflare',
          base_url = '',
          model = '@cf/zai-org/glm-4.7-flash',
          max_output_tokens = 220,
          timeout_ms = 12000,
          encrypted_api_key = '',
          key_last4 = '',
          is_active = 1,
          updated_at = excluded.updated_at,
          updated_by = excluded.updated_by`,
      )
      .bind(now, actor)
      .run();
    GlobalAISettingsService.invalidateCache(this.db);
    return this.getPublicSettings();
  }

  async resolveProvider(
    env: { AI: Ai; SESSION_SECRET?: string; ADMIN_API_TOKEN?: string },
    defaultCloudflareModel: string,
    transport?: typeof fetch,
  ): Promise<AIProviderAdapter> {
    const { publicSettings, encryptedApiKey } = await this.loadRow();
    if (
      publicSettings.isActive &&
      publicSettings.provider !== "cloudflare" &&
      publicSettings.baseUrl &&
      publicSettings.model &&
      encryptedApiKey
    ) {
      const secret = getEffectiveSecret(env.SESSION_SECRET || env.ADMIN_API_TOKEN);
      const apiKey = await decryptApiKey(encryptedApiKey, secret);
      return new OpenAICompatibleAdapter(
        publicSettings.baseUrl,
        apiKey,
        publicSettings.model,
        transport,
        {
          providerId: publicSettings.provider,
          maxOutputTokens: publicSettings.maxOutputTokens,
          timeoutMs: publicSettings.timeoutMs,
        },
      );
    }
    return new CloudflareAIAdapter(env.AI, defaultCloudflareModel);
  }
}

export function createAIProvider(
  env: RuntimeEnv & { AI: Ai },
  config: RuntimeConfig,
): AIProviderAdapter {
  if (config.ai.provider === "cloudflare") return new CloudflareAIAdapter(env.AI, config.ai.model);
  if (!config.ai.baseUrl || !env.AI_API_KEY) throw new Error("ai_credentials_missing");
  return new OpenAICompatibleAdapter(config.ai.baseUrl, env.AI_API_KEY, config.ai.model);
}
