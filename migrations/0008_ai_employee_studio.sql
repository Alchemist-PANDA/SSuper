-- Migration 0008: AI Employee Studio (Tenant Personas, Versioning, Feedback & Diagnostics)
-- Backward-compatible, staged rollout (feature_enabled=0 by default for existing tenants).

CREATE TABLE IF NOT EXISTS tenant_personas (
  business_id TEXT PRIMARY KEY,
  feature_enabled INTEGER NOT NULL DEFAULT 0,
  active_version INTEGER NOT NULL DEFAULT 1,
  draft_json TEXT NOT NULL,
  published_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by TEXT NOT NULL DEFAULT 'system'
);

CREATE TABLE IF NOT EXISTS tenant_persona_versions (
  business_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  config_json TEXT NOT NULL,
  published_at TEXT NOT NULL DEFAULT (datetime('now')),
  published_by TEXT NOT NULL DEFAULT 'system',
  PRIMARY KEY (business_id, version)
);

CREATE TABLE IF NOT EXISTS persona_feedback (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  session_id TEXT NOT NULL DEFAULT '',
  persona_version INTEGER NOT NULL DEFAULT 1,
  category TEXT NOT NULL,
  user_message TEXT NOT NULL DEFAULT '',
  assistant_reply TEXT NOT NULL DEFAULT '',
  corrected_reply TEXT NOT NULL DEFAULT '',
  reviewer_note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT 'admin',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_persona_feedback_biz ON persona_feedback(business_id, created_at DESC);

CREATE TABLE IF NOT EXISTS persona_eval_diagnostics (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  ai_source TEXT NOT NULL,
  model_id TEXT NOT NULL DEFAULT '',
  persona_version INTEGER NOT NULL DEFAULT 1,
  sales_stage TEXT NOT NULL DEFAULT '',
  response_strategy TEXT NOT NULL DEFAULT '',
  presentation_mode TEXT NOT NULL DEFAULT 'text_only',
  selected_property_ids_json TEXT NOT NULL DEFAULT '[]',
  selected_media_ids_json TEXT NOT NULL DEFAULT '[]',
  repetition_suppressed INTEGER NOT NULL DEFAULT 0,
  fallback_outcome TEXT NOT NULL DEFAULT '',
  latency_ms INTEGER NOT NULL DEFAULT 0,
  tokens_est INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_persona_diag_biz ON persona_eval_diagnostics(business_id, created_at DESC);
