# CRM MULTI-TENANT DESIGN — 10 INDEPENDENT GOOGLE SHEETS

## 1. Architectural Model

In AI Super Sales Agent X, every business owns an independent CRM destination.
The system preserves the battle-tested direct Google Sheets API v4 engine, but evolves it from a single global coordinator into **tenant-isolated CRM coordinators**.

```
  Business A (Apex Realty)    ──▶  crm~biz_01 (Durable Object)  ──▶  Google Sheet A
  Business B (Smile Dental)   ──▶  crm~biz_02 (Durable Object)  ──▶  Google Sheet B
  Business C (Tech Agency)    ──▶  crm~biz_03 (Durable Object)  ──▶  Google Sheet C
  ...                         ...                               ...
  Business J (Global Academy) ──▶  crm~biz_10 (Durable Object)  ──▶  Google Sheet J
```

---

## 2. Fundamental Guarantees

1. **One Engine, Ten Coordinators:**
   The `CentralCRM` class encapsulates all SQLite outbox management, batch reservations, Google API retries, and error categorization.
   However, instead of one `__crm__` instance, each business has its own Durable Object: `crm~{businessId}`.
2. **Strict Destination Binding:**
   The CRM DO records the target spreadsheet destination (`${spreadsheetId}/${leadsTab}/${eventsTab}`) in its private SQLite `crm_meta` table.
   If an administrator updates the spreadsheet ID, a deliberate migration or reset path is enforced (`destination_changed_requires_migration`) to prevent cross-sheet pollution or orphaned row counters.
3. **Never Trust Browser-Supplied Spreadsheet IDs:**
   The client chat widget has zero knowledge of Google Spreadsheet IDs. The spreadsheet mapping is retrieved exclusively from the authoritative, verified tenant record in D1/config.
4. **Credential Isolation:**
   A single platform service account (via `web-auth-library` and `GOOGLE_CLOUD_CREDENTIALS`) can be granted editor permissions across multiple client sheets. Because the credentials have write access to multiple sheets, strict server-side destination verification is enforced at the RPC boundary before any write request is constructed.
5. **No Shared Locks:**
   If Google Sheet A suffers an outage or rate-limit (HTTP 429), only `crm~biz_01` pauses and retries with exponential backoff. Businesses B through J continue draining their leads without delay.

---

## 3. Durable Outbox & Reconciliation

Each `crm~{businessId}` SQLite database maintains:

- `crm_leads`: Stores authoritative `lead_id`, `version`, `payload` (full contact, score, stage), `row_number` (reserved row index), and `status` (`pending`, `delivered`, `blocked`).
- `crm_events`: Append-only stream of sales events (`lead_qualified`, `booking_click`, `human_handover`), with `event_id = ${leadId}:${version}:${type}`.
- `crm_meta`: Tracks `next_lead_row`, `next_event_row`, `destination`, and `initialized` flag.

### Batch Drain & Quota Management:

- Drain batches run asynchronously via DO alarms/schedules.
- Batches of up to 25 events are reserved in atomic SQLite transactions.
- Values are written using `valueInputOption: "RAW"` so user strings (such as names starting with `=`) are never interpreted as executable formulas.
- Transient network or 429 errors trigger exponential backoff with jitter up to 1 hour max.
- Customer chat execution never waits for Google Sheets responses.
