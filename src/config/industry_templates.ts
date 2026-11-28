import type { BusinessTemplate } from "./templates";

interface IndustrySeedSpec {
  id: string;
  templateName: string;
  category: string;
  templateDescription: string;
  name: string;
  tagline: string;
  description: string;
  websiteUrl: string;
  bookingUrl: string;
  humanEmail: string;
  humanPhone: string;
  whatsappNumber: string;
  welcomeMessage: string;
  tiers: Array<{
    id: string;
    name: string;
    priceMonthly: number;
    priceAnnual: number;
    description: string;
    targetAudience: string;
    isPopular?: boolean;
    features: string[];
  }>;
  faqs: Array<{ id: string; question: string; answer: string }>;
  objections: Array<{ topic: string; keywords: string[]; talkingPoints: string[] }>;
  qualification: {
    questions: string[];
    strongSignals: string[];
    disqualifiers: string[];
  };
  guaranteeDays: number;
}

function buildIndustryTemplate(spec: IndustrySeedSpec): BusinessTemplate {
  return {
    id: spec.id,
    name: spec.templateName,
    category: spec.category,
    description: spec.templateDescription,
    config: {
      mode: {
        isDemoMode: true,
        notice:
          "DEMO PREVIEW: Illustrative synthetic offerings and hypothetical pricing for staging verification only. Not approved real-world commercial terms.",
      },
      identity: {
        name: spec.name,
        tagline: spec.tagline,
        description: spec.description,
        websiteUrl: spec.websiteUrl,
        currency: "USD",
        currencySymbol: "$",
        bookingUrl: spec.bookingUrl,
        humanEmail: spec.humanEmail,
        humanPhone: spec.humanPhone,
        whatsappNumber: spec.whatsappNumber,
        whatsappSupportUrl: `https://wa.me/${spec.whatsappNumber.replace(/\D/g, "")}`,
      },
      welcome: {
        defaultMessage: spec.welcomeMessage,
        campaignWelcome: {
          whatsapp: spec.welcomeMessage,
        },
      },
      tiers: spec.tiers.map((t) => ({ ...t, conversationsPerMonth: 2000 })),
      discounts: [],
      policies: {
        trialPeriodDays: 14,
        moneyBackGuaranteeDays: spec.guaranteeDays,
        setupFee: 0,
        cancellationPolicy: "Flexible cancellation policy; see service agreement for terms.",
        dataPrivacyStatement: "Customer inquiries are confidential and never shared without explicit consent.",
      },
      faqs: spec.faqs.map((f) => ({
        question: f.question,
        answer: f.answer,
        category: "general" as const,
      })),
      qualification: {
        budgetRanges: [
          { id: "standard", label: "Standard Budget", min: 0, max: 5000, score: 20 },
          { id: "premium", label: "Premium / Enterprise Budget", min: 5000, max: 100000, score: 35 },
        ],
        urgencyLevels: [
          { id: "immediate", label: "Immediate (This Month)", score: 30 },
          { id: "exploring", label: "Exploring Options", score: 15 },
        ],
        needsCategories: spec.tiers.map((t) => ({
          id: t.id,
          label: t.name,
          recommendedTierId: t.id,
        })),
        minScoreToQualify: 50,
      },
      objections: spec.objections,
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
  };
}

const SPECS: IndustrySeedSpec[] = [
  {
    id: "saas",
    templateName: "B2B SaaS Cloud Platform",
    category: "saas",
    templateDescription: "Workflow automation, API orchestration, and enterprise cloud SLA plans.",
    name: "NovaFlow SaaS Platform",
    tagline: "Enterprise Workflow Automation & API Orchestration",
    description:
      "NovaFlow SaaS Platform helps engineering and operations teams automate multi-step cloud workflows, webhooks, and data pipelines with SOC2 Type II security.",
    websiteUrl: "https://novaflow.example.com",
    bookingUrl: "https://calendar.google.com/calendar/appointments/schedules/novaflow-demo",
    humanEmail: "solutions@novaflow.example.com",
    humanPhone: "+1 (555) 210-4400",
    whatsappNumber: "+15552104400",
    welcomeMessage:
      "Welcome to NovaFlow SaaS Platform! Are you exploring workflow automation, API orchestration, or our Enterprise SLA plans?",
    guaranteeDays: 14,
    tiers: [
      {
        id: "saas_starter",
        name: "Team Cloud",
        priceMonthly: 199,
        priceAnnual: 1990,
        description: "Up to 50,000 workflow runs/month, REST/webhook triggers, and Slack alerts.",
        targetAudience: "Growing SaaS & engineering teams",
        features: ["50,000 runs/month", "10 team seats", "Standard email support"],
      },
      {
        id: "saas_growth",
        name: "Business Scale",
        priceMonthly: 599,
        priceAnnual: 5990,
        description: "Up to 500,000 runs/month, SSO/SAML, audit logs, and priority API routing.",
        targetAudience: "Mid-market product & ops orgs",
        isPopular: true,
        features: ["500,000 runs/month", "SSO/SAML & RBAC", "99.9% uptime SLA"],
      },
      {
        id: "saas_enterprise",
        name: "Enterprise Dedicated",
        priceMonthly: 1800,
        priceAnnual: 18000,
        description: "Dedicated single-tenant cluster, 99.99% SLA, custom VPC peering, and TAM.",
        targetAudience: "Regulated enterprises",
        features: ["99.99% uptime SLA", "SOC2 & HIPAA BAA", "24/7 dedicated solutions engineer"],
      },
    ],
    faqs: [
      {
        id: "saas_sla",
        question: "What uptime SLA and security compliance do you offer?",
        answer:
          "NovaFlow offers a 99.9% uptime SLA on Business Scale and 99.99% on Enterprise Dedicated, with SOC2 Type II compliance and SAML SSO.",
      },
    ],
    objections: [
      {
        topic: "Migration effort",
        keywords: ["migrate", "complex", "setup", "integration"],
        talkingPoints: [
          "NovaFlow imports existing OpenAPI schemas and webhook endpoints in minutes with zero downtime.",
        ],
      },
    ],
    qualification: {
      questions: [
        "What monthly workflow volume or API integrations are you looking to automate?",
        "Do you require SSO, SOC2 compliance, or a dedicated SLA?",
      ],
      strongSignals: ["monthly runs", "SSO", "SLA", "enterprise"],
      disqualifiers: ["personal blog"],
    },
  },
  {
    id: "solar",
    templateName: "Solar & Clean Energy",
    category: "solar",
    templateDescription: "Residential and commercial solar panel installation, battery storage, and warranties.",
    name: "Helios Solar Energy",
    tagline: "High-Efficiency Rooftop Solar & Home Battery Storage",
    description:
      "Helios Solar Energy designs and installs Tier-1 monocrystalline solar arrays, smart inverters, and home battery backup systems with a 25-year performance warranty.",
    websiteUrl: "https://heliossolar.example.com",
    bookingUrl: "https://calendar.google.com/calendar/appointments/schedules/helios-site-survey",
    humanEmail: "energy@heliossolar.example.com",
    humanPhone: "+1 (555) 310-7788",
    whatsappNumber: "+15553107788",
    welcomeMessage:
      "Welcome to Helios Solar Energy! Looking for residential rooftop solar, battery backup storage, or a commercial roof assessment?",
    guaranteeDays: 30,
    tiers: [
      {
        id: "solar_essential",
        name: "Home Solar 6kW Package",
        priceMonthly: 149,
        priceAnnual: 1788,
        description: "6kW Tier-1 solar array designed for average 2-3 bedroom homes (illustrative financing).",
        targetAudience: "Homeowners reducing monthly utility bills",
        features: ["15 high-efficiency panels", "25-year panel output warranty", "Permitting & utility interconnection"],
      },
      {
        id: "solar_battery",
        name: "Solar + 13.5kWh Battery Backup",
        priceMonthly: 249,
        priceAnnual: 2988,
        description: "8.4kW solar system paired with 13.5kWh lithium battery for outage protection.",
        targetAudience: "Homeowners seeking blackout resilience",
        isPopular: true,
        features: ["8.4kW array + 13.5kWh battery", "25-year panel & 10-year battery warranty", "Mobile energy monitoring"],
      },
      {
        id: "solar_commercial",
        name: "Commercial Microgrid",
        priceMonthly: 890,
        priceAnnual: 10680,
        description: "Custom 50kW+ commercial rooftop or carport installation with demand-charge management.",
        targetAudience: "Warehouses, offices, and retail centers",
        features: ["Custom engineering stamp", "25-year performance guarantee", "Dedicated commercial project manager"],
      },
    ],
    faqs: [
      {
        id: "solar_warranty",
        question: "What warranty and savings options come with your solar installations?",
        answer:
          "All Helios Solar Energy installations include a 25-year panel performance warranty, 10-year workmanship and battery coverage, and a free roof shade assessment to estimate utility savings.",
      },
    ],
    objections: [
      {
        topic: "Roof condition",
        keywords: ["roof", "shade", "cloudy", "winter"],
        talkingPoints: [
          "We perform a satellite and on-site structural roof audit before installation to verify sun exposure and roof readiness.",
        ],
      },
    ],
    qualification: {
      questions: [
        "Is this for a residential home or a commercial property?",
        "What is your approximate monthly electricity bill and roof age?",
      ],
      strongSignals: ["homeowner", "utility bill", "battery", "roof"],
      disqualifiers: ["renter without landlord approval"],
    },
  },
  {
    id: "legal",
    templateName: "Corporate & Commercial Law",
    category: "legal",
    templateDescription: "Corporate counsel, contract negotiation, IP protection, and commercial litigation defense.",
    name: "Ironclad Legal Defense",
    tagline: "Corporate Counsel, IP Protection & Commercial Litigation",
    description:
      "Ironclad Legal Defense provides businesses with dedicated corporate counsel, commercial contract review, trademark/IP defense, and dispute resolution.",
    websiteUrl: "https://ironcladlegal.example.com",
    bookingUrl: "https://calendar.google.com/calendar/appointments/schedules/ironclad-intake",
    humanEmail: "intake@ironcladlegal.example.com",
    humanPhone: "+1 (555) 412-9090",
    whatsappNumber: "+15554129090",
    welcomeMessage:
      "Welcome to Ironclad Legal Defense. Are you seeking corporate counsel, contract review, or commercial litigation representation?",
    guaranteeDays: 0,
    tiers: [
      {
        id: "legal_consult",
        name: "Initial Case & Risk Assessment",
        priceMonthly: 350,
        priceAnnual: 350,
        description: "One-time 60-minute attorney consultation and written conflict/risk brief (illustrative fee).",
        targetAudience: "Founders and executives evaluating a legal matter",
        features: ["60-min senior attorney review", "Confidential conflict check", "Clear scope & fee estimate"],
      },
      {
        id: "legal_retainer",
        name: "Fractional General Counsel Retainer",
        priceMonthly: 2500,
        priceAnnual: 28000,
        description: "Ongoing commercial contract drafting, employment compliance, and IP filings.",
        targetAudience: "Growing companies without full-time GC",
        isPopular: true,
        features: ["Up to 15 attorney hours/month", "48-hour contract turnaround", "Trademark & NDA management"],
      },
      {
        id: "legal_litigation",
        name: "Commercial Litigation Defense",
        priceMonthly: 6500,
        priceAnnual: 78000,
        description: "Dedicated trial-ready litigation team for complex commercial disputes.",
        targetAudience: "Enterprises facing active disputes",
        features: ["Partner-led litigation strategy", "Discovery & motion practice", "Mediation & trial representation"],
      },
    ],
    faqs: [
      {
        id: "legal_retainer_faq",
        question: "How do consultations and retainer fees work?",
        answer:
          "We start with a confidential conflict check and Initial Case Assessment ($350 illustrative fee), then provide a transparent flat-rate or monthly retainer proposal with no hidden billing.",
      },
    ],
    objections: [
      {
        topic: "Attorney-client privilege",
        keywords: ["confidential", "privilege", "privacy"],
        talkingPoints: [
          "Initial intake details remain strictly confidential; formal representation begins once our conflict check clears and an engagement letter is signed.",
        ],
      },
    ],
    qualification: {
      questions: [
        "What type of legal matter are you seeking assistance with (contracts, IP, corporate, or dispute)?",
        "Is there an urgent court or contract deadline?",
      ],
      strongSignals: ["contract", "dispute", "deadline", "retainer"],
      disqualifiers: ["seeking free legal advice on criminal felony"],
    },
  },
  {
    id: "fitness",
    templateName: "Fitness Club & Recovery Spa",
    category: "fitness",
    templateDescription: "Athletic club memberships, 1-on-1 personal training, and recovery spa amenities.",
    name: "Pulse Fitness & Spa",
    tagline: "Performance Training, Group Classes & Recovery Spa",
    description:
      "Pulse Fitness & Spa combines Olympic-grade strength equipment, small-group conditioning classes, certified personal training, and infrared sauna/cold-plunge recovery.",
    websiteUrl: "https://pulsefitness.example.com",
    bookingUrl: "https://calendar.google.com/calendar/appointments/schedules/pulse-tour",
    humanEmail: "concierge@pulsefitness.example.com",
    humanPhone: "+1 (555) 512-3344",
    whatsappNumber: "+15555123344",
    welcomeMessage:
      "Welcome to Pulse Fitness & Spa! Are you interested in club memberships, personal training, or our recovery spa?",
    guaranteeDays: 7,
    tiers: [
      {
        id: "fitness_core",
        name: "All-Access Club Membership",
        priceMonthly: 129,
        priceAnnual: 1290,
        description: "Unlimited gym floor access, locker rooms, and daily studio conditioning classes.",
        targetAudience: "Individuals seeking daily training access",
        features: ["Full strength & cardio floor", "Unlimited group classes", "Complimentary fitness baseline"],
      },
      {
        id: "fitness_spa",
        name: "Performance + Recovery Spa",
        priceMonthly: 219,
        priceAnnual: 2190,
        description: "Full club access plus unlimited infrared sauna, cold plunge, and Normatec recovery.",
        targetAudience: "Athletes & wellness-focused members",
        isPopular: true,
        features: ["Infrared sauna & cold plunge", "2x monthly InBody scans", "Priority class booking"],
      },
      {
        id: "fitness_pt",
        name: "Executive 1-on-1 Coaching",
        priceMonthly: 549,
        priceAnnual: 5490,
        description: "Includes 8 private personal training sessions/month, custom nutrition, and spa access.",
        targetAudience: "Members wanting dedicated coaching",
        features: ["8 private PT sessions/month", "Custom nutrition roadmap", "Full Recovery Spa access"],
      },
    ],
    faqs: [
      {
        id: "fitness_spa_faq",
        question: "Do you include personal training or recovery spa access?",
        answer:
          "Yes! Our Performance + Recovery Spa tier ($219/mo illustrative) includes unlimited infrared sauna and cold plunge, and Executive Coaching ($549/mo) includes 8 private personal training sessions per month.",
      },
    ],
    objections: [
      {
        topic: "Long-term contracts",
        keywords: ["contract", "cancel", "commitment"],
        talkingPoints: [
          "Memberships are month-to-month with a 7-day trial guarantee and no annual lock-in required.",
        ],
      },
    ],
    qualification: {
      questions: [
        "What are your primary fitness or recovery goals?",
        "Would you like to book a complimentary club tour and InBody assessment?",
      ],
      strongSignals: ["membership", "personal training", "sauna", "tour"],
      disqualifiers: [],
    },
  },
  {
    id: "automotive",
    templateName: "Exotic & Luxury Automotive",
    category: "automotive",
    templateDescription: "Curated exotic vehicle sales, inspections, trade-ins, and private showroom viewings.",
    name: "Velocity Exotic Motors",
    tagline: "Curated Exotic & Collector Vehicle Showroom",
    description:
      "Velocity Exotic Motors specializes in certified pre-owned supercars, luxury grand tourers, bespoke financing, and concierge nationwide enclosed delivery.",
    websiteUrl: "https://velocitymotors.example.com",
    bookingUrl: "https://calendar.google.com/calendar/appointments/schedules/velocity-viewing",
    humanEmail: "concierge@velocitymotors.example.com",
    humanPhone: "+1 (555) 019-2834",
    whatsappNumber: "+15550192834",
    welcomeMessage:
      "Welcome to Velocity Exotic Motors! Are you looking to browse our exotic inventory, arrange a private viewing, or discuss a trade-in?",
    guaranteeDays: 0,
    tiers: [
      {
        id: "auto_viewing",
        name: "Private Showroom Viewing",
        priceMonthly: 0,
        priceAnnual: 0,
        description: "Complimentary 1-on-1 showroom appointment and full Carfax/PPI dossier review.",
        targetAudience: "Qualified collectors and enthusiasts",
        features: ["150-point inspection report", "Paint-meter & service records", "Private specialist walkthrough"],
      },
      {
        id: "auto_tourer",
        name: "Luxury Grand Tourer Concierge",
        priceMonthly: 1950,
        priceAnnual: 23400,
        description: "Illustrative lease/finance guidance on $120k–$200k certified luxury coupes.",
        targetAudience: "Executive daily luxury drivers",
        isPopular: true,
        features: ["Custom finance & lease structuring", "Trade-in appraisal", "Enclosed transport available"],
      },
      {
        id: "auto_supercar",
        name: "Collector Supercar Acquisition",
        priceMonthly: 3900,
        priceAnnual: 46800,
        description: "Bespoke sourcing and acquisition for $250k+ limited-production exotic vehicles.",
        targetAudience: "Private collectors",
        features: ["Off-market sourcing", "Track & ceramic protection prep", "White-glove enclosed delivery"],
      },
    ],
    faqs: [
      {
        id: "auto_viewing_faq",
        question: "How do I schedule a viewing or concierge consultation?",
        answer:
          "You can book a Private Showroom Viewing online via our calendar link or call our specialist team at +1 (555) 019-2834 to inspect service records and arrange a showing.",
      },
    ],
    objections: [
      {
        topic: "Vehicle history",
        keywords: ["inspection", "history", "carfax", "warranty"],
        talkingPoints: [
          "Every vehicle undergoes a documented 150-point mechanical and paint-depth inspection before entering our showroom.",
        ],
      },
    ],
    qualification: {
      questions: [
        "Which make, model, or vehicle category are you most interested in?",
        "Are you planning a cash purchase, financing, or a trade-in?",
      ],
      strongSignals: ["test drive", "viewing", "trade-in", "financing"],
      disqualifiers: [],
    },
  },
  {
    id: "ecommerce",
    templateName: "Fine Jewelry & Bespoke Retail",
    category: "ecommerce",
    templateDescription: "GIA-certified diamonds, bespoke engagement rings, lifetime care, and consultations.",
    name: "Lumina Fine Jewelry",
    tagline: "GIA-Certified Diamonds & Bespoke Fine Jewelry",
    description:
      "Lumina Fine Jewelry crafts ethically sourced, GIA-certified diamond engagement rings, heirloom necklaces, and custom fine jewelry with insured delivery.",
    websiteUrl: "https://luminajewelry.example.com",
    bookingUrl: "https://calendar.google.com/calendar/appointments/schedules/lumina-consult",
    humanEmail: "atelier@luminajewelry.example.com",
    humanPhone: "+1 (555) 622-8811",
    whatsappNumber: "+15556228811",
    welcomeMessage:
      "Welcome to Lumina Fine Jewelry! Are you exploring engagement rings, GIA-certified diamonds, or bespoke jewelry design?",
    guaranteeDays: 30,
    tiers: [
      {
        id: "jewelry_signature",
        name: "Signature Fine Collection",
        priceMonthly: 850,
        priceAnnual: 850,
        description: "18k gold bracelets, diamond studs, and everyday heirloom pieces (illustrative starting price).",
        targetAudience: "Gift buyers and fine jewelry collectors",
        features: ["18k solid gold & platinum", "Conflict-free certified stones", "30-day complimentary returns"],
      },
      {
        id: "jewelry_bridal",
        name: "GIA Bridal & Engagement Rings",
        priceMonthly: 3200,
        priceAnnual: 3200,
        description: "Hand-selected GIA-certified center diamonds set in custom platinum or gold.",
        targetAudience: "Couples shopping for engagement & wedding bands",
        isPopular: true,
        features: ["Official GIA certificate", "Complimentary 1st resizing", "Lifetime prong & polish care"],
      },
      {
        id: "jewelry_bespoke",
        name: "Bespoke Atelier Commission",
        priceMonthly: 7500,
        priceAnnual: 7500,
        description: "Private gemologist sourcing, 3D CAD rendering, and one-of-a-kind hand fabrication.",
        targetAudience: "Custom heirloom commissions",
        features: ["Dedicated GIA gemologist", "3D wax & CAD preview", "Insured armored courier delivery"],
      },
    ],
    faqs: [
      {
        id: "jewelry_return_faq",
        question: "What is your return policy or certification for diamonds?",
        answer:
          "Every engagement diamond includes an independent GIA grading certificate, lifetime cleaning/inspection, and a 30-day insured return or exchange policy on non-engraved stock pieces.",
      },
    ],
    objections: [
      {
        topic: "Sizing & authenticity",
        keywords: ["size", "gia", "certificate", "return"],
        talkingPoints: [
          "All center diamonds include verifiable GIA dossiers, and we provide one complimentary ring resizing within 60 days.",
        ],
      },
    ],
    qualification: {
      questions: [
        "Are you shopping for an engagement ring, a custom piece, or a gift?",
        "Do you have a target carat/metal preference or occasion date?",
      ],
      strongSignals: ["engagement", "GIA", "custom", "budget"],
      disqualifiers: [],
    },
  },
  {
    id: "finance",
    templateName: "Fiduciary Wealth Advisory",
    category: "finance",
    templateDescription: "Fiduciary portfolio management, tax optimization, and retirement & estate planning.",
    name: "Vanguard Wealth Advisors",
    tagline: "Fiduciary Wealth Management & Tax-Optimized Portfolios",
    description:
      "Vanguard Wealth Advisors offers fee-only fiduciary financial planning, diversified tax-loss-harvested portfolios, and multi-generational estate strategies.",
    websiteUrl: "https://vanguardwealth.example.com",
    bookingUrl: "https://calendar.google.com/calendar/appointments/schedules/vanguard-review",
    humanEmail: "advisory@vanguardwealth.example.com",
    humanPhone: "+1 (555) 733-4100",
    whatsappNumber: "+15557334100",
    welcomeMessage:
      "Welcome to Vanguard Wealth Advisors. Are you exploring fiduciary portfolio management, retirement planning, or tax-efficient wealth strategies?",
    guaranteeDays: 0,
    tiers: [
      {
        id: "finance_core",
        name: "Core Fiduciary Advisory ($100k+ Portfolio)",
        priceMonthly: 150,
        priceAnnual: 1800,
        description: "Diversified ETF allocation, annual rebalancing, and retirement projection plan (illustrative fee).",
        targetAudience: "Professionals building long-term wealth ($100k+ investable assets)",
        features: ["Fee-only fiduciary standard", "Automated tax-loss harvesting", "Semi-annual advisor review"],
      },
      {
        id: "finance_private",
        name: "Private Wealth Management ($500k+ Portfolio)",
        priceMonthly: 450,
        priceAnnual: 5400,
        description: "Dedicated CFP advisor, equity compensation planning, and custom municipal bond ladders.",
        targetAudience: "Executives & business owners ($500k+)",
        isPopular: true,
        features: ["Dedicated CFP advisor", "RSU/ISO tax strategy", "Quarterly portfolio & CPA coordination"],
      },
      {
        id: "finance_family",
        name: "Family Office & Estate ($2M+ Portfolio)",
        priceMonthly: 1200,
        priceAnnual: 14400,
        description: "Trust & estate coordination, philanthropic donor-advised funds, and multi-entity reporting.",
        targetAudience: "High-net-worth families ($2M+)",
        features: ["Estate & trust coordination", "Direct indexing", "Private tax & legal liaison"],
      },
    ],
    faqs: [
      {
        id: "finance_min_faq",
        question: "What minimum portfolio or advisory tiers do you have?",
        answer:
          "Our Core Fiduciary tier starts at $100,000 in investable assets, Private Wealth serves $500,000+ portfolios, and Family Office supports $2M+ households. We are fee-only fiduciaries.",
      },
    ],
    objections: [
      {
        topic: "Commissions & hidden fees",
        keywords: ["fee", "commission", "fiduciary", "hidden"],
        talkingPoints: [
          "We operate strictly on a fee-only fiduciary model with zero product commissions or lock-up penalties.",
        ],
      },
    ],
    qualification: {
      questions: [
        "What primary financial goal are you planning for (retirement, tax strategy, or portfolio management)?",
        "Which approximate investable asset tier fits your household?",
      ],
      strongSignals: ["fiduciary", "portfolio", "retirement", "tax"],
      disqualifiers: ["day trading tips", "guaranteed 50% returns"],
    },
  },
  {
    id: "hospitality",
    templateName: "Boutique Hotel & Resort",
    category: "hospitality",
    templateDescription: "Luxury suites, wellness retreat packages, dining, and group/event reservations.",
    name: "Serenity Boutique Hotel",
    tagline: "Coastal Luxury Suites, Wellness Retreats & Private Dining",
    description:
      "Serenity Boutique Hotel offers 42 ocean-view suites, farm-to-table dining, a thermal spa sanctuary, and intimate executive or wedding buyouts.",
    websiteUrl: "https://serenityhotel.example.com",
    bookingUrl: "https://calendar.google.com/calendar/appointments/schedules/serenity-concierge",
    humanEmail: "reservations@serenityhotel.example.com",
    humanPhone: "+1 (555) 844-5500",
    whatsappNumber: "+15558445500",
    welcomeMessage:
      "Welcome to Serenity Boutique Hotel! Are you checking suite availability, wellness retreat packages, or private event dates?",
    guaranteeDays: 0,
    tiers: [
      {
        id: "hotel_deluxe",
        name: "Garden & Courtyard King Suite",
        priceMonthly: 320,
        priceAnnual: 320,
        description: "Illustrative nightly rate: 480 sq ft king suite with private terrace and artisan breakfast.",
        targetAudience: "Weekend couples and solo travelers",
        features: ["Artisan breakfast for two", "Complimentary thermal spa access", "48-hour flexible cancellation"],
      },
      {
        id: "hotel_ocean",
        name: "Oceanfront Wellness Retreat Package",
        priceMonthly: 540,
        priceAnnual: 540,
        description: "Illustrative nightly rate: Panoramic ocean suite plus daily 60-min spa treatment & sunset dining.",
        targetAudience: "Wellness and anniversary guests",
        isPopular: true,
        features: ["Panoramic oceanfront balcony", "Daily 60-min massage credit", "Priority late checkout"],
      },
      {
        id: "hotel_buyout",
        name: "Private Villa & Executive Retreat",
        priceMonthly: 2400,
        priceAnnual: 2400,
        description: "Illustrative nightly rate: Multi-suite private wing with boardroom, private chef, and concierge.",
        targetAudience: "Executive offsites and intimate celebrations",
        features: ["Dedicated event concierge", "Custom farm-to-table menu", "Private airport transfers"],
      },
    ],
    faqs: [
      {
        id: "hotel_book_faq",
        question: "How do I check availability or book a stay?",
        answer:
          "Share your preferred check-in/check-out dates and guest count here, or use our concierge booking link to reserve with 48-hour flexible cancellation.",
      },
    ],
    objections: [
      {
        topic: "Cancellation flexibility",
        keywords: ["cancel", "refund", "reschedule"],
        talkingPoints: [
          "Standard suite reservations include complimentary date changes or cancellation up to 48 hours prior to arrival.",
        ],
      },
    ],
    qualification: {
      questions: [
        "What check-in dates and number of guests are you planning for?",
        "Are you interested in a wellness package, standard suite, or group event?",
      ],
      strongSignals: ["dates", "suite", "nights", "guests", "retreat"],
      disqualifiers: [],
    },
  },
];

export const INDUSTRY_TEMPLATES: Record<string, BusinessTemplate> = Object.fromEntries(
  SPECS.map((s) => [s.id, buildIndustryTemplate(s)]),
);
