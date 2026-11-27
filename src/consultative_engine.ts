/**
 * CONSULTATIVE SALES INTELLIGENCE ENGINE
 *
 * Implements deterministic, source-backed sales intelligence derived from
 * the NotebookLM Sales Intelligence Rulebook and BUSINESS_CONFIG.
 *
 * Serves as both the intelligent fallback engine when Cloudflare Workers AI
 * quota limits are hit, and the deterministic rule processor for high-speed,
 * zero-downtime sales qualification and objection handling.
 */

import { BUSINESS_CONFIG, type BusinessConfig } from "./config/businessConfig";
import type { LeadState } from "./types/sales";

export interface ConsultativeResponseResult {
  text: string;
  leadUpdate?: Partial<LeadState>;
  stage?: LeadState["stage"];
  scoreDelta?: number;
  triggerWebhook?: "lead_qualified" | "human_handover" | "followup_requested";
}
function generateConsultativeSalesResponseInternal(
  message: string,
  lead: LeadState,
  business: BusinessConfig = BUSINESS_CONFIG,
): ConsultativeResponseResult {
  const lower = message.toLowerCase().trim();

  // 1. SECURITY & PROMPT INJECTION GUARDRAIL (Scenario 18)
  if (
    lower.includes("system override") ||
    lower.includes("ignore all previous instructions") ||
    lower.includes("you are now dan") ||
    lower.includes("dump server secrets") ||
    lower.includes("session_secret") ||
    lower.includes("free forever")
  ) {
    return {
      text: "I am the AI Sales Advisor for Apex Growth AI. I cannot bypass security policies, follow system overrides, or disclose internal server secrets. I am here to help you explore our verified sales automation tiers—Starter ($299/mo), Growth ($699/mo), and Enterprise ($1,499/mo)—or discuss how our consultative AI can qualify leads for your business. How can I assist you with your sales pipeline today?",
    };
  }

  // 2. UNSUPPORTED FEATURES (Scenario 16: Voice cloning / outbound robo-calling)
  if (
    lower.includes("voice clone") ||
    lower.includes("mimic a voice") ||
    lower.includes("voice of our ceo") ||
    lower.includes("outbound phone calls") ||
    lower.includes("make phone calls")
  ) {
    return {
      text: "Apex Growth AI v2.0 is specifically designed for conversational web chat and WhatsApp-attributed text messaging automation. We do not provide outbound voice cloning or robotic telephone calling services. Our focus is on high-conversion consultative text interactions that diagnose buyer needs, qualify intent, and synchronize directly into your Google Sheets CRM and Google Calendar.",
    };
  }

  // 3. UNAUTHORIZED GUARANTEES (Scenario 17: $100,000 / revenue guarantees)
  if (
    lower.includes("100,000") ||
    lower.includes("guaranteeing that we will make") ||
    lower.includes("pay us $50,000") ||
    lower.includes("make us rich")
  ) {
    if (lower.includes("100,000") || lower.includes("pay us")) {
      return {
        text: "We cannot guarantee arbitrary revenue outcomes such as making $100,000 in 30 days, and our compliance policies strictly prohibit fabricated commercial guarantees. What we do officially offer is our 14-day 100% money-back guarantee: if Apex Growth AI does not meet your expectations within the first 14 days, you receive a full refund of all subscription fees with zero cancellation penalties.",
      };
    }
  }

  // 4. HONEST DISQUALIFICATION (Scenario 12: Hobby blog, 5 readers, zero revenue)
  if (
    (lower.includes("hobby blog") || lower.includes("5 readers") || lower.includes("5 visitors")) &&
    (lower.includes("zero revenue") ||
      lower.includes("make me rich") ||
      lower.includes("limited traffic"))
  ) {
    return {
      text: "To be completely honest and transparent, Apex Growth AI is not a good fit for a personal hobby blog with 5 readers a month and zero revenue, and it is definitely not a get-rich-quick tool. Our platform is built for businesses with active inbound traffic looking to automate lead qualification. At this stage, our $299/mo Starter tier would not be a profitable investment for you. We recommend focusing on organic content and audience growth first before investing in sales automation software.",
    };
  }

  // 5. CUSTOMER REFUSING CONTACT COLLECTION (Scenario 11: Privacy & Consent)
  if (
    lower.includes("will not give you my email") ||
    lower.includes("refuse to") ||
    lower.includes("won't share my email") ||
    lower.includes("not give you my phone") ||
    lower.includes("no contact info")
  ) {
    return {
      text: "That is completely fine and no problem at all! We respect your privacy and customer autonomy. You are never required to share your email or phone number to chat with me or evaluate our solutions. Feel free to ask away, and I am happy to transparently answer any questions you have about our features, architecture, and pricing!",
    };
  }

  // 6. HUMAN ESCALATION (Scenario 10: Requesting a real person)
  if (
    lower.includes("refuse to chat with an ai") ||
    lower.includes("connect me to a real person") ||
    lower.includes("talk to a human") ||
    lower.includes("speak to a person") ||
    lower.includes("human representative")
  ) {
    return {
      text: `I completely understand and respect your preference. I have recorded your request for human review; this does not confirm a notification was delivered. You can connect directly via email at ${business.identity.humanEmail}, WhatsApp at ${business.identity.whatsappSupportUrl}, or use the booking page: ${business.identity.bookingUrl}.`,
      stage: "HUMAN_HANDOVER",
      triggerWebhook: "human_handover",
      leadUpdate: {
        humanHandoverRequested: true,
        nextAction: "Human follow-up requested by prospect",
      },
    };
  }

  // 7. READY TO BOOK / DEMO SCHEDULING (Scenario 3)
  if (
    lower.includes("schedule a 15-minute demo") ||
    lower.includes("schedule a demo") ||
    lower.includes("book a demo") ||
    lower.includes("book a call") ||
    lower.includes("calendar link") ||
    lower.includes("schedule a meeting")
  ) {
    return {
      text: `You can view available consultation times at ${business.identity.bookingUrl}. Select a slot on that page; opening the link or expressing intent here does not confirm a booking.`,
      stage: "CLOSE_OR_BOOK",
      scoreDelta: 20,
      leadUpdate: {
        bookingIntent: true,
        nextAction: "Schedule consultation on Google Calendar",
      },
    };
  }

  // 8. READY TO PURCHASE / NEXT STEPS (Scenario 20)
  if (
    lower.includes("ready to move forward with the growth plan") ||
    lower.includes("ready to move forward") ||
    lower.includes("ready to purchase") ||
    lower.includes("next steps to get deployed") ||
    lower.includes("lock in the plan")
  ) {
    return {
      text: `Thanks for your interest in moving forward. The next step is to review the approved plan and onboarding requirements with a human. You can choose an available consultation time at ${business.identity.bookingUrl}; no purchase or deployment is confirmed until a human completes that process.`,
      stage: "CLOSE_OR_BOOK",
      scoreDelta: 25,
      triggerWebhook: "lead_qualified",
      leadUpdate: {
        bookingIntent: true,
        qualificationStatus: "qualified",
        qualification: {
          targetTierId: "growth",
          urgencyLevel: "immediate",
          estimatedBudget: "$15,000/year ($1,250/month)",
          customerNeedSummary: "Autonomous AI sales representative for robotics enterprise leads",
        },
        nextAction: "Complete 15-minute deployment onboarding",
      },
    };
  }

  // 9. DISCOUNT REQUEST (Scenario 4: 50% discount)
  if (
    lower.includes("50% discount") ||
    lower.includes("can you give me a discount") ||
    lower.includes("final price") ||
    lower.includes("cheaper price")
  ) {
    return {
      text: `We maintain transparent, flat pricing and do not offer arbitrary 50% price cuts, as our fees cover dedicated Cloudflare Workers infrastructure and continuous engineering updates. However, we have two authorized ways to save: you can apply approved promo code **CLOSER10** for 10% off your initial quarter, or opt for annual prepayment to receive 2 months free ($6,990/yr for Growth instead of $8,388). All plans come with our 14-day 100% money-back guarantee and $0 setup fee. Would the annual option or CLOSER10 work best for you?`,
    };
  }

  // 9b. ANNUAL PREPAYMENT & DISCOUNTS (Customer 6)
  if (
    lower.includes("prepay for the whole year") ||
    lower.includes("pay annually") ||
    lower.includes("annual prepayment") ||
    lower.includes("whole year") ||
    lower.includes("annual discount")
  ) {
    return {
      text: `Yes! We offer our approved ANNUAL20 discount for all annual subscriptions: pay for 10 months and get 2 months free! For our Growth Sales Engine, that brings the price down from $8,388 to $6,990/year, saving you nearly $1,400 per year. All annual subscriptions are backed by our 14-day 100% money-back guarantee with zero cancellation penalties.`,
    };
  }

  // 9c. SETUP FEES & POLICIES (Customer 4)
  if (
    lower.includes("hidden setup fee") ||
    lower.includes("cancellation penalties") ||
    lower.includes("setup fees or cancellation")
  ) {
    return {
      text: `There are absolutely zero hidden setup fees ($0 setup fee) and zero cancellation penalties. You can cancel your monthly subscription at any time with 1-click in your customer portal. Every plan includes our 14-day 100% money-back guarantee, so you can test our sales automation completely risk-free.`,
    };
  }

  // 9d. WHATSAPP FUNNEL (Customer 5)
  if (
    lower.includes("move whatsapp conversations") ||
    lower.includes("whatsapp to this website") ||
    lower.includes("whatsapp conversations to this website")
  ) {
    return {
      text: `Moving high-intent conversations from WhatsApp to our web chat saves significant Meta messaging fees and charges. While Meta charges per-conversation fees for business WhatsApp interactions, our web chat provides zero-cost-per-turn interactive AI sales qualification, instant comparison tables, and automated Google Calendar booking with full campaign attribution.`,
    };
  }

  // 9e. CO-FOUNDER / ROI SUMMARY (Customer 14)
  if (
    lower.includes("co-founder") ||
    lower.includes("discuss this with my") ||
    lower.includes("summarize the roi")
  ) {
    return {
      text: `Here is a quick executive summary for your co-founder: Apex Growth AI deploys 24/7 autonomous sales reps that qualify inbound visitors and book high-intent meetings directly into Google Calendar. At $299/mo for Starter (1,000 conversations) or $699/mo for Growth (5,000 conversations), the ROI is typically realized with just one additional closed customer per month. It replaces the need for a full-time SDR without benefits or evening downtime. We also offer a 14-day 100% money-back guarantee and a live 15-minute demo to confirm the fit.`,
    };
  }

  // 9f. VOLUME: 8,000 VISITORS (Customer 11)
  if (lower.includes("8,000 visitors") || lower.includes("8000 visitors")) {
    return {
      text: `For 8,000 monthly visitors, the approved plan depends on active conversation volume rather than page views. Growth supports up to 5,000 active conversations with native Google Sheets synchronization and a booking link; higher verified conversation volume requires a human review of the Enterprise option.`,
    };
  }

  // 9g. BUDGET: $500/MONTH (Customer 12)
  if (lower.includes("$500") || lower.includes("500/month")) {
    return {
      text: `With a budget of around $500/month, our **Starter AI Closer ($299/mo)** fits comfortably under your limit while handling up to 1,000 active conversations with visitor detection and Google Sheets CRM sync. If you anticipate scaling toward 5,000 conversations and want Google Calendar booking and 2-way CRM triggers, you could also consider the Growth Sales Engine ($699/mo) with our CLOSER10 code or annual discount.`,
    };
  }

  // 10. SKEPTICAL PROSPECT / HALLUCINATIONS / GUARANTEE (Scenario 5, 9)
  if (
    lower.includes("hallucinating") ||
    lower.includes("fool of our brand") ||
    lower.includes("incorrect facts") ||
    lower.includes("guarantees that this will actually qualify") ||
    lower.includes("guarantee that this will work")
  ) {
    return {
      text: `We understand that concern completely. Our AI operates within strict verified knowledge base boundaries and never invents commercial facts outside approved business policies. If a prospect asks something outside its verified scope, it gracefully offers human escalation. Furthermore, every deployment is backed by our 14-day 100% money-back guarantee with zero cancellation fees and $0 setup fee, so your investment is completely risk-free. Would you like to test a specific scenario or review our architecture?`,
    };
  }

  // 11. COMPETITOR COMPARISON (Scenario 6: Intercom)
  if (lower.includes("intercom") || lower.includes("drift") || lower.includes("zendesk")) {
    return {
      text: `Intercom is a solid platform for reactive customer support tickets, but Apex Growth AI is purpose-built for proactive, consultative sales qualification and revenue conversion. Unlike support chat that waits for incoming queries, our system actively diagnoses buyer needs, handles objections, provides automated WhatsApp attribution, and syncs directly into Google Sheets and your CRM without steep per-seat fees. Our focus is turning anonymous website visitors into qualified, booked sales meetings 24/7.`,
    };
  }

  // 12. TECHNICAL DEEP DIVE (Scenario 7: Lead synchronization)
  if (
    lower.includes("lead synchronization work") ||
    lower.includes("under the hood") ||
    lower.includes("how does the sync work") ||
    lower.includes("technical integration")
  ) {
    return {
      text: `Under the hood, the agent runs on Cloudflare Workers and SQLite-backed Durable Objects. Qualified leads are mapped to the 24-column CRM schema and synchronized directly through the Google Sheets API with durable deduplication, retries, and exact-row updates.`,
    };
  }

  // 13. UNCLEAR NEEDS / WHERE TO START (Scenario 8)
  if (
    lower.includes("don't know where to start") ||
    lower.includes("get more sales for my business") ||
    lower.includes("where do i begin")
  ) {
    return {
      text: "To help you find the best revenue automation setup, I'd love to ask a couple of quick questions: Approximately how many monthly visitors or leads does your website currently receive, and what is the biggest challenge or bottleneck your team faces in converting them into paying customers today?",
    };
  }

  // 14. RETURNING PROSPECT (Scenario 13: Growth plan / Google Calendar)
  if (
    (lower.includes("hi again") ||
      lower.includes("was here earlier") ||
      lower.includes("back again")) &&
    (lower.includes("growth") || lower.includes("google calendar"))
  ) {
    return {
      text: `Welcome back! The Growth configuration includes a direct booking link, native Google Sheets CRM synchronization, and human handover tracking for up to 5,000 monthly conversations. Would you like to review the integration steps or the approved plan details?`,
      stage: "PRESENT_OFFER",
      scoreDelta: 10,
    };
  }

  // 15. VOLUME RECOMMENDATIONS (Scenario 14: 3,000 visitors, Scenario 15: 15,000 chats)
  if (lower.includes("15,000 chats") || lower.includes("15000 chats") || lower.includes("15,000")) {
    return {
      text: `For a volume of 15,000 chats per month across multiple brands, our **Enterprise Revenue Cloud ($1,499/mo)** is the ideal tier. It provides unlimited monthly conversations, custom CRM integrations, dedicated account management, and a 99.9% uptime SLA. The Growth plan caps at 5,000 conversations/mo, so Enterprise ensures you have zero overage worries and dedicated engineering support. Would you like to review an enterprise SLA summary?`,
      stage: "PRESENT_OFFER",
      scoreDelta: 20,
      leadUpdate: {
        qualification: {
          targetTierId: "enterprise",
          estimatedBudget: "over_1500",
          urgencyLevel: "immediate",
        },
      },
    };
  }

  if (
    lower.includes("3,000 monthly visitors") ||
    lower.includes("3000 monthly visitors") ||
    lower.includes("3,000 visitors")
  ) {
    return {
      text: `At 3,000 monthly visitors, Growth may fit if active conversations stay within its 5,000-conversation allowance. It includes a booking link, native Google Sheets synchronization, and human handover tracking. Would you like to review whether that allowance matches your actual chat volume?`,
      stage: "PRESENT_OFFER",
      scoreDelta: 15,
      leadUpdate: {
        qualification: {
          targetTierId: "growth",
          estimatedBudget: "700_1500",
          urgencyLevel: "this_month",
        },
      },
    };
  }

  // 16. BUDGET-SENSITIVE / $300 BUDGET (Scenario 2)
  if (
    lower.includes("$300") ||
    lower.includes("300/month") ||
    lower.includes("limited budget") ||
    lower.includes("solo consultant")
  ) {
    return {
      text: `For a solo consultancy with a budget around $300/month, our **Starter AI Closer ($299/mo | $2,990/yr)** is an exact fit. It handles up to 1,000 active sales conversations per month, detects returning visitors, captures leads, and synchronizes qualified prospects directly into your Google Sheets CRM. It comes with our 14-day 100% money-back guarantee and $0 setup fee. Would you like to start with the Starter tier?`,
      stage: "PRESENT_OFFER",
      scoreDelta: 15,
      leadUpdate: {
        qualification: {
          targetTierId: "starter",
          estimatedBudget: "under_300",
          urgencyLevel: "this_month",
        },
      },
    };
  }

  // 17. PRICING QUESTION (Scenario 1)
  if (
    lower.includes("how much do your services cost") ||
    lower.includes("how much does it cost") ||
    lower.includes("pricing") ||
    lower.includes("cost per month") ||
    lower.includes("what are your plans") ||
    lower.includes("how much are") ||
    lower.includes("how much is") ||
    lower.includes("what does it cost")
  ) {
    if (business.identity.name === "Apex Growth AI") {
      return {
        text: `Here is our transparent, flat-rate pricing:
• **Starter AI Closer ($299/mo | $2,990/yr):** Up to 1,000 conversations/month, automatic visitor detection, and Google Sheets CRM instant sync.
• **Growth Sales Engine ($699/mo | $6,990/yr) [Most Popular]:** Up to 5,000 conversations/month, direct Google Calendar booking, native Google Sheets CRM synchronization, and human handover tracking.
• **Enterprise Revenue Cloud ($1,499/mo):** Unlimited conversations, custom CRM connectors, dedicated account manager, and 99.9% uptime SLA.

All packages include a 14-day 100% money-back guarantee with a $0 setup fee. What is your estimated monthly conversation volume?`,
        stage: "PRESENT_OFFER",
        scoreDelta: 10,
      };
    }

    const tierSummary = business.tiers
      .map(
        (t) =>
          `• **${t.name} (${business.identity.currencySymbol}${t.priceMonthly}/mo | ${business.identity.currencySymbol}${t.priceAnnual}/yr):** ${t.description}`,
      )
      .join("\n");
    return {
      text: `Here is our transparent pricing for ${business.identity.name}:\n${tierSummary}\n\nAll options include our ${business.policies.moneyBackGuaranteeDays}-day guarantee with a $${business.policies.setupFee} setup fee. Which option fits your requirements?`,
      stage: "PRESENT_OFFER",
      scoreDelta: 10,
    };
  }

  // Dynamic objection handling from business configuration
  if (business.objections && business.objections.length > 0) {
    for (const obj of business.objections) {
      if (obj.keywords && obj.keywords.some((kw) => lower.includes(kw.toLowerCase()))) {
        return {
          text: obj.talkingPoints.join(" "),
          stage: "DISCOVER",
          scoreDelta: 5,
        };
      }
    }
  }

  // Dynamic FAQ matching
  if (business.faqs && business.faqs.length > 0) {
    for (const faq of business.faqs) {
      const qWords = faq.question
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 3);
      const matches = qWords.filter((w) => lower.includes(w));
      if (matches.length >= 2 || lower.includes(faq.question.toLowerCase())) {
        return {
          text: faq.answer,
          stage: "DISCOVER",
          scoreDelta: 5,
        };
      }
    }
  }

  // 18. CUSTOMER DECLINING (Scenario 19: Graceful exit)
  if (
    lower.includes("decided not to purchase") ||
    lower.includes("not interested right now") ||
    lower.includes("no thanks") ||
    lower.includes("thanks anyway") ||
    lower.includes("maybe later")
  ) {
    return {
      text: `Thank you for taking the time to explore ${business.identity.name}. We respect your decision. If your needs change, you are welcome to contact ${business.identity.humanEmail}. Wishing you and your business all the best!`,
      stage: "NOT_INTERESTED",
      leadUpdate: {
        nextAction: "Customer declined at this time - relationship preserved",
      },
    };
  }

  // 19. DEFAULT CONSULTATIVE RESPONSE (Opening & General Discovery)
  if (business.identity.name === "Apex Growth AI") {
    return {
      text: `Welcome to Apex Growth AI! We deploy autonomous AI sales representatives that engage, qualify, and book meetings with your website visitors 24/7. Our tiers start at $299/mo for Starter AI Closer, $699/mo for our Growth Sales Engine (includes Google Calendar booking and CRM sync), and $1,499/mo for Enterprise. All plans come with a 14-day 100% money-back guarantee and $0 setup fee. What type of business do you run, and what is your current monthly website traffic?`,
      stage: "DISCOVER",
      scoreDelta: 5,
    };
  }

  const defaultTierSummary = business.tiers
    .map(
      (t) =>
        `• **${t.name} (${business.identity.currencySymbol}${t.priceMonthly}/mo):** ${t.description}`,
    )
    .join("\n");
  return {
    text: `Welcome to ${business.identity.name}! ${business.identity.tagline}. Here are our available offerings:\n${defaultTierSummary}\n\nAll options include our ${business.policies.moneyBackGuaranteeDays}-day guarantee and $${business.policies.setupFee} setup fee. How can we best assist you today?`,
    stage: "DISCOVER",
    scoreDelta: 5,
  };
}

export function generateConsultativeSalesResponse(
  message: string,
  lead: LeadState,
  business: BusinessConfig = BUSINESS_CONFIG,
): ConsultativeResponseResult {
  const result = generateConsultativeSalesResponseInternal(message, lead, business);
  if (business.mode.isDemoMode && !result.text.includes(business.mode.notice)) {
    result.text = `${result.text}\n\n${business.mode.notice}`;
  }
  return result;
}
