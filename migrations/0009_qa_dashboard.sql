-- Phase 7: Control Center Quality Assurance Dashboard
CREATE TABLE IF NOT EXISTS qa_scenarios (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  split TEXT NOT NULL DEFAULT 'held_out',
  turns_json TEXT NOT NULL,
  expected_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS qa_runs (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  run_type TEXT NOT NULL DEFAULT 'suite',
  total_scenarios INTEGER NOT NULL DEFAULT 0,
  passed_scenarios INTEGER NOT NULL DEFAULT 0,
  media_recall_pct REAL NOT NULL DEFAULT 0,
  media_precision_pct REAL NOT NULL DEFAULT 0,
  avg_sales_score REAL NOT NULL DEFAULT 0,
  avg_latency_ms REAL NOT NULL DEFAULT 0,
  report_json TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS qa_human_scores (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  scenario_id TEXT NOT NULL,
  score INTEGER NOT NULL,
  failure_class TEXT NOT NULL DEFAULT 'none',
  reviewer_note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT 'admin',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_qa_runs_created ON qa_runs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_qa_scores_run ON qa_human_scores(run_id, created_at DESC);
