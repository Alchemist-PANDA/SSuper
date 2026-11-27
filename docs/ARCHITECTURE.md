# SYSTEM ARCHITECTURE: MULTI-TENANT AI SUPER SALES AGENT X

## 1. Architectural Overview

The AI Super Sales Agent X is an enterprise-grade multi-tenant conversational sales platform engineered to run natively on the **Cloudflare Workers** edge runtime, backed by **Cloudflare D1** relational database, **SQLite-backed Durable Objects**, and **Cloudflare Workers AI**.

It enables multiple independent businesses (from real estate and healthcare to professional services and retail) to deploy specialized AI sales agents that discover prospect needs, qualify budget and timeline, handle objections, capture contact details, and synchronize lead data directly to dedicated Google Spreadsheets.

```
                                  [ Inbound Traffic ]
                                          │
                                          ▼
                             [ Cloudflare Global Edge ]
                      ├── Static Asset Delivery (Vite + React 19 SPA)
                      ├── URL Route Dispatcher (Edge Middleware)
                      ├── Session Cryptographic Validator (HMAC-SHA256)
                      └── Admin Security Gate (Bearer + Cloudflare Access)
                                          │
        ┌─────────────────────────────────┼────────────────────────────────┐
        ▼                                 ▼                                ▼
[ Tenant Landing / Chat ]       [ Admin Control Center ]          [ Public API Gateway ]
  GET /b/:slug                   GET /admin                        POST /api/session
  GET /b/:slug/chat              GET /api/admin/*                  POST /api/chat
                                 (Bearer / CF-Access)              POST /api/health
        │                                 │                                │
        ▼                                 ▼                                ▼
┌───────────────────────┐       ┌───────────────────────┐       ┌────────────────────────┐
│   ChatAgent DO        │       │   TenantRegistry      │       │     CRMCoordinator     │
│  (1:1 per Customer)   │       │  (D1 Cloud Database)  │       │  (1 per Business DO)   │
│                       │       │                       │       │                        │
│ • Private SQLite      │       │ • businesses          │       │ • Dedicated Outbox     │
│ • Conversation Log    │       │ • business_configs    │       │ • Sheets API v4 Sync   │
│ • Lead Qualification  │       │ • config_versions     │       │ • Retries & Backoff    │
│ • Consultative Engine │       │ • audit_logs          │       │ • Quota Isolation      │
└───────────────────────┘       └───────────────────────┘       └────────────────────────┘
        │                                                                  │
        ▼                                                                  ▼
[ Cloudflare Workers AI ]                                      [ Google Sheets CRM ]
  @cf/zai-org/glm-4.7-flash                                      Isolated Sheet A / Sheet B
  (Deterministic Fallback)                                       (24-Col Leads / 11-Col Events)
```

---

## 2. Core Architectural Pillars

### 2.1 Dedicated Actor Sharding (Zero Shared Chat Lock)

- Every customer conversation is assigned an independent `ChatAgent` Durable Object actor with private SQLite storage.
- Instance ID pattern: `prospect~<businessId>~<timestamp>~<uuid>`.
- Parallel execution: 200+ simultaneous conversations run without lock contention, global mutexes, or cross-tenant risk.

### 2.2 Per-Tenant CRM Coordination

- Each registered business possesses an independent `CRMCoordinator` Durable Object actor (`crm~<businessId>`).
- Outbox buffering: Lead captures and sales events are buffered in the tenant's private SQLite outbox queue.
- Isolated failure domains: A Google Sheets rate limit (HTTP 429) on Business A pauses only Business A's sync, allowing Business B to sync normally.

### 2.3 Cloudflare D1 Multi-Tenant Registry

- Centralized, ACID-compliant relational metadata storage (`ai-sales-registry-staging`).
- Stores tenant identity, active configuration JSON, immutable version history, wizard drafts, and admin audit logs.
- In-memory edge caching: `TenantRegistry` caches active configs in Worker isolate memory with sub-millisecond resolution, instantly invalidated on config updates or status changes.

### 2.4 Dual-Engine AI Reliability

- **Primary:** Cloudflare Workers AI using `@cf/zai-org/glm-4.7-flash` with dynamic persona and knowledge injection.
- **Secondary:** Rule-based deterministic consultative sales engine providing 100% conversational availability during AI model rate limits or regional outages.

---

## 3. Technology Stack Reference

| Layer               | Component                    | Description & Role                                                                 |
| :------------------ | :--------------------------- | :--------------------------------------------------------------------------------- |
| **Edge Compute**    | Cloudflare Workers           | Serverless edge execution across 300+ global data centers with 0ms cold starts     |
| **Relational Data** | Cloudflare D1                | Distributed SQLite database managing tenant registry, versions, and audit logs     |
| **Actor Storage**   | Durable Objects (SQLite)     | Strongly consistent, low-latency stateful actors for sessions and CRM outboxes     |
| **AI Inference**    | Cloudflare Workers AI        | Edge-accelerated LLM inference using `@cf/zai-org/glm-4.7-flash`                   |
| **Frontend SPA**    | React 19 + TypeScript + Vite | Unified responsive single-page application for client chat and Control Center      |
| **Styling**         | Tailwind CSS v4 + Streamdown | High-performance styling and streaming markdown rendering                          |
| **CRM Backend**     | Google Sheets API v4         | Direct Service Account integration with 24-column Leads and 11-column Sales Events |
| **Security**        | Web Crypto (HMAC-SHA256)     | Edge cryptographic signing of customer sessions and CSRF token verification        |
