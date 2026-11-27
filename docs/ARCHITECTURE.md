# ARCHITECTURE & SYSTEM DESIGN

## AI Super Sales Agent v2.0 (Apex Growth AI)

---

## 1. High-Level Architectural Overview

The AI Super Sales Agent is architected as an edge-native, zero-cold-start conversational sales engine built on **Cloudflare Workers**, **SQLite-backed Durable Objects**, and **Cloudflare Workers AI**.

It is engineered to provide strict, tamper-proof **customer data isolation**, sub-second streaming responsiveness, zero-downtime persistence, and transparent integration with **Activepieces Cloud** and **Google Sheets CRM**.

```
[ Inbound Lead / Visitor ]
            │
            ▼
    [ Cloudflare Edge ]
    ├── Static Assets (SPA Client: React + Tailwind v4 + Streamdown)
    ├── Security Gate (HMAC-SHA256 Session Validation & Anti-Forgery)
    └── Public API Routing (/api/session, /api/health)
            │
            ▼  (WebSocket / HTTP Handshake)
  [ Durable Object Swarm ]
  ┌────────────────────────────────────────────────────────┐
  │ 1:1 Dedicated Durable Object per Active Customer       │
  │                                                        │
  │  Customer A (ses_1)        Customer B (ses_2)  ...    │
  │  ├── SQLite Lead State     ├── SQLite Lead State       │
  │  ├── Message History       ├── Message History         │
  │  └── Tool State (Isolated) └── Tool State (Isolated)   │
  └────────────────────────────────────────────────────────┘
            │
            ▼  (Direct AI Binding)
   [ Cloudflare Workers AI ]
   ├── Model: @cf/zai-org/glm-4.7-flash
   └── Token Pruning & Step Limiting (Cost Control)
            │
            ▼  (Non-blocking Event Hook)
  [ Sales Automation Layer ]
  ├── Activepieces Cloud Webhooks (Idempotent Event IDs)
  └── Google Sheets CRM Lead Attribution Records
```

---

## 2. Core Architectural Principles

### 1. Dedicated Durable Object Isolation (Zero Shared Chat Lock)

Unlike conventional chatbot platforms that route multiple conversations into a single centralized database table or multi-tenant memory array, this system assigns **every customer conversation to an independent Durable Object instance**.

- **Instance Identity:** The DO instance name is the customer's unique `sessionId` (`ses_<uuid>`).
- **Storage Isolation:** Each DO possesses its own private SQLite storage (`sales_lead_state` table and message logs). Customer A cannot physically query or access Customer B's SQLite database.
- **Lock-Free Concurrency:** Because every customer executes inside their own DO actor boundary, concurrent requests from 15+ customers run in parallel without a global lock or queue serialization.

### 2. Cryptographic Session Ownership Gate

To satisfy strict security and customer isolation directives:

- When a visitor loads the site, `POST /api/session` issues a cryptographically signed session token: `sessionId:HMAC_SHA256(sessionId, SECRET)`.
- When connecting via WebSocket or HTTP to `/agents/chat-agent/:targetSessionId`, the edge middleware verifies that the client's cookie or query token cryptographically matches `:targetSessionId`.
- **Forgery Prevention:** Any attempt to access a victim's session without their private signature is immediately rejected at the edge with **HTTP 403 Forbidden**.

### 3. Credit-Conscious Visitor Detection Lifecycle

- When visitors open the landing page (e.g. `?ref=whatsapp&invite=TOKEN`), the initial welcome message is served directly from pre-approved typed business configuration.
- **Zero AI Inference Spent on Arrival:** The AI model is invoked only when the prospect proactively transmits their first conversational inquiry.

---

## 3. Technology Stack Reference

| Layer                   | Technology                          | Justification & Architectural Role                                                         |
| ----------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------ |
| **Runtime & Edge**      | Cloudflare Workers                  | Serverless globally distributed edge runtime with 0ms cold starts.                         |
| **Agent Framework**     | Cloudflare Agents SDK (`agents`)    | Official framework for stateful actor agents and WebSocket routing.                        |
| **State & Persistence** | SQLite in Durable Objects           | ACID-compliant, localized persistence per session; eliminates shared database bottlenecks. |
| **LLM Inference**       | Cloudflare Workers AI               | Edge-accelerated inference using `@cf/zai-org/glm-4.7-flash` (free-tier compatible).       |
| **Frontend Framework**  | React 19 + TypeScript + Vite        | Componentized, reactive chat interface with fast Vite HMR and build optimizations.         |
| **Styling & UI**        | Tailwind CSS v4 + Streamdown        | High-performance mobile-first styling with syntax-highlighted streaming markdown.          |
| **Icons & Visuals**     | Phosphor Icons React                | Accessible, high-contrast visual cues for status badges, tools, and actions.               |
| **Automation**          | Activepieces Cloud                  | Hosted webhook automation connecting qualified lead events to Google Sheets & Slack.       |
| **CRM**                 | Google Sheets                       | Structured tabular lead management with complete attribution and qualification metrics.    |
| **Calendar Scheduling** | Google Calendar Appointment Booking | Direct 1-click scheduling link with zero third-party scheduling fees.                      |

---

## 4. Concurrency & Scaling Model

The architecture effortlessly scales from 15 simultaneous customers to 100+ active conversations:

1. **Stateless Edge Admission:** The Cloudflare Workers edge accepts tens of thousands of concurrent HTTP requests with sub-10ms response times.
2. **Actor Partitioning:** Durable Objects distribute load across Cloudflare's global fleet of machines. 100 simultaneous customers are distributed across 100 isolated DO actors.
3. **Workers AI Backoff & Admission Control:** Workers AI queues requests when regional model capacity spikes; our client maintains resilient connection retries with exponential backoff and transparent UI status feedback.
