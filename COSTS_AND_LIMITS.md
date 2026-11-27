# Cloudflare Infrastructure Costs, Limits & Multi-Tenant Capacity Modeling

## 1. Executive Summary

**AI Super Sales Agent X** is architected to operate on Cloudflare's serverless edge infrastructure with near-zero idle overhead and predictable, sub-linear operational costs. By leveraging:

- Cloudflare Workers (Paid tier: $5.00/month base)
- SQLite-backed Durable Objects (sharded per session and per business CRM)
- Cloudflare D1 (serverless SQL for authoritative tenant configuration)
- Cloudflare Workers AI (embedded inference or BYO API key)
- Google Sheets API (free tier for CRM lead storage)

The total operating cost per business remains **under $1.50 – $3.00 per month** at baseline workloads (1,000 conversations/month per business), scaling gracefully to 50–100 businesses without requiring external databases like Postgres, Redis, or DynamoDB.

---

## 2. Infrastructure Component Cost Matrix

| Service                             | Included Tier (Free / Base)                  | Paid Overage Rate                                  | Application Usage Pattern                                       |
| ----------------------------------- | -------------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------- |
| **Cloudflare Workers**              | $5.00/mo included with 10M requests          | $0.30 per 1M requests                              | Edge routing, HTTP APIs, static asset delivery, session signing |
| **Durable Objects (Requests)**      | Included in Workers Paid                     | $0.15 per 1M requests                              | WebSocket handshakes, state mutations, CRM queueing             |
| **Durable Objects (Duration)**      | 400,000 GB-s/month included                  | $12.50 per 1M GB-seconds ($0.0000125/GB-s)         | Active conversation lifespan (hibernates when idle)             |
| **Durable Object Storage (SQLite)** | 1 GB included storage                        | $0.20 per GB-month; $0.20 per 1M read/write units  | Local chat history & CRM retry queues                           |
| **Cloudflare D1 Database**          | 5M rows read/day, 100k rows written/day free | $0.001 per 1M rows read; $1.00 per 1M rows written | Tenant registry, audit logs, configuration versions             |
| **Workers AI**                      | 10,000 neurons/day free (~$0.01/day)         | $0.011 per 1,000 neurons                           | Primary/fallback inference (`@cf/meta/llama-3.1-8b-instruct`)   |
| **Google Sheets API**               | 300 requests/minute/project (Free)           | Free (within Google Cloud quotas)                  | Lead record persistence and synchronization                     |

---

## 3. Workload Modeling: 10, 50, and 100 Businesses

### Scenario Assumptions:

- Each business handles an average of **1,200 prospect conversations/month** (~40 conversations/day).
- Each conversation averages **6 message turns** (7,200 message exchanges/business/month).
- Average session duration is **3 minutes** of active actor time.
- Workers AI is used for 40% of turns (consultative rule engine handles the remainder deterministically).

### Monthly Cost Projections:

| Metric                                  | 10 Businesses (Baseline) | 50 Businesses            | 100 Businesses           |
| --------------------------------------- | ------------------------ | ------------------------ | ------------------------ |
| **Total Monthly Conversations**         | 12,000                   | 60,000                   | 120,000                  |
| **Total Message Turns**                 | 72,000                   | 360,000                  | 720,000                  |
| **HTTP & WebSocket Requests**           | ~250,000                 | ~1,250,000               | ~2,500,000               |
| **Cloudflare Workers Base Plan**        | $5.00                    | $5.00                    | $5.00                    |
| **Workers Request Overages**            | $0.00 (within 10M quota) | $0.00 (within 10M quota) | $0.00 (within 10M quota) |
| **Durable Object Requests & Duration**  | ~$1.20                   | ~$5.80                   | ~$11.60                  |
| **D1 Database Reads / Writes**          | $0.00 (within free tier) | $0.00 (within free tier) | $0.10                    |
| **Workers AI Inference**                | ~$3.60                   | ~$18.00                  | ~$36.00                  |
| **Google Sheets API Costs**             | $0.00 (free)             | $0.00 (free)             | $0.00 (free)             |
| **Total Monthly Infrastructure Cost**   | **~$9.80 / month**       | **~$28.80 / month**      | **~$52.70 / month**      |
| **Effective Monthly Cost Per Business** | **$0.98 / business**     | **$0.58 / business**     | **$0.53 / business**     |

---

## 4. Platform Limits & Fairness Guardrails

To prevent any single high-traffic business from monopolizing edge CPU or exhausting AI token limits, the platform implements strict per-tenant guardrails.

### 1. Concurrent Session Limits

- **Default Cap:** 25 concurrent active customer conversations per business.
- **Enforcement:** `src/tenant_registry.ts` tracks active session allocations via `maxConcurrentSessions`.
- **Fairness Behavior:** If a tenant exceeds their concurrency limit, excess incoming requests receive a polite queue or graceful fallback message (`"Our sales advisors are currently serving peak visitor volumes..."`), protecting overall edge cluster stability.

### 2. Message Rate Limiting

- **Per-Prospect Limit:** Max 10 messages per minute per IP/Session ID.
- **Enforcement:** Monitored within the session Durable Object actor. Rapid automated spamming triggers temporary 30-second backoff periods.

### 3. AI Token & Spending Limits

- **Model Policies:** Configured in `TenantConfig.aiPolicy`.
  - Max output tokens capped at 450 tokens per turn.
  - Temperature clamped between 0.2 and 0.7 to avoid runaway hallucinations.
  - Monthly token caps per business with automatic fallback to deterministic consultative templates when quota is exhausted.

### 4. Google Sheets API Rate Protection

- **Per-Minute Quota:** Google Cloud limits write requests to 300 requests per minute per project.
- **Buffer & Drain:** The `crm~{businessId}` Durable Object buffers leads and executes batched appends with jittered exponential backoff (1s, 2s, 4s, 8s, up to 30s).
- **Isolation:** If Business A's sheet encounters a quota limit or permission error, Business B's coordinator is completely unaffected.

---

## 5. Cost Optimization Strategies

1. **Durable Object WebSocket Hibernation:** The chat Durable Object uses Cloudflare's WebSocket Hibernation API. When a user is reading or idle between turns, the DO actor is serialized to disk, consuming zero active CPU seconds.
2. **Consultative Deterministic Engine:** Purely informational requests (e.g., standard pricing, office hours, location) are resolved instantly by `src/consultative_engine.ts` using the tenant's configured rulebook without making an external LLM API call.
3. **In-Memory Configuration Caching:** Tenant configurations are cached in the Worker's memory with a 10-minute TTL, eliminating 99% of potential D1 database reads.
