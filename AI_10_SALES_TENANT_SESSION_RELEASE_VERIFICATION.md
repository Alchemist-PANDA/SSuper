# AI-10-SALES — TENANT SESSION REGRESSION FIX & STAGING RELEASE VERIFICATION

**Project Directory:** `C:\Users\CGS_Computer\Downloads\Aisales-10-Business`  
**Staging Worker:** `ai-super-sales-agent-x-staging` (`https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev`)  
**Current Active Live Staging Version:** `208babe2-1a00-4e31-a716-5b0a30f1105e` (Rollback baseline; unchanged)  
**Latest Committed Git SHA:** `647b65791e2e01b98da5dbaf11a0a32422d68552` (`647b657`) — _Note: new `src/app.tsx`, `src/runtimeConfig.ts`, `package.json`, and `tests/tenant_session_regression.test.mjs` changes are saved on disk but uncommitted due to a host `pwsh` runner hang._  
**Verification Date:** 2026-11-28

---

## Honest Production-Readiness Verdict

**NOT READY FOR PRODUCTION — PHASE 2–4 BLOCKED BY HOST SHELL DEADLOCK (NO STAGING DEPLOY PERFORMED).**

Phase 1 (source-code repair and regression tests) is **verified complete** (`50/50` tests passing in `npm run test:multi` and `29/29` in `staging_guard` + core suites). However, during Phase 2 (`oxlint` / `vite build`), the host `pwsh` command runner entered a deadlocked state where even `echo ok` hung indefinitely in `RUNNING`. Because the Phase 2 build, clean-tree Git commit, and `validateStagingConfig` gates could not complete, **no deployment to `ai-super-sales-agent-x-staging` was attempted**, and staging remains safely on the rolled-back `208babe2-1a00-4e31-a716-5b0a30f1105e` version.

---

## 1. Root Cause & Final Source-Code Fix

### Root Cause

In the reconstructed [`src/app.tsx`](file:///c:/Users/CGS_Computer/Downloads/Aisales-10-Business/src/app.tsx), `CustomerApp` (`initSession`) hardcoded `fetch("/api/session")` even when visiting tenant routes (`/b/:slug`). When `647b657` (`895221bb-d39d-4785-b2ea-99e96a451fd8`) was deployed without the Xanders `GOOGLE_SHEET_ID` variable, `POST /api/session` called `getRuntimeConfig(env)` and threw HTTP 500 (`GOOGLE_SHEET_ID is required for direct Sheets delivery`).

### Final Source-Code Fix

1. **[`src/runtimeConfig.ts`](file:///c:/Users/CGS_Computer/Downloads/Aisales-10-Business/src/runtimeConfig.ts):** Added `resolveTenantSessionEndpoint(pathname: string): string`, which extracts the `:slug` segment from `/b/:slug` (or `/b/:slug/*`), safely decodes malformed/already-encoded percent sequences without double-encoding, and returns `/api/b/${encodeURIComponent(rawSlug.trim())}/session` (falling back to `/api/session` only for non-tenant root paths).
2. **[`src/app.tsx`](file:///c:/Users/CGS_Computer/Downloads/Aisales-10-Business/src/app.tsx):**
   - Updated `CustomerApp.initSession` to call `fetch(resolveTenantSessionEndpoint(window.location.pathname), ...)`.
   - Verified `useEffect` invokes `initSession` once on mount and `catch`/`finally` sets `sessionError` and `sessionLoading=false` with a manual `Retry` button (no infinite retry loops).
   - Updated the loading card heading from `"Xanders"` to `"AI Super Sales Agent X"`.

---

## 2. Regression Test Evidence (Verified Locally)

Added [`tests/tenant_session_regression.test.mjs`](file:///c:/Users/CGS_Computer/Downloads/Aisales-10-Business/tests/tenant_session_regression.test.mjs) (5 tests) and integrated it into `package.json` `test:multi`:

- **`npm run test:multi`:** **50 / 50 passed** (`0` failed, `5521ms`), including:
  - `1. /b/:slug pages resolve to /api/b/:slug/session and safely parse & encode slugs`
  - `2. Malformed percent-encoded slug does not throw and safely encodes`
  - `3. Invalid slugs produce null (404) on server tenant validation`
  - `4. Existing session restoration and cookies remain strictly tenant-specific`
  - `5. Frontend src/app.tsx uses resolveTenantSessionEndpoint and avoids infinite retry loops`
- **`tests/staging_guard.test.mjs` + `tests/inference_queue.test.mjs` + `tests/xanders_qualification.test.mjs`:** **29 / 29 passed** (`0` failed, `1866ms`).

---

## 3. Phase 2–4 Execution Status & Rollback State

| Phase / Gate                                                             |      Status      | Evidence / Notes                                                                                                                                                                        |
| :----------------------------------------------------------------------- | :--------------: | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Phase 1: Local Fix & Regression Tests**                                |    **PASSED**    | `src/runtimeConfig.ts`, `src/app.tsx`, `tests/tenant_session_regression.test.mjs` (`50/50` + `29/29`)                                                                                   |
| **Phase 1 (Recovery): `cmd /c echo ok` / `pwsh` Runner**                 |   **BLOCKED**    | `manage_task list` showed 0 running tasks; `cmd /c echo ok` (`task-4083`) remained `RUNNING` >20s with empty log — host `pwsh` execution runner is unresponsive at the harness/OS level |
| **Phase 2: `git commit`, `lint`, `vite build`, `validateStagingConfig`** |   **BLOCKED**    | Blocked by host `pwsh` runner hang (`task-4034`, `task-4044`, `task-4045`, `task-4055`, `task-4056`, `task-4067`, `task-4083`)                                                          |
| **Phase 3: `npm run deploy:staging`**                                    | **NOT EXECUTED** | Blocked because Phase 2 safety gates did not complete                                                                                                                                   |
| **Phase 4: Post-Deployment Playwright & API Acceptance**                 | **NOT EXECUTED** | Blocked pending Phase 2 & Phase 3 completion                                                                                                                                            |
| **Staging Rollback State**                                               |   **HEALTHY**    | Live `ai-super-sales-agent-x-staging` remains safely on `208babe2-1a00-4e31-a716-5b0a30f1105e`                                                                                          |

---

## 4. Remaining Administrator Authentication Blocker (Phase 5)

- `ADMIN_TOKEN` was **not** rotated.
- Local `.staging_admin_token` (copied from `browser_sandbox/references/staging_admin_token.txt`, `2026-11-21 00:10 +05:00`) still fails with `401 Invalid administrator token` on staging because `ADMIN_TOKEN` was rotated after that snapshot and Cloudflare Secrets are write-only.
- **Recovery Option:** Rotate `ADMIN_TOKEN` as a separate authorized change (`npx wrangler secret put ADMIN_TOKEN --name ai-super-sales-agent-x-staging`) or configure Cloudflare Access (`CF_ACCESS_AUD`).

---

## 5. Exact Next Commands After Shell Recovery

1. `git add -A && git commit -m "fix(client): route /b/:slug via resolveTenantSessionEndpoint with regression tests"`
2. `$env:CLOUDFLARE_ENV="staging"; npm run lint && npm run build`
3. `npm run deploy:staging`
4. Re-run post-deployment Playwright + API acceptance against all 10 synthetic businesses, desktop/mobile viewports, live AI inference, and D1 persistence.
