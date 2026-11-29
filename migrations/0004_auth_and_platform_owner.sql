-- ==============================================================================
-- Migration 0004: Unified Auth, Platform Owner & Account Recovery Schema
-- Adds support for password reset tokens and secure user invitations
-- ==============================================================================

-- CRM Password Resets: secure one-time tokens for account recovery
CREATE TABLE IF NOT EXISTS crm_password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES crm_memberships(user_id)
);
CREATE INDEX IF NOT EXISTS idx_crm_password_resets_token ON crm_password_resets(token_hash);
CREATE INDEX IF NOT EXISTS idx_crm_password_resets_user ON crm_password_resets(user_id);

-- CRM Invitations: secure initial account setup without plaintext passwords
CREATE TABLE IF NOT EXISTS crm_invitations (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'sales_rep',
  display_name TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL UNIQUE,
  invited_by TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_crm_invitations_token ON crm_invitations(token_hash);
CREATE INDEX IF NOT EXISTS idx_crm_invitations_business ON crm_invitations(business_id);
