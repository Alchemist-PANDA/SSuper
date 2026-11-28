# AI-10-SALES — PRODUCTION PROVISIONING & RELEASE PLAN

**Document Version:** 1.0.0  
**Date:** 2026-11-28  
**Project Workspace:** `C:\Users\CGS_Computer\Downloads\Aisales-10-Business`  
**Cloudflare Account ID:** `79035b9e8ef2ec2993eec4c5dd11c62d`  
**Current Status:** **READY FOR PRODUCTION PROVISIONING (Awaiting Owner Execution)**  

---

## Executive Status & Classification Summary

This document establishes the exact, auditable provisioning and deployment procedure to transition AI-10-Sales from its accepted staging state to production.

### Operational Gate Status Matrix

| Gate / Component | Status | Classification |
|---|---|---|
| **Local Release Candidate Code (`c5a6ba6`)** | **PASS** | Ready & Verified |
| **Parity Reconciliation vs Staging (`7807629`)** | **PASS** | Documented & Verified |
| **Multi-Tenant Automated Test Suite (55/55)** | **PASS** | Ready & Verified |
| **Staging Deployment Guardrails (20/20)** | **PASS** | Ready & Verified |
| **Ten-Industry Isolation Suite (1/1)** | **PASS** | Ready & Verified |
| **TypeScript Compilation (`tsc --noEmit`)** | **PASS** | Ready & Verified |
| **Production Build Execution (`vite build`)** | **PASS** | Ready & Verified |
| **Production D1 Database Creation** | **PENDING** | Requires Owner Execution |
| **Production D1 Initial Schema Migration (`0001`)** | **PENDING** | Prepared but Unexecuted |
| **Production Secrets (`ADMIN_TOKEN`, `SESSION_SECRET`, etc.)** | **PENDING** | Requires Owner Execution |
| **Production Worker Deployment (`--env production`)** | **PENDING** | Requires Owner Execution |
| **Real Commercial Customer Onboarding** | **PENDING** | Procedure Ready, No Data Applied |

---

## 1. Release Candidate Parity Reconciliation

### 1.1 Source Revision Identification
- **Currently Accepted Staging Worker Version:** `24c67b84-f9a2-40ec-8b43-c2a16177775c`
  - Deployed at: `2026-11-28T07:24:40.243Z`
  - Originating Commit: `7807629` (`fix(ai): enforce universal safety prompt and business-isolated fallbacks across all tenants`)
- **Proposed Production Release Candidate:** `c5a6ba6` (`master`)
  - Full Git Commit Hash: `c5a6ba6a1e6b6ab7041c52be894ad1c641f815bd`

### 1.2 Comprehensive Executable Parity Analysis (`7807629` -> `c5a6ba6`)

A complete audit of `git diff 7807629..c5a6ba6` across all runtime and configuration paths identifies the exact differences:

1. **Configuration Templates:**
   - Added `src/config/industry_templates.ts` (+712 lines): Defines canonical, typed multi-tenant industry templates (`saas`, `solar`, `legal`, `fitness`, `automotive`, `ecommerce`, `finance`, `hospitality`) with `isDemoMode: true` safeguards, unique service tiers, and qualification rules.
   - Updated `src/config/templates.ts` (+2 lines): Spreads `...INDUSTRY_TEMPLATES` into `BUSINESS_TEMPLATES` for dynamic retrieval by the Control Center onboarding wizard (`/api/admin/templates`).
2. **Database Migrations:**
   - Added `migrations/0002_update_eight_synthetic_tenants.sql` (+196 lines): Specifically targeted to update the 8 synthetic staging tenants on staging D1 (`a3cc7e89-6d6e-493d-9413-efccd958a1ab`). **Note:** This migration is staging-specific and must NOT be executed on a fresh production database.
3. **Core Runtime Code & Frontend:**
   - `src/server.ts`, `src/app.tsx`, `src/runtimeConfig.ts`, `src/tenant_registry.ts`, `src/consultative_engine.ts`, `src/ai_context.ts`, `src/sheets.ts`: **ZERO code differences**. The core execution logic, session signing, DO persistence, AI prompting, and sheets transport are identical to what ran on staging version `24c67b84`.
4. **Dependencies & Lockfile:**
   - `package.json` & `package-lock.json`: **ZERO differences**. Exact same dependency graph.
5. **Deployment & Environment Settings:**
   - `wrangler.jsonc`: Identical bindings, limits, and compatibility flags.

**Conclusion:** The runtime engine of release candidate `c5a6ba6` is identical to staging Worker `24c67b84`, with the additive inclusion of industry template definitions for onboarding and test verification.

---

## 2. Reproducible Release Candidate Freeze Manifest

This manifest uniquely identifies the frozen release candidate package for production.

### 2.1 Code and Build Identity
- **Git Commit SHA-1:** `c5a6ba6a1e6b6ab7041c52be894ad1c641f815bd`
- **Working Tree State:** Completely clean (`git status --short` returns empty).
- **Node.js Environment:** `v25.6.1` (Windows x64).
- **Package Manager:** `npm 11.1.0`.
- **Package Lockfile SHA-256:** `808ba65c382f3011a93cf44f1cbecf0c3d4f961f06a4cf34cca8303444c6459a` (`345,167` bytes).

### 2.2 Core Source File Checksums (SHA-256)
- `src/server.ts`: `0fbfcb27dba8d582eeb9f039b24dd627a594dbe181a31eab7afa9598a5051816` (`60,080` bytes)
- `src/app.tsx`: `6ab71f4265b28d53a5cd4fef58e13c27b60d3344ac7f62c7858dde65760bd29d` (`17,948` bytes)
- `src/config/templates.ts`: `c25e00b12d22a8e967d47aaaac5f462ff3285154d2312f86490f9e356154d9a0` (`31,439` bytes)
- `src/config/industry_templates.ts`: `c1e6527d2eddfbfb33390a392cd9b1b5dc37631e7a8c9f674ca8fac2aa8e6990` (`29,852` bytes)
- `migrations/0001_initial_schema.sql`: `b19306e2264ea67ae611d9bd1fe497337df2a5dc37c1287326a7f25cc82f4c6e` (`2,584` bytes)

### 2.3 Build Commands & Artifact Checksums
- **Build Execution Command:**
  ```powershell
  $env:CLOUDFLARE_ENV="production"; npm run build
  ```
- **Generated Production Artifacts (SHA-256):**
  - Worker Script: `dist/ai_super_sales_agent_x_staging/index.js`  
    SHA-256: `64abccb953807d32e8b3246ddd0ec2a758d935da4e140e1d329edcdcbb9747ec` (`2,145,962` bytes)
  - Wrangler Meta: `dist/ai_super_sales_agent_x_staging/wrangler.json`  
    SHA-256: `5630db968bd34c8cae7350125dc910e546d13b16861bca13c691ee9babfb3499` (`2,172` bytes)
  - Client Script: `dist/client/assets/index-DD8P7vfU.js`  
    SHA-256: `21a46dc348276a5072581ac87c109658c65accb7c1c9cd854bd36cf494a51957` (`725,072` bytes)
  - Client CSS: `dist/client/assets/index-CU-J9c5B.css`  
    SHA-256: `7258f335ed30c81a9eba017e48ff2bb48760f1a391e5aecd21ae4f2311fb8811` (`216,081` bytes)

---

## 3. Production Infrastructure Plan & Strict Resource Isolation

### 3.1 Resource Inventory Comparison Matrix

| Resource Attribute | Staging Environment (`env.staging`) | Planned Production Environment (`env.production`) | Protection & Isolation Status |
|---|---|---|---|
| **Worker Name** | `ai-super-sales-agent-x-staging` | `ai-super-sales-agent-x-production` | **STRICTLY ISOLATED** (Disjoint scripts) |
| **Cloudflare Account ID** | `79035b9e8ef2ec2993eec4c5dd11c62d` | `79035b9e8ef2ec2993eec4c5dd11c62d` | Same authorized root account |
| **D1 Database Name** | `ai-sales-registry-staging` | `ai-sales-registry-production` | **STRICTLY ISOLATED** (Disjoint DB instances) |
| **D1 Database ID** | `a3cc7e89-6d6e-493d-9413-efccd958a1ab` | *To be assigned upon creation* | Placeholder in config; cannot cross-read |
| **Durable Objects Namespace** | `ChatAgent` (bound to staging script) | `ChatAgent` (bound to production script) | **STRICTLY ISOLATED** by Worker runtime |
| **Durable Objects SQLite** | `v1` migration (`new_sqlite_classes`) | `v1` migration (`new_sqlite_classes`) | Local per-DO storage, zero cross-talk |
| **Cloudflare Workers AI** | `@cf/zai-org/glm-4.7-flash` | `@cf/zai-org/glm-4.7-flash` | Bound via `AI` binding |
| **Public Routing** | `*.workers.dev` | `*.workers.dev` (or authorized custom route) | Staging and Production URLs are separate |
| **Xanders Infrastructure** | None | None | **ZERO OVERLAP** (Xanders uses separate names) |
| **Activepieces Infrastructure** | None | None | **ZERO OVERLAP** (Activepieces URLs absent) |

### 3.2 Required Environment Variables & Limits
Production environment variables configured in `wrangler.jsonc` under `env.production.vars`:
- `CRM_PROVIDER`: `"sheets"`
- `GOOGLE_LEADS_TAB`: `"Leads"`
- `GOOGLE_EVENTS_TAB`: `"Sales Events"`
- `CRM_MAX_ROWS`: `"1000"`
- `AI_PROVIDER`: `"cloudflare"`
- `AI_MODEL`: `"@cf/zai-org/glm-4.7-flash"`
- `AI_CALLS_PER_DAY`: `"5000"` (Higher quota for production)
- `AI_MAX_CONCURRENCY`: `"10"`
- `AI_QUEUE_TIMEOUT_MS`: `"60000"`
- `SESSIONS_PER_MINUTE`: `"300"`
- `MESSAGES_PER_DAY`: `"25000"`
- `SYNC_BATCHES_PER_MINUTE`: `"60"`

### 3.3 Required Production Secrets (Write-Only)
Must be provisioned independently into `ai-super-sales-agent-x-production`:
1. `ADMIN_TOKEN`: High-entropy (64+ hex characters) secret for `/admin` API access and session cookie generation.
2. `SESSION_SECRET`: High-entropy (64+ hex characters) secret for signing customer `/b/:slug` HMAC tokens.
3. `GOOGLE_CLOUD_CREDENTIALS`: Valid Google Service Account JSON string with Google Sheets API scope.
*(Optional)* `CF_ACCESS_AUD`: Cloudflare Access Application Audience tag if Access JWT validation is enabled.

---

## 4. Production Security, Data Governance & Commercial Boundaries

1. **Synthetic Data Prohibition:**
   - The 10 synthetic staging businesses (`prod-realty-0696`, `prod-dental-0696`, `prod-saas-0696`, etc.) and their demo pricing must **NEVER** be seeded into production.
   - Production D1 must start with an empty `businesses` and `business_configs` table (only schema `0001_initial_schema.sql`).
2. **Customer Configuration Approval Gate:**
   - Real businesses must only be created through authorized administrative channels using vetted commercial terms (`isDemoMode: false`), approved pricing, accurate cancellation policies, and verified Google Sheet IDs.
3. **Google Sheets Destination Security:**
   - Production sheets must be owned by the verified customer or business administrator.
   - The Service Account email from `GOOGLE_CLOUD_CREDENTIALS` must be granted Editor access to each tenant's sheet before activation.
   - The `/api/admin/businesses/:idOrSlug/test-crm` endpoint must be executed to verify tab structure (`Leads`, `Sales Events`) and column headers non-destructively before routing real customer leads.
4. **Data Isolation & Retention:**
   - Prospect session cookies are strictly scoped to `apex_sess_<slug>` and cryptographically invalid across different business slugs.
   - Negative consent (`consent: false` or withdrawal) halts lead capture and blanks out personal contact data.
5. **Secret Handling:**
   - Secrets must never be stored in Git, command line arguments, logs, or chat windows. Wrangler secrets must be passed strictly via stdin (`wrangler secret put <NAME> --env production`).

---

## 5. Step-by-Step Production Provisioning Checklist

This checklist provides the exact sequence of actions. **All commands are documented for execution upon explicit authorization.**

### Step 1: Create Production D1 Database
- **Command:**
  ```powershell
  npx wrangler d1 create ai-sales-registry-production
  ```
- **Expected Result:** Cloudflare returns a newly provisioned D1 database object with a unique UUID.
- **Side Effects:** Creates a new cloud resource under Account `79035b9e8ef2ec2993eec4c5dd11c62d`.
- **Validation:** Run `npx wrangler d1 info ai-sales-registry-production` and record the database UUID.
- **Recovery / Rollback:** Run `npx wrangler d1 delete ai-sales-registry-production` if created erroneously.

### Step 2: Update Production D1 ID in Configuration
- **Action:** In `wrangler.jsonc`, locate `env.production.d1_databases[0].database_id` and replace `"REPLACE_WITH_PRODUCTION_D1_DATABASE_ID"` with the UUID obtained in Step 1.
- **Validation:** Run `git diff wrangler.jsonc` to confirm ONLY that single line changed.
- **Rollback:** `git checkout wrangler.jsonc`.

### Step 3: Apply Initial Schema to Production D1
- **Command:**
  ```powershell
  npx wrangler d1 execute ai-sales-registry-production --remote --file=migrations/0001_initial_schema.sql
  ```
- **Expected Result:** Creates 6 tables: `businesses`, `business_configs`, `business_config_versions`, `audit_logs`, `onboarding_drafts`, and metadata tables.
- **Validation:**
  ```powershell
  npx wrangler d1 execute ai-sales-registry-production --remote --command "SELECT name FROM sqlite_master WHERE type='table'"
  ```
- **Rollback:** Drop tables or delete and re-create database.

### Step 4: Provision Production Secrets
Generate high-entropy CSPRNG tokens locally (e.g. `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`):
- **Commands (pass token via stdin):**
  ```powershell
  # 1. Admin Token
  npx wrangler secret put ADMIN_TOKEN --env production

  # 2. Customer Session Secret
  npx wrangler secret put SESSION_SECRET --env production

  # 3. Google Cloud Service Account JSON
  npx wrangler secret put GOOGLE_CLOUD_CREDENTIALS --env production
  ```
- **Validation:**
  ```powershell
  npx wrangler secret list --env production
  ```
  Confirm all three secrets are present as `secret_text`.
- **Rollback:** Overwrite secrets with fresh values or delete them via `npx wrangler secret delete`.

### Step 5: Execute Production Build & Deployment
- **Commands:**
  ```powershell
  $env:CLOUDFLARE_ENV="production"
  npm run build
  npx wrangler deploy --env production
  ```
- **Expected Result:** Wrangler packages `dist/ai_super_sales_agent_x_staging/index.js` and assets from `dist/client`, binding to `ai-super-sales-agent-x-production`. Durable Object `ChatAgent` migrations initialized (`v1`).
- **Validation:**
  ```powershell
  npx wrangler deployments list --env production
  ```
  Query `https://ai-super-sales-agent-x-production.<subdomain>.workers.dev/api/admin/auth-check` with `Authorization: Bearer <ADMIN_TOKEN>`.
- **Rollback:** Run `npx wrangler rollback --env production` to immediately revert to any previous deployment.

### Step 6: Post-Deployment Smoke Verification
1. Access `/admin` on the production Worker domain and authenticate using the production `ADMIN_TOKEN`.
2. Confirm the business registry is empty and ready for genuine customer onboarding.
3. Test a synthetic tenant onboarding in `paused` mode, verify D1 row insertion, and delete/archive the test tenant.

---

## 6. Stop Conditions & Emergency Abort Criteria

Immediately abort the release process if any of the following occur:
1. `wrangler d1 create` outputs an error or assigns an account ID other than `79035b9e8ef2ec2993eec4c5dd11c62d`.
2. `wrangler deploy` targets any script name other than `ai-super-sales-agent-x-production`.
3. Any migration file other than `migrations/0001_initial_schema.sql` is executed against production D1.
4. Any attempt is made to import or reference Xanders Worker names, Xanders spreadsheets, or Activepieces webhooks.
5. Production secrets cannot be written via stdin or fail authentication validation.

---

## 7. Final Deliverable Summary

All technical, security, and architectural prerequisites for AI-10-Sales production launch have been validated and frozen. The application is completely ready to be deployed as `ai-super-sales-agent-x-production` as soon as production infrastructure provisioning is authorized and executed.
