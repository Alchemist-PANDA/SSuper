# AI-10-SALES — STAGING RELEASE ACCEPTANCE & ROLLBACK REPORT

**Project Directory:** `C:\Users\CGS_Computer\Downloads\Aisales-10-Business`  
**Staging Worker:** `ai-super-sales-agent-x-staging` (`https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev`)  
**Deployed Candidate Commit:** `647b65791e2e01b98da5dbaf11a0a32422d68552` (`647b657`)  
**Deployed Candidate Version ID (Rolled Back):** `895221bb-d39d-4785-b2ea-99e96a451fd8`  
**Active Live Staging Version ID (Post-Rollback):** `208babe2-1a00-4e31-a716-5b0a30f1105e`  
**Report Date:** 2026-11-27

---

## Production-Readiness Verdict

**NOT APPROVED FOR PRODUCTION.**

Following all 9 mandatory pre-deployment safety checks, commit `647b657` was deployed to `ai-super-sales-agent-x-staging` (`895221bb-d39d-4785-b2ea-99e96a451fd8`) via `npm run deploy:staging`. Post-deployment API acceptance tests across all 10 synthetic businesses, cross-tenant Durable Object isolation, and real Google Sheets CRM verification passed. However, **post-deployment Playwright browser QA immediately detected a release-blocking HTTP 500 regression on `/b/prod-realty-0696`**.

In accordance with the release gate policy, testing was halted and the staging Worker was **immediately rolled back to `208babe2-1a00-4e31-a716-5b0a30f1105e`** (`Apex Luxury Realty` verified healthy post-rollback). Production, Xanders (`C:\Users\CGS_Computer\Downloads\Aisales`), Activepieces, and staging `ADMIN_TOKEN` were never modified.

---

## 1. Mandatory Pre-Deployment Safety Checks (All Passed)

1. **Exact Git Commit & Clean Tree:** `647b65791e2e01b98da5dbaf11a0a32422d68552`, clean working tree.
2. **Deployment Target:** Exclusively `ai-super-sales-agent-x-staging` (enforced by `scripts/deploy-staging.mjs` + `scripts/staging_guard.mjs`).
3. **Cloudflare Bindings Parity:** `DB` (`ai-sales-registry-staging` / `a3cc7e89-6d6e-493d-9413-efccd958a1ab`), `ChatAgent` DO, `AI` (`remote: true`), secrets (`ADMIN_TOKEN`, `GOOGLE_CLOUD_CREDENTIALS`, `SESSION_SECRET`), zero custom routes.
4. **DO Class & Migration Check (`ChatAgent` vs `CRMCoordinator`):** Verified `src/server.ts` exports only `export class ChatAgent extends AIChatAgent<Env>` (`new_sqlite_classes: ["ChatAgent"]`, tag `v1`). `CRMCoordinator` is a logical actor routed inside `ChatAgent` (`crm~${biz.id}`), not a separate DO class binding.
5. **Zero Xanders References:** Confirmed zero references to `ai-super-sales-agent`, `ai-super-sales-agent-staging`, or `1rkprszdvfQJt433_U6fRkelnqzz9pdk0MNPp4WBReAM`.
6. **Rollback Baseline Recorded:** `208babe2-1a00-4e31-a716-5b0a30f1105e`.
7. **D1 Compatibility & Integrity:** Read-only check confirmed 55 businesses and 6 tables intact (`778,240` bytes).
8. **Control Center Tab Count Clarification (7 vs 5):** `ControlCenter.tsx` renders 5 top-level navigation tabs (`Overview`, `Businesses`, `CRM Sync`, `AI Policies`, `Audit Logs`) plus 2 full modal workflows (`OnboardingWizard` via `Add Business` and `ConfigEditor` via `Businesses -> Edit`), totaling the 7 functional views described in earlier documentation. No features were lost.
9. **Pre-Deploy Test & Build Gates:** `npm run test:multi` (`45/45` passed), `staging_guard.test.mjs` + `inference_queue.test.mjs` + `xanders_qualification.test.mjs` (`29/29` passed), `oxlint src/` (`0` errors), and `CLOUDFLARE_ENV=staging npm run build` passed.

---

## 2. Administrator Credential Recovery Status

- Inspected local workspace and brain artifact directory; only `staging_admin_token.txt` (from `2026-11-21 00:10 +05:00`) exists locally, and Cloudflare Secrets (`wrangler secret`) are write-only and cannot be read back.
- **No secret rotation was performed.** Separate owner authorization is required to rotate `ADMIN_TOKEN` on `ai-super-sales-agent-x-staging`.

---

## 3. Staging Deployment & Post-Deployment Acceptance Results

### Deployment Evidence (`npm run deploy:staging`)

- **Uploaded & Deployed:** `ai-super-sales-agent-x-staging` (`2295.25 KiB` / `512.62 KiB` gzip, Worker startup `39 ms`)
- **Version ID:** `895221bb-d39d-4785-b2ea-99e96a451fd8`

### Passed Post-Deployment Checks (on `895221bb-d39d-4785-b2ea-99e96a451fd8`)

- `GET /api/health`: `200 OK` (`AI-Super-Sales-Agent-X`, `2.0.0-multi-tenant`).
- `GET /api/admin/businesses` (no auth & `?token=`): Both `401 Unauthorized` (fail-closed).
- **All 10 Synthetic Businesses (`POST /api/b/:slug/session`):** All 10 (`prod-realty-0696` through `prod-hospitality-0696`) returned `200 OK` with distinct business identities.
- `POST /api/b/nonexistent-biz-999/session`: `404 NotFound`.
- **Cross-Tenant DO Isolation (`GET /agents/chat-agent/:sessionId/get-messages`):** No cookie -> `403`, Realty cookie on Dental DO -> `403`, Same-tenant cookie -> `200`.
- **Real Google Sheets Two-Business CRM (`verify_two_business_crm.mjs`):** Passed against `1qK71oqwmZoyoHDVeQbXdMfDEZ7ZaUWB8Grvf1FzTXGo` (Apex Realty) and `1KxAT5jNce4ghfExFcmrS9gRdwf0CtITHxIWYJtPTS-I` (Smile Dental) with Service Account OAuth2, 24-col Leads, 11-col Sales Events, in-place upsert, and zero cross-sheet bleed.

### Failed Post-Deployment Check (Release-Blocking Regression)

- **Playwright Browser QA on `/b/prod-realty-0696`:**
  - **Symptom:** Timed out waiting for `Apex Luxury Realty` heading; browser console logged `HTTP 500` and UI displayed `Connection error Could not open the conversation (500). Retry`.
  - **Root Cause:** Reconstructed `src/app.tsx` (`CustomerApp`, line 51) still called `fetch("/api/session")` instead of `fetch("/api/b/<slug>/session")` when mounted on `/b/:slug`. On `895221bb`, `/api/session` invokes `getRuntimeConfig(env)`, which throws `GOOGLE_SHEET_ID is required for direct Sheets delivery` when `CRM_PROVIDER="sheets"` and `GOOGLE_SHEET_ID` is not set (which was intentionally removed from `wrangler.jsonc` during Xanders cleanup).

### Immediate Rollback & Post-Rollback Verification

- **Command Executed:** `npx wrangler rollback 208babe2-1a00-4e31-a716-5b0a30f1105e --name ai-super-sales-agent-x-staging --yes`
- **Result:** `SUCCESS Worker Version 208babe2-1a00-4e31-a716-5b0a30f1105e has been deployed to 100% of traffic.`
- **Post-Rollback Playwright Check:** `/b/prod-realty-0696` immediately recovered and rendered `Apex Luxury Realty` cleanly.

---

## 4. Local Remediation & Unresolved Blockers

1. **Local Fix Applied (Not Deployed):** Patched `src/app.tsx` locally so `/b/:slug` routes call `/api/b/${encodeURIComponent(slug)}/session` instead of `/api/session`.
2. **Unresolved Blocker 1 (Code):** Re-deploying the `src/app.tsx` fix to `ai-super-sales-agent-x-staging` requires new owner authorization.
3. **Unresolved Blocker 2 (Credentials):** Live `/api/admin/*` routes, live onboarding/suspension, `/api/admin/businesses/:id/test-crm`, and authenticated `/admin` Control Center tabs on staging remain blocked until `ADMIN_TOKEN` is rotated with owner authorization.
