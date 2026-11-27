# ADMIN OPERATIONS RUNBOOK: CONTROL CENTER & MANAGEMENT APIS

**Platform:** AI Super Sales Agent X  
**Access URL:** `https://<YOUR_WORKER_URL>/admin`  
**Authentication Requirements:** Cloudflare Access or Admin Bearer Token

---

## 1. Administrative Authentication

### Method A: Cloudflare Access (Recommended for Humans)

When deployed behind Cloudflare Zero Trust Access:

- Operators authenticate via corporate SSO / Google Workspace.
- Cloudflare passes the `cf-access-jwt-assertion` header and `cf-access-authenticated-user-email`.
- The platform automatically validates the JWT, verifies the audience tag, and attributes all audit log actions to the operator's corporate email address.

### Method B: Bearer Token (Recommended for Automation / CLI)

For automated scripts, load testing, or API calls:

```http
GET /api/admin/businesses HTTP/1.1
Host: ai-super-sales-agent-x-staging.workers.dev
Authorization: Bearer <ADMIN_TOKEN>
```

_Note: Passing tokens via query parameters (`?token=...`) is strictly rejected (HTTP 401)._

---

## 2. Control Center Dashboard Tabs

### Tab 1: System Overview

- **Metrics Displayed:** Total registered businesses, active tenants count, paused tenants count, 24h lead volume, CRM sync health.
- **System Health Indicator:** Real-time health badge verifying Cloudflare D1 connectivity and Workers AI availability.

### Tab 2: Businesses Directory

- **Functionality:** Search, filter, and view all registered business tenants.
- **Actions:**
  - **Open Landing:** Direct 1-click link to customer-facing `/b/<slug>` page.
  - **Edit Config:** Opens the visual Configuration Editor.
  - **Pause / Activate:** Toggles business status between `active` and `paused` with instant edge cache invalidation.

### Tab 3: Onboarding Wizard

- Step-by-step guided creation of new businesses without writing code or redeploying the Worker. (See `docs/TENANT_ONBOARDING.md`).

### Tab 4: Configuration Editor

- Live visual editing of tenant identity (name, tagline, consultant persona, brand colors), pricing tiers, qualification questions, objection handling, and FAQs.
- Saving changes automatically creates an immutable version entry in D1 and records an audit log.

### Tab 5: CRM Management

- Real-time status of connected Google Sheets for each business.
- **"Verify Connection" Button:** Runs a live probe against Google Sheets API v4, displaying confirmed row counts or error codes.

### Tab 6: AI Engine Management

- Monitor Cloudflare Workers AI model status (`@cf/zai-org/glm-4.7-flash`).
- View and toggle deterministic consultative fallback settings.

### Tab 7: Tamper-Evident Audit Logs

- Comprehensive chronological view of administrative actions.
- Displays Timestamp, Business ID, Action (e.g. `business.create`, `config.update`, `status.paused`), Actor email, and detailed JSON diff.

---

## 3. Emergency Administrative Operations

### Immediate Business Suspension

To instantly pause a business experiencing an issue or abuse:

1. In the Control Center Businesses tab, click **"Pause"** on the target tenant.
2. _Via API:_
   ```bash
   curl -X POST "https://<WORKER_URL>/api/admin/businesses/<BUSINESS_ID>/status" \
     -H "Authorization: Bearer <ADMIN_TOKEN>" \
     -H "Content-Type: application/json" \
     -d '{"status":"paused","reason":"Security suspension"}'
   ```
   _Result:_ Edge cache is invalidated immediately; customer chat sessions return HTTP 503 within milliseconds.

### Rotating the Admin Token

1. Generate a new high-entropy token:
   ```powershell
   [Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Minimum 0 -Maximum 256 }))
   ```
2. Set the new secret in Cloudflare:
   ```powershell
   npx wrangler secret put ADMIN_TOKEN
   ```
3. Update local automation scripts or `.staging_admin_token` (never commit secret files to Git).
