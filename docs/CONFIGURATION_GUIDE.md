# CONFIGURATION GUIDE: ENVIRONMENT & TENANT SETTINGS

**Platform:** AI Super Sales Agent X  
**Configuration Layers:** Environment Variables (Worker Edge) & Tenant Configs (D1 Relational)

---

## 1. Cloudflare Worker Environment Bindings (`wrangler.jsonc`)

The Worker deployment requires the following Cloudflare resource bindings and environment variables:

```jsonc
{
  "name": "ai-super-sales-agent-x-staging",
  "main": "src/server.ts",
  "compatibility_date": "2026-03-01",
  "compatibility_flags": ["nodejs_compat"],
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "ai-sales-registry-staging",
      "database_id": "a3cc7e89-6d6e-493d-9413-efccd958a1ab",
    },
  ],
  "durable_objects": {
    "bindings": [
      {
        "name": "ChatAgent",
        "class_name": "ChatAgent",
      },
      {
        "name": "CRMCoordinator",
        "class_name": "CRMCoordinator",
      },
    ],
  },
  "ai": {
    "binding": "AI",
  },
}
```

### Environment Secrets (Configured via `wrangler secret put`)

| Secret Name                | Purpose                                            | Example / Required Format                            |
| :------------------------- | :------------------------------------------------- | :--------------------------------------------------- |
| `ADMIN_TOKEN`              | Authentication token for administrative APIs       | Secure random 32+ character string                   |
| `SESSION_SECRET`           | HMAC-SHA256 secret for signing customer sessions   | Secure random 32+ character string                   |
| `GOOGLE_CLOUD_CREDENTIALS` | Service account JSON credentials for Google Sheets | JSON string containing `client_email`, `private_key` |
| `CF_ACCESS_AUD`            | (Optional) Cloudflare Access Application Audience  | Audience tag string from Cloudflare Zero Trust       |

---

## 2. Tenant Configuration Schema (`BusinessConfig`)

Each business stored in Cloudflare D1 has an active configuration JSON adhering to the TypeScript interface `BusinessConfig` (`src/config/businessConfig.ts`):

```typescript
export interface BusinessConfig {
  identity: {
    name: string; // e.g. "Apex Realty Group"
    tagline: string; // e.g. "Exclusive High-Yield Luxury Real Estate"
    consultantName: string; // e.g. "Sarah Jenkins"
    primaryColor?: string; // e.g. "#1e3a8a"
    logoUrl?: string; // e.g. "/assets/apex-logo.svg"
  };
  qualificationQuestions: Array<{
    id: string; // e.g. "budget"
    question: string; // e.g. "What is your target investment range?"
    field: string; // e.g. "budgetRange"
    required?: boolean;
  }>;
  tiers: Array<{
    name: string; // e.g. "Investor Tier"
    price: string; // e.g. "$500,000+"
    description: string; // e.g. "Turnkey luxury assets with 12%+ projected yield"
    features?: string[];
  }>;
  objections: Array<{
    objection: string; // e.g. "market_timing"
    counter: string; // e.g. "Prime locations hold value and outpace inflation..."
  }>;
  faqs: Array<{
    question: string; // e.g. "Do you offer property management?"
    answer: string; // e.g. "Yes, full end-to-end management is included."
  }>;
  crm: {
    spreadsheetId?: string; // Real Google Sheet ID (e.g. "1qK71oqwmZoyoHDVeQbXdMfDEZ7ZaUWB8Grvf1FzTXGo")
    leadsTab?: string; // Defaults to "Leads"
    eventsTab?: string; // Defaults to "Sales Events"
    isDemoMode?: boolean; // Set to false for live Google Sheets sync
  };
}
```

---

## 3. Configuration Lifecycle & Invalidation

1. **Storage:** Stored in `business_configs` table in D1.
2. **Version History:** Every modification creates an immutable entry in `business_config_versions`.
3. **In-Memory Cache:** Cached in Worker isolate memory with a 60-second TTL.
4. **Instant Invalidation:** Updates to configuration or business status (`active`/`paused`) immediately evict the in-memory cache, ensuring sub-second enforcement across edge nodes.
