# Control Plane Architecture & Zero-Code Management

## 1. Executive Summary

The **AI Super Sales Agent X** platform enforces a strict separation between two primary operational tiers:

1. **The Control Plane (Administrative Layer):** Manages tenant lifecycle, configuration schema versioning, CRM bindings, AI policy guardrails, and audit tracking.
2. **The Data Plane (Customer Runtime Layer):** Handles live visitor sessions, consultative qualification, real-time AI generation, and isolated CRM event dispatching.

**Core Architectural Invariant:**

> **The Control Center NEVER sits on the hot path of ordinary customer conversations.**
> A dashboard outage, D1 maintenance window, or administrative configuration update must never block or degrade an active customer dialogue.

---

## 2. Component Topology

```
                      ┌───────────────────────────────────────────────┐
                      │              ADMINISTRATOR                    │
                      │         (Web Browser at /admin)               │
                      └──────────────────────┬────────────────────────┘
                                             │ HTTPS Bearer / CF Access
                                             ▼
                      ┌───────────────────────────────────────────────┐
                      │            CONTROL PLANE (Worker)             │
                      │         Protected /api/admin/* API            │
                      └──────────────┬────────────────┬───────────────┘
                                     │                │
            Writes & Versions        │                │ Audit Logs
                                     ▼                ▼
                      ┌───────────────────────────────────────────────┐
                      │         AUTHORITATIVE TENANT STORE            │
                      │           Cloudflare D1 (SQLite)              │
                      │  - businesses          - audit_logs           │
                      │  - business_configs    - onboarding_drafts    │
                      │  - config_versions                            │
                      └──────────────────────┬────────────────────────┘
                                             │
                       Config Read & Cache   │ 10-minute in-memory TTL
                                             ▼
                      ┌───────────────────────────────────────────────┐
                      │             DATA PLANE (Worker)               │
                      │        Public /api/b/:slugOrId/session        │
                      └──────────────┬────────────────┬───────────────┘
                                     │                │
          WebSocket / Durable Object │                │ Business Scoped
                                     ▼                ▼
               ┌───────────────────────────┐    ┌───────────────────────────┐
               │    Customer Chat DO       │    │   Central CRM DO          │
               │ chat~{bizId}~{sessionId}  │    │      crm~{bizId}          │
               └───────────────────────────┘    └───────────────────────────┘
```

---

## 3. Control Center Frontend (`src/admin/*`)

The administrative user interface is built as a lightweight, zero-latency Single Page Application (SPA) embedded directly in the Cloudflare Worker bundle:

- **Framework:** React 19 + TypeScript + Tailwind CSS.
- **Table Engine:** TanStack React Table v8 (`@tanstack/react-table`) providing column sorting, text filtering, status filtering (`ACTIVE`, `PAUSED`, `DRAFT`, `ARCHIVED`), and pagination.
- **Form Management:** React Hook Form (`react-hook-form`) with Zod schema validation ensuring strict type-safety before payloads leave the browser.
- **Routing:** Path `/admin` is cleanly segmented from customer paths (`/b/:slug` and `/`).

### Primary Administrative Views:

1. **Overview Dashboard (`OverviewTab.tsx`):**
   - Real-time KPI summaries: Total onboarded businesses, active businesses, cumulative CRM leads queued/synced, platform concurrency metrics.
   - Categorical breakdown (Real Estate, Healthcare/Dental, Agency, SaaS, E-commerce).
2. **Tenant Directory (`BusinessesTable.tsx`):**
   - High-density table with immediate action pills: _Edit Config_, _View CRM_, _Pause/Activate_, _Rollback_.
3. **Zero-Code Onboarding Wizard (`OnboardingWizard.tsx`):**
   - 5-step guided wizard enabling rapid business creation in < 2 minutes.
   - **Step 1: Identity & Slug:** Name, public slug, category, timezone, branding accent colors.
   - **Step 2: Template Selection:** Auto-populates domain-specific tiers, qualification rules, and sales rulebooks (`real_estate`, `dental`, `agency`, `generic`).
   - **Step 3: CRM Connection:** Target Google Spreadsheet ID, tab name, and live connectivity validation.
   - **Step 4: AI Engine Policies:** Preferred primary model, fallback model, temperature, and fairness concurrency limits.
   - **Step 5: Review & Publish:** 1-click publishing directly to D1 with initial version `1`.
4. **Configuration & Version Manager (`ConfigEditor.tsx`):**
   - Full JSON & form editor for business profile, sales rules, tier offerings, and qualification criteria.
   - Version history browser: Displays diffs between historical versions and allows 1-click rollback.
5. **CRM Diagnostics (`CrmManagementTab.tsx`):**
   - Per-tenant spreadsheet mapping, queue depth inspection, non-destructive connection verification, and manual force-drain triggers.
6. **AI Policy Management (`AiManagementTab.tsx`):**
   - Per-business model assignment, temperature control, prompt override management, and fairness concurrency limits.
7. **Security & Audit Logs (`AuditLogsTab.tsx`):**
   - Immutable audit trail of every administrative mutation (actor, action, entity, timestamp, metadata).

---

## 4. Protected Control API (`/api/admin/*`)

All administrative endpoints are hosted on the Worker under `/api/admin/*` and require strict authentication.

### Authentication & Authorization Gates

1. **Bearer Token Authentication:** Checks the `Authorization: Bearer <ADMIN_API_KEY>` header against the environment variable `ADMIN_API_KEY`.
2. **Cloudflare Access Header Integration:** When deployed behind Cloudflare Zero Trust Access, parses the `Cf-Access-Authenticated-User-Email` header to authenticate and attribute administrative mutations directly to corporate identity providers (Google Workspace, Okta, Azure AD).
3. **Rejection:** Unauthorized requests return `HTTP 401 Unauthorized` with `{ error: "Unauthorized administrative access" }`.

### API Route Surface:

| Method | Endpoint                              | Description                                               |
| ------ | ------------------------------------- | --------------------------------------------------------- |
| `GET`  | `/api/admin/overview`                 | Platform health, tenant counts, active session aggregates |
| `GET`  | `/api/admin/businesses`               | List all businesses with configuration summaries          |
| `POST` | `/api/admin/businesses`               | Create a new business (Zero-code onboarding)              |
| `GET`  | `/api/admin/businesses/:id`           | Fetch detailed configuration, versions, and audit logs    |
| `PUT`  | `/api/admin/businesses/:id/config`    | Update configuration (creates a new version)              |
| `POST` | `/api/admin/businesses/:id/rollback`  | Roll back configuration to a designated version           |
| `POST` | `/api/admin/businesses/:id/status`    | Transition status (`ACTIVE`, `PAUSED`, `ARCHIVED`)        |
| `POST` | `/api/admin/businesses/:id/test-crm`  | Non-destructive test of Google Sheets integration         |
| `POST` | `/api/admin/businesses/:id/drain-crm` | Manually trigger CRM coordinator queue drainage           |
| `GET`  | `/api/admin/audit-logs`               | Retrieve platform-wide audit log stream                   |

---

## 5. Hot-Path Decoupling & In-Memory Caching

To guarantee sub-millisecond response times for incoming visitor chat messages without hammering Cloudflare D1:

1. **Local Worker Memory Cache:** The `TenantRegistry` maintains an in-memory `Map<string, CacheEntry>` caching resolved `SalesBusinessConfig` instances.
2. **Cache Keying:** Lookups are indexed both by immutable `business_id` (`biz_...`) and public `slug` (`apex-realty`).
3. **TTL Strategy:** Cached entries have a 10-minute TTL.
4. **Invalidation:** When an administrator updates a business configuration or initiates a rollback via `/api/admin/businesses/:id/config`, `TenantRegistry.invalidateCache(businessId)` flushes the local worker cache entry immediately.
5. **Resilience:** If D1 experiences temporary transient unavailability, the cache continues serving active customer sessions without degradation.

---

## 6. Audit Logging & State Traceability

Every administrative action is recorded to the immutable `audit_logs` table in D1:

```sql
CREATE TABLE audit_logs (
    id TEXT PRIMARY KEY,
    business_id TEXT,
    actor_email TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    metadata_json TEXT,
    ip_address TEXT,
    created_at INTEGER NOT NULL
);
```

- Actions logged include `CREATE_BUSINESS`, `UPDATE_CONFIG`, `ROLLBACK_CONFIG`, `STATUS_CHANGE`, and `MANUAL_CRM_DRAIN`.
- Rollbacks are non-destructive: rolling back to Version 1 from Version 3 generates Version 4 whose content mirrors Version 1, preserving full audit history.
