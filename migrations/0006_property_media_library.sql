-- Migration 0006: Unified Intelligent Property & Media Library
-- Additive migration: properties, property_media, and atomic media storage quota accounting.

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

CREATE INDEX IF NOT EXISTS idx_properties_biz_status
  ON properties(business_id, publish_status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_properties_biz_type_price
  ON properties(business_id, property_type, price);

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

CREATE INDEX IF NOT EXISTS idx_property_media_biz_prop
  ON property_media(business_id, property_id, display_order ASC);

CREATE INDEX IF NOT EXISTS idx_property_media_vis
  ON property_media(business_id, property_id, is_customer_visible, media_type);

CREATE TABLE IF NOT EXISTS media_storage_usage (
  scope TEXT PRIMARY KEY,
  used_bytes INTEGER NOT NULL DEFAULT 0,
  reserved_bytes INTEGER NOT NULL DEFAULT 0,
  class_a_ops_month INTEGER NOT NULL DEFAULT 0,
  class_b_ops_month INTEGER NOT NULL DEFAULT 0,
  month_utc TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
