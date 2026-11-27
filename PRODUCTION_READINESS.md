# Production Readiness & Deployment Runbook

## 1. Executive Summary & Policy Compliance

> [!IMPORTANT]
> **Production Deployment Boundary:**
> In strict accordance with the master project directives, **automated deployment, paid service provisioning, and real production credential usage require explicit user approval.**
> This document details the exact, tested procedures for verifying staging environments, provisioning Cloudflare D1 databases, applying schema migrations, deploying workers, and executing emergency rollbacks.

---

## 2. Pre-Deployment Verification Checklist

Before deploying any changes to staging or production, verify all criteria:

- [x] **Workspace Isolation:** Working directory is strictly `C:\Users\CGS_Computer\Downloads\Aisales-10-Business`. The original Codex folder (`C:\Users\CGS_Computer\Downloads\Aisales`) has not been touched, branched, or modified.
- [x] **No Secrets in Version Control:** Confirmed `.env`, `.dev.vars`, and service account JSON files are strictly excluded via `.gitignore`.
- [x] **Clean Build Verification:** `npm run build` generates the client SPA bundle and the Cloudflare Worker module without warnings or errors.
- [x] **Type Safety & Linting:** `oxlint src/` and `tsc --noEmit` pass with zero diagnostic errors.
- [x] **Automated Test Suite:** All unit, multi-tenant isolation, 10-business onboarding, and concurrency benchmark tests pass cleanly (`npm run test`).
- [x] **Sanitized Wrangler Configuration:** `wrangler.jsonc` uses independent worker names (`ai-super-sales-agent-x` / `ai-super-sales-agent-x-staging`) and does not inherit the original project's production sheet IDs.

---

## 3. Local & Staging Verification Runbook

### Step 1: Run Local Multi-Tenant Test Suite

```bash
# Execute full multi-tenant test suite
npm run test

# Run 200-session concurrency benchmark
node --import ./tests/register.mjs tests/multi_tenant_concurrency.ts
```

### Step 2: Start Local Cloudflare Development Server

```bash
# Start local Vite + Cloudflare workerd simulator
npm run dev
```

Navigate to:

- Public chat client for tenant 1: `http://localhost:5173/b/apex-realty`
- Public chat client for tenant 2: `http://localhost:5173/b/smile-dental`
- Administrative Control Center: `http://localhost:5173/admin`

---

## 4. Production Provisioning & Deployment Runbook

When explicit approval to deploy is provided by the user, follow these steps sequentially:

### Step 1: Create Production Cloudflare D1 Database

```bash
# Create the production D1 database instance
npx wrangler d1 create ai-super-sales-tenants-db

# Expected output:
# [[d1_databases]]
# binding = "DB"
# database_name = "ai-super-sales-tenants-db"
# database_id = "<NEW_UUID_FROM_CLOUDFLARE>"
```

Update the `database_id` under `d1_databases` in `wrangler.jsonc`.

### Step 2: Apply Database Migrations

Apply the initial multi-tenant schema to the production D1 database:

```bash
# Apply schema to local test D1 (optional verification)
npx wrangler d1 migrations apply ai-super-sales-tenants-db --local

# Apply schema to production D1 (after user approval)
npx wrangler d1 migrations apply ai-super-sales-tenants-db --remote
```

### Step 3: Configure Cloudflare Secrets

Set necessary secrets securely without committing them to disk:

```bash
# Session signing HMAC secret (minimum 32 characters)
npx wrangler secret put SESSION_SECRET

# Administrative API access key for /api/admin/*
npx wrangler secret put ADMIN_API_KEY

# Google Service Account JSON for Sheets CRM integration
npx wrangler secret put GOOGLE_SERVICE_ACCOUNT_KEY
```

### Step 4: Build and Deploy the Worker

```bash
# Build production bundle and deploy to Cloudflare edge
npm run deploy
```

---

## 5. Post-Deployment Verification & Smoke Testing

1. **Verify Control Center Accessibility:**
   - Navigate to `https://ai-super-sales-agent-x.<your-subdomain>.workers.dev/admin`
   - Supply the configured `ADMIN_API_KEY` in the token configuration modal.
   - Verify that the Overview KPIs load with HTTP 200.
2. **Execute Onboarding Smoke Test:**
   - Complete the Onboarding Wizard to create a test business.
   - Run the non-destructive CRM connection test against a test Google Sheet.
   - Verify the business status is `ACTIVE`.
3. **Execute Live Chat Test:**
   - Open `https://ai-super-sales-agent-x.<your-subdomain>.workers.dev/b/<test-slug>`
   - Send an inquiry: `"What are your packages and pricing?"`
   - Verify the response reflects the configured business rules and branding.
   - Submit contact information (`email: test@example.com`) and verify lead ingestion in the test Google Sheet.

---

## 6. Emergency Rollback Procedures

### Scenario A: Erroneous Business Configuration Update

If an administrator publishes an incorrect sales rulebook or pricing structure for a business:

1. Open `/admin` -> **Businesses Table** -> Click **Edit Config** on the affected business.
2. Click **Version History**.
3. Select the last known good version (e.g., Version 2).
4. Click **Roll Back to this Version**.
5. The `TenantRegistry` immediately writes Version 4 (cloned from Version 2) to D1 and purges the local worker in-memory cache. Active sessions immediately pick up the restored configuration.

### Scenario B: Application Worker Code Regression

If a newly deployed Worker build introduces runtime regressions:

```bash
# List recent Cloudflare Worker deployments
npx wrangler deployments list

# Instantly roll back to previous deployment ID
npx wrangler rollback <DEPLOYMENT_ID>
```

Rollbacks on Cloudflare execute globally in < 5 seconds without DNS propagation delay.

---

## 7. Observability & Monitoring Runbook

1. **Cloudflare Dashboard Analytics:**
   - Monitor _Workers & Pages -> ai-super-sales-agent-x -> Metrics_ for request volume, CPU execution time (target < 50ms), and error rates (5xx target 0.00%).
2. **Durable Object Metrics:**
   - Inspect active WebSocket connections, SQLite storage utilization, and CPU duration per actor.
3. **Audit Log Inspection:**
   - Query `/api/admin/audit-logs` or inspect the `audit_logs` table in D1 to verify administrative activities and track security-sensitive modifications.
