import {
  type BusinessSummary,
  type TenantConfig,
  type ConfigVersionRecord,
  type AuditLogRecord,
  type BusinessStatus,
  type CreateBusinessInput,
  type UpdateBusinessConfigInput,
  CreateBusinessInputSchema,
  UpdateBusinessConfigSchema,
} from "./types/tenant";
import { BUSINESS_TEMPLATES } from "./config/templates";
import { validatePublicUrlAlias } from "./url_aliases";

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): {
    first<T = unknown>(): Promise<T | null>;
    all<T = unknown>(): Promise<{ results: T[] }>;
    run(): Promise<{ success: boolean; meta?: unknown }>;
  };
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean; meta?: unknown }>;
}

export interface D1Like {
  prepare(query: string): D1PreparedStatementLike;
  batch?(statements: unknown[]): Promise<unknown[]>;
  exec?(query: string): Promise<unknown>;
}

export const D1_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS businesses (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  public_url TEXT,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  timezone TEXT NOT NULL DEFAULT 'UTC',
  current_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS business_url_aliases (
  alias TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  is_canonical INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_business_url_aliases_biz ON business_url_aliases(business_id, is_canonical);
CREATE TABLE IF NOT EXISTS business_configs (
  business_id TEXT PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 1,
  tagline TEXT,
  description TEXT,
  website_url TEXT,
  logo_url TEXT,
  currency TEXT NOT NULL DEFAULT 'USD',
  currency_symbol TEXT NOT NULL DEFAULT '$',
  booking_url TEXT,
  human_email TEXT,
  human_phone TEXT,
  whatsapp_number TEXT,
  whatsapp_support_url TEXT,
  welcome_json TEXT NOT NULL,
  tiers_json TEXT NOT NULL,
  discounts_json TEXT NOT NULL DEFAULT '[]',
  policies_json TEXT NOT NULL,
  faqs_json TEXT NOT NULL DEFAULT '[]',
  qualification_json TEXT NOT NULL,
  objections_json TEXT NOT NULL DEFAULT '[]',
  crm_provider TEXT NOT NULL DEFAULT 'sheets',
  google_sheet_id TEXT,
  leads_tab TEXT NOT NULL DEFAULT 'Leads',
  events_tab TEXT NOT NULL DEFAULT 'Sales Events',
  crm_max_rows INTEGER NOT NULL DEFAULT 1000,
  ai_provider TEXT NOT NULL DEFAULT 'cloudflare',
  ai_model TEXT NOT NULL DEFAULT '@cf/zai-org/glm-4.7-flash',
  ai_base_url TEXT,
  ai_fallback_enabled INTEGER NOT NULL DEFAULT 1,
  ai_calls_per_day INTEGER NOT NULL DEFAULT 1000,
  ai_max_concurrency INTEGER NOT NULL DEFAULT 5,
  ai_queue_timeout_ms INTEGER NOT NULL DEFAULT 60000,
  sessions_per_minute INTEGER NOT NULL DEFAULT 60,
  messages_per_day INTEGER NOT NULL DEFAULT 5000,
  sync_batches_per_minute INTEGER NOT NULL DEFAULT 30,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS business_config_versions (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  config_json TEXT NOT NULL,
  changed_by TEXT NOT NULL,
  change_summary TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  business_id TEXT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  details_json TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS onboarding_drafts (
  draft_id TEXT PRIMARY KEY,
  step INTEGER NOT NULL DEFAULT 1,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

export class TenantRegistry {
  private cache = new Map<
    string,
    { config: TenantConfig; summary: BusinessSummary; cachedAt: number }
  >();
  private cacheTtlMs = 60000; // 60s cache TTL for full tenant config
  private schemaPromise: Promise<void> | null = null;

  constructor(private db?: D1Like) {}

  async ensureSchema(): Promise<void> {
    if (!this.db) return;
    if (!this.schemaPromise) {
      this.schemaPromise = (async () => {
        try {
          try {
            const countV = await this.db!.prepare(
              "SELECT COUNT(*) AS c FROM business_config_versions",
            ).first<{ c: number }>();
            if (!countV || countV.c === 0) {
              await this.db!.prepare("DROP TABLE IF EXISTS business_config_versions").run();
            }
          } catch {
            await this.db!.prepare("DROP TABLE IF EXISTS business_config_versions").run();
          }
          try {
            const countB = await this.db!.prepare(
              "SELECT COUNT(*) AS c FROM business_configs",
            ).first<{ c: number }>();
            if (!countB || countB.c === 0) {
              await this.db!.prepare("DROP TABLE IF EXISTS business_configs").run();
            }
          } catch {
            await this.db!.prepare("DROP TABLE IF EXISTS business_configs").run();
          }

          const statements = D1_SCHEMA_SQL.split(";")
            .map((s) => s.trim())
            .filter((s) => s.length > 0);
          for (const stmt of statements) {
            await this.db!.prepare(stmt).run();
          }
          try {
            await this.db!.prepare("ALTER TABLE businesses ADD COLUMN public_url TEXT").run();
          } catch {
            // Column already exists
          }
        } catch (e) {
          console.error("ensureSchema failed:", e);
        }
      })();
    }
    return this.schemaPromise;
  }

  /**
   * Authoritative operational status lookup.
   * Queries D1 directly to guarantee zero stale window across different Cloudflare
   * Worker isolates, while the heavy business configuration remains cached in-memory.
   */
  async getBusinessStatus(idOrSlug: string): Promise<BusinessStatus | null> {
    if (!this.db) return "active";
    await this.ensureSchema();
    const row = await this.db
      .prepare("SELECT id, slug, status FROM businesses WHERE id = ? OR slug = ? OR public_url = ? LIMIT 1")
      .bind(idOrSlug, idOrSlug, idOrSlug)
      .first<{ id: string; slug: string; status: BusinessStatus }>();
    if (row) return row.status;
    const aliasRow = await this.db
      .prepare("SELECT b.status FROM business_url_aliases a JOIN businesses b ON b.id = a.business_id WHERE a.alias = ? LIMIT 1")
      .bind(idOrSlug)
      .first<{ status: BusinessStatus }>();
    return aliasRow ? aliasRow.status : null;
  }

  /**
   * Fast hot-path lookup. Never re-parses heavy config if cache is fresh.
   * Authoritative operational status is dynamically checked against D1 so status
   * updates (pause, suspend, active) are immediate across all Worker isolates.
   */
  async resolveTenant(
    idOrSlug: string,
  ): Promise<{ summary: BusinessSummary; config: TenantConfig } | null> {
    const cached = this.cache.get(idOrSlug);
    const now = Date.now();
    if (cached && now - cached.cachedAt < this.cacheTtlMs) {
      // Revalidate operational status directly from D1 (zero cross-isolate stale lag)
      const currentStatus = await this.getBusinessStatus(cached.summary.id);
      if (currentStatus && currentStatus !== cached.summary.status) {
        cached.summary.status = currentStatus;
      }
      return { summary: cached.summary, config: cached.config };
    }

    const business = await this.getBusiness(idOrSlug);
    if (!business) return null;

    const config = await this.getBusinessConfig(business.id);
    if (!config) return null;

    // Cache under ID, slug, publicUrl, and requested alias
    const entry = { summary: business, config, cachedAt: now };
    this.cache.set(business.id, entry);
    this.cache.set(business.slug, entry);
    if (business.publicUrl) this.cache.set(business.publicUrl, entry);
    this.cache.set(idOrSlug, entry);

    return { summary: business, config };
  }

  /**
   * Invalidate cache for a business
   */
  invalidateCache(idOrSlug: string) {
    const cached = this.cache.get(idOrSlug);
    if (cached) {
      this.cache.delete(cached.summary.id);
      this.cache.delete(cached.summary.slug);
      if (cached.summary.publicUrl) this.cache.delete(cached.summary.publicUrl);
    }
    this.cache.delete(idOrSlug);
  }

  async listBusinesses(filter?: { status?: string; search?: string }): Promise<BusinessSummary[]> {
    if (!this.db) return [];
    await this.ensureSchema();
    let query =
      "SELECT id, slug, COALESCE(NULLIF(public_url, ''), slug) AS publicUrl, name, category, status, timezone, current_version AS currentVersion, created_at AS createdAt, updated_at AS updatedAt FROM businesses";
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (filter?.status && filter.status !== "all") {
      clauses.push("status = ?");
      params.push(filter.status);
    }
    if (filter?.search) {
      clauses.push("(name LIKE ? OR slug LIKE ? OR public_url LIKE ? OR category LIKE ?)");
      const term = `%${filter.search}%`;
      params.push(term, term, term, term);
    }

    if (clauses.length > 0) {
      query += " WHERE " + clauses.join(" AND ");
    }
    query += " ORDER BY created_at DESC";

    const stmt = this.db.prepare(query).bind(...params);
    const { results } = await stmt.all<BusinessSummary>();
    return results || [];
  }

  async getPreviousUrls(businessId: string): Promise<string[]> {
    if (!this.db) return [];
    await this.ensureSchema();
    const { results } = await this.db
      .prepare(
        "SELECT alias FROM business_url_aliases WHERE business_id = ? AND is_canonical = 0 ORDER BY updated_at DESC",
      )
      .bind(businessId)
      .all<{ alias: string }>();
    return (results || []).map((r) => r.alias);
  }

  async getBusiness(idOrSlug: string): Promise<BusinessSummary | null> {
    if (!this.db) return null;
    await this.ensureSchema();
    let biz = await this.db
      .prepare(
        "SELECT id, slug, COALESCE(NULLIF(public_url, ''), slug) AS publicUrl, name, category, status, timezone, current_version AS currentVersion, created_at AS createdAt, updated_at AS updatedAt FROM businesses WHERE id = ? OR slug = ? OR public_url = ? LIMIT 1",
      )
      .bind(idOrSlug, idOrSlug, idOrSlug)
      .first<BusinessSummary>();
    if (!biz) {
      const aliasRow = await this.db
        .prepare("SELECT business_id FROM business_url_aliases WHERE alias = ? LIMIT 1")
        .bind(idOrSlug)
        .first<{ business_id: string }>();
      if (aliasRow?.business_id) {
        biz = await this.db
          .prepare(
            "SELECT id, slug, COALESCE(NULLIF(public_url, ''), slug) AS publicUrl, name, category, status, timezone, current_version AS currentVersion, created_at AS createdAt, updated_at AS updatedAt FROM businesses WHERE id = ? LIMIT 1",
          )
          .bind(aliasRow.business_id)
          .first<BusinessSummary>();
      }
    }
    if (biz) {
      biz.previousUrls = await this.getPreviousUrls(biz.id);
    }
    return biz || null;
  }

  async getBusinessConfig(idOrSlug: string): Promise<TenantConfig | null> {
    if (!this.db) return null;
    const biz = await this.getBusiness(idOrSlug);
    if (!biz) return null;

    const stmt = this.db
      .prepare("SELECT * FROM business_configs WHERE business_id = ? LIMIT 1")
      .bind(biz.id);
    const row = await stmt.first<Record<string, unknown>>();
    if (!row) return null;

    return this.sanitizeLegacyRealEstateConfig(
      this.deserializeConfig(biz.id, row, biz.name),
      biz.name,
    );
  }

  async checkPublicUrlAvailability(
    rawAlias: string,
    excludeBusinessId?: string,
  ): Promise<{
    available: boolean;
    normalized: string;
    status: "available" | "taken" | "reserved" | "invalid_format" | "empty";
    message: string;
    isCurrentBusiness?: boolean;
  }> {
    const validation = validatePublicUrlAlias(rawAlias);
    if (!validation.valid) {
      return {
        available: false,
        normalized: validation.normalized,
        status: validation.reason,
        message: validation.message || "Invalid public URL name.",
      };
    }

    if (!this.db) {
      return {
        available: true,
        normalized: validation.normalized,
        status: "available",
        message: "URL is available.",
      };
    }

    await this.ensureSchema();
    const aliasRow = await this.db
      .prepare("SELECT business_id FROM business_url_aliases WHERE alias = ? LIMIT 1")
      .bind(validation.normalized)
      .first<{ business_id: string }>();

    if (aliasRow) {
      if (excludeBusinessId && aliasRow.business_id === excludeBusinessId) {
        return {
          available: true,
          normalized: validation.normalized,
          status: "available",
          message: "This URL is already assigned to this business.",
          isCurrentBusiness: true,
        };
      }
      return {
        available: false,
        normalized: validation.normalized,
        status: "taken",
        message: "URL already taken by another business.",
      };
    }

    const bizRow = await this.db
      .prepare("SELECT id FROM businesses WHERE slug = ? OR public_url = ? LIMIT 1")
      .bind(validation.normalized, validation.normalized)
      .first<{ id: string }>();

    if (bizRow) {
      if (excludeBusinessId && bizRow.id === excludeBusinessId) {
        return {
          available: true,
          normalized: validation.normalized,
          status: "available",
          message: "This URL is already assigned to this business.",
          isCurrentBusiness: true,
        };
      }
      return {
        available: false,
        normalized: validation.normalized,
        status: "taken",
        message: "URL already taken by another business.",
      };
    }

    return {
      available: true,
      normalized: validation.normalized,
      status: "available",
      message: "URL available.",
    };
  }

  async createBusiness(
    rawInput: CreateBusinessInput,
    actor = "system",
  ): Promise<{ business: BusinessSummary; config: TenantConfig }> {
    const input = CreateBusinessInputSchema.parse(rawInput);
    if (!this.db) throw new Error("Database not connected");
    await this.ensureSchema();

    const businessId = `biz_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const targetRawUrl = input.publicUrl || input.slug || "";

    if (input.slug) {
      const existingSlug = await this.getBusiness(input.slug);
      if (existingSlug) {
        throw new Error(`A business with slug "${input.slug}" already exists`);
      }
    }

    const urlCheck = await this.checkPublicUrlAvailability(targetRawUrl);
    if (!urlCheck.available) {
      throw new Error(urlCheck.message);
    }
    const targetPublicUrl = urlCheck.normalized;

    let internalSlug = input.slug || targetPublicUrl;
    if (!input.slug) {
      const existingInternal = await this.db
        .prepare("SELECT id FROM businesses WHERE slug = ? LIMIT 1")
        .bind(internalSlug)
        .first<{ id: string }>();
      if (existingInternal) {
        internalSlug = `${targetPublicUrl.slice(0, 56)}-${businessId.slice(-4)}`;
      }
    }

    const now = new Date().toISOString();
    const template =
      input.templateId && BUSINESS_TEMPLATES[input.templateId]
        ? BUSINESS_TEMPLATES[input.templateId]
        : BUSINESS_TEMPLATES[input.category] || BUSINESS_TEMPLATES.generic;

    const initialConfig: TenantConfig = {
      businessId,
      version: 1,
      mode: template.config.mode,
      identity: {
        ...template.config.identity,
        name: input.name,
        ...(input.identity || {}),
      },
      welcome: template.config.welcome,
      tiers: template.config.tiers,
      discounts: template.config.discounts,
      policies: template.config.policies,
      faqs: template.config.faqs,
      qualification: template.config.qualification,
      objections: template.config.objections,
      crm: {
        ...template.config.crm,
        provider: input.googleSheetId?.trim() ? "sheets" : "local",
        spreadsheetId: input.googleSheetId?.trim() || "",
      },
      ai: {
        ...template.config.ai,
        ...(input.ai || {}),
      },
      limits: template.config.limits,
    };

    // Atomically claim the public URL alias first (PRIMARY KEY prevents simultaneous race)
    try {
      await this.db
        .prepare(
          "INSERT INTO business_url_aliases (alias, business_id, is_canonical, created_at, updated_at) VALUES (?, ?, 1, ?, ?)",
        )
        .bind(targetPublicUrl, businessId, now, now)
        .run();
    } catch {
      throw new Error(`Public URL "${targetPublicUrl}" is already taken`);
    }

    try {
      // Insert business
      await this.db
        .prepare(`
        INSERT INTO businesses (id, slug, public_url, name, category, status, timezone, current_version, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'active', 'UTC', 1, ?, ?)
      `)
        .bind(businessId, internalSlug, targetPublicUrl, input.name, input.category, now, now)
        .run();
    } catch (err) {
      await this.db
        .prepare("DELETE FROM business_url_aliases WHERE alias = ? AND business_id = ?")
        .bind(targetPublicUrl, businessId)
        .run()
        .catch(() => {});
      throw err;
    }

    // Insert config
    await this.insertConfigRow(businessId, 1, initialConfig, now);

    // Record version 1
    await this.recordVersion(businessId, 1, initialConfig, actor, "Initial business creation", now);

    // Audit log
    await this.logAudit({
      id: crypto.randomUUID(),
      businessId,
      actor,
      action: "business.create",
      details: {
        name: input.name,
        slug: internalSlug,
        publicUrl: targetPublicUrl,
        category: input.category,
        template: template.id,
      },
      createdAt: now,
    });

    const summary: BusinessSummary = {
      id: businessId,
      slug: internalSlug,
      publicUrl: targetPublicUrl,
      previousUrls: [],
      name: input.name,
      category: input.category,
      status: "active",
      timezone: "UTC",
      currentVersion: 1,
      createdAt: now,
      updatedAt: now,
    };

    this.cache.set(businessId, { summary, config: initialConfig, cachedAt: Date.now() });
    this.cache.set(internalSlug, { summary, config: initialConfig, cachedAt: Date.now() });
    this.cache.set(targetPublicUrl, { summary, config: initialConfig, cachedAt: Date.now() });

    return { business: summary, config: initialConfig };
  }

  async updatePublicUrl(
    idOrSlug: string,
    newRawAlias: string,
    actor = "admin",
    ipAddress?: string,
  ): Promise<{ business: BusinessSummary; previousUrl: string; newUrl: string; previousUrls: string[] }> {
    if (!this.db) throw new Error("Database not connected");
    await this.ensureSchema();

    const biz = await this.getBusiness(idOrSlug);
    if (!biz) throw new Error(`Business "${idOrSlug}" not found`);

    const check = await this.checkPublicUrlAvailability(newRawAlias, biz.id);
    if (!check.available) {
      throw new Error(check.message);
    }

    const newUrl = check.normalized;
    const previousUrl = biz.publicUrl || biz.slug;
    const now = new Date().toISOString();

    if (newUrl === previousUrl) {
      const previousUrls = await this.getPreviousUrls(biz.id);
      return { business: biz, previousUrl, newUrl, previousUrls };
    }

    // Ensure previous canonical alias is preserved in business_url_aliases as non-canonical
    await this.db
      .prepare(
        "INSERT OR IGNORE INTO business_url_aliases (alias, business_id, is_canonical, created_at, updated_at) VALUES (?, ?, 0, ?, ?)",
      )
      .bind(previousUrl, biz.id, now, now)
      .run();

    // Check if this business already owns the target alias (reverting to a previous alias)
    const ownedAlias = await this.db
      .prepare("SELECT business_id FROM business_url_aliases WHERE alias = ? LIMIT 1")
      .bind(newUrl)
      .first<{ business_id: string }>();

    if (ownedAlias) {
      if (ownedAlias.business_id !== biz.id) {
        throw new Error(`Public URL "${newUrl}" is already taken`);
      }
      await this.db
        .prepare("UPDATE business_url_aliases SET is_canonical = 0, updated_at = ? WHERE business_id = ?")
        .bind(now, biz.id)
        .run();
      await this.db
        .prepare("UPDATE business_url_aliases SET is_canonical = 1, updated_at = ? WHERE alias = ? AND business_id = ?")
        .bind(now, newUrl, biz.id)
        .run();
    } else {
      // Atomically claim the new alias first
      try {
        await this.db
          .prepare(
            "INSERT INTO business_url_aliases (alias, business_id, is_canonical, created_at, updated_at) VALUES (?, ?, 1, ?, ?)",
          )
          .bind(newUrl, biz.id, now, now)
          .run();
      } catch {
        throw new Error(`Public URL "${newUrl}" is already taken`);
      }
      await this.db
        .prepare("UPDATE business_url_aliases SET is_canonical = 0, updated_at = ? WHERE business_id = ? AND alias != ?")
        .bind(now, biz.id, newUrl)
        .run();
    }

    await this.db
      .prepare("UPDATE businesses SET public_url = ?, updated_at = ? WHERE id = ?")
      .bind(newUrl, now, biz.id)
      .run();

    this.invalidateCache(biz.id);
    this.invalidateCache(biz.slug);
    this.invalidateCache(previousUrl);
    this.invalidateCache(newUrl);

    await this.logAudit({
      id: crypto.randomUUID(),
      businessId: biz.id,
      actor,
      action: "business.public_url_updated",
      details: {
        previousUrl,
        newUrl,
      },
      ipAddress,
      createdAt: now,
    });

    const updated = (await this.getBusiness(biz.id))!;
    return {
      business: updated,
      previousUrl,
      newUrl,
      previousUrls: updated.previousUrls || [],
    };
  }

  async updateBusinessConfig(
    idOrSlug: string,
    rawInput: UpdateBusinessConfigInput,
    actor = "system",
  ): Promise<TenantConfig> {
    const input = UpdateBusinessConfigSchema.parse(rawInput);
    if (!this.db) throw new Error("Database not connected");

    const biz = await this.getBusiness(idOrSlug);
    if (!biz) throw new Error(`Business "${idOrSlug}" not found`);

    const currentConfig = await this.getBusinessConfig(biz.id);
    if (!currentConfig) throw new Error(`Configuration for "${biz.id}" not found`);

    const newVersion = biz.currentVersion + 1;
    const now = new Date().toISOString();

    // Merge config
    const updatedConfig: TenantConfig = {
      ...currentConfig,
      version: newVersion,
      identity: {
        ...currentConfig.identity,
        ...(input.identity || {}),
      },
      welcome: input.welcome || currentConfig.welcome,
      tiers: input.tiers || currentConfig.tiers,
      crm: input.crm ? { ...currentConfig.crm, ...input.crm } : currentConfig.crm,
      ai: input.ai ? { ...currentConfig.ai, ...input.ai } : currentConfig.ai,
      limits: input.limits ? { ...currentConfig.limits, ...input.limits } : currentConfig.limits,
    };

    // If name or slug updated
    if (input.name) updatedConfig.identity.name = input.name;
    const newName = input.name || biz.name;
    const newSlug = input.slug || biz.slug;
    const newStatus = input.status || biz.status;
    const newCategory = input.category || biz.category;
    const newTimezone = input.timezone || biz.timezone;

    if (input.slug && input.slug !== biz.slug) {
      const existing = await this.getBusiness(input.slug);
      if (existing && existing.id !== biz.id) {
        throw new Error(`Slug "${input.slug}" is already taken by another business`);
      }
    }

    // Update business table
    await this.db
      .prepare(`
      UPDATE businesses
      SET name = ?, slug = ?, status = ?, category = ?, timezone = ?, current_version = ?, updated_at = ?
      WHERE id = ?
    `)
      .bind(newName, newSlug, newStatus, newCategory, newTimezone, newVersion, now, biz.id)
      .run();

    // Update config row
    await this.updateConfigRow(biz.id, newVersion, updatedConfig, now);

    // Record version history
    const changeSummary = input.changeSummary || "Updated business settings";
    await this.recordVersion(biz.id, newVersion, updatedConfig, actor, changeSummary, now);

    // Audit log
    await this.logAudit({
      id: crypto.randomUUID(),
      businessId: biz.id,
      actor,
      action: "config.update",
      details: { version: newVersion, changeSummary },
      createdAt: now,
    });

    this.invalidateCache(biz.id);
    this.invalidateCache(biz.slug);

    return updatedConfig;
  }

  async setBusinessStatus(
    idOrSlug: string,
    status: BusinessStatus,
    actor = "system",
  ): Promise<BusinessSummary> {
    if (!this.db) throw new Error("Database not connected");
    const biz = await this.getBusiness(idOrSlug);
    if (!biz) throw new Error(`Business "${idOrSlug}" not found`);

    const now = new Date().toISOString();
    await this.db
      .prepare("UPDATE businesses SET status = ?, updated_at = ? WHERE id = ?")
      .bind(status, now, biz.id)
      .run();

    await this.logAudit({
      id: crypto.randomUUID(),
      businessId: biz.id,
      actor,
      action: `business.status.${status}`,
      details: { previousStatus: biz.status, newStatus: status },
      createdAt: now,
    });

    this.invalidateCache(biz.id);
    this.invalidateCache(biz.slug);

    return { ...biz, status, updatedAt: now };
  }

  async getConfigHistory(idOrSlug: string): Promise<ConfigVersionRecord[]> {
    if (!this.db) return [];
    const biz = await this.getBusiness(idOrSlug);
    if (!biz) return [];

    const stmt = this.db
      .prepare(
        "SELECT id, business_id AS businessId, version, config_json, changed_by AS changedBy, change_summary AS changeSummary, created_at AS createdAt FROM business_config_versions WHERE business_id = ? ORDER BY version DESC",
      )
      .bind(biz.id);
    const { results } = await stmt.all<{
      id: string;
      businessId: string;
      version: number;
      config_json: string;
      changedBy: string;
      changeSummary: string;
      createdAt: string;
    }>();

    return (results || []).map((r) => ({
      id: r.id,
      businessId: r.businessId,
      version: r.version,
      config: JSON.parse(r.config_json),
      changedBy: r.changedBy,
      changeSummary: r.changeSummary,
      createdAt: r.createdAt,
    }));
  }

  async rollbackConfig(
    idOrSlug: string,
    targetVersion: number,
    actor = "system",
  ): Promise<TenantConfig> {
    if (!this.db) throw new Error("Database not connected");
    const biz = await this.getBusiness(idOrSlug);
    if (!biz) throw new Error(`Business "${idOrSlug}" not found`);

    const stmt = this.db
      .prepare(
        "SELECT config_json FROM business_config_versions WHERE business_id = ? AND version = ? LIMIT 1",
      )
      .bind(biz.id, targetVersion);
    const found = await stmt.first<{ config_json: string }>();
    if (!found) throw new Error(`Version ${targetVersion} not found for business "${biz.id}"`);

    const targetConfig: TenantConfig = JSON.parse(found.config_json);
    const newVersion = biz.currentVersion + 1;
    const now = new Date().toISOString();
    targetConfig.version = newVersion;

    await this.db
      .prepare("UPDATE businesses SET current_version = ?, updated_at = ? WHERE id = ?")
      .bind(newVersion, now, biz.id)
      .run();
    await this.updateConfigRow(biz.id, newVersion, targetConfig, now);
    await this.recordVersion(
      biz.id,
      newVersion,
      targetConfig,
      actor,
      `Rollback to version ${targetVersion}`,
      now,
    );

    this.invalidateCache(biz.id);
    this.invalidateCache(biz.slug);

    return targetConfig;
  }

  async getAuditLogs(businessId?: string, limit = 50): Promise<AuditLogRecord[]> {
    if (!this.db) return [];
    await this.ensureSchema();
    let query =
      "SELECT id, business_id AS businessId, actor, action, details_json, ip_address AS ipAddress, created_at AS createdAt FROM audit_logs";
    const params: unknown[] = [];
    if (businessId) {
      query += " WHERE business_id = ?";
      params.push(businessId);
    }
    query += " ORDER BY created_at DESC LIMIT ?";
    params.push(limit);

    const stmt = this.db.prepare(query).bind(...params);
    const { results } = await stmt.all<{
      id: string;
      businessId: string;
      actor: string;
      action: string;
      details_json: string;
      ipAddress: string;
      createdAt: string;
    }>();

    return (results || []).map((r) => ({
      id: r.id,
      businessId: r.businessId,
      actor: r.actor,
      action: r.action,
      details: r.details_json ? JSON.parse(r.details_json) : undefined,
      ipAddress: r.ipAddress,
      createdAt: r.createdAt,
    }));
  }

  async logAudit(entry: AuditLogRecord): Promise<void> {
    if (!this.db) return;
    try {
      await this.db
        .prepare(`
        INSERT INTO audit_logs (id, business_id, actor, action, details_json, ip_address, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
        .bind(
          entry.id,
          entry.businessId || null,
          entry.actor,
          entry.action,
          entry.details ? JSON.stringify(entry.details) : null,
          entry.ipAddress || null,
          entry.createdAt,
        )
        .run();
    } catch (err) {
      console.warn("Failed to write audit log:", err);
    }
  }

  async saveDraft(draftId: string, step: number, data: Record<string, unknown>): Promise<void> {
    if (!this.db) return;
    await this.ensureSchema();
    const now = new Date().toISOString();
    await this.db
      .prepare(`
      INSERT INTO onboarding_drafts (draft_id, step, data_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(draft_id) DO UPDATE SET step = excluded.step, data_json = excluded.data_json, updated_at = excluded.updated_at
    `)
      .bind(draftId, step, JSON.stringify(data), now, now)
      .run();
  }

  async getDraft(draftId: string): Promise<{ step: number; data: Record<string, unknown> } | null> {
    if (!this.db) return null;
    await this.ensureSchema();
    const stmt = this.db
      .prepare("SELECT step, data_json FROM onboarding_drafts WHERE draft_id = ?")
      .bind(draftId);
    const res = await stmt.first<{ step: number; data_json: string }>();
    if (!res) return null;
    return { step: res.step, data: JSON.parse(res.data_json) };
  }

  async deleteDraft(draftId: string): Promise<void> {
    if (!this.db) return;
    await this.db.prepare("DELETE FROM onboarding_drafts WHERE draft_id = ?").bind(draftId).run();
  }

  private deserializeConfig(
    businessId: string,
    row: Record<string, unknown>,
    businessName = "",
  ): TenantConfig {
    return {
      businessId,
      version: Number(row.version || 1),
      mode: {
        isDemoMode: true,
        notice: "Configured Business Active Mode",
      },
      identity: {
        name: String(row.name || businessName || ""),
        tagline: String(row.tagline || ""),
        description: String(row.description || ""),
        websiteUrl: String(row.website_url || ""),
        logoUrl: row.logo_url ? String(row.logo_url) : undefined,
        currency: String(row.currency || "USD"),
        currencySymbol: String(row.currency_symbol || "$"),
        bookingUrl: String(row.booking_url || ""),
        humanEmail: String(row.human_email || ""),
        humanPhone: String(row.human_phone || ""),
        whatsappNumber: String(row.whatsapp_number || ""),
        whatsappSupportUrl: String(row.whatsapp_support_url || ""),
      },
      welcome: JSON.parse(String(row.welcome_json || '{"defaultMessage":"","campaignWelcome":{}}')),
      tiers: JSON.parse(String(row.tiers_json || "[]")),
      discounts: JSON.parse(String(row.discounts_json || "[]")),
      policies: JSON.parse(
        String(
          row.policies_json ||
            '{"trialPeriodDays":14,"moneyBackGuaranteeDays":14,"cancellationPolicy":"","setupFee":0,"dataPrivacyStatement":""}',
        ),
      ),
      faqs: JSON.parse(String(row.faqs_json || "[]")),
      qualification: JSON.parse(
        String(
          row.qualification_json ||
            '{"budgetRanges":[],"urgencyLevels":[],"needsCategories":[],"minScoreToQualify":50}',
        ),
      ),
      objections: JSON.parse(String(row.objections_json || "[]")),
      crm: {
        provider: (row.crm_provider as "sheets" | "local") || "sheets",
        spreadsheetId: row.google_sheet_id ? String(row.google_sheet_id) : undefined,
        leadsTab: String(row.leads_tab || "Leads"),
        eventsTab: String(row.events_tab || "Sales Events"),
        maxRows: Number(row.crm_max_rows || 1000),
      },
      ai: {
        provider: (row.ai_provider as "cloudflare" | "openai-compatible") || "cloudflare",
        model: String(row.ai_model || "@cf/zai-org/glm-4.7-flash"),
        baseUrl: row.ai_base_url ? String(row.ai_base_url) : undefined,
        fallbackEnabled: Boolean(row.ai_fallback_enabled ?? 1),
        maxConcurrency: Number(row.ai_max_concurrency || 5),
        queueTimeoutMs: Number(row.ai_queue_timeout_ms || 60000),
        callsPerDay: Number(row.ai_calls_per_day || 1000),
      },
      limits: {
        sessionsPerMinute: Number(row.sessions_per_minute || 60),
        messagesPerDay: Number(row.messages_per_day || 5000),
        syncBatchesPerMinute: Number(row.sync_batches_per_minute || 30),
      },
    };
  }

  private sanitizeLegacyRealEstateConfig(config: TenantConfig, bizName: string): TenantConfig {
    const cleanDefault = BUSINESS_TEMPLATES.real_estate.config;
    const next = { ...config };

    // Only replace exact inherited Apex Realty Group demo welcome copy
    if (next.welcome?.defaultMessage?.includes("Welcome to Apex Realty Group")) {
      next.welcome = {
        ...next.welcome,
        defaultMessage: `Welcome to ${bizName}! Looking for a residential home, luxury villa, or commercial property? Tell me your preferred location, budget, or property name and I can share verified photos, videos, and details.`,
      };
    }

    // Only replace exact inherited SaaS-style demo tiers ($2500/$7500/$15000/mo)
    const isLegacyDemoTiers =
      Array.isArray(next.tiers) &&
      next.tiers.some((t) => t.id === "starter_residence" && t.priceMonthly === 2500) &&
      next.tiers.some((t) => t.id === "commercial_portfolio" && t.priceMonthly === 15000);
    if (isLegacyDemoTiers) {
      next.tiers = cleanDefault.tiers;
    }

    // Only remove exact inherited CLOSING10 demo rebate
    if (
      Array.isArray(next.discounts) &&
      next.discounts.length === 1 &&
      next.discounts[0]?.code === "CLOSING10"
    ) {
      next.discounts = [];
    }

    // Clean legacy "Book Demo" phrasing from inherited FAQ
    if (Array.isArray(next.faqs)) {
      next.faqs = next.faqs.map((f) =>
        f.answer.includes("click 'Book Demo' above")
          ? {
              ...f,
              answer:
                "You can use our viewing request link or share your preferred date and contact details to request a private showing.",
            }
          : f,
      );
    }

    return next;
  }

  private async insertConfigRow(
    businessId: string,
    version: number,
    config: TenantConfig,
    updatedAt: string,
  ): Promise<void> {
    await this.db!.prepare(`
      INSERT INTO business_configs (
        business_id, version, tagline, description, website_url, logo_url,
        currency, currency_symbol, booking_url, human_email, human_phone,
        whatsapp_number, whatsapp_support_url, welcome_json, tiers_json,
        discounts_json, policies_json, faqs_json, qualification_json, objections_json,
        crm_provider, google_sheet_id, leads_tab, events_tab, crm_max_rows,
        ai_provider, ai_model, ai_base_url, ai_fallback_enabled, ai_calls_per_day,
        ai_max_concurrency, ai_queue_timeout_ms, sessions_per_minute,
        messages_per_day, sync_batches_per_minute, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?
      )
    `)
      .bind(
        businessId,
        version,
        config.identity.tagline,
        config.identity.description,
        config.identity.websiteUrl,
        config.identity.logoUrl || null,
        config.identity.currency,
        config.identity.currencySymbol,
        config.identity.bookingUrl,
        config.identity.humanEmail,
        config.identity.humanPhone,
        config.identity.whatsappNumber,
        config.identity.whatsappSupportUrl,
        JSON.stringify(config.welcome),
        JSON.stringify(config.tiers),
        JSON.stringify(config.discounts),
        JSON.stringify(config.policies),
        JSON.stringify(config.faqs),
        JSON.stringify(config.qualification),
        JSON.stringify(config.objections),
        config.crm.provider,
        config.crm.spreadsheetId || null,
        config.crm.leadsTab,
        config.crm.eventsTab,
        config.crm.maxRows,
        config.ai.provider,
        config.ai.model,
        config.ai.baseUrl || null,
        config.ai.fallbackEnabled ? 1 : 0,
        config.ai.callsPerDay,
        config.ai.maxConcurrency,
        config.ai.queueTimeoutMs,
        config.limits.sessionsPerMinute,
        config.limits.messagesPerDay,
        config.limits.syncBatchesPerMinute,
        updatedAt,
        updatedAt,
      )
      .run();
  }

  private async updateConfigRow(
    businessId: string,
    version: number,
    config: TenantConfig,
    updatedAt: string,
  ): Promise<void> {
    await this.db!.prepare(`
      UPDATE business_configs SET
        version = ?, tagline = ?, description = ?, website_url = ?, logo_url = ?,
        currency = ?, currency_symbol = ?, booking_url = ?, human_email = ?, human_phone = ?,
        whatsapp_number = ?, whatsapp_support_url = ?, welcome_json = ?, tiers_json = ?,
        discounts_json = ?, policies_json = ?, faqs_json = ?, qualification_json = ?, objections_json = ?,
        crm_provider = ?, google_sheet_id = ?, leads_tab = ?, events_tab = ?, crm_max_rows = ?,
        ai_provider = ?, ai_model = ?, ai_base_url = ?, ai_fallback_enabled = ?, ai_calls_per_day = ?,
        ai_max_concurrency = ?, ai_queue_timeout_ms = ?, sessions_per_minute = ?,
        messages_per_day = ?, sync_batches_per_minute = ?, updated_at = ?
      WHERE business_id = ?
    `)
      .bind(
        version,
        config.identity.tagline,
        config.identity.description,
        config.identity.websiteUrl,
        config.identity.logoUrl || null,
        config.identity.currency,
        config.identity.currencySymbol,
        config.identity.bookingUrl,
        config.identity.humanEmail,
        config.identity.humanPhone,
        config.identity.whatsappNumber,
        config.identity.whatsappSupportUrl,
        JSON.stringify(config.welcome),
        JSON.stringify(config.tiers),
        JSON.stringify(config.discounts),
        JSON.stringify(config.policies),
        JSON.stringify(config.faqs),
        JSON.stringify(config.qualification),
        JSON.stringify(config.objections),
        config.crm.provider,
        config.crm.spreadsheetId || null,
        config.crm.leadsTab,
        config.crm.eventsTab,
        config.crm.maxRows,
        config.ai.provider,
        config.ai.model,
        config.ai.baseUrl || null,
        config.ai.fallbackEnabled ? 1 : 0,
        config.ai.callsPerDay,
        config.ai.maxConcurrency,
        config.ai.queueTimeoutMs,
        config.limits.sessionsPerMinute,
        config.limits.messagesPerDay,
        config.limits.syncBatchesPerMinute,
        updatedAt,
        businessId,
      )
      .run();
  }

  private async recordVersion(
    businessId: string,
    version: number,
    config: TenantConfig,
    changedBy: string,
    changeSummary: string,
    createdAt: string,
  ): Promise<void> {
    await this.db!.prepare(`
      INSERT INTO business_config_versions (id, business_id, version, config_json, changed_by, change_summary, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
      .bind(
        crypto.randomUUID(),
        businessId,
        version,
        JSON.stringify(config),
        changedBy,
        changeSummary,
        createdAt,
      )
      .run();
  }
}
