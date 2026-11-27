# DEPLOYMENT & ROLLBACK RUNBOOK

**Platform:** AI Super Sales Agent X  
**Staging Worker:** `ai-super-sales-agent-x-staging`  
**Staging D1 Database:** `ai-sales-registry-staging` (ID: `a3cc7e89-6d6e-493d-9413-efccd958a1ab`)  
**Strict Prohibition:** Never touch or modify the single-tenant Xanders production worker (`ai-super-sales-agent`), production D1, or production Google Sheet (`1rkprszdvfQJt433_U6fRkelnqzz9pdk0MNPp4WBReAM`).

---

## 1. Staging Deployment Procedure

### 1.1 Pre-Deployment Quality Gates

Before initiating a deployment, all verification gates must pass locally:

```powershell
# 1. Run typecheck, lint, and formatting check
npm run check

# 2. Run complete multi-tenant test suite (45 tests, 100% pass)
npm run test:multi
```

### 1.2 Executing Staging Deployment

Deploy the complete multi-tenant bundle (Vite React SPA + Cloudflare Worker + Durable Objects):

```powershell
npm run deploy:staging
```

The deployment script executes the following steps:

1. Builds the React 19 single-page application into `dist/`.
2. Verifies `wrangler.jsonc` environment bindings and database IDs.
3. Invokes `wrangler deploy --name ai-super-sales-agent-x-staging`.
4. Outputs the live deployment URL:
   `https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev`

### 1.3 Post-Deployment Smoke Verification

Run the live edge smoke test:

```powershell
node scripts/test_live_staging.mjs
```

Confirms that:

- `/admin` Control Center returns HTTP 200.
- Customer landing routes (`/b/apex-realty`, `/b/smile-dental`) return HTTP 200.
- Public health endpoint (`/api/health`) returns `{ status: "ok" }`.

---

## 2. Rollback Procedures

### 2.1 Worker Code Rollback (Instant)

If an edge regression or defect is identified post-deployment:

1. List recent deployment versions:
   ```powershell
   npx wrangler deployments list
   ```
2. Rollback to the previous stable version:
   ```powershell
   npx wrangler rollback <DEPLOYMENT_ID>
   ```
   _Result:_ Cloudflare Workers instantly routes all edge traffic back to the designated stable deployment ID within seconds.

### 2.2 Tenant Configuration Rollback

If a business configuration update introduces faulty copy or broken pricing:

1. Navigate to `/admin` -> **Config Editor**.
2. Select the target business and inspect the **Version History** dropdown.
3. Select the desired prior version (e.g., Version 1) and click **"Rollback to this Version"**.
4. _Via REST API:_
   ```bash
   curl -X POST "https://<WORKER_URL>/api/admin/businesses/<BUSINESS_ID>/rollback" \
     -H "Authorization: Bearer <ADMIN_TOKEN>" \
     -H "Content-Type: application/json" \
     -d '{"targetVersion": 1}'
   ```
   _Result:_ D1 restores the configuration snapshot, increments the version counter, evicts the in-memory cache, and records an audit log.

### 2.3 Database Migration Rollback

If a D1 database migration needs to be reverted:

1. Review the migration script in `migrations/`.
2. Apply the corresponding rollback SQL script using:
   ```powershell
   npx wrangler d1 execute ai-sales-registry-staging --remote --file=./migrations/rollback_schema.sql
   ```
