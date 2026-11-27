-- D1 Multi-Tenant Schema for AI Super Sales Agent X

CREATE TABLE IF NOT EXISTS businesses (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'onboarding', -- 'onboarding' | 'active' | 'paused' | 'suspended'
  timezone TEXT NOT NULL DEFAULT 'UTC',
  current_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_businesses_slug ON businesses(slug);
CREATE INDEX IF NOT EXISTS idx_businesses_status ON businesses(status);

CREATE TABLE IF NOT EXISTS business_configs (
  business_id TEXT PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 1,
  
  -- Identity & Branding
  tagline TEXT,
  description TEXT,
  website_url TEXT,
  logo_url TEXT,
  currency TEXT NOT NULL DEFAULT 'USD',
  currency_symbol TEXT NOT NULL DEFAULT '$',
  
  -- Contact & Escalation
  booking_url TEXT,
  human_email TEXT,
  human_phone TEXT,
  whatsapp_number TEXT,
  whatsapp_support_url TEXT,
  
  -- Structured JSON Blobs for Sales Engine & Products
  welcome_json TEXT NOT NULL,
  tiers_json TEXT NOT NULL,
  discounts_json TEXT NOT NULL DEFAULT '[]',
  policies_json TEXT NOT NULL,
  faqs_json TEXT NOT NULL DEFAULT '[]',
  qualification_json TEXT NOT NULL,
  objections_json TEXT NOT NULL DEFAULT '[]',
  
  -- CRM Integration (Google Sheets)
  crm_provider TEXT NOT NULL DEFAULT 'sheets',
  google_sheet_id TEXT,
  leads_tab TEXT NOT NULL DEFAULT 'Leads',
  events_tab TEXT NOT NULL DEFAULT 'Sales Events',
  crm_max_rows INTEGER NOT NULL DEFAULT 1000,
  
  -- AI Inference Policy
  ai_provider TEXT NOT NULL DEFAULT 'cloudflare',
  ai_model TEXT NOT NULL DEFAULT '@cf/zai-org/glm-4.7-flash',
  ai_base_url TEXT,
  ai_fallback_enabled INTEGER NOT NULL DEFAULT 1,
  ai_calls_per_day INTEGER NOT NULL DEFAULT 1000,
  ai_max_concurrency INTEGER NOT NULL DEFAULT 5,
  ai_queue_timeout_ms INTEGER NOT NULL DEFAULT 60000,
  
  -- Limits & Quotas
  sessions_per_minute INTEGER NOT NULL DEFAULT 60,
  messages_per_day INTEGER NOT NULL DEFAULT 5000,
  sync_batches_per_minute INTEGER NOT NULL DEFAULT 30,
  
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS business_config_versions (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  config_json TEXT NOT NULL,
  changed_by TEXT NOT NULL,
  change_summary TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_versions_biz ON business_config_versions(business_id, version DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  business_id TEXT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  details_json TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_biz ON audit_logs(business_id, created_at DESC);

CREATE TABLE IF NOT EXISTS onboarding_drafts (
  draft_id TEXT PRIMARY KEY,
  step INTEGER NOT NULL DEFAULT 1,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
