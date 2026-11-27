# INCIDENT RESPONSE & TROUBLESHOOTING RUNBOOK

**Platform:** AI Super Sales Agent X  
**Severity Levels:** SEV-1 (Critical Outage), SEV-2 (Degraded Feature/Tenant), SEV-3 (Minor Anomaly)

---

## 1. Incident Severity Definitions

| Severity             | Definition                                   | Target Resolution Time | Example Scenarios                                            |
| :------------------- | :------------------------------------------- | :--------------------: | :----------------------------------------------------------- |
| **SEV-1 (Critical)** | Entire platform down or total data loss risk |      < 15 minutes      | Edge Worker 500 error on all routes; D1 database unavailable |
| **SEV-2 (High)**     | Single tenant offline or CRM sync failing    |        < 1 hour        | One business CRM receiving 429 errors; Workers AI throttling |
| **SEV-3 (Medium)**   | Non-critical feature or cosmetic anomaly     |       < 24 hours       | Control Center UI rendering bug; slow response on fallback   |

---

## 2. Common Failure Modes & Triage Procedures

### Scenario A: Cloudflare Workers AI Regional Throttling or Outage

- **Symptoms:** Chat latency increases; Workers AI returns HTTP 500 or 504.
- **Automated Mitigation:** The system automatically engages the **Deterministic Consultative Sales Fallback Engine**. The visitor experiences no disruption or error message; responses continue based on the tenant's structured sales rules.
- **Operator Action:**
  1. Inspect the Control Center **"AI Management"** tab to check model health.
  2. If Workers AI is degraded globally, confirm that `fallbackEnabled` is set to `true`.

### Scenario B: Google Sheets API Rate Limiting (HTTP 429)

- **Symptoms:** Leads are delayed from appearing in the target Google Sheet; CRM coordinator logs show `sheets_http_429`.
- **Automated Mitigation:** The tenant's `CRMCoordinator` actor preserves all leads in its private SQLite outbox and begins exponential backoff with jitter (1s, 2s, 4s... up to 60s). Leads are never dropped.
- **Tenant Isolation:** No other tenant is impacted because each business runs an independent `CRMCoordinator`.
- **Operator Action:**
  1. Check Google Cloud Console API quotas for Google Sheets API.
  2. If quota is permanently exhausted, request a quota increase from Google Cloud.

### Scenario C: Rogue or Compromised Business Tenant

- **Symptoms:** Abuse reports, spam messages, or unexpected traffic spike targeting `/b/<slug>`.
- **Operator Action:**
  1. Immediately navigate to `/admin` -> **Businesses Table**.
  2. Click **"Pause"** on the compromised business.
  3. _Result:_ The business immediately enters paused status; customer sessions receive HTTP 503 within milliseconds.

### Scenario D: Cross-Worker Cache Desynchronization

- **Symptoms:** An updated configuration is visible in some edge requests but not others.
- **Root Cause:** A long-lived Worker isolate has not yet expired its 60-second in-memory cache.
- **Operator Action:**
  1. In the Control Center, open **Config Editor** for the business and click **"Save & Invalidate Cache"**.
  2. This issues a cache eviction signal across edge nodes.

---

## 3. Post-Incident Review (PIR) Protocol

Following any SEV-1 or SEV-2 resolution:

1. Export the relevant rows from the D1 `audit_logs` table.
2. Verify that all outbox queues have drained (`syncStatus = 'synced'`).
3. Document root cause, timeline, customer impact, and remediation steps.
