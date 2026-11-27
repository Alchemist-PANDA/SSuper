/** Verified, publishable single-business configuration. */
export interface ProductTier {
  id: string;
  name: string;
  priceMonthly: number;
  priceAnnual: number;
  description: string;
  targetAudience: string;
  features: string[];
  conversationsPerMonth: number | "unlimited";
  isPopular?: boolean;
}

export interface BusinessConfig {
  mode: { isDemoMode: boolean; notice: string };
  identity: {
    name: string;
    tagline: string;
    description: string;
    founderContext: string;
    websiteUrl: string;
    currency: string;
    currencySymbol: string;
    bookingUrl: string;
    humanEmail: string;
    humanPhone: string;
    whatsappNumber: string;
    whatsappSupportUrl: string;
  };
  welcome: { defaultMessage: string; campaignWelcome: Record<string, string> };
  tiers: ProductTier[];
  discounts: {
    code: string;
    percentOff: number;
    description: string;
    condition: string;
  }[];
  policies: {
    trialPeriodDays: number;
    moneyBackGuaranteeDays: number;
    cancellationPolicy: string;
    setupFee: number;
    dataPrivacyStatement: string;
  };
  faqs: {
    question: string;
    answer: string;
    category: "general" | "pricing" | "technical" | "whatsapp";
  }[];
  qualification: {
    budgetRanges: {
      id: string;
      label: string;
      min: number;
      max: number;
      score: number;
    }[];
    urgencyLevels: { id: string; label: string; score: number }[];
    needsCategories: { id: string; label: string; recommendedTierId: string }[];
    minScoreToQualify: number;
  };
  objections: { topic: string; keywords: string[]; talkingPoints: string[] }[];
}

export const BUSINESS_CONFIG: BusinessConfig = {
  mode: {
    isDemoMode: true,
    notice:
      "Verified preview: the seven-day demonstration has zero trial charges. Paid pricing, guarantees, capacity limits, contact details, and booking links are not yet approved and will not be invented.",
  },
  identity: {
    name: "Xanders",
    tagline: "24/7 AI Real Estate Assistant",
    description:
      "Xanders is a conversational real-estate technology service for brokers, agents, and agencies.",
    founderContext:
      "The founder reports that Xanders began as final-year project work at the University of Bristol. This background statement does not imply university endorsement, sponsorship, or approval.",
    websiteUrl: "",
    currency: "GBP",
    currencySymbol: "£",
    bookingUrl: "",
    humanEmail: "",
    humanPhone: "",
    whatsappNumber: "",
    whatsappSupportUrl: "",
  },
  welcome: {
    defaultMessage:
      "Hi, I’m Xanders. I help brokers, agents, and agencies explore a 24/7 AI Real Estate Assistant. What part of your lead follow-up process would you most like to improve?",
    campaignWelcome: {
      whatsapp:
        "Hi, I’m Xanders. Thanks for continuing here. What part of your real-estate lead follow-up process would you most like to improve?",
      linkedin: "Hi, I’m Xanders. How does your team currently handle new property inquiries?",
      referral:
        "Hi, I’m Xanders. What would make a 24/7 real-estate assistant useful for your agency?",
    },
  },
  tiers: [
    {
      id: "seven_day_demo",
      name: "Seven-Day Free Demonstration",
      priceMonthly: 0,
      priceAnnual: 0,
      description:
        "A seven-day demonstration of the 24/7 AI Real Estate Assistant with zero trial charges.",
      targetAudience: "Real-estate brokers, agents, and agencies",
      features: [
        "24/7 conversational lead engagement demonstration",
        "Real-estate inquiry discovery and qualification",
        "Consent-aware lead capture",
        "Direct Google Sheets CRM synchronization in the verified integration",
      ],
      conversationsPerMonth: 0,
    },
  ],
  discounts: [],
  policies: {
    trialPeriodDays: 7,
    moneyBackGuaranteeDays: 0,
    cancellationPolicy:
      "The seven-day demonstration carries zero trial charges. Paid commercial terms have not been approved.",
    setupFee: 0,
    dataPrivacyStatement:
      "Contact details are captured only with explicit consent and are minimized to the information needed for requested follow-up.",
  },
  faqs: [
    {
      question: "What is Xanders / What are you selling?",
      answer:
        "Xanders is a 24/7 AI Real Estate Assistant designed for real estate brokers, agents, and agencies. It immediately engages inbound property inquiries on web and WhatsApp, answers listing questions, qualifies buyer and tenant budgets, and logs verified lead details into your CRM (like Google Sheets) so your team doesn't lose deals after hours.",
      category: "general",
    },
    {
      question: "What are you offering / What does the demonstration cost?",
      answer:
        "We offer a seven-day free demonstration on your active listings with zero trial charges. We have not finalized post-trial pricing or paid packages yet, so you can test the assistant with zero cost or obligation.",
      category: "pricing",
    },
    {
      question: "What is the difference from a normal chatbot?",
      answer:
        "Unlike generic chatbots that rely on rigid button menus or static FAQ scripts, Xanders conducts natural, consultative conversations tailored to real estate workflows, understands buyer budgets and timelines, handles objections gracefully, and captures consented contact information for your team.",
      category: "technical",
    },
    {
      question: "Can it handle WhatsApp enquiries?",
      answer:
        "Yes, the assistant connects to WhatsApp and web chat to respond instantly to inbound inquiries, answer property questions, and route qualified leads to agent calendars.",
      category: "whatsapp",
    },
    {
      question: "Can it qualify buyers?",
      answer:
        "Yes. It automatically discovers property requirements, budget range, purchasing timeline, and decision readiness through natural dialogue, scoring lead quality in the background.",
      category: "general",
    },
    {
      question: "Can it connect to Google Sheets?",
      answer:
        "Yes, it has a direct verified integration with Google Sheets, recording leads and sales events with automatic deduplication.",
      category: "technical",
    },
    {
      question: "Which AI model are you using?",
      answer:
        "Xanders is powered by Cloudflare Workers AI using the GLM-4.7-Flash model for conversation and OpenAI Whisper Large-v3-Turbo for voice messages, running serverlessly on Cloudflare's edge infrastructure.",
      category: "technical",
    },
    {
      question: "Are you running on hardcoded rules or API keys?",
      answer:
        "Xanders runs generative inference via Cloudflare Workers AI with local edge state in Durable Objects SQLite. We do not depend on external third-party API keys for conversation generation, ensuring privacy and reliability.",
      category: "technical",
    },
    {
      question: "Is the University of Bristol involved?",
      answer:
        "The founder reports that the work began as a final-year project at the University of Bristol. That statement does not imply endorsement, sponsorship, or approval by the university.",
      category: "general",
    },
  ],
  qualification: {
    budgetRanges: [],
    urgencyLevels: [],
    needsCategories: [
      {
        id: "real_estate_assistant",
        label: "24/7 AI Real Estate Assistant",
        recommendedTierId: "seven_day_demo",
      },
    ],
    minScoreToQualify: 75,
  },
  objections: [
    {
      topic: "AI trust and accuracy",
      keywords: ["trust", "hallucinate", "mistake", "privacy"],
      talkingPoints: [
        "Acknowledge the concern without arguing.",
        "State that Xanders is an AI and does not guarantee error-free output.",
        "Offer a concrete demonstration and human review without pressure.",
      ],
    },
  ],
};
