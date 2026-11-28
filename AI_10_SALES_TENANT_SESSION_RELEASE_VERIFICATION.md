# AI-10-SALES — TENANT SESSION REGRESSION FIX & STAGING RELEASE VERIFICATION

**Project Directory:** `C:\Users\CGS_Computer\Downloads\Aisales-10-Business`  
**Staging Worker:** `ai-super-sales-agent-x-staging` (`https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev`)  
**Tested Staging Candidate (Rolled Back):** `d13f6412-a331-4ea8-85ed-a453e68c72ce` (Commit `54e6f1f`)  
**Active Live Staging Version (Post-Rollback):** `208babe2-1a00-4e31-a716-5b0a30f1105e`  
**Verification Date:** 2026-11-28

---

## Honest Production-Readiness Verdict

**NOT APPROVED FOR PRODUCTION.**

Deployment `d13f6412-a331-4ea8-85ed-a453e68c72ce` (commit `54e6f1f`) resolved the `/api/session` HTTP 500 regression across all 10 synthetic businesses, cross-tenant DO isolation, session refresh restoration, and mobile layout (`totalHttp500s: 0`). However, **live Playwright acceptance on `/b/prod-dental-0696` uncovered a critical business-identity regression**: Radiant Smile Dental's AI replied _"I am a real estate technology specialist currently focused on our AI Real Estate Assistant"_ because `src/server.ts` appended Xanders' hardcoded `ETHICS_CONSTRAINTS` (`src/config/salesRulebook.ts:190-200`) to every tenant's AI system prompt.

Per the release safety policy, **staging was immediately rolled back to `208babe2-1a00-4e31-a716-5b0a30f1105e`**. The `MULTI_TENANT_ETHICS_CONSTRAINTS` fix has been applied locally in `src/server.ts` with regression test #6 (`51/51` passing in `npm run test:multi`) and awaits fresh owner authorization to deploy to staging.

---

## 1. Live Acceptance Results on `d13f6412-a331-4ea8-85ed-a453e68c72ce`

### Passed Checks

- **`GET /api/health`:** `200 OK` (`AI-Super-Sales-Agent-X`, `2.0.0-multi-tenant`).
- **Admin Auth Fail-Closed:** `GET /api/admin/businesses` (no auth & `?token=test`) -> `401 Unauthorized`.
- **All 10 Synthetic Businesses (`POST /api/b/:slug/session`):** All 10 (`prod-realty-0696` through `prod-hospitality-0696`) returned `200 OK` with their distinct business names.
- **Invalid Business (`POST /api/b/nonexistent-biz-999/session`):** `404 NotFound` and UI rendered `Connection error Could not open the conversation (404). Retry`.
- **Cross-Tenant DO Isolation (`GET /agents/chat-agent/:sessionId/get-messages`):** No cookie -> `403`, Realty cookie on Dental DO -> `403`, Same-tenant cookie -> `200`.
- **Playwright Desktop (`/b/prod-realty-0696`):** Loaded `Apex Luxury Realty`, real Workers AI replied with real estate engagement tiers, reload restored conversation (`sessionRestoredAfterReload: true`), `http500Count: 0`.
- **Playwright Mobile (`390x844`, `/b/prod-dental-0696`):** Loaded `Radiant Smile Dental`, `horizontalOverflow: false`, `totalHttp500s: 0`.

### Failed Check (Release-Blocking Business-Identity Regression)

- **Playwright Mobile AI Reply (`/b/prod-dental-0696`):**
  - User asked: _"Do you offer teeth whitening or implants?"_
  - AI replied: _"I am a real estate technology specialist currently focused on our AI Real Estate Assistant. Our primary solution automates real estate chat and administrative tasks for brokers and agencies..."_
  - **Root Cause:** `src/server.ts` appended `ETHICS_CONSTRAINTS` from `src/config/salesRulebook.ts` (`- You are Xanders, an AI digital representative for a real-estate technology project... The audience is real-estate brokers, agents, and agencies. The verified product is a 24/7 AI Real Estate Assistant.`) to every tenant's AI system prompt.

---

## 2. Rollback & Local Remediation

- **Rollback Executed:**
  ```powershell
  npx wrangler rollback 208babe2-1a00-4e31-a716-5b0a30f1105e --name ai-super-sales-agent-x-staging --yes
  ```
  Result: `SUCCESS Worker Version 208babe2-1a00-4e31-a716-5b0a30f1105e has been deployed to 100% of traffic.` (No D1/DO schema or data changes required.)
- **Local Code Fix Applied (Not Deployed):**
  - Updated [`src/server.ts`](file:///c:/Users/CGS_Computer/Downloads/Aisales-10-Business/src/server.ts) to define `MULTI_TENANT_ETHICS_CONSTRAINTS` and use it for all non-`"default"` tenants (`this.getBusinessId() === "default" ? ETHICS_CONSTRAINTS : MULTI_TENANT_ETHICS_CONSTRAINTS`).
  - Added Test #6 in [`tests/tenant_session_regression.test.mjs`](file:///c:/Users/CGS_Computer/Downloads/Aisales-10-Business/tests/tenant_session_regression.test.mjs) verifying `MULTI_TENANT_ETHICS_CONSTRAINTS` isolation.
- **Local Verification After Fix:**
  - `npm run lint`: `0` errors (`11` warnings).
  - `npm run test:multi`: **51 / 51 passed** (`0` failed, `9312.3ms`).

---

## 3. Remaining Blockers & Next Authorization Needed

1. **Staging Re-Deployment of `MULTI_TENANT_ETHICS_CONSTRAINTS` Fix:** Authorize `npm run deploy:staging` and re-run `verify_d13_acceptance.mjs` to confirm `/b/prod-dental-0696` answers dental questions as Radiant Smile Dental.
2. **Staging `ADMIN_TOKEN` Rotation:** Local `.staging_admin_token` remains outdated (`401 Invalid administrator token`); separate owner authorization is required to rotate `ADMIN_TOKEN` via `npx wrangler secret put ADMIN_TOKEN --name ai-super-sales-agent-x-staging` before live Control Center & admin API acceptance can run.
