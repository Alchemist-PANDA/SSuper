# MULTI-TENANT ARCHITECTURE — AI SUPER SALES AGENT X

## 1. System Vision & Paradigm

AI Super Sales Agent X is an edge-native, multi-business AI sales platform designed to host **10 independent commercial businesses** (scalable to 50–100) on a single unified Cloudflare Workers infrastructure.

### The Fundamental Product Principle

**Adding a new business is a configuration task, not a programming task.**
Onboarding businesses 3 through 10 requires:

- ZERO TypeScript / JavaScript edits
- ZERO application redeployments
- ZERO duplicated Cloudflare Workers
- ZERO manual server restarts

Every business operates with complete data isolation, dedicated CRM synchronization, independent sales instructions, unique pricing tiers, customer memory, and separate AI policies.

---

## 2. High-Level Architecture: Control Plane vs. Data Plane

A strict architectural boundary separates the **Control Plane** (Business Management) from the **Data Plane** (Hot Path Customer Conversations).

```
                      [ Inbound Traffic ]
                               │
               ┌───────────────┴───────────────┐
               ▼                               ▼
       [ Public Data Plane ]           [ Admin Control Plane ]
       /b/:slug (Customer UI)          /admin/* (Management UI)
       /api/b/:idOrSlug/session        /api/admin/* (Protected REST API)
       /agents/chat-agent/:sessionDO   Protected by Admin Auth
               │                               │
               ▼                               ▼
   ┌───────────────────────┐       ┌───────────────────────┐
   │ Fast Tenant Resolver  │       │ Authoritative Store   │
   │ (In-Memory / KV Cache)│◀──────│ (Cloudflare D1 RDBMS) │
   └───────────────────────┘       └───────────────────────┘
               │                               │
               ▼ (DO Actor)                    ▼ (Audited Ops)
   ┌───────────────────────┐       ┌───────────────────────┐
   │ Customer Chat DO      │       │ Config Versioning &   │
   │ chat~{bizId}~{sesId}  │       │ Onboarding Wizard     │
   │ Isolated SQLite State │       │ (5-Step Validation)   │
   └───────────────────────┘       └───────────────────────┘
               │
               ▼ (Per-Business Async RPC)
   ┌───────────────────────┐
   │ Dedicated CRM DO      │
   │ crm~{bizId}           │
   │ Isolated SQLite Outbox│
   └───────────────────────┘
               │
               ▼
   [ Business's Google Sheet ]
   (Sheet A, Sheet B ... Sheet J)
```

### Architectural Axioms:

1. **The Control Center is NEVER on the customer chat hot path.**
   A dashboard outage or heavy admin report query cannot add latency or degrade active customer sales conversations.
2. **Deterministic Durable Object Naming & Scoping:**
   - Customer Session: `chat~{businessId}~{sessionId}`
   - CRM Coordinator: `crm~{businessId}`
     There is NO single global Durable Object handling all chats or all CRMs.
3. **Immutable Tenant Identifier:**
   - Every tenant has an immutable internal ID: `biz_01...` or `biz_<uuid>`.
   - Slugs (e.g. `apex-realty`, `smile-dental`) are mutable routing identifiers resolved securely on the server.
4. **Authoritative Versioning:**
   - All tenant changes increment an integer `version`.
   - Live sessions bind to a validated configuration snapshot.
   - Emergency suspensions take immediate effect via authoritative status checks.

---

## 3. Component Breakdown

| Layer                      | Technology                                | Role & Isolation Guarantee                                                               |
| -------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| **Authoritative Registry** | Cloudflare D1 (SQLite)                    | Relational tenant registry, versioned configuration history, audit logs, template store. |
| **Edge Cache / Snapshot**  | Workers KV / In-Memory DO Cache           | Ultra-low-latency published configuration snapshots for the data plane hot path.         |
| **Customer Conversations** | Cloudflare Durable Objects (`ChatAgent`)  | Dedicated SQLite database per customer conversation (`chat~{bizId}~{sessionId}`).        |
| **CRM Coordination**       | Cloudflare Durable Objects (`CentralCRM`) | Dedicated SQLite outbox and synchronization queue per business (`crm~{bizId}`).          |
| **CRM Destination**        | Google Sheets API v4 (RAW Batch)          | 10 separate Google Spreadsheets mapped 1:1 to businesses.                                |
| **AI Inference**           | Cloudflare Workers AI / OpenAI-compatible | Configurable model policies, concurrency control, and fallback routing per business.     |
| **Control Center**         | React 19 + TanStack Table + RHF + Zod     | Private responsive administrative dashboard for single-operator business management.     |
| **Customer Widget**        | React 19 + Tailwind CSS + Streamdown      | Responsive customer sales chat themed and configured per business slug.                  |

---

## 4. Multi-Tenant Flow Lifecycle

### 1. Business Onboarding (Control Plane)

1. Platform Operator opens `/admin` and launches the 5-step Onboarding Wizard.
2. Selects a pre-built industry template (Real Estate, Dental/Clinic, SaaS, Services, Education).
3. Customizes identity, products, pricing, qualification criteria, and sales rules.
4. Connects Google Spreadsheet ID and runs non-destructive connection test.
5. Configures AI policy (model, concurrency limit, fallback).
6. Runs simulated chat and verification tests.
7. Commits to D1 and publishes configuration snapshot (Version 1).
8. Business is assigned an immutable `business_id` and public slug `/b/:slug`.

### 2. Customer Visit & Sales Chat (Data Plane)

1. Visitor navigates to `https://platform.com/b/apex-realty`.
2. Frontend requests `/api/b/apex-realty/session`.
3. Server resolves `apex-realty` to `biz_01...`, checks business status (`active`), loads published config.
4. Issues cryptographically signed session token: `HMAC_SHA256("prospect~biz_01~{ts}~{uuid}", SESSION_SECRET)`.
5. Returns welcome message (zero AI tokens spent).
6. Customer sends message over WebSocket to `/agents/chat-agent/chat~biz_01~{sessionId}`.
7. Chat DO checks token signature and validates business ownership.
8. Evaluates sales rulebook, executes consultative discovery, manages lead qualification score.
9. Calls AI provider under business's concurrency policy.
10. Automatically extracts verified contact info with explicit consent.
11. Dispatches lead event via internal RPC to dedicated `crm~biz_01` DO.
12. Dedicated `crm~biz_01` DO commits lead to its private SQLite outbox and drains to Google Sheet A.
