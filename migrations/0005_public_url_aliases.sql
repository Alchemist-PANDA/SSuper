-- Migration 0005: Customizable Public URL Aliases
-- Additive migration: adds public_url to businesses and creates atomic alias registry.

ALTER TABLE businesses ADD COLUMN public_url TEXT;

CREATE TABLE IF NOT EXISTS business_url_aliases (
  alias TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  is_canonical INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_url_aliases_biz
  ON business_url_aliases(business_id, is_canonical);

-- Backfill existing businesses: assign their existing slug as initial canonical public_url
UPDATE businesses SET public_url = slug WHERE public_url IS NULL OR public_url = '';

INSERT OR IGNORE INTO business_url_aliases (alias, business_id, is_canonical, created_at, updated_at)
SELECT slug, id, 1, created_at, updated_at FROM businesses;
