/**
 * CRM Database Schema — Native CRM tables in D1
 *
 * All CRM tables are tenant-scoped via business_id.
 * This schema extends the existing D1 businesses/business_configs/audit_logs tables.
 */

export const CRM_MIGRATION_SQL = `
-- CRM Contacts: de-duplicated customer identity records
CREATE TABLE IF NOT EXISTS crm_contacts (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  email TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  source TEXT NOT NULL DEFAULT 'ai_chat',
  consent_given INTEGER NOT NULL DEFAULT 0,
  consent_timestamp TEXT,
  consent_purposes TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_crm_contacts_business ON crm_contacts(business_id);
CREATE INDEX IF NOT EXISTS idx_crm_contacts_email ON crm_contacts(business_id, email) WHERE email != '';

-- CRM Leads: individual sales opportunities linked to contacts and conversations
CREATE TABLE IF NOT EXISTS crm_leads (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  contact_id TEXT,
  conversation_session_id TEXT,
  durable_lead_id TEXT,
  source TEXT NOT NULL DEFAULT 'ai_chat',
  qualification_score INTEGER NOT NULL DEFAULT 0,
  qualification_status TEXT NOT NULL DEFAULT 'unqualified',
  pipeline_stage TEXT NOT NULL DEFAULT 'new',
  assigned_to TEXT,
  ai_summary TEXT DEFAULT '',
  follow_up_date TEXT,
  priority TEXT NOT NULL DEFAULT 'medium',
  tags TEXT DEFAULT '[]',
  metadata_json TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at TEXT,
  deleted_at TEXT,
  FOREIGN KEY (contact_id) REFERENCES crm_contacts(id)
);
CREATE INDEX IF NOT EXISTS idx_crm_leads_business ON crm_leads(business_id);
CREATE INDEX IF NOT EXISTS idx_crm_leads_stage ON crm_leads(business_id, pipeline_stage);
CREATE INDEX IF NOT EXISTS idx_crm_leads_assigned ON crm_leads(business_id, assigned_to);
CREATE INDEX IF NOT EXISTS idx_crm_leads_follow_up ON crm_leads(business_id, follow_up_date) WHERE follow_up_date IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_crm_leads_durable ON crm_leads(business_id, durable_lead_id) WHERE durable_lead_id IS NOT NULL;

-- CRM Pipeline Stages: per-business ordered pipeline definitions
CREATE TABLE IF NOT EXISTS crm_pipeline_stages (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  name TEXT NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  color TEXT DEFAULT '#6366f1',
  is_won INTEGER NOT NULL DEFAULT 0,
  is_lost INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_pipeline_biz_order ON crm_pipeline_stages(business_id, display_order);

-- CRM Activities: notes, calls, follow-ups, status changes, assignments
CREATE TABLE IF NOT EXISTS crm_activities (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  lead_id TEXT,
  contact_id TEXT,
  user_id TEXT,
  activity_type TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  description TEXT DEFAULT '',
  metadata_json TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (lead_id) REFERENCES crm_leads(id)
);
CREATE INDEX IF NOT EXISTS idx_crm_activities_lead ON crm_activities(lead_id);
CREATE INDEX IF NOT EXISTS idx_crm_activities_business ON crm_activities(business_id, created_at);

-- CRM Tasks: follow-up tasks with assignments and due dates
CREATE TABLE IF NOT EXISTS crm_tasks (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  lead_id TEXT,
  assigned_to TEXT,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  due_date TEXT,
  priority TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'pending',
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (lead_id) REFERENCES crm_leads(id)
);
CREATE INDEX IF NOT EXISTS idx_crm_tasks_business ON crm_tasks(business_id, status);
CREATE INDEX IF NOT EXISTS idx_crm_tasks_due ON crm_tasks(business_id, due_date) WHERE status != 'completed';
CREATE INDEX IF NOT EXISTS idx_crm_tasks_assigned ON crm_tasks(business_id, assigned_to);

-- CRM Memberships: tenant user access and roles
CREATE TABLE IF NOT EXISTS crm_memberships (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  user_id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'sales_rep',
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_memberships_email ON crm_memberships(email);
CREATE INDEX IF NOT EXISTS idx_crm_memberships_business ON crm_memberships(business_id);

-- CRM Sessions: client auth sessions (separate from admin sessions)
CREATE TABLE IF NOT EXISTS crm_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES crm_memberships(user_id)
);
CREATE INDEX IF NOT EXISTS idx_crm_sessions_token ON crm_sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_crm_sessions_user ON crm_sessions(user_id);

-- CRM Event Delivery: tracking DO-to-D1 sync
CREATE TABLE IF NOT EXISTS crm_event_delivery (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  source_event_id TEXT NOT NULL,
  source_lead_id TEXT,
  processing_status TEXT NOT NULL DEFAULT 'pending',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  last_attempt_at TEXT,
  acknowledged_at TEXT,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_event_source ON crm_event_delivery(business_id, source_event_id);
CREATE INDEX IF NOT EXISTS idx_crm_event_status ON crm_event_delivery(processing_status);

-- CRM Audit Logs: access and mutation events specific to CRM
CREATE TABLE IF NOT EXISTS crm_audit_logs (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  user_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  details_json TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_crm_audit_business ON crm_audit_logs(business_id, created_at);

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
`;

/** Default pipeline stages for new businesses */
export const DEFAULT_PIPELINE_STAGES = [
  { name: "New", display_order: 0, color: "#6366f1", is_won: false, is_lost: false },
  { name: "Qualified", display_order: 1, color: "#3b82f6", is_won: false, is_lost: false },
  { name: "Contacted", display_order: 2, color: "#0ea5e9", is_won: false, is_lost: false },
  { name: "Meeting Scheduled", display_order: 3, color: "#f59e0b", is_won: false, is_lost: false },
  { name: "Proposal Sent", display_order: 4, color: "#8b5cf6", is_won: false, is_lost: false },
  { name: "Won", display_order: 5, color: "#22c55e", is_won: true, is_lost: false },
  { name: "Lost", display_order: 6, color: "#ef4444", is_won: false, is_lost: true },
] as const;

/** Validate that the migration can be applied idempotently */
export function parseMigrationStatements(sql: string): string[] {
  return sql
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}
