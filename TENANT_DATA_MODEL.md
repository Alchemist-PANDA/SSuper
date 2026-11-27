# TENANT DATA MODEL & D1 SCHEMA — AI SUPER SALES AGENT X

## 1. Tenant Identity & Boundary Principles

- **Primary Key:** `business_id` (Text, format: `biz_[0-9a-f]{16,32}` or `biz_[0-9]{2}_...`). Immutable, randomly generated upon creation.
- **Unique Routing Slug:** `slug` (Text, alphanumeric with hyphens, e.g., `apex-realty`, `smile-dental`). Unique index. Changeable by admin with automatic redirect/alias support.
- **Audit History:** Every configuration change creates an append-only row in `business_config_versions` with an integer `version` increment.
- **Security Isolation:** All public-facing requests accept either `slug` or `business_id`, but internally all access tokens, session tokens, CRM mappings, and DO references bind exclusively to the immutable `business_id`.

---

## 2. Relational Schema (Cloudflare D1 / SQLite)

```sql
-- Core Business Registry Table
CREATE TABLE IF NOT EXISTS businesses (
  id TEXT PRIMARY KEY,                       -- Immutable: e.g. biz_01_apex_realty
  slug TEXT NOT NULL UNIQUE,                 -- Public URL identifier: e.g. apex-realty
  name TEXT NOT NULL,                        -- Display Name: e.g. Apex Realty Group
  category TEXT NOT NULL,                    -- Industry: real_estate, dental, saas, etc.
  status TEXT NOT NULL DEFAULT 'onboarding', -- 'onboarding' | 'active' | 'paused' | 'suspended'
  timezone TEXT NOT NULL DEFAULT 'UTC',
  current_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_businesses_slug ON businesses(slug);
CREATE INDEX IF NOT EXISTS idx_businesses_status ON businesses(status);

-- Business Configuration Table (Published / Authoritative Active Settings)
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
  welcome_json TEXT NOT NULL,                -- { defaultMessage, campaignWelcome: {} }
  tiers_json TEXT NOT NULL,                  -- [ ProductTier ]
  discounts_json TEXT NOT NULL DEFAULT '[]', -- [ DiscountRule ]
  policies_json TEXT NOT NULL,               -- { trialPeriodDays, guaranteeDays, cancellationPolicy, etc }
  faqs_json TEXT NOT NULL DEFAULT '[]',      -- [ FAQItem ]
  qualification_json TEXT NOT NULL,          -- { budgetRanges, urgencyLevels, needsCategories, minScore }
  objections_json TEXT NOT NULL DEFAULT '[]',-- [ ObjectionHandler ]

  -- CRM Integration (Google Sheets)
  crm_provider TEXT NOT NULL DEFAULT 'sheets',-- 'sheets' | 'local'
  google_sheet_id TEXT,                      -- Target Spreadsheet ID
  leads_tab TEXT NOT NULL DEFAULT 'Leads',
  events_tab TEXT NOT NULL DEFAULT 'Sales Events',
  crm_max_rows INTEGER NOT NULL DEFAULT 1000,

  -- AI Inference Policy
  ai_provider TEXT NOT NULL DEFAULT 'cloudflare', -- 'cloudflare' | 'openai-compatible'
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

-- Version History & Rollback Table (Append-Only)
CREATE TABLE IF NOT EXISTS business_config_versions (
  id TEXT PRIMARY KEY,                       -- UUID
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  config_json TEXT NOT NULL,                 -- Full snapshot of business_configs
  changed_by TEXT NOT NULL,                  -- Admin User ID or 'system'
  change_summary TEXT NOT NULL,              -- e.g. "Updated pricing tiers and welcome message"
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_versions_biz ON business_config_versions(business_id, version DESC);

-- Administrative Audit Log
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  business_id TEXT,                          -- Optional: NULL for global platform actions
  actor TEXT NOT NULL,                       -- Admin identity
  action TEXT NOT NULL,                      -- 'business.create', 'business.activate', 'config.update', etc.
  details_json TEXT,                         -- Metadata (no credentials or customer PII)
  ip_address TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_biz ON audit_logs(business_id, created_at DESC);

-- Business Onboarding Drafts (Resumable 5-Step Wizard State)
CREATE TABLE IF NOT EXISTS onboarding_drafts (
  draft_id TEXT PRIMARY KEY,
  step INTEGER NOT NULL DEFAULT 1,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

---

## 3. Data Integrity & Validation Rules

1. **Slugs:** Must match regex `^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$`. No reserved words (`admin`, `api`, `agents`, `assets`, `health`).
2. **Spreadsheet IDs:** Must match regex `^[A-Za-z0-9_-]{20,100}$`. No raw URLs or scripts.
3. **Numeric Bounds:**
   - `ai_max_concurrency`: 1 to 20
   - `ai_calls_per_day`: 0 to 100,000
   - `sessions_per_minute`: 1 to 1,000
   - `messages_per_day`: 1 to 100,000
   - `crm_max_rows`: 2 to 100,000
4. **Credential Isolation:** The platform Google Service Account credentials (`GOOGLE_CLOUD_CREDENTIALS`) remain strictly in environment variables / secrets on the Cloudflare Worker server side. They are NEVER stored in D1, NEVER sent to the client, and NEVER exposed in configuration snapshots.
