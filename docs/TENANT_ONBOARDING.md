# TENANT ONBOARDING OPERATOR RUNBOOK

**Platform:** AI Super Sales Agent X  
**Capability:** Zero-Code, Zero-Downtime Tenant Onboarding  
**User Interface:** Control Center (`/admin` -> Onboarding Wizard Tab)  
**API Endpoint:** `POST /api/admin/businesses`

---

## 1. Onboarding Overview

The platform supports adding new businesses in real time without restarting Workers, modifying code, or deploying configuration files. The newly onboarded tenant is immediately accessible at `/b/<slug>` upon completion.

---

## 2. Onboarding via Control Center Wizard (4 Steps)

### Step 1: Select Industry Template

1. Navigate to `https://<YOUR_WORKER_URL>/admin`.
2. Click the **"Onboarding Wizard"** tab.
3. Select an industry template:
   - **Real Estate:** Apex Realty template with investor qualification questions and high-yield objection counters.
   - **Dental & Healthcare:** Smile Dental template with treatment discovery and patient intake flow.
   - **SaaS & Cloud:** B2B enterprise tiering and technical qualification.
   - **Legal Advisory:** Corporate law consultation and intake screening.
   - **Retail & Hospitality:** Customer service, booking, and catering inquiries.
   - **Custom / Generic:** Clean baseline with flexible customization.

### Step 2: Configure Business Identity & Offerings

1. **Business Name:** e.g. "Apex Realty Group"
2. **Slug:** Unique lowercase URL identifier (e.g. `apex-realty`). Must match `^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$`.
3. **Tagline:** One-sentence customer-facing value proposition.
4. **Consultant Name:** Name of the AI sales advisor persona (e.g. "Sarah Jenkins").
5. **Pricing Tiers:** Define 2 to 4 service or product tiers with transparent prices and descriptions.

### Step 3: Google Sheets CRM Integration

1. Create a Google Spreadsheet (e.g., "Test-CRM-Apex-Realty").
2. Share the spreadsheet with the Service Account email:
   `aisales-sheets@aisales-515311.iam.gserviceaccount.com` (Permission: **Editor**).
3. Paste the Spreadsheet ID into the CRM configuration field.
4. Click **"Verify Google Sheets Connection"**. The system executes a live probe against Google Sheets API v4.
   - _If valid:_ Shows green checkmark with existing lead and event row counts.
   - _If invalid/placeholder:_ Displays immediate error message preventing misconfiguration.

### Step 4: Review & Activate

1. Verify configuration details and qualification questions.
2. Click **"Deploy Business"**.
3. The platform creates the business record in D1, writes Version 1 of the configuration, records an audit log, and activates the live endpoint at `/b/<slug>`.

---

## 3. Programmatic Onboarding via REST API

Operators can automate onboarding using the administrative REST API:

```http
POST /api/admin/businesses HTTP/1.1
Host: ai-super-sales-agent-x-staging.workers.dev
Authorization: Bearer <ADMIN_TOKEN>
Content-Type: application/json

{
  "name": "Artisan Bakery & Café",
  "slug": "artisan-bakery",
  "category": "generic",
  "googleSheetId": "1qK71oqwmZoyoHDVeQbXdMfDEZ7ZaUWB8Grvf1FzTXGo"
}
```

### Successful Response (HTTP 201 Created)

```json
{
  "success": true,
  "business": {
    "id": "biz_artisan_bakery_171128",
    "name": "Artisan Bakery & Café",
    "slug": "artisan-bakery",
    "category": "generic",
    "status": "active",
    "createdAt": "2026-11-27T16:00:00.000Z"
  },
  "config": {
    "version": 1,
    "identity": { "name": "Artisan Bakery & Café", ... },
    "crm": { "spreadsheetId": "1qK71oqwmZoyoHDVeQbXdMfDEZ7ZaUWB8Grvf1FzTXGo" }
  }
}
```

---

## 4. Verification & Smoke Testing

Immediately following onboarding:

1. Open `https://<YOUR_WORKER_URL>/b/<slug>`.
2. Confirm the business name, consultant persona, and welcome message render correctly.
3. Send a test message (e.g., "Hi, what services do you provide?").
4. Confirm the response reflects the configured business identity and service tiers.
