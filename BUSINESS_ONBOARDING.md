# BUSINESS ONBOARDING & TEMPLATES GUIDE — AI SUPER SALES AGENT X

## 1. Zero-Code Onboarding Principle

In AI Super Sales Agent X, adding Business 3 through 10 is an operational action performed through the Control Center or Admin API:

- **No source code edits**
- **No Git commits**
- **No worker deployments**

---

## 2. Five-Step Onboarding Process

```
  [Step 1: Identity] ──▶ [Step 2: Sales Rules] ──▶ [Step 3: CRM Connection] ──▶ [Step 4: AI Settings] ──▶ [Step 5: Test & Activate]
```

### Step 1: Business Identity & Branding

- **Business Name:** Display name (e.g., "Apex Realty Group", "Smile Dental Clinic").
- **Public Slug:** Unique URL handle (e.g., `apex-realty`, `smile-dental`). Checked for uniqueness.
- **Category:** Industry classification (Real Estate, Healthcare/Dental, Agency/Consulting, SaaS, Education).
- **Timezone & Currency:** Operating timezone (e.g., `America/New_York`) and currency (`USD`, `$`).
- **Contact & Escalation:** Human sales rep email, phone, WhatsApp direct support link, Google Calendar appointment scheduling URL.

### Step 2: Sales Rules & Offering Configuration

- **Template Selection:** Start from a curated industry template (Real Estate, Dental, Professional Services, SaaS, Education, Generic).
- **Product Tiers:** Up to 5 pricing tiers with monthly/annual pricing, descriptions, target audience, and key feature lists.
- **Welcome Messages:** Default welcome text + optional campaign-attributed welcomes (e.g. WhatsApp, LinkedIn, Referral).
- **Qualification Questions:** Budget ranges, urgency tiers, needs categories, and minimum lead score to qualify.
- **Objection Handlers:** Topic keywords and approved consultative talking points.

### Step 3: Google Sheets CRM Connection

- **Spreadsheet ID:** Target Google Spreadsheet ID.
- **Connection Test:** Non-destructive test verifying that the platform Google service account has read/write permissions to the sheet and that the "Leads" and "Sales Events" tabs exist with valid headers.
- **Max Rows:** Configurable capacity limit (default: 1,000 rows).

### Step 4: AI Model & Concurrency Policy

- **Model Selection:** Default (`@cf/zai-org/glm-4.7-flash`) or custom OpenAI-compatible endpoint.
- **Concurrency Limit:** Max concurrent LLM calls for this business (default: 5).
- **Daily Call Allocation:** Maximum AI calls per day (e.g., 1,000).
- **Fallback Policy:** Consultative deterministic fallback enabled for quota exceeded or network timeouts.

### Step 5: Verification & Activation

- **Automated Pre-flight Check:** Validates all required fields, JSON structures, and CRM connection.
- **Simulation Test:** Runs simulated chat message to verify response formatting.
- **Activation:** Sets status to `active`, publishes configuration version 1, and generates public URL:
  `https://platform.com/b/{slug}`

---

## 3. Pre-Configured Industry Templates

1. **Real Estate (`real_estate`):** Property listings, buyer qualification, viewing appointments, mortgage/budget ranges.
2. **Dental / Medical Clinic (`dental`):** Treatment options, new patient consultations, insurance/payment FAQs, appointment booking.
3. **Professional Services Agency (`agency`):** Marketing/dev packages, project timeline qualification, discovery call scheduling.
4. **SaaS & Software (`saas`):** Subscription tiers, API limits, security/compliance FAQs, product demo booking.
5. **Education / Academy (`education`):** Course enrollment, cohort dates, tuition financing, admissions advisor handover.
6. **Generic Sales (`generic`):** Adaptable consultative sales foundation.
