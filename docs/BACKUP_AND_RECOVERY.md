# BACKUP & DISASTER RECOVERY RUNBOOK

**Platform:** AI Super Sales Agent X  
**Target Database:** Cloudflare D1 (`ai-sales-registry-staging`)  
**Secondary Persistence:** Google Sheets CRM & Durable Object SQLite

---

## 1. Multi-Layer Persistence Architecture

The platform employs a three-tier data persistence strategy:

```
[ Tier 1: Relational Metadata (Cloudflare D1) ]
  • Businesses, Configs, Version History, Audit Logs
  • Primary ACID store for tenant configuration

[ Tier 2: Stateful Actor Sessions (Durable Objects SQLite) ]
  • Private customer chat logs & lead qualification state
  • Durable Object outbox queues (auto-persisted to disk)

[ Tier 3: External Tabular Records (Google Sheets API v4) ]
  • Immutable external record of all qualified leads and sales events
  • Functions as an independent, readable business data archive
```

---

## 2. Cloudflare D1 Backup Procedures

### 2.1 Automated Cloudflare Backups

Cloudflare D1 automatically captures daily snapshots and supports Point-In-Time Recovery (PITR) up to 30 days on paid plans.

### 2.2 Manual SQL Export (Recommended Before Major Deployments)

Operators can take an immediate snapshot of the staging D1 database:

```powershell
# Export staging database to timestamped SQL file
npx wrangler d1 export ai-sales-registry-staging --remote --output="./backups/d1_backup_$(Get-Date -Format 'yyyyMMdd_HHmmss').sql"
```

### 2.3 Automated Backup Cron (Optional)

A scheduled GitHub Action or Cloudflare Worker Cron Trigger can invoke `wrangler d1 export` on a weekly schedule, saving encrypted exports to Cloudflare R2 storage.

---

## 3. Disaster Recovery & Reconstruction Runbook

In the unlikely event of database corruption or total region disaster:

### Step 1: Re-initialize D1 Database

```powershell
# Create new D1 database instance
npx wrangler d1 create ai-sales-registry-staging

# Apply baseline schema migration
npx wrangler d1 execute ai-sales-registry-staging --remote --file=./migrations/0001_initial_schema.sql
```

### Step 2: Restore from SQL Backup

If restoring from an exported `.sql` snapshot:

```powershell
npx wrangler d1 execute ai-sales-registry-staging --remote --file=./backups/d1_backup_latest.sql
```

### Step 3: Re-seed Canonical 10 Businesses (Cold Rebuild)

If restoring from scratch without a backup file, run the canonical seeding script:

```powershell
node scripts/seed_ten_businesses.mjs
```

_Result:_ All 10 canonical business templates (Apex Realty, Smile Dental, Urban Luxe, etc.) are restored to D1 Version 1 with clean audit chains.

### Step 4: Verify CRM Data Integrity

Cross-reference customer leads in Google Sheets (Spreadsheet A and Spreadsheet B) to verify zero lead data loss.
