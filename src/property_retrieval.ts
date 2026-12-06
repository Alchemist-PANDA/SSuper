/**
 * Unified Intelligent Property & Media Library — Data Service & Hybrid Retrieval Engine
 *
 * - Stores properties and media metadata in Cloudflare D1 (strictly tenant-isolated).
 * - Suggests lightweight tags from normalized filenames/captions without a separate vision model.
 * - Hybrid deterministic + contextual retrieval supporting English, Urdu, Roman Urdu,
 *   aliases, misspellings, structured filters, and conversation-aware property memory.
 */

import MiniSearch from "minisearch";
import type { D1Like } from "./tenant_registry";
import type { AllowedMediaKind } from "./media_storage";

export const MEDIA_TAG_CATEGORIES = [
  "exterior",
  "living_room",
  "bedroom",
  "master_bedroom",
  "bathroom",
  "kitchen",
  "balcony",
  "swimming_pool",
  "garden",
  "parking",
  "interior",
  "amenities",
  "floor_plan",
  "property_tour",
  "brochure",
  "other",
] as const;

export type MediaTagCategory = (typeof MEDIA_TAG_CATEGORIES)[number];

export interface PropertyRecord {
  id: string;
  businessId: string;
  name: string;
  aliases: string[];
  keywords: string[];
  description: string;
  location: string;
  address: string;
  propertyType: string;
  price: number | null;
  currency: string;
  bedrooms: number | null;
  bathrooms: number | null;
  areaSqft: number | null;
  amenities: string[];
  availabilityStatus: "available" | "reserved" | "sold" | "rented" | "off_market";
  publishStatus: "draft" | "published" | "archived";
  coverMediaId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PropertyMediaRecord {
  id: string;
  businessId: string;
  propertyId: string;
  mediaType: AllowedMediaKind;
  storageKind: "r2" | "external";
  r2ObjectKey: string | null;
  externalUrl: string | null;
  filename: string;
  caption: string;
  tags: string[];
  mimeType: string;
  fileSize: number;
  thumbnailUrl: string | null;
  displayOrder: number;
  isCustomerVisible: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PropertyConversationMemory {
  currentPropertyId?: string;
  recentPropertyIds: string[];
  displayedMediaIds: string[];
  rejectedPropertyIds?: string[];
  statedBudget?: { amount: number; currency?: string };
  statedRequirements?: string[];
}

export interface ChatMediaAttachment {
  type: "property_card" | "image_gallery" | "video" | "document" | "brochure" | "floor_plan";
  propertyId: string;
  propertyName: string;
  location?: string;
  priceLabel?: string;
  bedrooms?: number | null;
  bathrooms?: number | null;
  areaSqft?: number | null;
  availabilityStatus?: string;
  coverUrl?: string;
  hasVideo?: boolean;
  hasBrochure?: boolean;
  hasMorePhotos?: boolean;
  mediaId?: string;
  url?: string;
  thumbnailUrl?: string;
  fileSize?: number;
  mimeType?: string;
  filename?: string;
  caption?: string;
  items?: {
    mediaId: string;
    url: string;
    thumbnailUrl?: string;
    caption?: string;
    tags: string[];
    mimeType: string;
  }[];
}

export const PROPERTY_MEDIA_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS properties (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  name TEXT NOT NULL,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  keywords_json TEXT NOT NULL DEFAULT '[]',
  description TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  property_type TEXT NOT NULL DEFAULT 'residential',
  price REAL,
  currency TEXT NOT NULL DEFAULT 'USD',
  bedrooms INTEGER,
  bathrooms INTEGER,
  area_sqft REAL,
  amenities_json TEXT NOT NULL DEFAULT '[]',
  availability_status TEXT NOT NULL DEFAULT 'available',
  publish_status TEXT NOT NULL DEFAULT 'published',
  cover_media_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_properties_biz_status ON properties(business_id, publish_status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_properties_biz_type_price ON properties(business_id, property_type, price);
CREATE TABLE IF NOT EXISTS property_media (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  property_id TEXT NOT NULL,
  media_type TEXT NOT NULL,
  storage_kind TEXT NOT NULL DEFAULT 'r2',
  r2_object_key TEXT,
  external_url TEXT,
  filename TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0,
  thumbnail_url TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_customer_visible INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_property_media_biz_prop ON property_media(business_id, property_id, display_order ASC);
CREATE INDEX IF NOT EXISTS idx_property_media_vis ON property_media(business_id, property_id, is_customer_visible, media_type);
`;

function safeParseArray(json: unknown): string[] {
  if (typeof json !== "string") return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

const TAG_FILENAME_RULES: { tag: MediaTagCategory; patterns: RegExp[] }[] = [
  { tag: "master_bedroom", patterns: [/master[\s_-]*bed/i, /master[\s_-]*suite/i] },
  { tag: "bedroom", patterns: [/bed[\s_-]*room/i, /\bbed\d*\b/i, /\bkamra\b/i] },
  { tag: "living_room", patterns: [/living[\s_-]*room/i, /\blounge\b/i, /\bdrawing\b/i, /\bhall\b/i] },
  { tag: "swimming_pool", patterns: [/pool/i, /swimming/i] },
  { tag: "floor_plan", patterns: [/floor[\s_-]*plan/i, /\blayout\b/i, /\bnaksha\b/i, /\bblueprint\b/i] },
  { tag: "property_tour", patterns: [/tour/i, /walkthrough/i, /drone/i] },
  { tag: "brochure", patterns: [/brochure/i, /flyer/i, /factsheet/i, /catalog/i] },
  { tag: "exterior", patterns: [/exterior/i, /\bfront\b/i, /facade/i, /outside/i, /elevation/i] },
  { tag: "kitchen", patterns: [/kitchen/i] },
  { tag: "bathroom", patterns: [/bath/i, /washroom/i, /ensuite/i] },
  { tag: "balcony", patterns: [/balcony/i, /terrace/i, /patio/i] },
  { tag: "garden", patterns: [/garden/i, /lawn/i, /yard/i] },
  { tag: "parking", patterns: [/parking/i, /garage/i] },
  { tag: "interior", patterns: [/interior/i, /lobby/i, /foyer/i, /dining/i] },
  { tag: "amenities", patterns: [/amenit/i, /\bgym\b/i, /spa/i, /club/i] },
];

/**
 * Suggests lightweight media tags strictly from normalized filename and caption.
 * Never invents image contents when metadata is generic (e.g. IMG_2026.webp).
 */
export function suggestMediaTags(
  filename: string,
  caption = "",
  mediaType?: string,
): MediaTagCategory[] {
  const combined = `${filename} ${caption}`.toLowerCase();
  const matched = new Set<MediaTagCategory>();

  for (const rule of TAG_FILENAME_RULES) {
    if (rule.patterns.some((rx) => rx.test(combined))) {
      matched.add(rule.tag);
    }
  }
  if (mediaType === "floor_plan") matched.add("floor_plan");
  if (mediaType === "brochure") matched.add("brochure");
  if (mediaType === "video" && matched.size === 0 && /tour|walkthrough|video/i.test(combined)) {
    matched.add("property_tour");
  }

  return Array.from(matched);
}

export class PropertyMediaService {
  private schemaReady = false;

  constructor(private db: D1Like) {}

  async ensureSchema(): Promise<void> {
    if (this.schemaReady) return;
    const stmts = PROPERTY_MEDIA_SCHEMA_SQL.split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const s of stmts) {
      await this.db.prepare(s).run();
    }
    this.schemaReady = true;
  }

  private mapProperty(row: Record<string, unknown>): PropertyRecord {
    return {
      id: String(row.id),
      businessId: String(row.business_id),
      name: String(row.name),
      aliases: safeParseArray(row.aliases_json),
      keywords: safeParseArray(row.keywords_json),
      description: String(row.description || ""),
      location: String(row.location || ""),
      address: String(row.address || ""),
      propertyType: String(row.property_type || "residential"),
      price: row.price === null || row.price === undefined ? null : Number(row.price),
      currency: String(row.currency || "USD"),
      bedrooms: row.bedrooms === null || row.bedrooms === undefined ? null : Number(row.bedrooms),
      bathrooms: row.bathrooms === null || row.bathrooms === undefined ? null : Number(row.bathrooms),
      areaSqft: row.area_sqft === null || row.area_sqft === undefined ? null : Number(row.area_sqft),
      amenities: safeParseArray(row.amenities_json),
      availabilityStatus: (row.availability_status as PropertyRecord["availabilityStatus"]) || "available",
      publishStatus: (row.publish_status as PropertyRecord["publishStatus"]) || "published",
      coverMediaId: row.cover_media_id ? String(row.cover_media_id) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapMedia(row: Record<string, unknown>): PropertyMediaRecord {
    return {
      id: String(row.id),
      businessId: String(row.business_id),
      propertyId: String(row.property_id),
      mediaType: String(row.media_type) as AllowedMediaKind,
      storageKind: (row.storage_kind as "r2" | "external") || "r2",
      r2ObjectKey: row.r2_object_key ? String(row.r2_object_key) : null,
      externalUrl: row.external_url ? String(row.external_url) : null,
      filename: String(row.filename),
      caption: String(row.caption || ""),
      tags: safeParseArray(row.tags_json),
      mimeType: String(row.mime_type),
      fileSize: Number(row.file_size || 0),
      thumbnailUrl: row.thumbnail_url ? String(row.thumbnail_url) : null,
      displayOrder: Number(row.display_order || 0),
      isCustomerVisible: Number(row.is_customer_visible) !== 0,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async createProperty(
    businessId: string,
    input: Partial<Omit<PropertyRecord, "id" | "businessId" | "createdAt" | "updatedAt">> & {
      name: string;
    },
  ): Promise<PropertyRecord> {
    await this.ensureSchema();
    const id = `prop_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO properties (
          id, business_id, name, aliases_json, keywords_json, description, location, address,
          property_type, price, currency, bedrooms, bathrooms, area_sqft, amenities_json,
          availability_status, publish_status, cover_media_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        businessId,
        input.name.trim(),
        JSON.stringify(input.aliases || []),
        JSON.stringify(input.keywords || []),
        input.description || "",
        input.location || "",
        input.address || "",
        input.propertyType || "residential",
        input.price ?? null,
        input.currency || "USD",
        input.bedrooms ?? null,
        input.bathrooms ?? null,
        input.areaSqft ?? null,
        JSON.stringify(input.amenities || []),
        input.availabilityStatus || "available",
        input.publishStatus || "published",
        input.coverMediaId || null,
        now,
        now,
      )
      .run();

    return (await this.getProperty(businessId, id))!;
  }

  async getProperty(businessId: string, propertyId: string): Promise<PropertyRecord | null> {
    await this.ensureSchema();
    const row = await this.db
      .prepare("SELECT * FROM properties WHERE id = ? AND business_id = ? LIMIT 1")
      .bind(propertyId, businessId)
      .first<Record<string, unknown>>();
    return row ? this.mapProperty(row) : null;
  }

  async listProperties(
    businessId: string,
    filter?: { publishStatus?: string; search?: string; limit?: number },
  ): Promise<PropertyRecord[]> {
    await this.ensureSchema();
    let sql = "SELECT * FROM properties WHERE business_id = ?";
    const params: unknown[] = [businessId];
    if (filter?.publishStatus && filter.publishStatus !== "all") {
      sql += " AND publish_status = ?";
      params.push(filter.publishStatus);
    }
    if (filter?.search) {
      const like = `%${filter.search.trim()}%`;
      sql +=
        " AND (name LIKE ? OR aliases_json LIKE ? OR keywords_json LIKE ? OR location LIKE ? OR description LIKE ?)";
      params.push(like, like, like, like, like);
    }
    sql += " ORDER BY updated_at DESC LIMIT ?";
    params.push(filter?.limit ?? 100);

    const { results } = await this.db.prepare(sql).bind(...params).all<Record<string, unknown>>();
    return (results || []).map((r) => this.mapProperty(r));
  }

  async updateProperty(
    businessId: string,
    propertyId: string,
    updates: Partial<Omit<PropertyRecord, "id" | "businessId" | "createdAt" | "updatedAt">>,
  ): Promise<PropertyRecord | null> {
    const existing = await this.getProperty(businessId, propertyId);
    if (!existing) return null;

    const now = new Date().toISOString();
    await this.db
      .prepare(
        `UPDATE properties SET
          name = ?, aliases_json = ?, keywords_json = ?, description = ?, location = ?, address = ?,
          property_type = ?, price = ?, currency = ?, bedrooms = ?, bathrooms = ?, area_sqft = ?,
          amenities_json = ?, availability_status = ?, publish_status = ?, cover_media_id = ?, updated_at = ?
         WHERE id = ? AND business_id = ?`,
      )
      .bind(
        updates.name !== undefined ? updates.name.trim() : existing.name,
        JSON.stringify(updates.aliases ?? existing.aliases),
        JSON.stringify(updates.keywords ?? existing.keywords),
        updates.description ?? existing.description,
        updates.location ?? existing.location,
        updates.address ?? existing.address,
        updates.propertyType ?? existing.propertyType,
        updates.price !== undefined ? updates.price : existing.price,
        updates.currency ?? existing.currency,
        updates.bedrooms !== undefined ? updates.bedrooms : existing.bedrooms,
        updates.bathrooms !== undefined ? updates.bathrooms : existing.bathrooms,
        updates.areaSqft !== undefined ? updates.areaSqft : existing.areaSqft,
        JSON.stringify(updates.amenities ?? existing.amenities),
        updates.availabilityStatus ?? existing.availabilityStatus,
        updates.publishStatus ?? existing.publishStatus,
        updates.coverMediaId !== undefined ? updates.coverMediaId : existing.coverMediaId,
        now,
        propertyId,
        businessId,
      )
      .run();

    return await this.getProperty(businessId, propertyId);
  }

  async deleteProperty(businessId: string, propertyId: string): Promise<boolean> {
    await this.ensureSchema();
    await this.db
      .prepare("DELETE FROM property_media WHERE business_id = ? AND property_id = ?")
      .bind(businessId, propertyId)
      .run();
    const res = await this.db
      .prepare("DELETE FROM properties WHERE business_id = ? AND id = ?")
      .bind(businessId, propertyId)
      .run();
    return Number((res.meta as { changes?: number } | undefined)?.changes ?? 0) > 0;
  }

  async addMediaRecord(input: {
    id?: string;
    businessId: string;
    propertyId: string;
    mediaType: AllowedMediaKind;
    storageKind: "r2" | "external";
    r2ObjectKey?: string | null;
    externalUrl?: string | null;
    filename: string;
    caption?: string;
    tags?: string[];
    mimeType: string;
    fileSize: number;
    thumbnailUrl?: string | null;
    displayOrder?: number;
    isCustomerVisible?: boolean;
  }): Promise<PropertyMediaRecord> {
    await this.ensureSchema();
    const id = input.id || `med_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const now = new Date().toISOString();
    const tags =
      input.tags && input.tags.length > 0
        ? input.tags
        : suggestMediaTags(input.filename, input.caption || "", input.mediaType);

    let order = input.displayOrder;
    if (order === undefined) {
      const row = await this.db
        .prepare("SELECT COALESCE(MAX(display_order), -1) + 1 AS next_order FROM property_media WHERE business_id = ? AND property_id = ?")
        .bind(input.businessId, input.propertyId)
        .first<{ next_order: number }>();
      order = Number(row?.next_order ?? 0);
    }

    await this.db
      .prepare(
        `INSERT INTO property_media (
          id, business_id, property_id, media_type, storage_kind, r2_object_key, external_url,
          filename, caption, tags_json, mime_type, file_size, thumbnail_url, display_order,
          is_customer_visible, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        input.businessId,
        input.propertyId,
        input.mediaType,
        input.storageKind,
        input.r2ObjectKey ?? null,
        input.externalUrl ?? null,
        input.filename,
        input.caption || "",
        JSON.stringify(tags),
        input.mimeType,
        input.fileSize,
        input.thumbnailUrl ?? null,
        order,
        input.isCustomerVisible === false ? 0 : 1,
        now,
        now,
      )
      .run();

    return (await this.getMediaRecord(input.businessId, id))!;
  }

  async getMediaRecord(businessId: string, mediaId: string): Promise<PropertyMediaRecord | null> {
    await this.ensureSchema();
    const row = await this.db
      .prepare("SELECT * FROM property_media WHERE id = ? AND business_id = ? LIMIT 1")
      .bind(mediaId, businessId)
      .first<Record<string, unknown>>();
    return row ? this.mapMedia(row) : null;
  }

  async listMediaForProperty(
    businessId: string,
    propertyId: string,
    onlyCustomerVisible = false,
  ): Promise<PropertyMediaRecord[]> {
    await this.ensureSchema();
    const sql = onlyCustomerVisible
      ? "SELECT * FROM property_media WHERE business_id = ? AND property_id = ? AND is_customer_visible = 1 ORDER BY display_order ASC, created_at ASC"
      : "SELECT * FROM property_media WHERE business_id = ? AND property_id = ? ORDER BY display_order ASC, created_at ASC";
    const { results } = await this.db
      .prepare(sql)
      .bind(businessId, propertyId)
      .all<Record<string, unknown>>();
    return (results || []).map((r) => this.mapMedia(r));
  }

  async updateMediaRecord(
    businessId: string,
    mediaId: string,
    updates: Partial<{
      caption: string;
      tags: string[];
      mediaType: AllowedMediaKind;
      displayOrder: number;
      isCustomerVisible: boolean;
    }>,
  ): Promise<PropertyMediaRecord | null> {
    const existing = await this.getMediaRecord(businessId, mediaId);
    if (!existing) return null;
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `UPDATE property_media
         SET caption = ?, tags_json = ?, media_type = ?, display_order = ?, is_customer_visible = ?, updated_at = ?
         WHERE id = ? AND business_id = ?`,
      )
      .bind(
        updates.caption ?? existing.caption,
        JSON.stringify(updates.tags ?? existing.tags),
        updates.mediaType ?? existing.mediaType,
        updates.displayOrder ?? existing.displayOrder,
        updates.isCustomerVisible === undefined
          ? existing.isCustomerVisible
            ? 1
            : 0
          : updates.isCustomerVisible
            ? 1
            : 0,
        now,
        mediaId,
        businessId,
      )
      .run();
    return await this.getMediaRecord(businessId, mediaId);
  }

  async reorderMedia(businessId: string, propertyId: string, orderedIds: string[]): Promise<void> {
    await this.ensureSchema();
    const now = new Date().toISOString();
    for (let i = 0; i < orderedIds.length; i++) {
      await this.db
        .prepare(
          "UPDATE property_media SET display_order = ?, updated_at = ? WHERE id = ? AND business_id = ? AND property_id = ?",
        )
        .bind(i, now, orderedIds[i], businessId, propertyId)
        .run();
    }
  }

  async deleteMediaRecord(businessId: string, mediaId: string): Promise<PropertyMediaRecord | null> {
    const existing = await this.getMediaRecord(businessId, mediaId);
    if (!existing) return null;
    await this.db
      .prepare("DELETE FROM property_media WHERE id = ? AND business_id = ?")
      .bind(mediaId, businessId)
      .run();
    return existing;
  }
}

// ============================================================
// HYBRID PROPERTY & MEDIA RETRIEVAL ENGINE
// ============================================================

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function boundedLevenshtein(a: string, b: string, maxDist = 2): number {
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[b.length];
}

const STOP_WORDS = new Set([
  "show", "me", "send", "give", "get", "the", "a", "an", "of", "for", "in", "to", "its", "this",
  "that", "more", "all", "available", "information", "details", "please", "can", "you", "have",
  "do", "ki", "ka", "ke", "ko", "bhejo", "dikhao", "wale", "wali", "ghar", "house", "property",
  "properties", "pics", "pictures", "photos", "images", "video", "videos", "floor", "plan",
  "brochure", "under", "below", "with", "and", "or", "i", "like", "much", "does", "it", "cost",
]);

interface ParsedQueryIntent {
  wantsImages: boolean;
  wantsAllPictures: boolean;
  wantsVideo: boolean;
  wantsFloorPlan: boolean;
  wantsBrochure: boolean;
  wantsAllInfo: boolean;
  wantsMore: boolean;
  wantsCost: boolean;
  wantsSpecs: boolean;
  wantsVisit: boolean;
  requestedTags: MediaTagCategory[];
  ordinalIndex: number | null; // 0-based (first=0, second=1, third=2)
  hasContextualPronoun: boolean;
  maxPrice: number | null;
  minBedrooms: number | null;
  propertyTypeFilter: string | null;
  searchTokens: string[];
  normalizedQuery: string;
}

export function parsePropertyQueryIntent(message: string): ParsedQueryIntent {
  const norm = normalizeText(message);
  const words = norm.split(" ").filter(Boolean);

  const wantsImages =
    /\b(pic|pics|picture|pictures|photo|photos|image|images|tasveer|tasveerein|gallery|photos?|dikhao|bhejo)\b/.test(
      norm,
    );
  const wantsAllPictures =
    /\b(all\s+(?:the\s+)?(?:available\s+)?(?:pics|pictures|photos|images)|every\s+(?:pic|picture|photo|image)|same\s+(?:pics|pictures|photos|images)\s+again|show\s+(?:them|those|the\s+(?:pics|pictures|photos|images))\s+again)\b/.test(
      norm,
    );
  const wantsVideo = /\b(video|videos|tour|walkthrough|clip)\b/.test(norm);
  const wantsFloorPlan = /\b(floor\s*plan|floorplan|layout|naksha|blueprint)\b/.test(norm);
  const wantsBrochure = /\b(brochure|pdf|document|factsheet|flyer)\b/.test(norm);
  const wantsAllInfo = /\b(all.*information|full details|everything|complete details|send all)\b/.test(
    norm,
  );
  const wantsMore =
    /\b(more\s+(pics|pictures|photos|images)|other\s+(pics|pictures|photos|images)|different\s+(pics|pictures|photos|images)|unseen\s+(pics|pictures|photos|images)|more\b)\b/.test(
      norm,
    );
  const wantsCost = /\b(how much|price|cost|kitne|qeemat)\b/.test(norm);
  const wantsSpecs = /\b(how many|bedroom|bedrooms|bhk|bathroom|bathrooms|bath|area|sqft|sq\s*ft|square\s*feet|size|where\s+is|location)\b/.test(
    norm,
  );
  const wantsVisit = /\b(visit|viewing|tour|book.*viewing|schedule.*visit|arrange.*viewing|arrange.*visit|site\s+visit|appointment)\b/.test(
    norm,
  );

  const requestedTags: MediaTagCategory[] = [];
  const isPureDocOrVideoQuery = (wantsVideo || wantsFloorPlan || wantsBrochure) && !wantsImages && !wantsAllPictures;
  for (const rule of TAG_FILENAME_RULES) {
    if (isPureDocOrVideoQuery && (rule.tag === "property_tour" || rule.tag === "floor_plan" || rule.tag === "brochure")) {
      continue;
    }
    if (rule.patterns.some((rx) => rx.test(norm))) {
      requestedTags.push(rule.tag);
    }
  }
  const addTag = (tag: MediaTagCategory) => {
    if (!requestedTags.includes(tag)) requestedTags.push(tag);
  };
  if (/\b(cook|cooking|chef|meal|culinary)\b/.test(norm)) addTag("kitchen");
  if (/\b(evenings?|hang\s*out|relax|gather|family\s+time|lounge)\b/.test(norm)) {
    addTag("living_room");
    addTag("garden");
  }
  if (/\b(outdoor|outside|yard|patio|bbq|fresh\s+air)\b/.test(norm)) {
    addTag("garden");
    addTag("swimming_pool");
    addTag("exterior");
  }
  if (/\b(park\s*(?:the|my|our)?\s*car|garage|driveway|cars?)\b/.test(norm)) addTag("parking");

  let ordinalIndex: number | null = null;
  if (/\b(first|1st)\b/.test(norm)) ordinalIndex = 0;
  else if (/\b(second|2nd)\b/.test(norm)) ordinalIndex = 1;
  else if (/\b(third|3rd)\b/.test(norm)) ordinalIndex = 2;

  const hasContextualPronoun =
    /\b(it|its|that|this|the property|that mansion|that villa|that house|that apartment)\b/.test(norm) ||
    ordinalIndex !== null ||
    wantsMore;

  // Budget parsing: "under AED 2 million", "under 500k", "below 1.5m"
  let maxPrice: number | null = null;
  const priceMatch = norm.match(
    /(?:under|below|max|upto|up to|less than)\s*(?:usd|aed|eur|gbp|pkr|inr)?\s*(\d+(?:\.\d+)?)\s*(million|m|k|thousand|lakh|crore)?/i,
  );
  if (priceMatch) {
    let val = Number(priceMatch[1]);
    const unit = (priceMatch[2] || "").toLowerCase();
    if (unit === "million" || unit === "m") val *= 1_000_000;
    else if (unit === "k" || unit === "thousand") val *= 1_000;
    else if (unit === "lakh") val *= 100_000;
    else if (unit === "crore") val *= 10_000_000;
    if (Number.isFinite(val) && val > 0) maxPrice = val;
  }

  // Bedrooms parsing: "3 bedroom", "three bedroom", "3bhk", "3 bed"
  let minBedrooms: number | null = null;
  const wordNumMap: Record<string, number> = {
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  };
  const bedWordMatch = norm.match(/\b(one|two|three|four|five|six)\s*(?:bed|bedroom|bedrooms|bhk)\b/);
  const bedDigitMatch = norm.match(/\b(\d+)\s*(?:bed|bedroom|bedrooms|bhk)\b/);
  if (bedDigitMatch) minBedrooms = Number(bedDigitMatch[1]);
  else if (bedWordMatch) minBedrooms = wordNumMap[bedWordMatch[1]];

  let propertyTypeFilter: string | null = null;
  if (/\b(villa|villas)\b/.test(norm)) propertyTypeFilter = "villa";
  else if (/\b(apartment|apartments|flat|flats)\b/.test(norm)) propertyTypeFilter = "apartment";
  else if (/\b(penthouse|penthouses)\b/.test(norm)) propertyTypeFilter = "penthouse";
  else if (/\b(mansion|mansions)\b/.test(norm)) propertyTypeFilter = "mansion";

  const searchTokens = words.filter((w) => w.length >= 2 && !STOP_WORDS.has(w));

  return {
    wantsImages,
    wantsAllPictures,
    wantsVideo,
    wantsFloorPlan,
    wantsBrochure,
    wantsAllInfo,
    wantsMore,
    wantsCost,
    wantsSpecs,
    wantsVisit,
    requestedTags,
    ordinalIndex,
    hasContextualPronoun,
    maxPrice,
    minBedrooms,
    propertyTypeFilter,
    searchTokens,
    normalizedQuery: norm,
  };
}

function scorePropertyMatch(prop: PropertyRecord, intent: ParsedQueryIntent): number {
  const normName = normalizeText(prop.name);
  const normAliases = prop.aliases.map(normalizeText).filter(Boolean);
  const normKeywords = prop.keywords.map(normalizeText).filter(Boolean);
  const normLoc = normalizeText(`${prop.location} ${prop.address}`);
  const normType = normalizeText(prop.propertyType);
  const hayTokens = new Set(
    normalizeText(`${prop.name} ${prop.aliases.join(" ")} ${prop.keywords.join(" ")} ${prop.location}`)
      .split(" ")
      .filter((t) => t.length >= 2),
  );

  let score = 0;
  if (normName && intent.normalizedQuery.includes(normName)) score += 100;
  for (const alias of normAliases) {
    if (alias && intent.normalizedQuery.includes(alias)) score += 90;
  }

  for (const tok of intent.searchTokens) {
    if (normName.includes(tok)) score += 25;
    if (normAliases.some((a) => a.includes(tok))) score += 22;
    if (normKeywords.some((k) => k.includes(tok))) score += 15;
    if (normLoc.includes(tok)) score += 15;
    if (normType.includes(tok)) score += 10;

    // Bounded typo-tolerant matching
    if (tok.length >= 4) {
      for (const h of hayTokens) {
        if (h.length >= 4 && boundedLevenshtein(tok, h, 2) <= 2) {
          score += 12;
          break;
        }
      }
    }
  }

  // Structured filter scoring
  if (intent.maxPrice !== null) {
    if (prop.price !== null && prop.price <= intent.maxPrice) score += 20;
    else if (prop.price !== null && prop.price > intent.maxPrice) score -= 50;
  }
  if (intent.minBedrooms !== null) {
    if (prop.bedrooms !== null && prop.bedrooms >= intent.minBedrooms) score += 20;
    else if (prop.bedrooms !== null && prop.bedrooms < intent.minBedrooms) score -= 40;
  }
  if (intent.propertyTypeFilter) {
    if (normType.includes(intent.propertyTypeFilter)) score += 20;
  }

  return score;
}

export function buildMediaServingUrl(businessId: string, media: PropertyMediaRecord): string {
  if (media.storageKind === "external" && media.externalUrl) {
    return media.externalUrl;
  }
  return `/api/b/${encodeURIComponent(businessId)}/media/${encodeURIComponent(media.id)}`;
}

const GENERIC_TYPE_OR_SPEC_TOKENS = new Set([
  "villa", "villas", "apartment", "apartments", "flat", "flats", "penthouse", "penthouses",
  "mansion", "mansions", "commercial", "office", "home", "homes", "studio", "residence",
  "property", "properties", "listing", "listings", "unit", "units", "house", "houses",
  "bed", "bedroom", "bedrooms", "bhk", "bath", "bathroom", "bathrooms", "pool", "swimming",
  "kitchen", "garden", "balcony", "parking", "exterior", "interior", "master", "suite",
  "one", "two", "three", "four", "five", "six", "usd", "aed", "eur", "gbp", "pkr", "inr",
  "million", "thousand", "lakh", "crore", "dubai", "mumbai", "abu", "dhabi", "under", "below",
  "similar", "cheaper", "budget", "matching", "plz", "please", "with", "without", "nonexistent",
  // Common media & conversational verbs/nouns across EN/ES/Roman-Urdu
  "photo", "photos", "picture", "pictures", "pic", "pics", "image", "images", "img",
  "video", "videos", "tour", "walkthrough", "clip", "reel", "play", "watch",
  "brochure", "pdf", "flyer", "factsheet", "document", "download", "floorplan", "floor", "plan", "layout",
  "fotos", "tienen", "ver", "quiero", "mostrar", "muestra", "casa", "departamento",
  "naksha", "tasveerein", "tasveer", "qeemat", "kitni", "mujhe", "mein", "dikhao", "bhejo", "chahiye",
  "any", "does", "much", "cost", "price", "have", "has", "which", "available",
  "suggest", "family", "recommend", "best", "good", "great", "nice", "luxury", "sale", "here", "buy", "rent", "looking",
  "how", "many", "area", "sqft", "size", "location", "where", "about", "what", "tell",
]);

function hasSpecificPropertyMatch(prop: PropertyRecord, intent: ParsedQueryIntent): boolean {
  const normName = normalizeText(prop.name);
  const normAliases = prop.aliases.map((a) => normalizeText(a)).filter(Boolean);
  const normKeywords = prop.keywords.map((k) => normalizeText(k)).filter(Boolean);
  const normLoc = normalizeText(prop.location);

  if (normName && intent.normalizedQuery.includes(normName)) return true;
  if (normAliases.some((a) => a && intent.normalizedQuery.includes(a))) return true;

  for (const tok of intent.searchTokens) {
    if (GENERIC_TYPE_OR_SPEC_TOKENS.has(tok)) continue;
    if (normName.includes(tok) || normAliases.some((a) => a.includes(tok))) return true;
    if (normKeywords.some((k) => k.includes(tok)) || normLoc.includes(tok)) return true;
  }
  return false;
}

function hasUnmatchedSpecificToken(tokens: string[], properties: PropertyRecord[]): boolean {
  const hay = normalizeText(
    properties
      .map((p) => `${p.name} ${p.aliases.join(" ")} ${p.keywords.join(" ")} ${p.location}`)
      .join(" "),
  );
  for (const t of tokens) {
    if (t.length < 3 || /^\d+$/.test(t) || GENERIC_TYPE_OR_SPEC_TOKENS.has(t)) continue;
    if (!hay.includes(t)) {
      // Check bounded typo tolerance before declaring unmatched
      const hayWords = hay.split(" ").filter((w) => w.length >= 4);
      const fuzzyMatch = t.length >= 4 && hayWords.some((w) => boundedLevenshtein(t, w, 2) <= 2);
      if (!fuzzyMatch) return true;
    }
  }
  return false;
}

export async function retrievePropertyResponse(params: {
  db: D1Like;
  businessId: string;
  message: string;
  memory?: PropertyConversationMemory;
}): Promise<{
  handled: boolean;
  replyText: string;
  attachments: ChatMediaAttachment[];
  updatedMemory: PropertyConversationMemory;
  matchedPropertyIds: string[];
  ambiguous?: boolean;
}> {
  const service = new PropertyMediaService(params.db);
  const allProps = await service.listProperties(params.businessId, {
    publishStatus: "all",
    limit: 100,
  });
  const published = allProps.filter(
    (p) => p.publishStatus === "published" && p.availabilityStatus === "available",
  );

  const memory: PropertyConversationMemory = {
    currentPropertyId: params.memory?.currentPropertyId,
    recentPropertyIds: [...(params.memory?.recentPropertyIds || [])],
    displayedMediaIds: [...(params.memory?.displayedMediaIds || [])],
    rejectedPropertyIds: [...(params.memory?.rejectedPropertyIds || [])],
    statedBudget: params.memory?.statedBudget,
    statedRequirements: [...(params.memory?.statedRequirements || [])],
  };
  const rejectedSet = new Set(memory.rejectedPropertyIds || []);

  const intent = parsePropertyQueryIntent(params.message);
  if (intent.maxPrice !== null) {
    memory.statedBudget = { amount: intent.maxPrice };
  }

  const isServiceQuestion =
    /\b(what|which)\s+(services|packages|plans|solutions)\b|\bservices\s+do\s+you\s+offer\b|\bhow\s+do\s+you\s+help\b/.test(
      intent.normalizedQuery,
    );
  const isContactOrHandoverIntent =
    /\b(contact\s+(your\s+)?team|reach\s+(your\s+)?team|how\s+can\s+i\s+contact|speak\s+(to|with)\s+(a|an)?\s*(human|person|rep|representative|agent|advisor|manager|someone|sales\s+rep|sales\s+representative)|talk\s+to\s+(a|an)?\s*(human|person|rep|representative|agent|advisor|manager|sales\s+rep|sales\s+representative)|sales\s+representative|human\s+rep)\b/.test(
      intent.normalizedQuery,
    );
  const isBookingIntent =
    /\b(book|schedule|arrange|request)\b.*\b(viewing|visit|appointment|showing|call|meeting)\b|\b(can i|want to|like to)\s+(book|schedule)\b/.test(
      intent.normalizedQuery,
    );

  // Business service questions & human handover/contact requests always route to the consultative engine
  if (isServiceQuestion || isContactOrHandoverIntent) {
    return {
      handled: false,
      replyText: "",
      attachments: [],
      updatedMemory: memory,
      matchedPropertyIds: [],
    };
  }

  const isPropertyOrMediaRequest =
    intent.wantsImages ||
    intent.wantsVideo ||
    intent.wantsFloorPlan ||
    intent.wantsBrochure ||
    intent.wantsAllInfo ||
    intent.wantsMore ||
    intent.wantsCost ||
    intent.wantsVisit ||
    intent.requestedTags.length > 0 ||
    intent.maxPrice !== null ||
    intent.minBedrooms !== null ||
    intent.propertyTypeFilter !== null ||
    intent.ordinalIndex !== null;

  if (published.length === 0) {
    if (isPropertyOrMediaRequest) {
      return {
        handled: false,
        replyText: "",
        attachments: [],
        updatedMemory: memory,
        matchedPropertyIds: [],
      };
    }
    return {
      handled: false,
      replyText: "",
      attachments: [],
      updatedMemory: memory,
      matchedPropertyIds: [],
    };
  }

  // 1. Check ordinal reference ("second property") or previous/original/cheaper reference
  let targetProperties: PropertyRecord[] = [];
  if (intent.ordinalIndex !== null && memory.recentPropertyIds[intent.ordinalIndex]) {
    const ordProp = published.find((p) => p.id === memory.recentPropertyIds[intent.ordinalIndex!]);
    if (ordProp) targetProperties = [ordProp];
  } else if (
    /\b(previous\s+one|original\s+(house|villa|property|one)|first\s+one)\b/i.test(intent.normalizedQuery) &&
    memory.recentPropertyIds.length > 0
  ) {
    const prevId =
      memory.recentPropertyIds.find((id) => id !== memory.currentPropertyId) ||
      memory.recentPropertyIds[0];
    const prevProp = published.find((p) => p.id === prevId);
    if (prevProp) targetProperties = [prevProp];
  } else if (
    /\b(cheaper\s+option|less\s+expensive\s+one|more\s+affordable\s+one)\b/i.test(intent.normalizedQuery) &&
    published.length > 0
  ) {
    const sortedByPrice = [...published]
      .filter((p) => p.price !== null && p.price > 0)
      .sort((a, b) => (a.price || 0) - (b.price || 0));
    if (sortedByPrice[0]) targetProperties = [sortedByPrice[0]];
  }

  // 1b. Check if user explicitly named a sold/reserved/draft/archived property (never substitute another property's media!)
  if (targetProperties.length === 0) {
    const unavailableProps = allProps.filter(
      (p) => p.publishStatus !== "published" || p.availabilityStatus !== "available",
    );
    const unavailableMatch = unavailableProps
      .map((prop) => ({ prop, score: scorePropertyMatch(prop, intent) }))
      .filter((item) => item.score >= 50 && hasSpecificPropertyMatch(item.prop, intent))
      .sort((a, b) => b.score - a.score)[0];

    if (unavailableMatch) {
      const altText = published
        .slice(0, 3)
        .map((p) => `• **${p.name}**${p.location ? ` (${p.location})` : ""}`)
        .join("\n");
      return {
        handled: true,
        replyText: `**${unavailableMatch.prop.name}** is currently ${unavailableMatch.prop.publishStatus !== "published" ? "not published" : unavailableMatch.prop.availabilityStatus}, so its media and listing details are unavailable.${altText ? `\n\nAvailable options you can ask about:\n${altText}` : ""}`,
        attachments: [],
        updatedMemory: memory,
        matchedPropertyIds: [],
      };
    }
  }

  // 2. Score published properties against query (with per-tenant MiniSearch fuzzy fallback)
  if (targetProperties.length === 0) {
    let scored: Array<{ prop: PropertyRecord; score: number; fuzzyMatched?: boolean }> = published
      .filter((prop) => !rejectedSet.has(prop.id) || scorePropertyMatch(prop, intent) >= 80)
      .map((prop) => ({ prop, score: scorePropertyMatch(prop, intent) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score);

    const FUZZY_STOP_WORDS = new Set([
      "show", "me", "find", "get", "see", "view", "tell", "about", "the", "a", "an",
      "for", "of", "in", "at", "on", "to", "with", "please", "want", "looking", "can",
      "you", "give", "send", "share", "photos", "pictures", "images", "is", "are",
    ]);
    const fuzzyTokens = intent.searchTokens.filter((t) => !FUZZY_STOP_WORDS.has(t));
    if ((scored.length === 0 || scored[0].score < 30) && fuzzyTokens.length > 0 && published.length > 0) {
      const ms = new MiniSearch<PropertyRecord>({
        fields: ["name", "location", "propertyType", "description", "aliases", "keywords", "amenities"],
        storeFields: ["id"],
        searchOptions: {
          boost: { name: 3, aliases: 3, location: 2, propertyType: 2, keywords: 1.5, amenities: 1.5 },
          fuzzy: 0.35,
          prefix: true,
          combineWith: "OR",
        },
        extractField: (doc, fieldName) => {
          const val = (doc as unknown as Record<string, unknown>)[fieldName];
          return Array.isArray(val) ? val.join(" ") : String(val ?? "");
        },
      });
      ms.addAll(published);
      const msResults = ms.search(fuzzyTokens.join(" "));
      const minTermsMatched = Math.max(1, Math.ceil(fuzzyTokens.length * 0.5));
      scored = msResults
        .filter((r) => r.score >= 1.5 && Object.keys(r.match).length >= minTermsMatched)
        .map((r) => {
          const prop = published.find((p) => p.id === r.id);
          return prop ? { prop, score: Math.min(75, Math.round(r.score * 10)), fuzzyMatched: true } : null;
        })
        .filter((item): item is { prop: PropertyRecord; score: number; fuzzyMatched: boolean } => item !== null);
    }

    // Contextual pronoun or active property follow-up precedence: keep currentPropertyId unless another property explicitly matches by name/alias (score >= 80)
    if (
      (intent.hasContextualPronoun || intent.wantsCost || intent.wantsSpecs || intent.requestedTags.length > 0) &&
      memory.currentPropertyId &&
      !rejectedSet.has(memory.currentPropertyId) &&
      (!scored[0] || scored[0].score < 80)
    ) {
      const ctxProp = published.find((p) => p.id === memory.currentPropertyId);
      if (ctxProp) targetProperties = [ctxProp];
    }

    // Only apply unknown-property guard when genuinely requesting a specific property (never hijack general service, contact, booking, or general sales inquiries)
    const isGenuineSpecificPropertyQuery =
      !isServiceQuestion &&
      !isContactOrHandoverIntent &&
      (intent.wantsImages ||
        intent.wantsVideo ||
        intent.wantsFloorPlan ||
        intent.wantsBrochure ||
        intent.wantsAllInfo ||
        intent.wantsMore ||
        intent.wantsCost ||
        intent.propertyTypeFilter !== null ||
        /\b(show|find|send|view|check|see|is)\b/.test(intent.normalizedQuery));

    if (
      targetProperties.length === 0 &&
      isGenuineSpecificPropertyQuery &&
      !isBookingIntent &&
      intent.maxPrice === null &&
      intent.minBedrooms === null &&
      !scored[0]?.fuzzyMatched &&
      (!scored[0] || !hasSpecificPropertyMatch(scored[0].prop, intent)) &&
      hasUnmatchedSpecificToken(intent.searchTokens, published)
    ) {
      const alternatives = published
        .slice(0, 3)
        .map((p) => `• **${p.name}**${p.location ? ` (${p.location})` : ""}`)
        .join("\n");
      memory.recentPropertyIds = published.slice(0, 3).map((p) => p.id);
      return {
        handled: true,
        replyText: `I couldn't find that property in our published listings, and I never attach media from another property as a substitute.${alternatives ? `\n\nAvailable properties you can ask to view:\n${alternatives}` : ""}`,
        attachments: [],
        updatedMemory: memory,
        matchedPropertyIds: [],
      };
    }

    if (targetProperties.length === 0 && scored.length > 0) {
      const topScore = scored[0].score;
      const isFilterSearch =
        intent.maxPrice !== null || intent.minBedrooms !== null || intent.propertyTypeFilter !== null;

      if (isFilterSearch) {
        targetProperties = scored.slice(0, 3).map((s) => s.prop);
      } else if (
        scored.length >= 2 &&
        topScore < 80 &&
        scored[1].score >= topScore - 5 &&
        (intent.wantsImages || intent.wantsVideo || intent.wantsFloorPlan)
      ) {
        const names = scored.slice(0, 3).map((s) => `• **${s.prop.name}**`).join("\n");
        memory.recentPropertyIds = scored.slice(0, 3).map((s) => s.prop.id);
        return {
          handled: true,
          ambiguous: true,
          replyText: `I found a few matching properties. Which one would you like to view?\n\n${names}`,
          attachments: [],
          updatedMemory: memory,
          matchedPropertyIds: [],
        };
      } else if (
        /\b(compare|comparison|versus|vs|difference\s+between|both)\b/i.test(intent.normalizedQuery) &&
        scored.length >= 2 &&
        scored[1].score >= 80
      ) {
        targetProperties = scored.slice(0, 3).map((s) => s.prop);
      } else {
        targetProperties = [scored[0].prop];
      }
    } else if (targetProperties.length === 0 && intent.hasContextualPronoun && memory.currentPropertyId) {
      const ctxProp = published.find((p) => p.id === memory.currentPropertyId);
      if (ctxProp) targetProperties = [ctxProp];
    } else if (
      targetProperties.length === 0 &&
      isPropertyOrMediaRequest &&
      !isBookingIntent &&
      !isServiceQuestion &&
      !isContactOrHandoverIntent &&
      memory.currentPropertyId &&
      intent.searchTokens.length <= 2
    ) {
      const ctxProp = published.find((p) => p.id === memory.currentPropertyId);
      if (ctxProp) targetProperties = [ctxProp];
    }
  }

  if (targetProperties.length === 0) {
    if (
      isPropertyOrMediaRequest &&
      !isBookingIntent &&
      !isServiceQuestion &&
      !isContactOrHandoverIntent &&
      (intent.searchTokens.length > 0 || intent.maxPrice !== null || intent.minBedrooms !== null)
    ) {
      const alternatives = published.slice(0, 3).map((p) => `• **${p.name}**${p.location ? ` (${p.location})` : ""}`).join("\n");
      memory.recentPropertyIds = published.slice(0, 3).map((p) => p.id);
      return {
        handled: true,
        replyText: `I couldn't find an exact match for that request in our published listings, and I never use external or unverified media. Here are our currently available properties:\n\n${alternatives}\n\nLet me know which one you'd like to explore!`,
        attachments: [],
        updatedMemory: memory,
        matchedPropertyIds: [],
      };
    }
    return {
      handled: false,
      replyText: "",
      attachments: [],
      updatedMemory: memory,
      matchedPropertyIds: [],
    };
  }

  const wasAlreadyActiveProperty =
    Boolean(memory.currentPropertyId) &&
    targetProperties.length === 1 &&
    memory.currentPropertyId === targetProperties[0].id;

  // Update conversation property memory
  memory.currentPropertyId = targetProperties[0].id;
  memory.recentPropertyIds = targetProperties.map((p) => p.id);

  // Build grounded attachments from genuine DB media records
  const attachments: ChatMediaAttachment[] = [];
  const replyLines: string[] = [];

  const hasExplicitMediaFlag =
    intent.wantsImages ||
    intent.wantsVideo ||
    intent.wantsFloorPlan ||
    intent.wantsBrochure ||
    intent.wantsAllInfo ||
    intent.wantsMore ||
    intent.requestedTags.length > 0;

  // Focused viewing-only request: route to unified appointment flow while preserving active property memory
  if (targetProperties.length === 1 && intent.wantsVisit && !hasExplicitMediaFlag && !intent.wantsCost && !intent.wantsSpecs) {
    return {
      handled: false,
      replyText: "",
      attachments: [],
      updatedMemory: memory,
      matchedPropertyIds: [targetProperties[0].id],
    };
  }

  for (const prop of targetProperties) {
    const mediaList = await service.listMediaForProperty(params.businessId, prop.id, true);
    const priceLabel =
      prop.price !== null ? `${prop.currency} ${prop.price.toLocaleString()}` : "Price on request";

    const images = mediaList.filter((m) => m.mediaType === "image");
    const videos = mediaList.filter((m) => m.mediaType === "video");
    const floorPlans = mediaList.filter((m) => m.mediaType === "floor_plan" || m.tags.includes("floor_plan"));
    const brochures = mediaList.filter(
      (m) => m.mediaType === "brochure" || m.mediaType === "document" || m.tags.includes("brochure"),
    );

    // Focused single-property price question (no redundant card/gallery)
    if (targetProperties.length === 1 && intent.wantsCost && !hasExplicitMediaFlag) {
      replyLines.push(
        prop.price !== null
          ? `**${prop.name}** is listed at **${priceLabel}** (${prop.availabilityStatus}).`
          : `Pricing for **${prop.name}** is currently available on request. Would you like to arrange a viewing or speak with our sales team?`,
      );
      continue;
    }

    // Focused single-property specs question (bedrooms, bathrooms, area, location) when not a filter search or room/media request
    const isQuantitativeSpecsQuestion =
      /\b(how\s+many|number\s+of|size|area|sqft|sq\s*ft|square\s*feet|where\s+is|location)\b/.test(
        intent.normalizedQuery,
      );
    if (
      targetProperties.length === 1 &&
      intent.wantsSpecs &&
      (intent.requestedTags.length === 0 || isQuantitativeSpecsQuestion) &&
      intent.minBedrooms === null &&
      intent.maxPrice === null &&
      intent.propertyTypeFilter === null &&
      !intent.wantsImages &&
      !intent.wantsVideo &&
      !intent.wantsFloorPlan &&
      !intent.wantsBrochure &&
      !intent.wantsAllInfo
    ) {
      const specsParts: string[] = [];
      if (prop.bedrooms !== null) specsParts.push(`**${prop.bedrooms} bedrooms**`);
      if (prop.bathrooms !== null) specsParts.push(`**${prop.bathrooms} bathrooms**`);
      if (prop.areaSqft !== null) specsParts.push(`**${prop.areaSqft.toLocaleString()} sq ft**`);
      const locPart = prop.location || prop.address ? ` in **${prop.location || prop.address}**` : "";
      if (specsParts.length > 0 || locPart) {
        replyLines.push(
          `**${prop.name}**${locPart} features ${specsParts.length > 0 ? specsParts.join(", ") : "verified listing details"} (${priceLabel}).`,
        );
      } else {
        replyLines.push(`**${prop.name}** (${priceLabel}) — ${prop.description || "Contact our team for full floor and specification details."}`);
      }
      continue;
    }

    const isFocusedMediaFollowUp =
      targetProperties.length === 1 &&
      !intent.wantsAllInfo &&
      (wasAlreadyActiveProperty || intent.hasContextualPronoun || intent.wantsVideo || intent.wantsBrochure || intent.wantsFloorPlan || intent.requestedTags.length > 0) &&
      (intent.wantsVideo || intent.wantsBrochure || intent.wantsFloorPlan || intent.requestedTags.length > 0 || intent.wantsMore);

    if (!isFocusedMediaFollowUp) {
      const coverItem =
        (prop.coverMediaId ? images.find((m) => m.id === prop.coverMediaId) : undefined) || images[0];
      attachments.push({
        type: "property_card",
        propertyId: prop.id,
        propertyName: prop.name,
        location: prop.location || prop.address,
        priceLabel,
        bedrooms: prop.bedrooms,
        bathrooms: prop.bathrooms,
        areaSqft: prop.areaSqft,
        availabilityStatus: prop.availabilityStatus,
        caption: prop.description,
        coverUrl: coverItem ? buildMediaServingUrl(params.businessId, coverItem) : undefined,
        hasVideo: videos.length > 0,
        hasBrochure: brochures.length > 0,
        hasMorePhotos: images.length > 0,
      });
    }

    if (intent.wantsVideo) {
      if (videos.length > 0) {
        for (const v of videos.slice(0, 2)) {
          attachments.push({
            type: "video",
            propertyId: prop.id,
            propertyName: prop.name,
            mediaId: v.id,
            url: buildMediaServingUrl(params.businessId, v),
            thumbnailUrl: v.thumbnailUrl || undefined,
            fileSize: v.fileSize,
            mimeType: v.mimeType,
            filename: v.filename,
            caption: v.caption || `${prop.name} Video Tour`,
          });
          memory.displayedMediaIds.push(v.id);
        }
        replyLines.push(`Here is the property video tour for **${prop.name}** (${priceLabel}).`);
      } else {
        replyLines.push(
          `A video tour for **${prop.name}** is not currently available. I can share the available property photos or arrange a viewing if you'd like.`,
        );
      }
    }

    if (intent.wantsFloorPlan) {
      if (floorPlans.length > 0) {
        for (const fp of floorPlans.slice(0, 3)) {
          attachments.push({
            type: "floor_plan",
            propertyId: prop.id,
            propertyName: prop.name,
            mediaId: fp.id,
            url: buildMediaServingUrl(params.businessId, fp),
            fileSize: fp.fileSize,
            mimeType: fp.mimeType,
            filename: fp.filename,
            caption: fp.caption || `${prop.name} Floor Plan`,
          });
          memory.displayedMediaIds.push(fp.id);
        }
        replyLines.push(`Here is the floor plan for **${prop.name}**.`);
      } else {
        replyLines.push(`A floor plan for **${prop.name}** is not currently available.`);
      }
    }

    if (intent.wantsBrochure) {
      if (brochures.length > 0) {
        for (const b of brochures.slice(0, 3)) {
          attachments.push({
            type: "brochure",
            propertyId: prop.id,
            propertyName: prop.name,
            mediaId: b.id,
            url: buildMediaServingUrl(params.businessId, b),
            fileSize: b.fileSize,
            mimeType: b.mimeType,
            filename: b.filename,
            caption: b.caption || `${prop.name} Brochure`,
          });
          memory.displayedMediaIds.push(b.id);
        }
        replyLines.push(`Here is the brochure/document for **${prop.name}**.`);
      } else {
        replyLines.push(`A PDF brochure for **${prop.name}** is not currently available.`);
      }
    }

    // Images (explicit request, all-pictures request, specific room/amenity tag, or initial property overview)
    const imageTags = intent.requestedTags.filter(
      (t) => t !== "floor_plan" && t !== "brochure" && t !== "property_tour",
    );
    const shouldIncludeImages =
      intent.wantsImages ||
      intent.wantsAllPictures ||
      intent.wantsMore ||
      imageTags.length > 0 ||
      (!intent.wantsVideo && !intent.wantsFloorPlan && !intent.wantsBrochure && !intent.wantsCost && !intent.wantsSpecs);

    if (shouldIncludeImages && images.length > 0) {
      let selected = images;
      let shouldEmitGallery = true;

      // Filter by requested room/amenity tag (strict relevance: never substitute unrelated general photos!)
      if (imageTags.length > 0) {
        const tagMatches = images.filter((img) => {
          const inferred = suggestMediaTags(img.filename, img.caption, img.mediaType);
          return imageTags.some((t) => img.tags.includes(t) || inferred.includes(t));
        });
        if (tagMatches.length > 0) {
          selected = tagMatches;
          if (replyLines.length === 0) {
            replyLines.push(
              `Here ${tagMatches.length === 1 ? "is the" : "are the"} **${imageTags.map((t) => t.replace(/_/g, " ")).join(", ")}** photo(s) for **${prop.name}**:`,
            );
          }
        } else {
          shouldEmitGallery = false;
          replyLines.push(
            `We don't currently have dedicated **${imageTags.map((t) => t.replace(/_/g, " ")).join(", ")}** photographs available for **${prop.name}**. Would you like me to share the general property photos instead?`,
          );
        }
      } else if (intent.wantsAllPictures) {
        shouldEmitGallery = true;
        selected = images;
        replyLines.push(
          `Here are all ${Math.min(12, images.length)} available photograph(s) for **${prop.name}**:`,
        );
      } else if (intent.wantsMore) {
        const unseen = selected.filter((img) => !memory.displayedMediaIds.includes(img.id));
        if (unseen.length > 0) {
          selected = unseen;
        } else {
          shouldEmitGallery = false;
          replyLines.push(
            `You have already seen all ${selected.length} available photograph(s) for **${prop.name}**.`,
          );
        }
      }

      const maxItems = intent.wantsAllPictures ? 12 : 6;
      const galleryItems = shouldEmitGallery
        ? selected.slice(0, maxItems).map((img) => {
            memory.displayedMediaIds.push(img.id);
            return {
              mediaId: img.id,
              url: buildMediaServingUrl(params.businessId, img),
              thumbnailUrl: img.thumbnailUrl || buildMediaServingUrl(params.businessId, img),
              caption: img.caption || img.filename,
              tags: img.tags,
              mimeType: img.mimeType,
            };
          })
        : [];
      if (galleryItems.length > 0) {
        attachments.push({
          type: "image_gallery",
          propertyId: prop.id,
          propertyName: prop.name,
          items: galleryItems,
        });
      }
    }

    if (replyLines.length === 0 || targetProperties.length > 1) {
      replyLines.push(
        `${targetProperties.length > 1 ? "• " : ""}**${prop.name}**${prop.location ? ` (${prop.location})` : ""} — ${priceLabel}. ${prop.description || ""}`.trim(),
      );
    }
  }

  // Deduplicate displayedMediaIds
  memory.displayedMediaIds = Array.from(new Set(memory.displayedMediaIds)).slice(-50);

  return {
    handled: true,
    replyText: replyLines.join("\n\n"),
    attachments,
    updatedMemory: memory,
    matchedPropertyIds: targetProperties.map((p) => p.id),
  };
}
