# CRM INTEGRATION GUIDE: DIRECT GOOGLE SHEETS API V4

**Platform:** AI Super Sales Agent X  
**CRM Architecture:** Direct Server-Side Google Sheets API v4 Integration  
**Authentication:** Google Service Account JWT (RS256)  
**Service Account Email:** `aisales-sheets@aisales-515311.iam.gserviceaccount.com`

---

## 1. Google Sheets Architecture

The platform writes lead capture and sales conversion events directly to Google Sheets without third-party middleware (such as Zapier or Make).

```
[ Customer Chat Session ]
          │
          ▼
   [ ChatAgent DO ] (Extracts & Qualifies Lead State)
          │
          ▼
 [ CRMCoordinator DO ] (Tenant Outbox Buffer & Queue)
          │
          ▼  (RS256 JWT Signed Request)
[ Google Sheets API v4 ]
  ├── Append / Update Tab: "Leads" (24 Columns)
  └── Append Tab: "Sales Events" (11 Columns)
```

---

## 2. Tab Schema Specifications

Every destination Google Spreadsheet must contain two tabs with the exact headers defined below:

### Tab 1: "Leads" (24 Columns)

| Col # | Column Header          | Data Type     | Description / Example                                 |
| :---: | :--------------------- | :------------ | :---------------------------------------------------- |
| **A** | `Lead ID`              | String        | Unique ID (`lead_abc12345`)                           |
| **B** | `Created At`           | ISO Timestamp | Lead initialization time                              |
| **C** | `Last Activity`        | ISO Timestamp | Most recent customer message timestamp                |
| **D** | `Business ID`          | String        | Tenant ID (`biz_realty_...`)                          |
| **E** | `Customer Name`        | String        | Lead's full name                                      |
| **F** | `Phone`                | String        | Validated phone number                                |
| **G** | `Email`                | String        | Validated email address                               |
| **H** | `Best Contact Method`  | String        | `email`, `phone`, or `whatsapp`                       |
| **I** | `Preferred Time`       | String        | e.g. "Morning", "After 5 PM"                          |
| **J** | `Campaign Source`      | String        | UTM source or referral parameter                      |
| **K** | `Stage`                | String        | `ENGAGE`, `DISCOVER`, `QUALIFY`, `PROPOSE`, `CONVERT` |
| **L** | `Lead Score`           | Integer       | Calculated qualification score (0 - 100)              |
| **M** | `Qualification Status` | String        | `unqualified`, `promising`, `qualified`               |
| **N** | `Requirements`         | Text          | Captured customer needs / notes                       |
| **O** | `Timeline`             | String        | e.g. "Within 30 days", "Q3"                           |
| **P** | `Budget Range`         | String        | e.g. "$500,000+", "$5,000 - $10,000"                  |
| **Q** | `Decision Maker`       | Boolean       | True / False                                          |
| **R** | `Objections Handled`   | Text          | Comma-separated list of handled objections            |
| **S** | `Booking Intent`       | Boolean       | True if customer requested demo/appointment           |
| **T** | `Handover Requested`   | Boolean       | True if customer asked for human agent                |
| **U** | `Conversion Verified`  | Boolean       | True only when full qualification criteria met        |
| **V** | `Next Action`          | String        | Follow-up directive for sales team                    |
| **W** | `Sheet Row Index`      | Integer       | Physical row number in Google Sheet                   |
| **X** | `Sync Status`          | String        | `synced`, `pending_retry`, `failed`                   |

### Tab 2: "Sales Events" (11 Columns)

| Col # | Column Header   | Data Type     | Description / Example                                     |
| :---: | :-------------- | :------------ | :-------------------------------------------------------- |
| **A** | `Event ID`      | String        | Unique event ID (`evt_abc12345`)                          |
| **B** | `Timestamp`     | ISO Timestamp | Event occurrence time                                     |
| **C** | `Lead ID`       | String        | Target Lead ID                                            |
| **D** | `Business ID`   | String        | Tenant ID                                                 |
| **E** | `Customer Name` | String        | Customer name                                             |
| **F** | `Contact`       | String        | Email or phone                                            |
| **G** | `Event Type`    | String        | `contact_captured`, `stage_advanced`, `booking_requested` |
| **H** | `Details`       | Text          | JSON or text summary of event payload                     |
| **I** | `Stage`         | String        | Sales stage at time of event                              |
| **J** | `Score`         | Integer       | Lead score at time of event                               |
| **K** | `Synced At`     | ISO Timestamp | Time event was confirmed in Sheets                        |

---

## 3. Spreadsheet Setup Instructions

1. Open [Google Sheets](https://sheets.new) and create a new document.
2. Rename "Sheet1" to **`Leads`**.
3. Create a second tab named **`Sales Events`**.
4. In Row 1 of each tab, paste the column header strings listed in Section 2 above.
5. Click **Share** (top right) and invite:
   `aisales-sheets@aisales-515311.iam.gserviceaccount.com`
   Role: **Editor**.
6. Copy the Spreadsheet ID from the URL (the string between `/d/` and `/edit`):
   `https://docs.google.com/spreadsheets/d/`**`<SPREADSHEET_ID>`**`/edit`
7. In the Control Center, input this ID into the business CRM configuration and click **"Verify Google Sheets Connection"**.

---

## 4. Reliability & Idempotency Invariants

1. **Stable Reserved Row Index:** When a lead is first captured, the `CRMCoordinator` reserves a row index. Subsequent qualification updates for that lead perform an in-place cell update on that row, guaranteeing **zero duplicate rows**.
2. **Formula Injection Guard:** All API append/update payloads specify `valueInputOption: 'RAW'`, instructing Google Sheets to treat input literally rather than interpreting formulas.
3. **429 Throttling Backoff:** If Google Sheets API returns HTTP 429 Too Many Requests, the tenant's `CRMCoordinator` enters exponential backoff with random jitter (1s, 2s, 4s, 8s, up to 60s). Other tenants remain unaffected.
