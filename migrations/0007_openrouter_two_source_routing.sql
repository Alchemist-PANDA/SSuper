-- Migration 0007: Two-Source AI Routing (OpenRouter 6-Slot Contributor Registry + Cloudflare Fallback)
-- Safe, backward-compatible, portable defaults: OpenRouter disabled, free_only=1, Cloudflare GLM-4.7-Flash active.

CREATE TABLE IF NOT EXISTS openrouter_routing_settings (
  id TEXT PRIMARY KEY,
  openrouter_enabled INTEGER NOT NULL DEFAULT 0,
  cloudflare_enabled INTEGER NOT NULL DEFAULT 1,
  routing_mode TEXT NOT NULL DEFAULT 'automatic',
  free_only INTEGER NOT NULL DEFAULT 1,
  preferred_model_id TEXT NOT NULL DEFAULT '',
  preferred_models_by_task_json TEXT NOT NULL DEFAULT '{}',
  max_attempts INTEGER NOT NULL DEFAULT 2,
  total_deadline_ms INTEGER NOT NULL DEFAULT 14000,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by TEXT NOT NULL DEFAULT 'system'
);

CREATE TABLE IF NOT EXISTS openrouter_credentials (
  id TEXT PRIMARY KEY,
  slot_index INTEGER NOT NULL UNIQUE,
  contributor_name TEXT NOT NULL,
  owner_id TEXT NOT NULL DEFAULT '',
  account_scope_id TEXT NOT NULL,
  organization_id TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL,
  encrypted_api_key TEXT NOT NULL,
  masked_key TEXT NOT NULL,
  authorization_status TEXT NOT NULL DEFAULT 'pending_authorization',
  shared_usage_permitted INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 0,
  free_only INTEGER NOT NULL DEFAULT 1,
  approved_models_json TEXT NOT NULL DEFAULT '[]',
  quota_scope TEXT NOT NULL DEFAULT 'account',
  health_status TEXT NOT NULL DEFAULT 'unvalidated',
  cooldown_until TEXT DEFAULT NULL,
  last_validated_at TEXT DEFAULT NULL,
  last_success_at TEXT DEFAULT NULL,
  last_failure_at TEXT DEFAULT NULL,
  last_error_code TEXT DEFAULT NULL,
  last_error_message TEXT DEFAULT NULL,
  observed_requests_today INTEGER NOT NULL DEFAULT 0,
  observed_tokens_today INTEGER NOT NULL DEFAULT 0,
  observed_date_utc TEXT NOT NULL DEFAULT '',
  confirmed_limit_remaining INTEGER DEFAULT NULL,
  confirmed_limit_reset TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_or_creds_account_scope ON openrouter_credentials(account_scope_id);

CREATE TABLE IF NOT EXISTS openrouter_quota_scopes (
  scope_key TEXT PRIMARY KEY,
  scope_type TEXT NOT NULL,
  date_utc TEXT NOT NULL,
  minute_bucket TEXT NOT NULL DEFAULT '',
  requests_minute INTEGER NOT NULL DEFAULT 0,
  requests_day INTEGER NOT NULL DEFAULT 0,
  tokens_day INTEGER NOT NULL DEFAULT 0,
  active_concurrency INTEGER NOT NULL DEFAULT 0,
  confirmed_remaining INTEGER DEFAULT NULL,
  confirmed_reset_at TEXT DEFAULT NULL,
  quota_precision TEXT NOT NULL DEFAULT 'estimated',
  cooldown_until TEXT DEFAULT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS openrouter_models (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  context_length INTEGER NOT NULL DEFAULT 8192,
  input_modalities_json TEXT NOT NULL DEFAULT '["text"]',
  output_modalities_json TEXT NOT NULL DEFAULT '["text"]',
  supports_tools INTEGER NOT NULL DEFAULT 0,
  supports_structured INTEGER NOT NULL DEFAULT 0,
  supports_streaming INTEGER NOT NULL DEFAULT 1,
  prompt_price TEXT NOT NULL DEFAULT '',
  completion_price TEXT NOT NULL DEFAULT '',
  is_verified_free INTEGER NOT NULL DEFAULT 0,
  discovery_status TEXT NOT NULL DEFAULT 'discovered',
  health_status TEXT NOT NULL DEFAULT 'unvalidated',
  enabled INTEGER NOT NULL DEFAULT 0,
  priority INTEGER NOT NULL DEFAULT 100,
  avg_latency_ms INTEGER NOT NULL DEFAULT 0,
  success_count INTEGER NOT NULL DEFAULT 0,
  failure_count INTEGER NOT NULL DEFAULT 0,
  cooldown_until TEXT DEFAULT NULL,
  last_validated_at TEXT DEFAULT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS openrouter_routing_events (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL DEFAULT '',
  task_category TEXT NOT NULL DEFAULT 'general_conversation',
  source_selected TEXT NOT NULL,
  model_id TEXT NOT NULL DEFAULT '',
  credential_id TEXT NOT NULL DEFAULT '',
  credential_label TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL,
  http_status INTEGER DEFAULT NULL,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  tokens_est INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_or_events_created ON openrouter_routing_events(created_at DESC);
