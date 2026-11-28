# AI-10-SALES — PRODUCTION HTTP 500 INCIDENT REPORT

**Date:** 2026-11-28  
**Project Directory:** `C:\Users\CGS_Computer\Downloads\Aisales-10-Business`  
**Production Worker:** `ai-super-sales-agent-x-production` (`https://ai-super-sales-agent-x-production.city-science-academy-digital-campus.workers.dev`)  
**Previous Worker Version:** `a4edee7d-ebe8-418f-bb9c-4d726d144e8f`  
**Fixed Worker Version:** `f5699d8c-997c-489f-843f-539d09582713`  
**Hotfix Git Commit:** `c7e9ac7968d8a6170f73468b60d41c8c06831241`  

---

## 1. Exact Failing URL & Reproduction

- **Failing URL:** `https://ai-super-sales-agent-x-production.city-science-academy-digital-campus.workers.dev/` (root path `/` -> frontend `POST /api/session`)
- **Pre-Fix Direct HTTP Reproduction:**
  - `GET /` -> `200` (served SPA `index.html`)
  - `POST /api/session` -> **HTTP `500`** (Cloudflare Worker unhandled exception HTML page)
  - Customer-facing UI symptom: `"Connection error — Could not open the conversation (500)."`

---

## 2. Actual Root Cause & Sanitized Exception

Captured via `npx wrangler tail --env production --format json`:
```json
"exceptions": [
  {
    "stack": "    at getRuntimeConfig (index.js:34082:59)\n    at Object.fetch (index.js:58803:27)",
    "name": "Error",
    "message": "GOOGLE_SHEET_ID is required for direct Sheets delivery"
  }
]
```
**Root Cause:**
1. When a visitor opened `/` (without `/b/:slug`), `src/app.tsx` resolved the session endpoint to `/api/session` (`isLegacySession` in `src/server.ts`).
2. `src/server.ts` fell into the `else` branch and called `getRuntimeConfig(env)`.
3. Because `wrangler.jsonc` sets `CRM_PROVIDER = "sheets"` while `GOOGLE_SHEET_ID` is intentionally omitted at the Worker level (each tenant stores its own `google_sheet_id` in D1), `getRuntimeConfig(env)` threw `Error: GOOGLE_SHEET_ID is required for direct Sheets delivery`, resulting in an unhandled Worker exception (HTTP `500`).
4. A secondary fallback in `ChatAgent.loadTenantConfig()` also called `getRuntimeConfig(this.env)` on tenant resolution errors.

---

## 3. Minimal Repair & Files Changed

- [src/server.ts](file:///C:/Users/CGS_Computer/Downloads/Aisales-10-Business/src/server.ts):
  - In `POST /api/session` (`isLegacySession`), when `env.DB && !env.GOOGLE_SHEET_ID` (multi-tenant mode), return a controlled **HTTP `404`** JSON response (`{"error":"NotFound","message":"No business selected. Please open a valid business link (/b/:slug)."}`) instead of calling `getRuntimeConfig(env)`.
  - In `ChatAgent.loadTenantConfig()`, fail closed (`throw new Error(...)`) for non-`"default"` tenants instead of falling back to `getRuntimeConfig(this.env)`, and safely normalize `"default"` when `CRM_PROVIDER === "sheets"` without `GOOGLE_SHEET_ID`.
- [src/app.tsx](file:///C:/Users/CGS_Computer/Downloads/Aisales-10-Business/src/app.tsx):
  - Handle `response.status === 404` with a clear `"Business not found"` / `"Business not found. Please open a valid /b/:slug link."` UI state rather than `"Connection error"`.
- [tests/tenant_session_regression.test.mjs](file:///C:/Users/CGS_Computer/Downloads/Aisales-10-Business/tests/tenant_session_regression.test.mjs):
  - Added regression test 7 verifying `POST /api/session` in multi-tenant mode returns a controlled `404` and `loadTenantConfig()` fails closed without `GOOGLE_SHEET_ID` crashes.

---

## 4. Pre-Deploy Verification & Live Production Acceptance

### Pre-Deploy Gates (`c7e9ac7`)
- `npx tsc --noEmit`: **PASS** (0 errors)
- `npm run lint`: **PASS** (0 errors, 11 pre-existing warnings)
- `npm run test:multi`: **PASS** (55/55 passed, including new regression test 7)
- `npx tsx --test tests/staging_guard.test.mjs`: **PASS** (20/20 passed)
- `npx tsx --test tests/ten_industries_identity.test.mjs`: **PASS** (1/1 passed)
- `$env:CLOUDFLARE_ENV="production"; npm run build` & `npx wrangler deploy --env production --dry-run`: **PASS**

### Live Production Acceptance (`f5699d8c-997c-489f-843f-539d09582713`)
- **Previously failing root URL (`/` & `POST /api/session`):** Returns `404` (`"Business not found. Please open a valid /b/:slug link."`), **0** HTTP 500s.
- **Existing production business (`qa-prod-smoke-160071`) + new disposable QA business (`qa-prod-fix-244522`):**
  - Session creation returned `200`.
  - Real Workers AI responded accurately for NovaFlow SaaS (`qa-prod-smoke-160071`).
  - Conversation restored after `page.reload()` (`restoredAfterRefresh: true`).
  - Desktop (`1280x800`) and Mobile (`390x844`) rendered cleanly.
  - Invalid tenant (`/b/nonexistent-tenant-999`) returned controlled `"Business not found"` (`404`).
  - Cross-tenant session reuse rejected (`crossTenantIsolated: true`).
  - Admin Control Center (`/admin`) verified working.
  - **Total HTTP 500 responses observed across entire acceptance suite:** **0**.
  - Both QA tenants were re-paused (`503`) after testing.

### Production Browser Screenshots (Artifacts)
- `playwright_evidence/prod_root_404_fixed.png` (Root `/` controlled 404 state)
- `playwright_evidence/prod_fixed_desktop.png` (Desktop `/b/qa-prod-smoke-160071` with live Workers AI reply)
- `playwright_evidence/prod_fixed_mobile.png` (Mobile `390x844` `/b/qa-prod-fix-244522`)

---

## 5. Remaining Issues

- `GOOGLE_CLOUD_CREDENTIALS` remains intentionally unset on `env.production` until an approved production Google Cloud Service Account JSON is provided (separate from this HTTP 500 incident).
- Rollback reference preserved: `npx wrangler rollback --env production` (prior version `a4edee7d-ebe8-418f-bb9c-4d726d144e8f`).
