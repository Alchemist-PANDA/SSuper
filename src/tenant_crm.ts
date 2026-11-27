import { DeliveryError, googleToken, retryDelay, SheetsAdapter } from "./sheets";
import { GOOGLE_SHEETS_CONFIG } from "./automation";
import type { Tenant, TenantEnv } from "./tenants";
import type { CRMLeadRecord } from "./types/sales";
export interface CRMEvent {
  id: string;
  tenantId: string;
  leadId: string;
  version: number;
  type: string;
  record: CRMLeadRecord;
}
export class TenantCRM {
  constructor(
    private storage: DurableObjectStorage,
    private tenant: Tenant,
    private env: TenantEnv,
  ) {
    storage.sql
      .exec(`CREATE TABLE IF NOT EXISTS crm_leads (lead_id TEXT PRIMARY KEY, version INTEGER NOT NULL, payload TEXT NOT NULL, row_number INTEGER UNIQUE, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_retry INTEGER NOT NULL DEFAULT 0, last_error TEXT, synced_version INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS crm_history (event_id TEXT PRIMARY KEY, lead_id TEXT NOT NULL, version INTEGER NOT NULL, event_type TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS crm_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS usage_counters (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS crm_due ON crm_leads(status, next_retry);`);
  }
  take(key: string, limit: number, windowMs: number): boolean {
    const now = Date.now(),
      bucket = `${key}:${Math.floor(now / windowMs)}`;
    return this.storage.transactionSync(() => {
      this.storage.sql.exec("DELETE FROM usage_counters WHERE expires < ?", now);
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
  enqueue(event: CRMEvent): void {
    if (
      event.tenantId !== this.tenant.id ||
      event.record.lead_id !== event.leadId ||
      !Number.isSafeInteger(event.version) ||
      event.version < 1 ||
      JSON.stringify(event).length > 64000
    )
      throw new Error("Invalid tenant event");
    this.storage.transactionSync(() => {
      if (
        this.storage.sql
          .exec("SELECT event_id FROM crm_history WHERE event_id = ?", event.id)
          .toArray().length
      )
        return;
      this.storage.sql.exec(
        "INSERT INTO crm_history VALUES (?, ?, ?, ?, ?)",
        event.id,
        event.leadId,
        event.version,
        event.type,
        Date.now(),
      );
      this.storage.sql.exec(
        `INSERT INTO crm_leads (lead_id, version, payload, status) VALUES (?, ?, ?, 'pending') ON CONFLICT(lead_id) DO UPDATE SET version = excluded.version, payload = excluded.payload, status = CASE WHEN crm_leads.status = 'blocked' THEN 'blocked' ELSE 'pending' END WHERE excluded.version > crm_leads.version`,
        event.leadId,
        event.version,
        JSON.stringify(event.record),
      );
    });
  }
  pending(): boolean {
    return (
      this.storage.sql
        .exec("SELECT 1 FROM crm_leads WHERE status IN ('pending', 'processing') LIMIT 1")
        .toArray().length > 0
    );
  }
  metrics() {
    return {
      tenantId: this.tenant.id,
      sync: this.storage.sql
        .exec(
          "SELECT status, count(*) AS count, max(attempts) AS max_attempts, min(next_retry) AS next_retry, last_error FROM crm_leads GROUP BY status, last_error",
        )
        .toArray(),
      usage: this.storage.sql.exec("SELECT * FROM usage_counters").toArray(),
    };
  }
  recover() {
    this.storage.sql.exec(
      "UPDATE crm_leads SET status = 'pending', next_retry = 0 WHERE status = 'blocked'",
    );
  }
  async drain(): Promise<void> {
    if (this.tenant.crm.provider !== "sheets") return;
    const batch = this.storage.sql
      .exec<{
        lead_id: string;
        version: number;
        payload: string;
        row_number: number | null;
        attempts: number;
      }>(
        "SELECT * FROM crm_leads WHERE status IN ('pending', 'processing') AND next_retry <= ? ORDER BY next_retry, lead_id LIMIT 25",
        Date.now(),
      )
      .toArray();
    if (!batch.length || !this.take("sync_batch", this.tenant.limits.syncBatchesPerMinute, 60000))
      return;
    try {
      const adapter = new SheetsAdapter(this.tenant, await googleToken(this.env, this.tenant));
      let nextRow: number;
      const meta = this.storage.sql
        .exec<{ value: string }>("SELECT value FROM crm_meta WHERE key = 'next_row'")
        .toArray()[0];
      const destination = `${this.tenant.crm.spreadsheetId}/${this.tenant.crm.tab}`;
      const bound = this.storage.sql
        .exec<{ value: string }>("SELECT value FROM crm_meta WHERE key = 'destination'")
        .toArray()[0];
      if (bound && bound.value !== destination)
        throw new DeliveryError("destination_changed_requires_migration");
      if (!meta) {
        const existing = await adapter.inspect();
        nextRow = Math.max(1, ...existing.values()) + 1;
        this.storage.transactionSync(() => {
          for (const [id, row] of existing)
            this.storage.sql.exec("UPDATE crm_leads SET row_number = ? WHERE lead_id = ?", row, id);
          this.storage.sql.exec("INSERT INTO crm_meta VALUES ('next_row', ?)", String(nextRow));
          this.storage.sql.exec("INSERT INTO crm_meta VALUES ('destination', ?)", destination);
        });
      } else {
        nextRow = Number(meta.value);
      }
      this.storage.transactionSync(() => {
        for (const item of batch) {
          const saved = this.storage.sql
            .exec<{ row_number: number | null }>(
              "SELECT row_number FROM crm_leads WHERE lead_id = ?",
              item.lead_id,
            )
            .toArray()[0];
          item.row_number = saved.row_number || nextRow++;
          this.storage.sql.exec(
            "UPDATE crm_leads SET row_number = ?, status = 'processing' WHERE lead_id = ?",
            item.row_number,
            item.lead_id,
          );
        }
        this.storage.sql.exec(
          "UPDATE crm_meta SET value = ? WHERE key = 'next_row'",
          String(nextRow),
        );
      });
      await adapter.write(
        batch.map((item) => {
          const record = JSON.parse(item.payload);
          return {
            row: item.row_number!,
            leadId: item.lead_id,
            values: GOOGLE_SHEETS_CONFIG.columns.map((c) => record[c]),
          };
        }),
      );
      this.storage.transactionSync(() => {
        for (const item of batch)
          this.storage.sql.exec(
            "UPDATE crm_leads SET synced_version = ?, status = CASE WHEN version = ? THEN 'delivered' ELSE 'pending' END, attempts = 0, next_retry = 0, last_error = NULL WHERE lead_id = ?",
            item.version,
            item.version,
            item.lead_id,
          );
      });
    } catch (error) {
      const e =
        error instanceof DeliveryError ? error : new DeliveryError("network_or_internal", true);
      for (const item of batch)
        this.storage.sql.exec(
          "UPDATE crm_leads SET status = ?, attempts = attempts + 1, next_retry = ?, last_error = ? WHERE lead_id = ?",
          e.retryable ? "pending" : "blocked",
          Date.now() + Math.max(e.retryAfterMs, retryDelay(item.attempts + 1)),
          e.category,
          item.lead_id,
        );
      console.warn(
        JSON.stringify({
          component: "crm",
          tenant: this.tenant.id,
          category: e.category,
          count: batch.length,
        }),
      );
    }
  }
}
