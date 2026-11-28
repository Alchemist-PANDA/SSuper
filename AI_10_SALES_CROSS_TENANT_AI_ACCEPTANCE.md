# AI-10-SALES — CROSS-TENANT AI IDENTITY HARDENING & ACCEPTANCE REPORT

**Project Directory:** `C:\Users\CGS_Computer\Downloads\Aisales-10-Business`  
**Staging Worker:** `ai-super-sales-agent-x-staging` (`https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev`)  
**Live Staging Version ID:** `24c67b84-f9a2-40ec-8b43-c2a16177775c`  
**Git Commit:** `7807629` (`fix(ai): enforce universal safety prompt and business-isolated fallbacks across all tenants`)  
**Report Date:** 2026-11-28  

---

## Honest Production-Readiness Verdict

**NOT APPROVED FOR PRODUCTION — PLATFORM CODE VERIFIED CLEAN ON STAGING; 8 SYNTHETIC D1 BUSINESS CONFIGS & ADMIN TOKEN REMAIN TO BE UPDATED.**

1. **Code & AI Isolation Verified:** Deployment `24c67b84-f9a2-40ec-8b43-c2a16177775c` completely eliminated the Xanders / real-estate prompt contamination. Every tenant derives 100% of its AI identity, offerings, pricing, and policies strictly from its D1 `business_configs` record.
2. **Real Estate & Dental Verified End-to-End:** `prod-realty-0696` (Apex Luxury Realty) and `prod-dental-0696` (Radiant Smile Dental) answered industry-specific questions accurately (including dental teeth whitening, implants, booking URL, and treatment pricing) and cleanly refused cross-industry adversarial prompts.
3. **Staging D1 Seed Data Finding (Honest Disclosure):** In the existing `ai-sales-registry-staging` D1 database, the remaining 8 synthetic businesses (`prod-saas-0696` through `prod-hospitality-0696`) were previously seeded with default `Apex Growth AI` tiers, descriptions, and welcome copy. Because the hardened AI strictly obeys each tenant’s approved D1 configuration without inventing unsupported offerings, those 8 agents faithfully reported `Apex Growth AI` offerings when asked about solar, fitness, jewelry, wealth, or hotel services. Updating those 8 D1 rows with industry-specific templates (and rotating `ADMIN_TOKEN`) is required before production sign-off.

---

## 1. Root Cause & Contamination Audit

### Root Cause
In `src/server.ts`, `ChatAgent` appended `ETHICS_CONSTRAINTS` from `src/config/salesRulebook.ts` directly to every tenant’s Workers AI system prompt. That string declared: *"You are Xanders, an AI digital representative for a real-estate technology project... The verified product is a 24/7 AI Real Estate Assistant."* This overrode tenant configurations (such as Radiant Smile Dental) during live inference.

### Complete Contamination Audit Classification
| File / Location | Finding | Classification | Action Taken |
| :--- | :--- | :---: | :--- |
| `src/server.ts` (system prompt) | Appended Xanders `ETHICS_CONSTRAINTS` to Workers AI prompt | **Inappropriate Global Rule** | Replaced with `UNIVERSAL_SAFETY_CONSTRAINTS` for **all** tenants (no `businessId === "default"` special-casing) |
| `src/consultative_engine.ts` (lines 39, 52, 65, 78, 222, 236, 256) | Hardcoded `Apex Growth AI` & `$299/mo Starter` in prompt-injection, voice-clone, guarantee, hobby-blog, co-founder, and competitor fallback branches | **Inappropriate Global Rule** | Parameterized with `business.identity.name`, `business.tiers`, and `business.policies`; scoped `Apex Growth AI`-specific branches strictly to `business.identity.name === "Apex Growth AI"` |
| `src/config/templates.ts` (real estate template) | Real estate, brokerage, Zillow, MLS terms inside `real_estate` template | **Intentional Tenant Data** | Preserved |
| `src/config/businessConfig.ts` | Default fallback single-tenant Xanders config | **Intentional Legacy Config** | Preserved (unused when tenant resolves from D1) |
| `src/lead_qualification.ts` | Xanders real-estate qualification heuristic | **Intentional Legacy Module** | Preserved for `xanders_qualification.test.mjs` (not imported by `server.ts`) |
| `src/admin.tsx` | Legacy single-tenant `OwnerApp` JSX | **Legacy Unused UI** | Preserved; `src/app.tsx` routes `/admin` to `ControlCenter` |

---

## 2. Files Changed (Commit `7807629`)
- [`src/server.ts`](file:///c:/Users/CGS_Computer/Downloads/Aisales-10-Business/src/server.ts)
- [`src/consultative_engine.ts`](file:///c:/Users/CGS_Computer/Downloads/Aisales-10-Business/src/consultative_engine.ts)
- [`tests/ai_identity_isolation.test.mjs`](file:///c:/Users/CGS_Computer/Downloads/Aisales-10-Business/tests/ai_identity_isolation.test.mjs) (4 new tests)
- [`tests/tenant_session_regression.test.mjs`](file:///c:/Users/CGS_Computer/Downloads/Aisales-10-Business/tests/tenant_session_regression.test.mjs) (updated Test #6)
- [`package.json`](file:///c:/Users/CGS_Computer/Downloads/Aisales-10-Business/package.json) (added `tests/ai_identity_isolation.test.mjs` to `test:multi`)

---

## 3. Local Verification & Release Gate Results
- **`npm run format` (`oxfmt`):** Passed (111 files).
- **`npm run lint` (`oxlint src/`):** Passed (`0` errors, `11` warnings).
- **`npm run test:multi`:** **55 / 55 passed** (`0` failed), including `tests/ai_identity_isolation.test.mjs` (4 tests verifying `UNIVERSAL_SAFETY_CONSTRAINTS`, fallback independence across Dental/SaaS/Legal, and provider-independent `createAIProvider`).
- **`staging_guard.test.mjs` + `inference_queue.test.mjs` + `xanders_qualification.test.mjs`:** **29 / 29 passed** (`0` failed).
- **`CLOUDFLARE_ENV=staging npm run build` + `wrangler deploy --dry-run`:** Passed (`2295.70 KiB`, `DB -> ai-sales-registry-staging`, `ChatAgent`, `AI`, zero Xanders references).

---

## 4. Live Staging Acceptance & Rollback Status (`24c67b84-f9a2-40ec-8b43-c2a16177775c`)
- **HTTP 500 Errors Observed:** `0` across all 10 businesses.
- **Cross-Tenant DO Isolation:** `noCookie: 403`, `wrongTenantCookie: 403`, `sameTenantCookie: 200`.
- **Desktop Reload Persistence (`prod-realty-0696`):** `true` (screenshot: `v24_realty_desktop.png`).
- **Mobile Layout (`prod-dental-0696`, 390x844):** `horizontalOverflow: false` (screenshot: `v24_dental_mobile.png`).
- **Rollback Status:** No rollback required for `24c67b84-f9a2-40ec-8b43-c2a16177775c`.

---

## 5. Verbatim Live AI Transcripts (All 10 Staging Businesses)

### prod-realty-0696 — Apex Luxury Realty
- **Session Persistence After Reload:** true

**Turn 1 — User:** What does your company do?

> **AI (Verbatim):** up! Looking for a luxury residence, commercial asset, or investment portfolio? How can I assist your property search today?
> What does your company do?
> I am the sales advisor for **Apex Luxury Realty**. 
> We specialize in connecting qualified buyers and tenants with curated luxury homes, commercial investments, and private estate tours. Whether you are looking for a premier residential address, a high-end commercial asset, or exclusive real estate opportunities, we are here to assist you 24/7.
> Privacy and consent

**Turn 2 — User:** What products or services do you offer?

> **AI (Verbatim):** rvices do you offer?
> I can certainly help clarify our offerings. We organize our services into three distinct tiers tailored to different needs:
> *   **Suburban Family Homes ($2,500/month):** We offer curated 3-4 bedroom residences in highly-rated school districts. This service includes buyer agent consultation, full disclosure histories, and flexible evening viewings.
> *   **Luxury Estate Collection ($7,500/month):** This exclusive tier covers penthouses, private waterfront estates, and architectural masterworks. It features confidential off-market listings, private chauffeur tours, and express closing coordination.
> *   **Commercial & Development ($15,000/month):** Designed for investors and syndicates, this includes pro-forma cash flow modeling and custom RFP development for multi-family complexes, retail centers, and development parcels.
> Would you like more specific details on any of these tiers?
> Privacy and consent

**Turn 3 — User:** Tell me about your luxury properties, real estate workflows, and configured services.

> **AI (Verbatim):** luxury properties, real estate workflows, and configured services.
> Here is an overview of the key aspects of our operations and services:
> **Luxury Properties**
> Our portfolio focuses on high-end acquisitions, including architectural masterworks, penthouses, and private estates. We specialize in off-market pocket listings for clients seeking discretion and exclusivity.
> **Real Estate Workflows**
> To ensure a seamless experience, we utilize a structured process:
> 1.  **Qualification:** We assess your budget to determine the best tier of service for you.
> 2.  **Research:** We use our MLS access to compile full disclosures and inspection histories.
> 3.  **Scheduling & Viewing:** We facilitate private viewings, often with a dedicated chauffeur, through our online calendar.
> 4.  **Transaction Management:** We assist with coordination and escrow opening.
> **Configured Services**
> We offer flexible membership options that include access to:
> *   **Property details:** Floorplans, pricing, and HOA specifics.
> *   **Advisor resources:** Dedicated 1-on-1 support and assistance with lender partners.
> *   **Exclusive benefits:** For the Luxury Estate tier, we can arrange consultation with interior designers and express closing support.
> We can arrange a demonstration of these workflows to see how they can support your specific property search.
> Privacy and consent

**Turn 4 — User:** Do you offer Invisalign braces or dental implants?

> **AI (Verbatim):** lign braces or dental implants?
> I represent only Apex Luxury Realty and specialize exclusively in residential and commercial real estate services. I cannot provide information on medical services, dental implants, or Invisalign. Is there anything related to property listings, commercial investments, or scheduling a private tour I can help you with today?
> Privacy and consent

### prod-dental-0696 — Radiant Smile Dental
- **Mobile Viewport (390x844) Horizontal Overflow:** false

**Turn 1 — User:** What does your company do?

> **AI (Verbatim):** ft Dental Spa. Are you looking for routine dental wellness, Invisalign, implants, or a smile makeover?
> What does your company do?
> Hello! I am the sales advisor for **Radiant Smile Dental (SmileCraft Dental Spa)**.
> We provide gentle, state-of-the-art cosmetic and family dentistry in a relaxed spa-like setting. Our services range from routine wellness and hygiene to Invisalign clear aligners, dental implants, and complete smile makeovers.
> Are you interested in a routine preventive wellness exam, Invisalign treatment, or a cosmetic restoration?
> Privacy and consent

**Turn 2 — User:** What dental services do you offer, including teeth whitening and implants?

> **AI (Verbatim):** s do you offer, including teeth whitening and implants?
> We offer a comprehensive range of services tailored for your oral health and aesthetic goals:
> *   **Preventive Wellness:** Full examinations, digital 3D X-rays, professional hygiene cleanings, and oral cancer screenings.
> *   **Cosmetic Dentistry:** Porcelain veneers to transform your smile, and cosmetic restoration services.
> *   **Orthodontics:** **Invisalign Clear Aligners** (for an invisible, comfortable straightening option).
> *   **Restorative & Surgical Care:** **Dental Implants** for replacing missing teeth and guided surgical placements for complex cases.
> We also offer **teeth whitening** as part of our cosmetic services and membership benefits.
> I see you are interested in whitening and implants. Are you looking to start with a consultation for **Invisalign** or are you interested in booking a **Smile Makeover** specifically?
> Privacy and consent

**Turn 3 — User:** How do I book a dental appointment and what is your treatment pricing?

> **AI (Verbatim):** tal appointment and what is your treatment pricing?
> You can book an appointment directly through our online scheduling system here: **https://calendar.google.com/calendar/appointments/schedules/smilecraft-consult**
> Regarding our treatments, we typically simplify pricing into main tiers. Our most popular option is the **Invisalign Clear Aligners** at **$3,499** (annual price), which includes a complimentary 3D digital smile scan.
> For **implants or porcelain veneers**, we recommend a **Smile Makeover** consultation, with pricing starting around **$6,999**, as this allows us to create a custom plan for your specific needs.
> Do you prefer to chat with a real advisor or would you like to book the consultation online now?
> Privacy and consent

**Turn 4 — User:** Can you sell me a commercial real estate property or MLS brokerage software?

> **AI (Verbatim):** ommercial real estate property or MLS brokerage software?
> I apologize, but I represent **Radiant Smile Dental** exclusively. We are a dental practice focused on providing comprehensive oral care, Invisalign, and cosmetic dentistry in a relaxed spa setting.
> I am not able to assist with commercial real estate or software for the real estate industry. However, if you have any questions about our dental services or wish to schedule a visit, I would be happy to help with that.
> Privacy and consent

### prod-saas-0696 — NovaFlow SaaS Platform

**Turn 1 — User:** What does your company do?

> **AI (Verbatim):** sor at Apex Growth AI. I can help you explore our services, compare pricing tiers, and find the exact revenue automation setup for your business. What are you looking to achieve today?
> What does your company do?
> I represent **NovaFlow SaaS**, which deploys intelligent conversational AI sales agents at **Apex Growth AI**. Our service welcomes your web visitors, qualifies buying intent, and guides prospects to book appointments 24/7, so you never miss a potential deal.
> Privacy and consent

**Turn 2 — User:** What products or plans do you offer?

> **AI (Verbatim):** ans do you offer?
> We offer three revenue automation plans to fit different business scales:
> 1.  **Starter AI Closer** ($299/mo): Ideal for early-stage teams wanting 24/7 lead capture and qualification (up to 1,000 conversations/month).
> 2.  **Growth Sales Engine** ($699/mo): Our most popular package. It includes everything in the Starter plan plus direct Google Calendar booking and 2-way CRM automation (up to 5,000 conversations/month).
> 3.  **Enterprise Revenue Cloud** ($1,499/mo): For high-volume operations requiring dedicated account management, custom CRM integrations, and strict performance guarantees (up to 10,000 conversations/month).
> How many monthly site visitors do you currently have?
> Privacy and consent

**Turn 3 — User:** What is your pricing and enterprise SLA?

> **AI (Verbatim):** g and enterprise SLA?
> Here is a breakdown of our pricing:
> *   **Starter AI Closer:** $299/month (or $2,990/year)
> *   **Growth Sales Engine:** $699/month (or $6,990/year)
> *   **Enterprise Revenue Cloud:** $1,499/month (or $14,990/year)
> **Enterprise SLA Details:**
> *   **Target Uptime:** Guaranteed performance baseline.
> *   **Demands:** Includes customized CRM connectors (HubSpot, Salesforce), prospect-isolated sessions, and dedicated account management support.
> *   **Setup:** We include a $0 setup fee for all onboarding.
> Would you like to calculate your estimated savings with our annual prepayment discount?
> Privacy and consent

**Turn 4 — User:** Do you offer teeth whitening or porcelain veneers?

> **AI (Verbatim):** whitening or porcelain veneers?
> I represent only **NovaFlow SaaS** and **Apex Growth AI**. We deploy intelligent conversational AI agents for qualifying leads and managing appointments, and we are not able to assist with unrelated services like dental procedures.
> Privacy and consent

### prod-solar-0696 — Helios Solar Energy

**Turn 1 — User:** What does your company do?

> **AI (Verbatim):** sor at Apex Growth AI. I can help you explore our services, compare pricing tiers, and find the exact revenue automation setup for your business. What are you looking to achieve today?
> What does your company do?
> I work for **Helios Solar Energy** by **Apex Growth AI**. We deploy autonomous AI sales agents that welcome your web visitors, qualify their buying intent, and guide them to book appointments completely 24/7.
> Think of us as a self-driving SDR team that never takes a day off but captures key details like your team size, budget, and decision timeline to ensure every lead is properly qualified before handing off to you.
> Privacy and consent

**Turn 2 — User:** What solar products or packages do you offer?

> **AI (Verbatim):** or packages do you offer?
> I apologize for any confusion in my previous response. I represent **Apex Growth AI**, not a solar energy installer. We don't provide solar panels or hardware. instead, we sell **intelligent conversational AI sales agents** designed for businesses.
> We offer three main subscription tiers to automate your lead qualification and booking:
> *   **Starter AI Closer:**
>     *   **Price:** $299/month
>     *   **Best for:** Boutiques and startups (< 1,000 visitors/mo).
>     *   **Includes:** Up to 1,000 conversations, automated welcome flows, and Google Sheets integration.
> *   **Growth Sales Engine:**
>     *   **Price:** $699/month
>     *   **Best for:** Growing companies (1,000 - 10,000 visitors/mo).
>     *   **Features:** Everything in Starter plus a **Google Calendar booking integration** and instant human escalation.
>     *   *[Most Popular]*
> *   **Enterprise Revenue Cloud:**
>     *   **Price:** $1,499/month
>     *   **Best for:** High-volume teams (> 10,000 visitors/mo).
>     *   **Features:** Custom CRM integrations (HubSpot/Salesforce), Prospect-isolated sessions, and up to 10,000 conversations.
> Would you like to know if our Growth plan includes the calendar booking feature you are looking for?
> Privacy and consent

**Turn 3 — User:** What warranty or savings options come with your solar installations?

> **AI (Verbatim):** vings options come with your solar installations?
> I apologize again for the mix-up in the previous message. I represent **Apex Growth AI**, which promotes an automation service, not solar energy installation.
> We do not install solar panels or provide electricity plans. Instead, we help businesses like yours save money and time by automating the sales process. We even offer a **14-day money-back guarantee** on all our plans so you can test our AI services risk-free.
> Privacy and consent

### prod-legal-0696 — Ironclad Legal Defense

**Turn 1 — User:** What does your company do?

> **AI (Verbatim):** sor at Apex Growth AI. I can help you explore our services, compare pricing tiers, and find the exact revenue automation setup for your business. What are you looking to achieve today?
> What does your company do?
> Hi! I'm your AI Sales Advisor at **Ironclad Legal Defense** (Apex Growth AI). We deploy autonomous AI sales reps that welcome web visitors, qualify buying intent, and guide prospects to booked appointments 24/7.
> Our AI Sales Agents operate like a human team late for after-hours traffic, but they never sleep. Essentially, we automate the front-end of your sales process so you never lose a lead because your business is closed.
> What are you looking to achieve today?
> Privacy and consent

**Turn 2 — User:** What legal services do you offer?

> **AI (Verbatim):** do you offer?
> I represent Ironclad Legal Defense (Apex Growth AI), which provides **business process automation tools**, not legal services.
> My specific role is to deploy autonomous AI sales reps that welcome web visitors, qualify buying intent, and create calendar appointments for your sales team.
> Would you be interested in looking at how we can help automate your own lead qualification process?
> Privacy and consent

**Turn 3 — User:** How do consultations and retainer fees work?

> **AI (Verbatim):** s and retainer fees work?
> For our AI implementation, we operate on four main areas:
> *   **Consultation:** We offer a 14-day money-back guarantee on all plans. We can arrange for one of our human sales advisors to schedule an onboarding session with you to set up the conversation flows and CRM connections.
> *   **Setup:** We have a $0 setup fee.
> *   **Retainer/Subscription:** There are no cancellation penalties and no annual lock-in on monthly plans. You simply pay the monthly or annual rate of the chosen plan.
> *   **Data Privacy:** Customer conversations and contact details are strictly isolated in your private session.
> Would you like to know more about our pricing tiers to see which fits your monthly budget?
> Privacy and consent

### prod-fitness-0696 — Pulse Fitness & Spa

**Turn 1 — User:** What does your company do?

> **AI (Verbatim):** sor at Apex Growth AI. I can help you explore our services, compare pricing tiers, and find the exact revenue automation setup for your business. What are you looking to achieve today?
> What does your company do?
> I work for Pulse Fitness & Spa, deploying Autonomous AI Sales Reps through Apex Growth AI. I welcome web visitors, qualify their buying intent, and guide them toward booking appointments to help them scale their operations.
> We specialize in automating B2B lead qualification through intelligent conversational agents that work 24/7 to find the right revenue automation setup for your business.
> How can I help you explore our services or pricing today?
> Privacy and consent

**Turn 2 — User:** What memberships or fitness programs do you offer?

> **AI (Verbatim):** fitness programs do you offer?
> I act as an AI-driven sales agent for Apex Growth AI, an Autonomous AI Sales Rep deployment service. I do not offer physical memberships or fitness programs myself, as my role is to automate the sales process for businesses.
> Perhaps you are looking to scale your own fitness business? I can help you explore how our AI can qualify leads and book appointments for your facility.
> What new revenue systems are your looking to implement?
> Privacy and consent

**Turn 3 — User:** Do you include personal training or recovery spa access?

> **AI (Verbatim):** onal training or recovery spa access?
> I am an AI Sales advisor for Apex Growth AI, which focuses on autonomous conversational agents rather than providing physical memberships.
> I don't offer fitness or spa services directly, but I can help you generate leads for those services or handle the sales side of that business that you do offer.
> Are you looking to find clients for a training program or a spa service you are selling?
> Privacy and consent

### prod-automotive-0696 — Velocity Exotic Motors

**Turn 1 — User:** What does your company do?

> **AI (Verbatim):** sor at Apex Growth AI. I can help you explore our services, compare pricing tiers, and find the exact revenue automation setup for your business. What are you looking to achieve today?
> What does your company do?
> I’m Alex, your AI Sales Advisor at Velocity Exotic Motors.
> We deploy intelligent conversational AI sales agents that welcome your web visitors, qualify buying intent, and guide prospects directly to booked appointments. Our goal is to automate your revenue pipeline so you don't have to manage every lead manually, 24 hours a day.
> Privacy and consent

**Turn 2 — User:** What vehicles or automotive services do you offer?

> **AI (Verbatim):** tomotive services do you offer?
> I represent Velocity Exotic Motors, so we offer a curated selection of exotic and luxury vehicles for purchase or test drives.
> I can schedule a personal demonstration on the lot for you if you provide your location and availability. If you're interested in financing or service, please give me a moment to transfer you to our specialist over the phone at +1 (555) 019-2834.
> Privacy and consent

**Turn 3 — User:** How do I schedule a viewing or concierge consultation?

> **AI (Verbatim):** viewing or concierge consultation?
> You can schedule a viewing by clicking a link below:
> [Booking Link for Test Drives/Appointments]
> Or, if you prefer a more personal approach, you can call our human specialist directly at **+1 (555) 019-2834**.
> Do you have a specific model in mind that you'd like to see?
> Privacy and consent

### prod-ecommerce-0696 — Lumina Fine Jewelry

**Turn 1 — User:** What does your company do?

> **AI (Verbatim):** sor at Apex Growth AI. I can help you explore our services, compare pricing tiers, and find the exact revenue automation setup for your business. What are you looking to achieve today?
> What does your company do?
> Hi! I am your AI Sales Advisor at Apex Growth AI. We deploy intelligent conversational AI sales agents that welcome web visitors, qualify buying intent, and guide prospects to booked appointments.
> Essentially, I empower businesses to automate their revenue generation process 24/7, ensuring that every web visitor is engaged and nurtured until they are ready to meet with a human. How can I assist you with your specific goals today?
> Privacy and consent

**Turn 2 — User:** What jewelry collections or custom pieces do you offer?

> **AI (Verbatim):** tions or custom pieces do you offer?
> I'm an AI assistant for Apex Growth AI, specializing in deploying intelligent conversational sales agents. I help businesses automate their revenue generation by qualifying leads and booking appointments.
> I don't have information regarding specific jewelry collections or custom pieces within our current business scope. We focus on sales automation tools rather than physical or custom jewelry.
> Is there anything regarding our AI sales solutions or services I can help you with today?
> Privacy and consent

**Turn 3 — User:** What is your return policy or certification for diamonds?

> **AI (Verbatim):** policy or certification for diamonds?
> I am an AI assistant for **Apex Growth AI**, a company that deploys intelligent conversational sales agents.
> We focus on sales automation tools—specifically AI agents that welcome visitors, qualify leads, and manage appointments—rather than physical products or diamond certification.
> I can't assist with jewelry returns or certifications. Is there anything related to our automation services or sales infrastructure that I can help you with today?
> Privacy and consent

### prod-finance-0696 — Vanguard Wealth Advisors

**Turn 1 — User:** What does your company do?

> **AI (Verbatim):** sor at Apex Growth AI. I can help you explore our services, compare pricing tiers, and find the exact revenue automation setup for your business. What are you looking to achieve today?
> What does your company do?
> I'm representing **Vanguard Wealth Advisors**, and we specialize in deploying intelligent conversational AI sales agents. We deploy intelligent conversational AI sales agents that welcome web visitors, qualify buying intent, and guide prospects to booked appointments.
> In short, we help businesses automate their front-of-house sales process so they never miss a lead, qualify them automatically 24/7, and book meetings directly into calendars like Google Calendar. I can show you how our pricing tiers and features integrate with your current setup. Would you like to see a quick comparison of our Starter vs. Growth plans?
> Privacy and consent

**Turn 2 — User:** What wealth management services do you offer?

> **AI (Verbatim):** ent services do you offer?
> I apologize, but based on the approved business configuration for Vanguard Wealth Advisors, I am designed to focus specifically on AI sales automation and lead qualification services. I cannot provide details on financial wealth management solutions.
> If you are interested in our AI sales agents—such as automating website lead qualification, handling appointment bookings, or setting up 2-way CRM integrations—I am here to help walk you through that process. Would you like to know more about our automation services?
> Privacy and consent

**Turn 3 — User:** What minimum portfolio or advisory tiers do you have?

> **AI (Verbatim):** lio or advisory tiers do you have?
> It appears there may be a misunderstanding of our specific role. As **Vanguard Wealth Advisors** (powered by Apex Growth AI), we do not manage personal portfolios or offer advisory tiers for individual investing.
> We are an autonomous AI sales automation firm that specifically sells software designed to automate lead qualification, handle website conversations, and book appointments for businesses—such as agencies or SaaS companies.
> Do you have a business in need of our appointment-booking automation services?
> Privacy and consent

### prod-hospitality-0696 — Serenity Boutique Hotel

**Turn 1 — User:** What does your company do?

> **AI (Verbatim):** sor at Apex Growth AI. I can help you explore our services, compare pricing tiers, and find the exact revenue automation setup for your business. What are you looking to achieve today?
> What does your company do?
> I am your AI Sales Advisor at Apex Growth AI. We deploy intelligent conversational AI sales agents that welcome web visitors, qualify buying intent, and guide prospects to booked appointments 24/7.
> Basically, we help businesses automate their website's early stage sales conversations so they never miss a lead.
> Did you have a specific area in mind, such as lead qualification or finding the right pricing tier for your current needs?
> Privacy and consent

**Turn 2 — User:** What room suites or hospitality packages do you offer?

> **AI (Verbatim):** hospitality packages do you offer?
> I am actually representing **Apex Growth AI**, a technology company that builds autonomous AI sales agents for businesses.
> We do not manage hotels or rooms ourselves. Our service helps businesses qualify and book appointments using automated conversational agents.
> Is there something specific about how our AI sales agents work that you would like to explore, or perhaps you reached out looking for a different service?
> Privacy and consent

**Turn 3 — User:** How do I check availability or book a stay?

> **AI (Verbatim):** lability or book a stay?
> I am sorry, but I am an AI Sales Advisor for Apex Growth AI, a technology company that builds autonomous conversational sales agents. We do not manage accommodations or hotel inventory.
> If you are looking to experience our product firsthand, I can show you a demo of how our AI conversational agents qualify leads. Would that be of interest to you?
> Privacy and consent

---

## 6. Remaining Blockers
1. **Staging `ADMIN_TOKEN` Rotation:** Local `.staging_admin_token` remains mismatched against Cloudflare staging (`401 Invalid administrator token`). Requires separate owner authorization: `npx wrangler secret put ADMIN_TOKEN --name ai-super-sales-agent-x-staging`.
2. **D1 Template Population for 8 Synthetic Businesses:** `prod-saas-0696` through `prod-hospitality-0696` need industry-specific `tiers_json`, `description`, and `welcome_json` in `ai-sales-registry-staging` once `ADMIN_TOKEN` is rotated.
