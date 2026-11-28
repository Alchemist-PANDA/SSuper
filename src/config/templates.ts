import type { TenantConfig } from "../types/tenant";
import { INDUSTRY_TEMPLATES } from "./industry_templates";

export interface BusinessTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  config: Omit<TenantConfig, "businessId" | "version">;
}

export const BUSINESS_TEMPLATES: Record<string, BusinessTemplate> = {
  real_estate: {
    id: "real_estate",
    name: "Real Estate & Property Group",
    category: "real_estate",
    description:
      "Tailored for realtors, brokerages, and luxury developments qualifying buyers, budget ranges, and booking property showings.",
    config: {
      mode: {
        isDemoMode: true,
        notice:
          "DEMO PREVIEW: Property listings, pricing, and viewing slots are illustrative. Final offers require agent verification.",
      },
      identity: {
        name: "Apex Realty Group",
        tagline: "Premier Residential & Commercial Properties 24/7",
        description:
          "Apex Realty connects qualified buyers and tenants with curated luxury homes, commercial investments, and private estate tours.",
        websiteUrl: "https://apexrealty.example.com",
        currency: "USD",
        currencySymbol: "$",
        bookingUrl: "https://calendar.google.com/calendar/appointments/schedules/apex-realty-tour",
        humanEmail: "broker@apexrealty.example.com",
        humanPhone: "+1 (555) 732-5890",
        whatsappNumber: "+15557325890",
        whatsappSupportUrl:
          "https://wa.me/15557325890?text=Hi%2C%20I%20would%20like%20to%20discuss%20a%20property%20listing.",
      },
      welcome: {
        defaultMessage:
          "Welcome to Apex Realty Group! Looking for a luxury residence, commercial asset, or investment portfolio? How can I assist your property search today?",
        campaignWelcome: {
          whatsapp:
            "Welcome from WhatsApp! We moved here so you can browse property details, compare floorplans, and schedule a private showing with zero delay.",
          zillow:
            "Welcome! Found one of our listings on Zillow or Realtor.com? Let me provide immediate pricing, HOA details, and private tour availability.",
        },
      },
      tiers: [
        {
          id: "starter_residence",
          name: "Suburban Family Homes",
          priceMonthly: 2500,
          priceAnnual: 30000,
          description: "Curated 3-4 bedroom single-family residences in top school districts.",
          targetAudience: "Growing families & first-time luxury homebuyers",
          features: [
            "Dedicated buyer agent consultation",
            "Full MLS disclosures & inspection history",
            "Flexible weekend and evening private viewings",
            "Pre-qualification mortgage partner assistance",
          ],
          conversationsPerMonth: 1000,
        },
        {
          id: "luxury_estate",
          name: "Luxury Estate Collection",
          priceMonthly: 7500,
          priceAnnual: 90000,
          description:
            "Exclusive penthouses, private waterfront estates, and architectural masterworks.",
          targetAudience: "High-net-worth buyers & executive relocations",
          isPopular: true,
          features: [
            "Confidential off-market pocket listings",
            "Private chauffeur viewing tours",
            "Architectural & interior designer advisory",
            "Express closing escrow coordination",
          ],
          conversationsPerMonth: 5000,
        },
        {
          id: "commercial_portfolio",
          name: "Commercial & Development",
          priceMonthly: 15000,
          priceAnnual: 180000,
          description: "Multi-family complexes, retail centers, and ground-up development parcels.",
          targetAudience: "Institutional investors & syndicates",
          features: [
            "Pro-forma cash flow modeling & cap-rate analysis",
            "Zoning, environmental, and tenant roll audit",
            "Direct seller representation & 1031 exchange support",
            "Custom RFP package development",
          ],
          conversationsPerMonth: 10000,
        },
      ],
      discounts: [
        {
          code: "CLOSING10",
          percentOff: 10,
          description:
            "10% closing cost rebate on buyer representation agreements signed this month.",
          condition: "Applicable on eligible in-network residential purchases.",
        },
      ],
      policies: {
        trialPeriodDays: 14,
        moneyBackGuaranteeDays: 14,
        cancellationPolicy:
          "Buyer representation agreements can be cancelled with 24 hours written notice if unsatisfied.",
        setupFee: 0,
        dataPrivacyStatement:
          "All client financial details, pre-approval letters, and search criteria are kept in strict confidentiality.",
      },
      faqs: [
        {
          question: "How do I schedule a private property showing?",
          answer:
            "You can book directly through our online calendar link or click 'Book Demo' above to select your preferred date and time.",
          category: "general",
        },
        {
          question: "Do you assist with pre-approval and mortgage financing?",
          answer:
            "Yes, our preferred lending partners offer competitive jumbo and conventional rates with rapid 24-hour pre-approval.",
          category: "pricing",
        },
      ],
      qualification: {
        budgetRanges: [
          { id: "under_500k", label: "Under $500,000", min: 0, max: 500000, score: 10 },
          { id: "500k_1m", label: "$500,000 - $1,000,000", min: 500000, max: 1000000, score: 25 },
          { id: "1m_3m", label: "$1,000,000 - $3,000,000", min: 1000000, max: 3000000, score: 35 },
          {
            id: "over_3m",
            label: "Over $3,000,000 (Luxury)",
            min: 3000000,
            max: 999999999,
            score: 45,
          },
        ],
        urgencyLevels: [
          { id: "immediate", label: "Ready to purchase in 30 days", score: 30 },
          { id: "within_90_days", label: "Within the next 1-3 months", score: 20 },
          { id: "exploring", label: "Browsing for future plans", score: 10 },
        ],
        needsCategories: [
          {
            id: "residential_buy",
            label: "Buying a primary residence",
            recommendedTierId: "starter_residence",
          },
          {
            id: "luxury_estate",
            label: "Luxury estate or vacation home",
            recommendedTierId: "luxury_estate",
          },
          {
            id: "commercial_invest",
            label: "Commercial property / investment",
            recommendedTierId: "commercial_portfolio",
          },
        ],
        minScoreToQualify: 50,
      },
      objections: [
        {
          topic: "High interest rates",
          keywords: ["interest rate", "mortgage rate", "expensive financing", "high rates"],
          talkingPoints: [
            "We offer 2-1 temporary buydown seller credits that lower your initial interest rate by up to 2%.",
            "Property values appreciate over time; you can refinance when rates decrease while locking in today's purchase price.",
          ],
        },
        {
          topic: "Waiting for market to drop",
          keywords: ["market crash", "prices drop", "bubble", "wait"],
          talkingPoints: [
            "Inventory in prime submarkets remains tight, sustaining long-term value.",
            "Waiting often means competing against more buyers once interest rates drop.",
          ],
        },
      ],
      crm: {
        provider: "sheets",
        spreadsheetId: "",
        leadsTab: "Leads",
        eventsTab: "Sales Events",
        maxRows: 1000,
      },
      ai: {
        provider: "cloudflare",
        model: "@cf/zai-org/glm-4.7-flash",
        fallbackEnabled: true,
        maxConcurrency: 5,
        queueTimeoutMs: 60000,
        callsPerDay: 1000,
      },
      limits: {
        sessionsPerMinute: 60,
        messagesPerDay: 5000,
        syncBatchesPerMinute: 30,
      },
    },
  },

  dental: {
    id: "dental",
    name: "SmileCraft Dental & Orthodontics",
    category: "dental",
    description:
      "Engineered for dental clinics, cosmetic dentistry, implants, and orthodontic practices qualifying patients and scheduling visits.",
    config: {
      mode: {
        isDemoMode: true,
        notice:
          "DEMO PREVIEW: Treatment plans, pricing estimates, and available appointments are illustrative.",
      },
      identity: {
        name: "SmileCraft Dental Spa",
        tagline: "Gentle, State-of-the-Art Cosmetic & Family Dentistry",
        description:
          "SmileCraft Dental provides comprehensive oral care, Invisalign, dental implants, and smile makeovers in a relaxed spa setting.",
        websiteUrl: "https://smilecraft.example.com",
        currency: "USD",
        currencySymbol: "$",
        bookingUrl:
          "https://calendar.google.com/calendar/appointments/schedules/smilecraft-consult",
        humanEmail: "care@smilecraft.example.com",
        humanPhone: "+1 (555) 398-1122",
        whatsappNumber: "+15553981122",
        whatsappSupportUrl:
          "https://wa.me/15553981122?text=Hi%2C%20I%20would%20like%20to%20schedule%20a%20dental%20appointment.",
      },
      welcome: {
        defaultMessage:
          "Hello! Welcome to SmileCraft Dental Spa. Are you looking for routine dental wellness, Invisalign, implants, or a smile makeover?",
        campaignWelcome: {
          whatsapp:
            "Welcome from WhatsApp! Explore our dental treatment options, insurance coverage, and 0% financing packages right here.",
          invisalign:
            "Looking to straighten your smile? Check out our 2026 Invisalign specials and book your complimentary 3D smile scan.",
        },
      },
      tiers: [
        {
          id: "wellness_care",
          name: "Preventive Wellness Exam",
          priceMonthly: 199,
          priceAnnual: 1990,
          description:
            "Complete dental hygiene, digital 3D X-rays, and comprehensive periodontal examination.",
          targetAudience: "New patients & family preventive maintenance",
          features: [
            "Ultrasonic gentle cleaning & polishing",
            "Comprehensive oral cancer screening",
            "Low-radiation digital 3D panoramic imaging",
            "Personalized oral wellness roadmap",
          ],
          conversationsPerMonth: 1000,
        },
        {
          id: "clear_aligners",
          name: "Invisalign Clear Aligners",
          priceMonthly: 3499,
          priceAnnual: 3499,
          description:
            "Discreet clear aligner orthodontic treatment for straight, confident smiles.",
          targetAudience: "Adults and teens seeking invisible smile alignment",
          isPopular: true,
          features: [
            "Complimentary iTero 3D digital smile simulation",
            "Full custom aligner series with monitoring",
            "Free post-treatment retention set ($600 value)",
            "0% APR monthly financing starting at $99/mo",
          ],
          conversationsPerMonth: 5000,
        },
        {
          id: "smile_makeover",
          name: "Porcelain Veneers & Implants",
          priceMonthly: 6999,
          priceAnnual: 6999,
          description:
            "Permanent cosmetic restoration, porcelain veneers, and titanium dental implants.",
          targetAudience: "Cosmetic restoration & missing tooth replacement",
          features: [
            "Custom handcrafted porcelain veneers",
            "Guided surgical dental implant placement",
            "Twilight sedation for maximum comfort",
            "Lifetime warranty on titanium implant posts",
          ],
          conversationsPerMonth: 10000,
        },
      ],
      discounts: [
        {
          code: "NEWMEMBER",
          percentOff: 15,
          description: "15% off first treatment plan for uninsured patients who enroll this week.",
          condition: "Valid on preventive and cosmetic care.",
        },
      ],
      policies: {
        trialPeriodDays: 14,
        moneyBackGuaranteeDays: 14,
        cancellationPolicy: "Appointments may be rescheduled with 24 hours notice at zero fee.",
        setupFee: 0,
        dataPrivacyStatement:
          "All patient records and clinical health information comply with HIPAA standards.",
      },
      faqs: [
        {
          question: "Do you accept dental insurance?",
          answer:
            "Yes! We accept Delta Dental, MetLife, Cigna, Aetna, Guardian, and most PPO plans. We also offer 0% in-house dental wellness plans.",
          category: "pricing",
        },
        {
          question: "Does Invisalign hurt?",
          answer:
            "Most patients experience slight pressure for the first day or two of a new tray, which indicates your teeth are safely shifting into place.",
          category: "general",
        },
      ],
      qualification: {
        budgetRanges: [
          { id: "under_500", label: "Under $500 (Preventive)", min: 0, max: 500, score: 10 },
          { id: "500_2000", label: "$500 - $2,000 (Restorative)", min: 500, max: 2000, score: 25 },
          {
            id: "2000_5000",
            label: "$2,000 - $5,000 (Invisalign)",
            min: 2000,
            max: 5000,
            score: 35,
          },
          {
            id: "over_5000",
            label: "Over $5,000 (Implants / Makeover)",
            min: 5000,
            max: 999999,
            score: 45,
          },
        ],
        urgencyLevels: [
          { id: "urgent_pain", label: "Emergency / tooth pain today", score: 35 },
          { id: "this_month", label: "Looking to start treatment this month", score: 25 },
          { id: "consulting", label: "Exploring costs and options", score: 10 },
        ],
        needsCategories: [
          {
            id: "cleaning_exam",
            label: "General cleaning & checkup",
            recommendedTierId: "wellness_care",
          },
          {
            id: "straighten_teeth",
            label: "Invisalign / straighten teeth",
            recommendedTierId: "clear_aligners",
          },
          {
            id: "cosmetic_implants",
            label: "Cosmetic veneers / dental implants",
            recommendedTierId: "smile_makeover",
          },
        ],
        minScoreToQualify: 50,
      },
      objections: [
        {
          topic: "Dental anxiety / fear of pain",
          keywords: ["scared", "pain", "needle", "hurt", "anxiety", "phobia"],
          talkingPoints: [
            "We specialize in gentle dentistry with heated massage chairs, noise-canceling headphones, and painless computer-guided numbing.",
            "Nitrous oxide and twilight sedation are available so you feel completely relaxed.",
          ],
        },
        {
          topic: "Cost without insurance",
          keywords: ["too expensive", "no insurance", "out of pocket", "cost"],
          talkingPoints: [
            "We offer our in-house SmileCraft Membership covering all cleanings and exams plus 20% off all treatments.",
            "We provide 0% APR financing via CareCredit and Sunbit with monthly plans as low as $99/mo.",
          ],
        },
      ],
      crm: {
        provider: "sheets",
        spreadsheetId: "",
        leadsTab: "Leads",
        eventsTab: "Sales Events",
        maxRows: 1000,
      },
      ai: {
        provider: "cloudflare",
        model: "@cf/zai-org/glm-4.7-flash",
        fallbackEnabled: true,
        maxConcurrency: 5,
        queueTimeoutMs: 60000,
        callsPerDay: 1000,
      },
      limits: {
        sessionsPerMinute: 60,
        messagesPerDay: 5000,
        syncBatchesPerMinute: 30,
      },
    },
  },

  agency: {
    id: "agency",
    name: "OmniScale Growth Marketing Agency",
    category: "agency",
    description:
      "Designed for digital marketing agencies, SEO, paid media, and software development consultancies booking discovery calls.",
    config: {
      mode: {
        isDemoMode: true,
        notice:
          "DEMO PREVIEW: Agency retainers, deliverables, and case studies shown are illustrative.",
      },
      identity: {
        name: "OmniScale Growth Agency",
        tagline: "Autonomous Performance Marketing & High-ROI Lead Gen",
        description:
          "OmniScale engineers paid media funnels, AI sales pipelines, and organic SEO flywheels that scale revenue for B2B & ecommerce brands.",
        websiteUrl: "https://omniscale.example.com",
        currency: "USD",
        currencySymbol: "$",
        bookingUrl:
          "https://calendar.google.com/calendar/appointments/schedules/omniscale-discovery",
        humanEmail: "partners@omniscale.example.com",
        humanPhone: "+1 (555) 441-9920",
        whatsappNumber: "+15554419920",
        whatsappSupportUrl:
          "https://wa.me/15554419920?text=Hi%2C%20I%20want%20to%20scale%20my%20marketing%20pipeline.",
      },
      welcome: {
        defaultMessage:
          "Welcome to OmniScale Growth! Are you looking to scale paid ad performance, build high-converting funnels, or automate sales pipeline?",
        campaignWelcome: {
          whatsapp:
            "Welcome from WhatsApp! Let's review your current customer acquisition cost and see how our growth retainers can scale your pipeline.",
          linkedin:
            "Welcome from LinkedIn! Looking to generate predictable B2B sales qualified leads? Let's explore our performance sprints.",
        },
      },
      tiers: [
        {
          id: "growth_sprint",
          name: "Growth Sprint Retainer",
          priceMonthly: 3500,
          priceAnnual: 35000,
          description:
            "Full-funnel paid search & paid social execution for businesses spending $10k-$50k/mo on ads.",
          targetAudience: "Scaling brands & SaaS startups looking for ROAS lift",
          features: [
            "Google Ads & Meta Ads continuous optimization",
            "High-converting landing page creation & A/B testing",
            "Weekly performance dashboard & pipeline metrics",
            "Conversion rate optimization (CRO) audits",
          ],
          conversationsPerMonth: 1000,
        },
        {
          id: "scale_retainer",
          name: "Omnichannel Scale Partner",
          priceMonthly: 7500,
          priceAnnual: 75000,
          description:
            "Complete dedicated growth squad: Paid Ads, SEO, Email/SMS, and AI sales qualification.",
          targetAudience: "Established companies ($50k-$250k/mo ad spend)",
          isPopular: true,
          features: [
            "Everything in Growth Sprint, plus:",
            "Technical SEO content engine & authority backlink strategy",
            "Email & SMS retention automation flows (Klaviyo/HubSpot)",
            "Dedicated Slack channel with Senior Growth Director",
            "Bi-weekly executive strategy syncs",
          ],
          conversationsPerMonth: 5000,
        },
        {
          id: "enterprise_engine",
          name: "Enterprise Revenue Cloud",
          priceMonthly: 15000,
          priceAnnual: 150000,
          description:
            "Custom growth infrastructure, full creative studio, bespoke data pipelines, and international expansion.",
          targetAudience: "Mid-market & enterprise brands spending >$250k/mo",
          features: [
            "Bespoke predictive analytics and attribution modeling",
            "In-house video creative production and UGC management",
            "Dedicated 5-person growth team (Strategist, Media Buyer, Designer, Dev, Copywriter)",
            "Custom CRM & data warehouse integration",
          ],
          conversationsPerMonth: 10000,
        },
      ],
      discounts: [
        {
          code: "Q1BOOST",
          percentOff: 15,
          description: "15% off first quarter retainer for brands booking their audit this week.",
          condition: "Applies to 3-month initial commitments.",
        },
      ],
      policies: {
        trialPeriodDays: 30,
        moneyBackGuaranteeDays: 30,
        cancellationPolicy:
          "Retainers operate on 30-day rolling commitments after initial 90-day ramp period.",
        setupFee: 0,
        dataPrivacyStatement:
          "All client analytics, ad accounts, and proprietary customer data remain 100% client-owned.",
      },
      faqs: [
        {
          question: "How quickly do we see results?",
          answer:
            "Our initial sprint launches within 10 business days. Early conversion improvements typically materialize within 14-21 days of ad traffic launch.",
          category: "general",
        },
        {
          question: "Do you require long-term contracts?",
          answer:
            "No. After an initial 90-day growth sprint to prove measurable ROAS, retainers shift to flexible month-to-month terms.",
          category: "pricing",
        },
      ],
      qualification: {
        budgetRanges: [
          { id: "under_3k", label: "Under $3,000/mo ad spend", min: 0, max: 3000, score: 10 },
          { id: "3k_10k", label: "$3,000 - $10,000/mo spend", min: 3000, max: 10000, score: 25 },
          { id: "10k_50k", label: "$10,000 - $50,000/mo spend", min: 10000, max: 50000, score: 35 },
          {
            id: "over_50k",
            label: "Over $50,000/mo ad spend",
            min: 50000,
            max: 9999999,
            score: 45,
          },
        ],
        urgencyLevels: [
          { id: "immediate", label: "Ready to launch within 2 weeks", score: 30 },
          { id: "next_month", label: "Within the next 30 days", score: 20 },
          { id: "planning", label: "Planning for next quarter", score: 10 },
        ],
        needsCategories: [
          {
            id: "paid_ads",
            label: "Paid Search & Paid Social Ads",
            recommendedTierId: "growth_sprint",
          },
          {
            id: "full_marketing",
            label: "Full-Funnel Growth (Ads + SEO + Email)",
            recommendedTierId: "scale_retainer",
          },
          {
            id: "enterprise_custom",
            label: "Enterprise Custom Revenue Squad",
            recommendedTierId: "enterprise_engine",
          },
        ],
        minScoreToQualify: 50,
      },
      objections: [
        {
          topic: "Burned by past agencies",
          keywords: ["burned", "bad experience", "waste money", "past agency", "agencies suck"],
          talkingPoints: [
            "We hear that all the time. Traditional agencies bill billable hours and disappear; we tie compensation directly to transparent pipeline milestones.",
            "You own all ad accounts, creatives, and landing pages 100% from day one.",
          ],
        },
      ],
      crm: {
        provider: "sheets",
        spreadsheetId: "",
        leadsTab: "Leads",
        eventsTab: "Sales Events",
        maxRows: 1000,
      },
      ai: {
        provider: "cloudflare",
        model: "@cf/zai-org/glm-4.7-flash",
        fallbackEnabled: true,
        maxConcurrency: 5,
        queueTimeoutMs: 60000,
        callsPerDay: 1000,
      },
      limits: {
        sessionsPerMinute: 60,
        messagesPerDay: 5000,
        syncBatchesPerMinute: 30,
      },
    },
  },

  generic: {
    id: "generic",
    name: "Apex Growth AI (Core Sales)",
    category: "technology",
    description:
      "The core default consultative sales agent setup for technology, software, and autonomous SDR operations.",
    config: {
      mode: {
        isDemoMode: true,
        notice:
          "ARCHITECTURAL PREVIEW: Offerings, tiers, and contact handles shown are system defaults.",
      },
      identity: {
        name: "Apex Growth AI",
        tagline: "Autonomous AI Sales Reps That Qualify, Convert & Book 24/7",
        description:
          "Apex Growth AI deploys intelligent conversational AI sales agents that welcome web visitors, qualify buying intent, and guide prospects to booked appointments.",
        websiteUrl: "https://apexgrowth.ai",
        currency: "USD",
        currencySymbol: "$",
        bookingUrl: "https://calendar.google.com/calendar/appointments/schedules/apex-demo",
        humanEmail: "sales@apexgrowth.ai",
        humanPhone: "+1 (555) 019-2834",
        whatsappNumber: "+15550192834",
        whatsappSupportUrl: "https://wa.me/15550192834?text=Hi%2C%20I%20want%20to%20learn%20more.",
      },
      welcome: {
        defaultMessage:
          "Hi! I'm your AI Sales Advisor at Apex Growth AI. I can help you explore our services, compare pricing tiers, and find the exact revenue automation setup for your business. What are you looking to achieve today?",
        campaignWelcome: {
          whatsapp:
            "Welcome from WhatsApp! We moved here so you can explore live interactive demos, get tailored pricing comparisons, and test our AI sales engine with zero messaging delays.",
          linkedin:
            "Welcome from LinkedIn! Looking to scale B2B lead qualification without hiring 5 additional SDRs? Let's explore which plan fits your pipeline.",
        },
      },
      tiers: [
        {
          id: "starter",
          name: "Starter AI Closer",
          priceMonthly: 299,
          priceAnnual: 2990,
          description:
            "Ideal for boutique agencies, consultants, and growing startups seeking 24/7 lead capture and qualification.",
          targetAudience: "Early-stage teams & solopreneurs (< 1,000 monthly site visitors)",
          features: [
            "Up to 1,000 active sales conversations/month",
            "Automatic visitor detection & welcome flow",
            "WhatsApp campaign link attribution",
            "Real-time lead qualification & scoring",
            "Google Sheets CRM instant sync",
          ],
          conversationsPerMonth: 1000,
        },
        {
          id: "growth",
          name: "Growth Sales Engine",
          priceMonthly: 699,
          priceAnnual: 6990,
          description:
            "Our most popular package for scaling companies wanting automated qualification, calendar bookings, and 2-way CRM automation.",
          targetAudience: "Established businesses & SaaS companies (1,000 - 10,000 visitors/mo)",
          isPopular: true,
          features: [
            "Up to 5,000 active sales conversations/month",
            "Everything in Starter AI Closer, plus:",
            "Direct Google Calendar booking integration",
            "Instant human sales rep escalation with chat summary",
            "Advanced objection handling & customized playbooks",
          ],
          conversationsPerMonth: 5000,
        },
        {
          id: "enterprise",
          name: "Enterprise Revenue Cloud",
          priceMonthly: 1499,
          priceAnnual: 14990,
          description:
            "For high-volume operations requiring dedicated account management, custom CRM integrations, and strict SLA guarantees.",
          targetAudience: "Mid-market & enterprise sales teams (> 10,000 visitors/mo)",
          features: [
            "Up to 10,000 active sales conversations/month",
            "Everything in Growth Sales Engine, plus:",
            "Custom CRM connectors (HubSpot, Salesforce)",
            "Prospect-isolated sessions and approved business configuration",
          ],
          conversationsPerMonth: 10000,
        },
      ],
      discounts: [
        {
          code: "ANNUAL20",
          percentOff: 17,
          description: "Annual prepayment discount: pay for 10 months and get 2 months free.",
          condition: "Applied automatically on any annual plan.",
        },
        {
          code: "CLOSER10",
          percentOff: 10,
          description:
            "10% off the first 3 months for qualified prospects ready to book an onboarding session this week.",
          condition: "Authorized for prospects who share budget and timeline.",
        },
      ],
      policies: {
        trialPeriodDays: 14,
        moneyBackGuaranteeDays: 14,
        cancellationPolicy:
          "Cancel anytime with 1-click. No annual lock-in on monthly plans, and no cancellation penalties.",
        setupFee: 0,
        dataPrivacyStatement:
          "Customer conversations and contact details are strictly isolated in your private session.",
      },
      faqs: [
        {
          question: "How does the AI qualify leads?",
          answer:
            "The AI conducts a consultative conversation to uncover the prospect's team size, specific problem, monthly visitor volume, budget range, and decision timeline.",
          category: "general",
        },
        {
          question: "Can I try it risk-free?",
          answer: "Absolutely. We offer a full 14-day money-back guarantee on all plans.",
          category: "pricing",
        },
      ],
      qualification: {
        budgetRanges: [
          { id: "under_300", label: "Under $300/mo", min: 0, max: 299, score: 10 },
          { id: "300_700", label: "$300 - $700/mo", min: 300, max: 700, score: 25 },
          { id: "700_1500", label: "$700 - $1,500/mo", min: 700, max: 1500, score: 35 },
          { id: "over_1500", label: "Over $1,500/mo", min: 1500, max: 999999, score: 40 },
        ],
        urgencyLevels: [
          { id: "immediate", label: "Ready to deploy this week", score: 30 },
          { id: "this_month", label: "Within the next 30 days", score: 20 },
          { id: "researching", label: "Just exploring options for the future", score: 10 },
        ],
        needsCategories: [
          {
            id: "lead_qualification",
            label: "Automate website lead qualification",
            recommendedTierId: "starter",
          },
          {
            id: "crm_calendar_booking",
            label: "Google Calendar booking + direct Sheets CRM",
            recommendedTierId: "growth",
          },
          {
            id: "high_volume_enterprise",
            label: "High volume (>5,000 chats/mo) + custom CRM",
            recommendedTierId: "enterprise",
          },
        ],
        minScoreToQualify: 50,
      },
      objections: [
        {
          topic: "Too expensive",
          keywords: ["expensive", "cost", "pricey", "budget", "cheaper", "too high", "discount"],
          talkingPoints: [
            "A single human SDR costs $4,000 to $6,000/month plus benefits and sleeps 16 hours a day.",
            "Our Starter plan is just $299/month and works 24/7 with zero sick days.",
            "With our 14-day money-back guarantee, there is zero financial risk to test it on your live traffic.",
          ],
        },
      ],
      crm: {
        provider: "sheets",
        spreadsheetId: "",
        leadsTab: "Leads",
        eventsTab: "Sales Events",
        maxRows: 1000,
      },
      ai: {
        provider: "cloudflare",
        model: "@cf/zai-org/glm-4.7-flash",
        fallbackEnabled: true,
        maxConcurrency: 5,
        queueTimeoutMs: 60000,
        callsPerDay: 1000,
      },
      limits: {
        sessionsPerMinute: 60,
        messagesPerDay: 5000,
        syncBatchesPerMinute: 30,
      },
    },
  },
  ...INDUSTRY_TEMPLATES,
};
