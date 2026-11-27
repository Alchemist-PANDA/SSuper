# AI-10-SALES — SAFE RELEASE GATE & CONFIGURATION RECOVERY REPORT

**Project Directory:** `C:\Users\CGS_Computer\Downloads\Aisales-10-Business`  
**Release Candidate Status:** **LOCAL REPAIR & VERIFICATION COMPLETE — AWAITING EXPLICIT AUTHORIZATION FOR STAGING SECRET ROTATION & DEPLOYMENT**  
**Report Date:** 2026-11-27

---

## 1. Exact Local Git Commit

- **Branch:** `master`
- **Commit SHA:** `926724683650363110c303c20b459b13aed62ee5` (`9267246`)
- **Commit Message:** `fix(release-gate): restore AI-10-Sales wrangler.jsonc, Control Center admin/UI fixes, and isolated dependencies`
- **Preceding Commits:** `0df9e75` (docs & adversarial tests), `613ea98` (initial post-recovery commit)
- **Workspace Isolation:** `node_modules` is now an independent local installation in `C:\Users\CGS_Computer\Downloads\Aisales-10-Business\node_modules` (no longer a junction to `Aisales\node_modules`). `C:\Users\CGS_Computer\Downloads\Aisales` (Xanders) and Activepieces were not modified.

---

## 2. Corrected Wrangler Configuration Summary

Repaired `wrangler.jsonc`, `scripts/staging_guard.mjs`, `scripts/deploy-staging.mjs`, and `tests/staging_guard.test.mjs` so that all deployment targets, guards, and bindings reference **only** AI-10-Sales resources:

- **Cloudflare Account ID:** `79035b9e8ef2ec2993eec4c5dd11c62d`
- **Top-Level & `env.staging` Worker Name:** `ai-super-sales-agent-x-staging` (`workers_dev: true`, no custom production routes)
- **D1 Database Binding:** `DB` -> `ai-sales-registry-staging` (`a3cc7e89-6d6e-493d-9413-efccd958a1ab`)
- **Durable Object Binding & Migration:** `ChatAgent` (`class_name: "ChatAgent"`, migration tag `v1`, `new_sqlite_classes: ["ChatAgent"]`)
- **Workers AI Binding:** `AI` (`remote: true`)
- **Assets:** `directory: "./public"` (compiled to `../client`), `not_found_handling: "single-page-application"`, `run_worker_first: ["/agents/*", "/oauth/*", "/api/*"]`
- **Production Environment (`env.production`):** Isolated as `ai-super-sales-agent-x-production` with placeholder `REPLACE_WITH_PRODUCTION_D1_DATABASE_ID` so accidental production deployment is impossible.
- **Google Sheets Boundary:** `CRM_PROVIDER: "sheets"`, `GOOGLE_LEADS_TAB: "Leads"`, `GOOGLE_EVENTS_TAB: "Sales Events"`, with **no** default `GOOGLE_SHEET_ID` (per-tenant spreadsheet IDs are stored exclusively in D1 `business_configs`).
- **Removed Xanders References:** Eliminated `ai-super-sales-agent`, `ai-super-sales-agent-staging`, and `1rkprszdvfQJt433_U6fRkelnqzz9pdk0MNPp4WBReAM` from `wrangler.jsonc`, `scripts/staging_guard.mjs`, and `src/automation.ts` (comment).

---

## 3. Verified Resource Binding Matrix (Redacted)

| Binding / Setting     | Repaired Local Staging (`dist/ai_super_sales_agent_x_staging/wrangler.json` & `--dry-run`)                                                                                                             | Live Running Staging (`ai-super-sales-agent-x-staging`)                           |  Parity Status   |
| :-------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------- | :--------------: |
| **Account ID**        | `79035b9e8ef2ec2993eec4c5dd11c62d`                                                                                                                                                                     | `79035b9e8ef2ec2993eec4c5dd11c62d`                                                |      MATCH       |
| **Worker Name**       | `ai-super-sales-agent-x-staging`                                                                                                                                                                       | `ai-super-sales-agent-x-staging` (Version `208babe2-1a00-4e31-a716-5b0a30f1105e`) |      MATCH       |
| **D1 Binding (`DB`)** | `ai-sales-registry-staging` (`a3cc7e89-6d6e-493d-9413-efccd958a1ab`)                                                                                                                                   | `ai-sales-registry-staging` (`a3cc7e89-6d6e-493d-9413-efccd958a1ab`)              |      MATCH       |
| **Durable Object**    | `ChatAgent` (`new_sqlite_classes: ["ChatAgent"]`)                                                                                                                                                      | `ChatAgent`                                                                       |      MATCH       |
| **Workers AI**        | `AI` (`remote: true`), `@cf/zai-org/glm-4.7-flash`                                                                                                                                                     | `AI` (`remote: true`), `@cf/zai-org/glm-4.7-flash`                                |      MATCH       |
| **Worker Secrets**    | _Not stored in `wrangler.jsonc` or `dist/`_                                                                                                                                                            | `ADMIN_TOKEN`, `GOOGLE_CLOUD_CREDENTIALS`, `SESSION_SECRET` (set on Cloudflare)   | MATCH (Redacted) |
| **Non-Secret Vars**   | `CRM_PROVIDER="sheets"`, `GOOGLE_LEADS_TAB="Leads"`, `GOOGLE_EVENTS_TAB="Sales Events"`, `CRM_MAX_ROWS="1000"`, `SESSIONS_PER_MINUTE="100"`, `MESSAGES_PER_DAY="5000"`, `SYNC_BATCHES_PER_MINUTE="30"` | Active multi-tenant staging runtime                                               |      MATCH       |

---

## 4. Configuration & Code Drift Findings Resolved

1. **`wrangler.jsonc`:** Previously held Xanders single-tenant config; now matches `ai-super-sales-agent-x-staging` and `ai-sales-registry-staging`.
2. **`scripts/staging_guard.mjs` & `scripts/deploy-staging.mjs`:** Previously validated Xanders worker names and `dist/ai_super_sales_agent/wrangler.json`; now enforce AI-10-Sales staging invariants and reject Xanders targets.
3. **`src/app.tsx`:** Was missing `import ControlCenter from "./admin/ControlCenter";`, which previously caused `ControlCenter` to be undefined at runtime and omitted from the Vite client bundle (`495 kB` -> `701.78 kB` after fix).
4. **`src/admin/api.ts` & `src/admin/ControlCenter.tsx`:** Restored `login()`, `logout()`, `checkAuth()`, `credentials: "include"`, and `X-Apex-Admin-CSRF: "1"` (missed in `rebuild.py` steps `2432` and `2607`), and removed obsolete `showTokenModal` references.
5. **`src/types/tenant.ts`:** Added `founderContext` fallback mapping in `toSalesBusinessConfig()`.
6. **Removed Dead Prototype Files:** Deleted unused `src/tenant_crm.ts` and `src/tenants.ts` that were not imported by any active runtime or test module.
7. **Isolated Dependencies:** Installed `@tanstack/react-table@^8.20.5`, `react-hook-form`, and `playwright-core` (devDependency) into local `node_modules`.

---

## 5. Local Test & Build Verification Results

- **`npm run format` (`oxfmt --write .`):** Passed (106 files formatted, 0 errors).
- **`npm run lint` (`oxlint src/`):** Passed (`0` errors, `11` non-blocking warnings).
- **`npx tsc --noEmit`:** `0` errors across all `src/` files. (Note: legacy unused benchmark scripts under `tests/*.ts` report `Timeout` vs `number` type errors; they are not part of `npm test`.)
- **`npm run test:multi`:** **45 / 45 passed** (`0` failed, `5994ms`) — covers `native_crm`, `tenant_registry`, `two_business_isolation`, `ten_businesses_onboarding`, `admin_and_isolation_hardening` (9 gates), and `adversarial_vectors` (20 vectors).
- **`tests/staging_guard.test.mjs` + `tests/inference_queue.test.mjs` + `tests/xanders_qualification.test.mjs`:** **29 / 29 passed** (`0` failed, `1731ms`).
- **Staging Build (`CLOUDFLARE_ENV=staging npm run build`):** Succeeded (`dist/ai_super_sales_agent_x_staging/index.js` `2,117.77 kB`, `dist/client/assets/index-DPh0G3Id.js` `701.78 kB`).
- **`validateStagingConfig` + `npx wrangler deploy --config dist/ai_super_sales_agent_x_staging/wrangler.json --dry-run`:** Passed with zero Xanders references.
- **Secret & Xanders Reference Scan on `dist/`:** `0` matches for `agy_staging_`, `dev-admin-secret`, `1rkprszdvfQJt433_U6fRkelnqzz9pdk0MNPp4WBReAM`, or `ai-super-sales-agent-staging`.

---

## 6. Local Control Center Browser Test Results (Local-Only, Not Live Staging)

Executed via `scratch/run_local_admin_qa.mjs` against `vite dev` (`http://127.0.0.1:5173/admin`) after initializing local `.wrangler/state` D1 with `npx wrangler d1 execute ai-sales-registry-staging --local --file=./src/db/schema.sql` and temporary `.dev.vars` (cleaned up in `finally`):

- **Server Readiness Poll (`/api/health`):** Passed (`serverReady: true`).
- **Cookie Login (`/api/admin/login`):** Passed (`login: true`).
- **All 5 Control Center Tabs (`Overview`, `Businesses`, `CRM Sync`, `AI Policies`, `Audit Logs`):** All 5 rendered cleanly with `pageErrors: []`.
- **Onboarding Wizard (`Add Business`):** Opened cleanly (`wizardOpened: true`), and synthetic business `Local QA Realty` (`/b/local-qa-realty`) created and rendered in `Businesses (1)`.
- **Config Editor (`ConfigEditor`):** Opened cleanly for `Local QA Realty v1` (`configEditorOpened: true`).
- **Mobile Viewport (`390x844`):** `mobileOverflow: false`.
- **Evidence Artifacts:** `local_admin_overview.png`, `local_admin_businesses.png`, `local_admin_crm_sync.png`, `local_admin_ai_policies.png`, `local_admin_audit_logs.png`, `local_admin_wizard.png`, `local_admin_config_editor.png`, `local_admin_mobile.png`, `local_admin_trace.zip` in `C:\Users\CGS_Computer\.gemini\antigravity\brain\58e48960-6735-4bc0-88b8-2b3367d76633\playwright_evidence\`.

---

## 7. Administrator Credential Mismatch Diagnosis

- **Auth Code Status:** `checkAdminAuth` in `src/server.ts` supports (1) Cloudflare Access JWT (`CF_ACCESS_AUD` is **not** configured on `ai-super-sales-agent-x-staging`), (2) `Authorization: Bearer <ADMIN_TOKEN>`, and (3) `apex_admin_session` HttpOnly cookie via `POST /api/admin/login`.
- **Root Cause:** `POST /api/admin/login` on live staging returned `401 {"error":"Invalid administrator token"}` for `.staging_admin_token`. Because `browser_sandbox/references/staging_admin_token.txt` was saved at `2026-11-21 00:10 +05:00` (`2026-11-20T19:10Z`) and staging `ADMIN_TOKEN` was rotated afterward before the original directory was lost, **the locally recovered `.staging_admin_token` is outdated**.
- **Safe Rotation Procedure (Requires Owner Authorization):**
  1. Generate a new 32-byte random token locally into `.staging_admin_token` (gitignored, never printed).
  2. Upload without trailing whitespace: `npx wrangler secret put ADMIN_TOKEN --name ai-super-sales-agent-x-staging`.
  3. Verify `POST /api/admin/login` and `GET /api/admin/businesses` return `200 OK`.
  4. **Affected Clients:** Admin operators/scripts only (`ControlCenter`, admin/load-test harnesses). Customer chat sessions and Google Sheets CRM sync are unaffected.

---

## 8. Remaining Live Staging Admin Tests (Blocked Pending Authorization)

Once `ADMIN_TOKEN` is rotated and the repaired staging bundle is deployed:

1. Authenticated Playwright Control Center QA against `https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev/admin` (all tabs, wizard, config editor).
2. Live business onboarding, config update + cache invalidation, and pause/reactivate enforcement via `/api/admin/businesses/*`.
3. Live `/api/admin/businesses/:id/test-crm` trigger and end-to-end `ChatAgent` -> `CRMCoordinator` DO -> Google Sheets write/read-back using the two permitted test spreadsheets (`1qK71oqwmZoyoHDVeQbXdMfDEZ7ZaUWB8Grvf1FzTXGo` and `1KxAT5jNce4ghfExFcmrS9gRdwf0CtITHxIWYJtPTS-I`).

---

## 9. Proposed Staging Deployment Plan (Do Not Execute Without Approval)

1. **Rotate staging `ADMIN_TOKEN`** into `.staging_admin_token` and `wrangler secret put ADMIN_TOKEN --name ai-super-sales-agent-x-staging`.
2. **Deploy repaired staging bundle** using the guarded script:
   ```powershell
   npm run deploy:staging
   ```
   _(Internally validates `whoami` account `79035b9e8ef2ec2993eec4c5dd11c62d`, runs `CLOUDFLARE_ENV=staging npm run build`, validates `dist/ai_super_sales_agent_x_staging/wrangler.json` via `staging_guard.mjs`, and executes `npx wrangler deploy --config dist/ai_super_sales_agent_x_staging/wrangler.json`.)_
3. **Run live staging verification** (admin auth, Control Center Playwright QA, onboarding/suspension, and end-to-end CRM DO -> Google Sheets).

---

## 10. Rollback Plan (Preserving Currently Working Staging Deployment)

- **Active Live Staging Version (Pre-Change Baseline):**
  - Worker: `ai-super-sales-agent-x-staging`
  - Version ID: `208babe2-1a00-4e31-a716-5b0a30f1105e` (Created `2026-11-21T22:24:34.562Z`)
- **Instant Worker Rollback Command:**
  ```powershell
  npx wrangler rollback 208babe2-1a00-4e31-a716-5b0a30f1105e --name ai-super-sales-agent-x-staging
  ```
- **D1 Database Safety:** No destructive D1 migrations are proposed; existing 55 staging businesses and schemas remain intact.

---

## 11. Explicit Approval Requirements

Before proceeding further, explicit owner authorization is required for:

1. Rotating `ADMIN_TOKEN` on `ai-super-sales-agent-x-staging`.
2. Deploying the repaired release candidate (`9267246`) to `ai-super-sales-agent-x-staging` via `npm run deploy:staging`.
