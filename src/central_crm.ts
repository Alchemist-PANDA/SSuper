import { GOOGLE_SHEETS_CONFIG } from "./automation";
import { DeliveryError, googleToken, retryDelay, SheetsAdapter, type Cell } from "./sheets";
import type { RuntimeConfig, RuntimeEnv } from "./runtimeConfig";
import type {
  CRMLeadRecord,
  OwnerFollowUpStatus,
  OwnerLeadSummary,
  QualificationCategory,
} from "./types/sales";

export interface CRMEvent {
  id: string;
  leadId: string;
  visitorId: string;
  sessionId: string;
  version: number;
  type: string;
  timestamp: string;
  record: CRMLeadRecord;
  sheetEligible: boolean;
}
type DueEvent = {
  event_id: string;
  lead_id: string;
  payload: string;
  row_number: number | null;
  attempts: number;
};
type LeadRow = {
  lead_id: string;
  version: number;
  payload: string;
  row_number: number | null;
};
type CRMDependencies = { adapter?: () => Promise<SheetsAdapter> };
type OwnerLeadDBRow = {
  lead_id: string;
  session_id: string;
  visitor_id: string;
  category: QualificationCategory;
  score: number;
  campaign_source: string;
  display_name: string;
  last_activity: string;
  record_version: number;
  follow_up_status: OwnerFollowUpStatus;
  sync_status: string | null;
  sync_error: string | null;
};

export class CentralCRM {
  constructor(
    private storage: DurableObjectStorage,
    private config: RuntimeConfig,
    private env: RuntimeEnv,
    private dependencies: CRMDependencies = {},
  ) {
    storage.sql.exec(`CREATE TABLE IF NOT EXISTS crm_leads (
      lead_id TEXT PRIMARY KEY, version INTEGER NOT NULL, payload TEXT NOT NULL,
      row_number INTEGER UNIQUE, status TEXT NOT NULL, synced_version INTEGER NOT NULL DEFAULT 0,
      last_error TEXT);
    CREATE TABLE IF NOT EXISTS crm_events (
      event_id TEXT PRIMARY KEY, lead_id TEXT NOT NULL, payload TEXT NOT NULL,
      row_number INTEGER UNIQUE, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
      next_retry INTEGER NOT NULL DEFAULT 0, last_error TEXT, created_at INTEGER NOT NULL,
      delivered_at INTEGER);
    CREATE TABLE IF NOT EXISTS crm_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS usage_counters (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS inference_queue (
      request_id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, lease_until INTEGER NOT NULL DEFAULT 0,
      last_seen INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS owner_leads (
      lead_id TEXT PRIMARY KEY, session_id TEXT NOT NULL UNIQUE, visitor_id TEXT NOT NULL,
      category TEXT NOT NULL, score INTEGER NOT NULL, campaign_source TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '', search_text TEXT NOT NULL DEFAULT '',
      last_activity TEXT NOT NULL, record_version INTEGER NOT NULL,
      follow_up_status TEXT NOT NULL DEFAULT 'unreviewed', follow_up_updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS admin_sessions (
      token_hash TEXT PRIMARY KEY, csrf_token TEXT NOT NULL, created_at INTEGER NOT NULL,
      last_seen INTEGER NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS owner_leads_category_activity ON owner_leads(category,last_activity);
    CREATE INDEX IF NOT EXISTS owner_leads_followup_activity ON owner_leads(follow_up_status,last_activity);
    CREATE INDEX IF NOT EXISTS crm_events_due ON crm_events(status, next_retry);
    CREATE INDEX IF NOT EXISTS crm_events_created_at ON crm_events(created_at DESC);
    CREATE INDEX IF NOT EXISTS usage_counters_expires ON usage_counters(expires);`);
    const backfilled = this.storage.sql
      .exec<{ value: string }>("SELECT value FROM crm_meta WHERE key = 'owner_leads_backfilled'")
      .toArray()[0]?.value;
    if (backfilled !== "1") {
      try {
        this.storage.sql.exec(
          "ALTER TABLE inference_queue ADD COLUMN last_seen INTEGER NOT NULL DEFAULT 0",
        );
      } catch {
        // Column already exists
      }
      if (
        !this.storage.sql.exec("SELECT 1 FROM owner_leads LIMIT 1").toArray().length &&
        this.storage.sql.exec("SELECT 1 FROM crm_events LIMIT 1").toArray().length
      ) {
        const historical = this.storage.sql
          .exec<{ payload: string }>(
            "SELECT payload FROM crm_events ORDER BY created_at DESC LIMIT 5000",
          )
          .toArray()
          .reverse();
        for (const row of historical) {
          try {
            this.enqueue(JSON.parse(row.payload) as CRMEvent);
          } catch {
            /* Ignore legacy rows that predate the current event contract. */
          }
        }
      }
      this.storage.sql.exec(
        "INSERT OR REPLACE INTO crm_meta (key, value) VALUES ('owner_leads_backfilled', '1')",
      );
    }
  }

  private lastCounterPruneAt = 0;

  take(key: string, limit: number, windowMs: number): boolean {
    if (limit === 0) return false;
    const now = Date.now(),
      bucket = `${key}:${Math.floor(now / windowMs)}`;
    return this.storage.transactionSync(() => {
      if (now - this.lastCounterPruneAt > 60_000) {
        this.storage.sql.exec("DELETE FROM usage_counters WHERE expires < ?", now);
        this.lastCounterPruneAt = now;
      }
      const found = this.storage.sql
        .exec<{ count: number }>("SELECT count FROM usage_counters WHERE key = ?", bucket)
        .toArray()[0];
      if ((found?.count || 0) >= limit) return false;
      this.storage.sql.exec(
        "INSERT INTO usage_counters VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = count + 1",
        bucket,
        now + windowMs * 2,
      );
      return true;
    });
  }

  measure(outcome: string, input = 0, output = 0): void {
    const now = Date.now(),
      day = Math.floor(now / 86400000);
    for (const [key, amount] of [
      [`inference_${outcome}`, 1],
      ["input_tokens", input],
      ["output_tokens", output],
    ] as const)
      if (amount)
        this.storage.sql.exec(
          "INSERT INTO usage_counters VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET count = count + excluded.count",
          `${key}:${day}`,
          amount,
          now + 2 * 86400000,
        );
  }

  acquireInference(requestId: string, limit: number): boolean {
    const now = Date.now();
    return this.storage.transactionSync(() => {
      // Purge expired active leases AND abandoned unleased queue requests (no poll heartbeat for >15s).
      // Actively polling requests refresh last_seen while preserving original created_at FIFO order.
      this.storage.sql.exec(
        "DELETE FROM inference_queue WHERE (lease_until > 0 AND lease_until < ?) OR (lease_until = 0 AND COALESCE(NULLIF(last_seen, 0), created_at) < ?)",
        now,
        now - 15000,
      );
      this.storage.sql.exec(
        "INSERT INTO inference_queue (request_id, created_at, lease_until, last_seen) VALUES (?, ?, 0, ?) ON CONFLICT(request_id) DO UPDATE SET last_seen = excluded.last_seen",
        requestId,
        now,
        now,
      );
      const active =
        this.storage.sql
          .exec<{ count: number }>(
            "SELECT count(*) AS count FROM inference_queue WHERE lease_until > ?",
            now,
          )
          .toArray()[0]?.count || 0;
      if (active >= limit) return false;
      const next = this.storage.sql
        .exec<{ request_id: string }>(
          "SELECT request_id FROM inference_queue WHERE lease_until=0 ORDER BY created_at,request_id LIMIT 1",
        )
        .toArray()[0]?.request_id;
      if (next && next !== requestId) return false;
      this.storage.sql.exec(
        "UPDATE inference_queue SET lease_until=? WHERE request_id=?",
        now + 60000,
        requestId,
      );
      return true;
    });
  }

  releaseInference(requestId: string): void {
    this.storage.sql.exec("DELETE FROM inference_queue WHERE request_id=?", requestId);
  }

  enqueue(event: CRMEvent): void {
    if (
      event.record.lead_id !== event.leadId ||
      !event.id ||
      !event.sessionId ||
      !Number.isSafeInteger(event.version) ||
      event.version < 1 ||
      JSON.stringify(event).length > 64000
    )
      throw new Error("Invalid CRM event");
    const sheetEligible = event.type !== "lead_indexed" && event.sheetEligible !== false;
    this.storage.transactionSync(() => {
      const record = event.record;
      const displayName = record.contact_consent ? record.customer_name : "";
      const searchText = [
        displayName,
        record.contact_consent ? record.email : "",
        record.contact_consent ? record.phone : "",
        record.customer_need,
        record.objections,
        record.next_action,
        record.campaign_source,
      ]
        .join(" ")
        .toLowerCase()
        .slice(0, 4000);
      this.storage.sql.exec(
        `INSERT INTO owner_leads (
          lead_id,session_id,visitor_id,category,score,campaign_source,display_name,
          search_text,last_activity,record_version
        ) VALUES (?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(lead_id) DO UPDATE SET
          session_id=excluded.session_id,visitor_id=excluded.visitor_id,
          category=excluded.category,score=excluded.score,
          campaign_source=excluded.campaign_source,display_name=excluded.display_name,
          search_text=excluded.search_text,last_activity=excluded.last_activity,
          record_version=excluded.record_version
        WHERE excluded.record_version >= owner_leads.record_version`,
        event.leadId,
        event.sessionId,
        event.visitorId,
        record.qualification_status,
        record.lead_score,
        record.campaign_source,
        displayName,
        searchText,
        record.last_activity,
        event.version,
      );
      if (
        this.storage.sql.exec("SELECT 1 FROM crm_events WHERE event_id = ?", event.id).toArray()
          .length
      )
        return;
      if (!sheetEligible) return;
      this.storage.sql.exec(
        "INSERT INTO crm_events (event_id, lead_id, payload, status, created_at) VALUES (?, ?, ?, 'pending', ?)",
        event.id,
        event.leadId,
        JSON.stringify(event),
        Date.now(),
      );
      this.storage.sql.exec(
        `INSERT INTO crm_leads (lead_id, version, payload, status) VALUES (?, ?, ?, 'pending')
         ON CONFLICT(lead_id) DO UPDATE SET version=excluded.version, payload=excluded.payload,
         status=CASE WHEN crm_leads.status='blocked' THEN 'blocked' ELSE 'pending' END
         WHERE excluded.version > crm_leads.version`,
        event.leadId,
        event.version,
        JSON.stringify(event.record),
      );
    });
  }

  allowAdminLogin(ip: string): boolean {
    return this.take(`admin-login:${ip.slice(0, 80)}`, 5, 15 * 60 * 1000);
  }

  createAdminSession(tokenHash: string, csrfToken: string, now = Date.now()): void {
    this.storage.sql.exec(
      "DELETE FROM admin_sessions WHERE expires_at<? OR last_seen<?",
      now,
      now - 30 * 60 * 1000,
    );
    this.storage.sql.exec(
      "INSERT INTO admin_sessions VALUES (?,?,?,?,?)",
      tokenHash,
      csrfToken,
      now,
      now,
      now + 8 * 60 * 60 * 1000,
    );
  }

  validateAdminSession(tokenHash: string, now = Date.now()): { csrfToken: string } | null {
    const row = this.storage.sql
      .exec<{
        csrf_token: string;
        last_seen: number;
        expires_at: number;
      }>("SELECT csrf_token,last_seen,expires_at FROM admin_sessions WHERE token_hash=?", tokenHash)
      .toArray()[0];
    if (!row || row.expires_at <= now || row.last_seen <= now - 30 * 60 * 1000) {
      this.storage.sql.exec("DELETE FROM admin_sessions WHERE token_hash=?", tokenHash);
      return null;
    }
    this.storage.sql.exec(
      "UPDATE admin_sessions SET last_seen=? WHERE token_hash=?",
      now,
      tokenHash,
    );
    return { csrfToken: row.csrf_token };
  }

  destroyAdminSession(tokenHash: string): void {
    this.storage.sql.exec("DELETE FROM admin_sessions WHERE token_hash=?", tokenHash);
  }

  ownerLeadIndex(leadId: string): OwnerLeadSummary | null {
    const row = this.storage.sql
      .exec<OwnerLeadDBRow>(
        `SELECT o.*,
          COALESCE(c.status,'not_eligible') AS sync_status,
          c.last_error AS sync_error
        FROM owner_leads o LEFT JOIN crm_leads c ON c.lead_id=o.lead_id
        WHERE o.lead_id=?`,
        leadId,
      )
      .toArray()[0];
    return row ? this.ownerSummary(row) : null;
  }

  ownerLeads(args: {
    category?: string;
    followUp?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }): {
    leads: OwnerLeadSummary[];
    counts: Record<string, number>;
    total: number;
  } {
    const categories = new Set(["strong", "medium", "weak", "insufficient_evidence"]);
    const statuses = new Set(["unreviewed", "follow_up", "contacted", "closed"]);
    const where: string[] = [];
    const values: (string | number)[] = [];
    if (args.category && categories.has(args.category)) {
      where.push("o.category=?");
      values.push(args.category);
    }
    if (args.followUp && statuses.has(args.followUp)) {
      where.push("o.follow_up_status=?");
      values.push(args.followUp);
    }
    const search = String(args.search || "")
      .trim()
      .toLowerCase()
      .slice(0, 120);
    if (search) {
      where.push("o.search_text LIKE ?");
      values.push(`%${search.replace(/[\\%_]/g, "\\$&")}%`);
    }
    const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const limit = Math.min(100, Math.max(1, Number(args.limit) || 25));
    const offset = Math.max(0, Number(args.offset) || 0);
    const rows = this.storage.sql
      .exec<OwnerLeadDBRow>(
        `SELECT o.*,COALESCE(c.status,'not_eligible') AS sync_status,c.last_error AS sync_error
         FROM owner_leads o LEFT JOIN crm_leads c ON c.lead_id=o.lead_id
         ${clause} ORDER BY o.last_activity DESC,o.lead_id LIMIT ? OFFSET ?`,
        ...values,
        limit,
        offset,
      )
      .toArray();
    const total = Number(
      this.storage.sql
        .exec<{ count: number }>(`SELECT count(*) AS count FROM owner_leads o ${clause}`, ...values)
        .toArray()[0]?.count || 0,
    );
    const counts = Object.fromEntries(
      this.storage.sql
        .exec<{ category: string; count: number }>(
          "SELECT category,count(*) AS count FROM owner_leads GROUP BY category",
        )
        .toArray()
        .map((row) => [row.category, Number(row.count)]),
    );
    return { leads: rows.map((row) => this.ownerSummary(row)), counts, total };
  }

  setOwnerFollowUp(leadId: string, status: OwnerFollowUpStatus): boolean {
    if (!new Set(["unreviewed", "follow_up", "contacted", "closed"]).has(status)) return false;
    this.storage.sql.exec(
      "UPDATE owner_leads SET follow_up_status=?,follow_up_updated_at=? WHERE lead_id=?",
      status,
      new Date().toISOString(),
      leadId,
    );
    return Boolean(this.ownerLeadIndex(leadId));
  }

  private ownerSummary(row: OwnerLeadDBRow): OwnerLeadSummary {
    return {
      leadId: row.lead_id,
      sessionId: row.session_id,
      visitorId: row.visitor_id,
      category: row.category,
      score: Number(row.score),
      campaignSource: row.campaign_source,
      displayName: row.display_name,
      lastActivity: row.last_activity,
      recordVersion: Number(row.record_version),
      followUpStatus: row.follow_up_status,
      syncStatus: row.sync_status || "not_eligible",
      syncError: row.sync_error || undefined,
    };
  }

  pending(): boolean {
    return (
      this.storage.sql
        .exec("SELECT 1 FROM crm_events WHERE status IN ('pending','processing') LIMIT 1")
        .toArray().length > 0
    );
  }
  metrics() {
    return {
      sync: this.storage.sql
        .exec(
          "SELECT status, count(*) AS count, max(attempts) AS max_attempts, min(next_retry) AS next_retry, last_error FROM crm_events GROUP BY status,last_error",
        )
        .toArray(),
      leads: this.storage.sql
        .exec(
          "SELECT status, count(*) AS count, last_error FROM crm_leads GROUP BY status,last_error",
        )
        .toArray(),
      usage: this.storage.sql
        .exec("SELECT * FROM usage_counters WHERE expires >= ? LIMIT 50", Date.now())
        .toArray(),
    };
  }
  recover(): void {
    this.storage.sql.exec(
      "UPDATE crm_events SET status='pending', next_retry=0 WHERE status!='delivered'",
    );
    this.storage.sql.exec(
      "UPDATE crm_leads SET status='pending', last_error=NULL WHERE status='blocked'",
    );
  }

  async checkSheets(): Promise<{
    ok: boolean;
    leads?: number;
    events?: number;
    category?: string;
    diagnostic?: string;
  }> {
    try {
      const inventory = await (await this.adapter()).inspect();
      return {
        ok: true,
        leads: inventory.leads.size,
        events: inventory.events.size,
      };
    } catch (error) {
      return {
        ok: false,
        category: error instanceof DeliveryError ? error.category : "network_or_internal",
        diagnostic: error instanceof DeliveryError ? error.diagnostic : undefined,
      };
    }
  }

  private meta(key: string): string | undefined {
    return this.storage.sql
      .exec<{ value: string }>("SELECT value FROM crm_meta WHERE key = ?", key)
      .toArray()[0]?.value;
  }
  private setMeta(key: string, value: string): void {
    this.storage.sql.exec(
      "INSERT INTO crm_meta VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      key,
      value,
    );
  }
  private async adapter(): Promise<SheetsAdapter> {
    if (this.dependencies.adapter) return this.dependencies.adapter();
    return new SheetsAdapter(this.config.crm, await googleToken(this.env));
  }

  private async initialize(adapter: SheetsAdapter): Promise<void> {
    const destination = `${this.config.crm.spreadsheetId}/${this.config.crm.leadsTab}/${this.config.crm.eventsTab}`;
    const bound = this.meta("destination");
    if (bound && bound !== destination)
      throw new DeliveryError("destination_changed_requires_migration");
    if (this.meta("initialized")) return;
    const found = await adapter.inspect();
    this.storage.transactionSync(() => {
      for (const [id, row] of found.leads)
        this.storage.sql.exec("UPDATE crm_leads SET row_number=? WHERE lead_id=?", row, id);
      for (const [id, row] of found.events)
        this.storage.sql.exec(
          "UPDATE crm_events SET row_number=?, status='delivered' WHERE event_id=?",
          row,
          id,
        );
      for (const id of found.duplicateLeadIds)
        this.storage.sql.exec(
          "UPDATE crm_leads SET status='blocked',last_error='duplicate_existing_lead' WHERE lead_id=?",
          id,
        );
      for (const id of found.duplicateEventIds)
        this.storage.sql.exec(
          "UPDATE crm_events SET status='blocked',last_error='duplicate_existing_event' WHERE event_id=?",
          id,
        );
      this.setMeta("next_lead_row", String(found.nextLeadRow));
      this.setMeta("next_event_row", String(found.nextEventRow));
      this.setMeta("destination", destination);
      this.setMeta("initialized", "1");
    });
  }

  private reserve(batch: DueEvent[]): void {
    let nextLead = Number(this.meta("next_lead_row")),
      nextEvent = Number(this.meta("next_event_row"));
    this.storage.transactionSync(() => {
      for (const event of batch) {
        const lead = this.storage.sql
          .exec<LeadRow>("SELECT * FROM crm_leads WHERE lead_id=?", event.lead_id)
          .toArray()[0];
        if (!lead || lead.row_number === null) {
          const row = nextLead++;
          this.storage.sql.exec(
            "UPDATE crm_leads SET row_number=? WHERE lead_id=?",
            row,
            event.lead_id,
          );
        }
        if (event.row_number === null) {
          event.row_number = nextEvent++;
          this.storage.sql.exec(
            "UPDATE crm_events SET row_number=? WHERE event_id=?",
            event.row_number,
            event.event_id,
          );
        }
        this.storage.sql.exec(
          "UPDATE crm_events SET status='processing' WHERE event_id=?",
          event.event_id,
        );
      }
      this.setMeta("next_lead_row", String(nextLead));
      this.setMeta("next_event_row", String(nextEvent));
    });
  }

  async drain(): Promise<void> {
    if (this.config.crm.provider !== "sheets") return;
    const batch = this.storage.sql
      .exec<DueEvent>(
        "SELECT event_id,lead_id,payload,row_number,attempts FROM crm_events WHERE status IN ('pending','processing') AND next_retry<=? ORDER BY created_at,event_id LIMIT 25",
        Date.now(),
      )
      .toArray();
    if (!batch.length || !this.take("sync_batch", this.config.limits.syncBatchesPerMinute, 60000))
      return;
    try {
      const adapter = await this.adapter();
      await this.initialize(adapter);
      const leadCache = new Map<string, LeadRow | undefined>();
      const getLeadRow = (leadId: string): LeadRow | undefined => {
        if (!leadCache.has(leadId)) {
          leadCache.set(
            leadId,
            this.storage.sql
              .exec<LeadRow>("SELECT * FROM crm_leads WHERE lead_id=?", leadId)
              .toArray()[0],
          );
        }
        return leadCache.get(leadId);
      };
      const eligible = batch.filter((event) => {
        const lead = getLeadRow(event.lead_id);
        return lead?.status !== "blocked";
      });
      if (!eligible.length) return;
      this.reserve(eligible);
      leadCache.clear();
      const writes: {
        tab: "leads" | "events";
        row: number;
        id: string;
        values: Cell[];
      }[] = [];
      const addedLeads = new Set<string>();
      for (const item of eligible) {
        const event = JSON.parse(item.payload) as CRMEvent;
        const lead = getLeadRow(item.lead_id);
        if (!lead) continue;
        if (!addedLeads.has(item.lead_id)) {
          const record = JSON.parse(lead.payload) as CRMLeadRecord;
          writes.push({
            tab: "leads",
            row: lead.row_number!,
            id: item.lead_id,
            values: GOOGLE_SHEETS_CONFIG.columns.map(
              (key) => record[key as keyof CRMLeadRecord] as Cell,
            ),
          });
          addedLeads.add(item.lead_id);
        }
        const summary = JSON.stringify({
          stage: event.record.current_stage,
          score: event.record.lead_score,
          qualification: event.record.qualification_status,
        });
        writes.push({
          tab: "events",
          row: item.row_number!,
          id: item.event_id,
          values: [
            item.event_id,
            item.lead_id,
            event.visitorId,
            event.type,
            event.timestamp,
            event.record.campaign_source,
            summary,
            "delivered",
            item.attempts,
            new Date().toISOString(),
            "direct_sheets_api",
          ],
        });
      }
      await adapter.write(writes);
      this.storage.transactionSync(() => {
        const now = Date.now();
        for (const item of eligible) {
          const event = JSON.parse(item.payload) as CRMEvent;
          this.storage.sql.exec(
            "UPDATE crm_events SET status='delivered',attempts=attempts+1,next_retry=0,last_error=NULL,delivered_at=? WHERE event_id=?",
            now,
            item.event_id,
          );
          this.storage.sql.exec(
            "UPDATE crm_leads SET synced_version=max(synced_version,?),status=CASE WHEN version<=? THEN 'delivered' ELSE 'pending' END,last_error=NULL WHERE lead_id=?",
            event.version,
            event.version,
            item.lead_id,
          );
        }
      });
    } catch (error) {
      const failure =
        error instanceof DeliveryError ? error : new DeliveryError("network_or_internal", true);
      for (const item of batch)
        this.storage.sql.exec(
          "UPDATE crm_events SET status=?,attempts=attempts+1,next_retry=?,last_error=? WHERE event_id=? AND status!='delivered'",
          failure.retryable ? "pending" : "blocked",
          Date.now() + Math.max(failure.retryAfterMs, retryDelay(item.attempts + 1)),
          failure.category,
          item.event_id,
        );
      if (!failure.retryable)
        for (const item of batch)
          this.storage.sql.exec(
            "UPDATE crm_leads SET status='blocked',last_error=? WHERE lead_id=?",
            failure.category,
            item.lead_id,
          );
      console.warn(
        JSON.stringify({
          component: "central_crm",
          category: failure.category,
          count: batch.length,
        }),
      );
    }
  }
}
