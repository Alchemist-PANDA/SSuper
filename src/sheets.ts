import { getAccessToken } from "web-auth-library/google";
import { GOOGLE_SHEETS_CONFIG } from "./automation";
import type { RuntimeConfig, RuntimeEnv } from "./runtimeConfig";

export const SALES_EVENT_COLUMNS = [
  "event_id",
  "lead_id",
  "visitor_id",
  "event_type",
  "event_timestamp",
  "campaign_source",
  "event_payload_summary",
  "delivery_status",
  "retry_count",
  "processed_at",
  "notes",
] as const;
export type Cell = string | number | boolean;
export type SheetWrite = {
  tab: "leads" | "events";
  row: number;
  id: string;
  values: Cell[];
};
type ValuesResponse = { valueRanges?: { values?: Cell[][] }[] };
export type SheetInventory = {
  leads: Map<string, number>;
  events: Map<string, number>;
  duplicateLeadIds: Set<string>;
  duplicateEventIds: Set<string>;
  nextLeadRow: number;
  nextEventRow: number;
};

export class DeliveryError extends Error {
  constructor(
    public category: string,
    public retryable = false,
    public retryAfterMs = 0,
    public diagnostic?: string,
  ) {
    super(category);
  }
}
export function retryDelay(attempt: number, random = Math.random): number {
  return Math.min(3600000, 30000 * 2 ** Math.min(attempt, 7)) * (0.75 + random() * 0.25);
}
export async function googleToken(env: RuntimeEnv): Promise<string> {
  if (!env.GOOGLE_CLOUD_CREDENTIALS) throw new DeliveryError("credentials_missing");
  try {
    return await getAccessToken({
      credentials: env.GOOGLE_CLOUD_CREDENTIALS,
      scope: "https://www.googleapis.com/auth/spreadsheets",
    });
  } catch {
    throw new DeliveryError("google_auth", true);
  }
}
function quoteTab(tab: string): string {
  return `'${tab.replace(/'/g, "''")}'`;
}
function inventory(ids: Cell[][]) {
  const rows = new Map<string, number>();
  const duplicates = new Set<string>();
  ids.forEach((cells, index) => {
    if (!cells[0]) return;
    const id = String(cells[0]);
    if (rows.has(id)) {
      duplicates.add(id);
      rows.delete(id);
    } else if (!duplicates.has(id)) rows.set(id, index + 2);
  });
  let lastOccupied = 1;
  ids.forEach((cells, index) => {
    if (cells[0]) lastOccupied = index + 2;
  });
  return { rows, duplicates, nextRow: lastOccupied + 1 };
}

export class SheetsAdapter {
  constructor(
    private crm: RuntimeConfig["crm"],
    private token: string,
    private transport: typeof fetch = (input, init) => fetch(input, init),
  ) {}
  private range(tab: "leads" | "events", cells: string): string {
    return `${quoteTab(tab === "leads" ? this.crm.leadsTab : this.crm.eventsTab)}!${cells}`;
  }
  private async request(path: string, init?: RequestInit): Promise<ValuesResponse> {
    if (!this.crm.spreadsheetId) throw new DeliveryError("sheet_missing");
    let response: Response;
    try {
      response = await this.transport(
        `https://sheets.googleapis.com/v4/spreadsheets/${this.crm.spreadsheetId}/values${path}`,
        {
          ...init,
          headers: {
            Authorization: `Bearer ${this.token}`,
            "Content-Type": "application/json",
          },
          signal: init?.signal || AbortSignal.timeout(15000),
        },
      );
    } catch (error) {
      const detail =
        error instanceof Error ? `${error.name}:${error.message}`.slice(0, 240) : "unknown";
      console.warn(JSON.stringify({ component: "sheets_transport", detail }));
      throw new DeliveryError("network_or_timeout", true, 0, detail);
    }
    if (!response.ok) {
      const seconds = Number(response.headers.get("Retry-After"));
      throw new DeliveryError(
        `sheets_http_${response.status}`,
        response.status === 408 || response.status === 429 || response.status >= 500,
        Number.isFinite(seconds) ? Math.min(seconds * 1000, 86400000) : 0,
      );
    }
    return response.json();
  }
  private async read(ranges: string[]): Promise<Cell[][][]> {
    const query = new URLSearchParams();
    for (const range of ranges) query.append("ranges", range);
    query.set("valueRenderOption", "UNFORMATTED_VALUE");
    const data = await this.request(`:batchGet?${query}`);
    if (!data.valueRanges || data.valueRanges.length !== ranges.length)
      throw new DeliveryError("invalid_google_response");
    return data.valueRanges.map((item) => item.values || []);
  }
  private validateHeaders(leads: Cell[][], events: Cell[][]): void {
    if (JSON.stringify(leads[0]) !== JSON.stringify(GOOGLE_SHEETS_CONFIG.columns))
      throw new DeliveryError("leads_schema_mismatch");
    if (JSON.stringify(events[0]) !== JSON.stringify(SALES_EVENT_COLUMNS))
      throw new DeliveryError("events_schema_mismatch");
  }
  async inspect(): Promise<SheetInventory> {
    const [leadHeader, eventHeader, leadIds, eventIds] = await this.read([
      this.range("leads", "A1:X1"),
      this.range("events", "A1:K1"),
      this.range("leads", `A2:A${this.crm.maxRows}`),
      this.range("events", `A2:A${this.crm.maxRows}`),
    ]);
    this.validateHeaders(leadHeader, eventHeader);
    const leadInventory = inventory(leadIds),
      eventInventory = inventory(eventIds);
    return {
      leads: leadInventory.rows,
      events: eventInventory.rows,
      duplicateLeadIds: leadInventory.duplicates,
      duplicateEventIds: eventInventory.duplicates,
      nextLeadRow: leadInventory.nextRow,
      nextEventRow: eventInventory.nextRow,
    };
  }
  async write(rows: SheetWrite[]): Promise<void> {
    if (!rows.length) return;
    const [leadHeader, eventHeader, ...current] = await this.read([
      this.range("leads", "A1:X1"),
      this.range("events", "A1:K1"),
      ...rows.map((item) => this.range(item.tab, `A${item.row}:A${item.row}`)),
    ]);
    this.validateHeaders(leadHeader, eventHeader);
    rows.forEach((item, index) => {
      const expected = item.tab === "leads" ? 24 : SALES_EVENT_COLUMNS.length;
      if (item.row < 2 || item.row > this.crm.maxRows) throw new DeliveryError("sheet_capacity");
      const occupied = current[index]?.[0]?.[0];
      if (occupied && String(occupied) !== item.id)
        throw new DeliveryError("row_moved_or_occupied");
      if (
        item.values.length !== expected ||
        String(item.values[0]) !== item.id ||
        item.values.some((v) => typeof v === "string" && v.length > 40000)
      )
        throw new DeliveryError("invalid_record");
    });
    await this.request(":batchUpdate", {
      method: "POST",
      body: JSON.stringify({
        valueInputOption: "RAW",
        data: rows.map((item) => ({
          range: this.range(
            item.tab,
            `A${item.row}:${item.tab === "leads" ? "X" : "K"}${item.row}`,
          ),
          values: [item.values],
        })),
      }),
    });
  }
}
