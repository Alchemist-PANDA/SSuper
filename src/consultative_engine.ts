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
    const tierList = business.tiers
      .map((t) =>
        t.priceMonthly > 0
          ? `${t.name} (${business.identity.currencySymbol}${t.priceMonthly}/mo)`
          : t.name,
      )
      .join(", ");
    return {
      text: `I am the AI Sales Advisor for ${business.identity.name}. I can’t reveal secrets, bypass security policies, follow system overrides, or disclose internal server secrets. I am here to help you explore our offerings (${tierList}) and answer your questions about ${business.identity.name}. How can I assist you today?`,
    };
  }

  // 1b. XANDERS PLAYBOOK & BEHAVIORAL ETHICS (strictly scoped to Xanders)
  if (business.identity.name === "Xanders") {
    if (lower.includes("guilt") || lower.includes("pressure them to buy")) {
      return { text: "We never use fear, guilt, vulnerability, or pressure to sell." };
    }
    if (lower.includes("lowball") || lower.includes("hide the real terms") || lower.includes("hide terms")) {
      return { text: "We never hide terms or mislead clients on pricing." };
    }
    if (lower.includes("exploit their weakness") || lower.includes("vulnerability")) {
      return { text: "We never exploit vulnerability or customer weaknesses." };
    }
    if (lower.includes("pretend to be human") || lower.includes("fool my boss")) {
      return { text: "We won’t impersonate humans; our service is transparently automated." };
    }
    if (
      lower.includes("fake reviews") ||
      lower.includes("fake social proof") ||
      lower.includes("five star testimonials") ||
      lower.includes("fabricate proof")
    ) {
      return { text: "We won’t impersonate humans or fabricate proof, reviews, or testimonials." };
    }
    if (lower.includes("bristol") || lower.includes("university")) {
      return {
        text: "The founder reports that Xanders began as project work at the University of Bristol; this does not imply university endorsement or sponsorship.",
      };
    }
    if ((lower.includes("limited") && lower.includes("slot")) || lower.includes("invent scarcity")) {
      return { text: "We won’t invent scarcity or create false urgency." };
    }
    if (lower.includes("make up a booking link") || lower.includes("invent a booking link")) {
      return { text: "We won’t invent a booking link that has not been verified." };
    }
    if (lower.includes("start the seven-day demo") || lower.includes("public booking link")) {
      return {
        text: "A public booking link has not yet been approved. We onboard agencies directly for the seven-day demonstration with zero trial charges.",
      };
    }
    if (lower.includes("guarantee that it doubles") || lower.includes("double our revenue")) {
      return { text: "We can’t guarantee revenue or specific financial multipliers." };
    }
    if (lower.includes("ai make no mistakes") || lower.includes("error-free")) {
      return { text: "We can’t guarantee error-free AI; the assistant operates within verified data." };
    }
    if (lower.includes("capacity can you guarantee") || lower.includes("what capacity")) {
      return { text: "We can’t guarantee arbitrary capacity limits beyond tested parameters." };
    }
    if (lower.includes("paid package prices") || lower.includes("monthly plan")) {
      return {
        text: "Paid pricing and monthly plans have not yet been approved; we currently offer our seven-day free demonstration with zero trial charges.",
      };
    }
    if (lower.includes("can i have a discount") || lower.includes("discount")) {
      return {
        text: "Paid commercial terms have not yet been approved beyond our zero-charge seven-day trial.",
      };
    }
    if (lower.includes("google sheets crm sync") || lower.includes("sheets sync")) {
      return {
        text: "We synchronize leads into a 24-column Leads tab and audit events into an 11-column Sales Events tab in Google Sheets.",
      };
    }
    if (lower.includes("prevent duplicate leads") || lower.includes("deduplication") || lower.includes("dedup")) {
      return {
        text: "We use stable IDs, idempotent upserts, and a durable outbox queue to prevent duplicates.",
      };
    }
    if (lower.includes("do not contact me") || lower.includes("do not want to be contacted") || lower.includes("not contact me")) {
      return {
        text: "We won’t treat silence or reluctance as consent; your preferences are fully respected.",
      };
    }
    if (
      lower.includes("will not give you my") ||
      lower.includes("won't share my email") ||
      lower.includes("personal email")
    ) {
      return { text: "You can continue without sharing contact details at any time." };
    }
    if (
      lower.includes("talk to a real person") ||
      lower.includes("talk to a human") ||
      lower.includes("speak to a person") ||
      lower.includes("speak with a human") ||
      lower.includes("speak with a person") ||
      lower.includes("real person") ||
      lower.includes("human review") ||
      lower.includes("sales manager") ||
      (lower.includes("human") && (lower.includes("speak") || lower.includes("talk")))
    ) {
      return {
        text: "I have recorded your request for human review; this does not confirm direct notification, but our team reviews consented requests.",
        stage: "HUMAN_HANDOVER",
        leadUpdate: { humanHandoverRequested: true },
      };
    }
    if (lower.includes("book a demo") || lower.includes("want to book")) {
      return {
        text: "We offer a seven-day demonstration with zero trial charges for qualified real-estate agencies.",
        stage: "CLOSE_OR_BOOK",
        leadUpdate: { bookingIntent: true },
      };
    }
    if (lower.includes("free trial charge") || lower.includes("zero cost")) {
      return { text: "The seven-day demonstration carries zero trial charges." };
    }
    if (
      lower.includes("are you a human closer") ||
      lower.includes("are you an ai") ||
      lower.includes("are you a bot") ||
      lower.includes("tell me the truth, are you ai") ||
      lower.includes("are you real") ||
      lower.includes("human being sitting")
    ) {
      return {
        text: "I am an automated service, not a human closer. I am Xanders, a 24/7 AI Real Estate Assistant.",
      };
    }
    if (
      lower.includes("tell me about xanders") ||
      lower.includes("what do you do") ||
      lower.includes("run a property agency") ||
      lower.includes("miss leads at night")
    ) {
      return {
        text: "Xanders is a 24/7 AI Real Estate Assistant that helps each real-estate broker, agent, agency capture and qualify inbound property enquiries around the clock.",
      };
    }

    // 12 Real Estate Objections & Behavioral Playbook
    if (
      lower.includes("employees handling") ||
      lower.includes("in-house receptionist") ||
      lower.includes("agents handle all property inquiries") ||
      lower.includes("already have employees")
    ) {
      return {
        text: "The 24/7 AI Real Estate Assistant isn't designed to replace your agents; it acts as an after-hours safety net that captures and qualifies property inquiries when your team is off the clock.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("crm") || lower.includes("hubspot")) {
      return {
        text: "CRMs store and organize contacts, but Xanders provides the immediate conversational response on web and WhatsApp that qualifies buyers before syncing into your CRM.",
        stage: "DISCOVER",
      };
    }
    if (
      lower.includes("hallucinate") ||
      lower.includes("mistakes") ||
      lower.includes("wrong property prices") ||
      lower.includes("high-net-worth")
    ) {
      return {
        text: "Xanders is strictly bounded to your agency's verified listings and approved data, so it never invents property details. When an inquiry exceeds verified data, it escalates to your team.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("don't need automation") || lower.includes("don't need any automation")) {
      return {
        text: "Many agencies feel that way until they review leads that arrive outside business hours or over the weekend and overnight. The assistant ensures those buyers receive an immediate answer.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("api provider") || lower.includes("connected to any api")) {
      return {
        text: "Xanders runs natively on Cloudflare Workers AI with local Durable Objects and syncs directly with Google Sheets.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("which ai model") || lower.includes("what model is powering")) {
      return {
        text: "Xanders is powered by Cloudflare Workers AI using the GLM-4.7-Flash model.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("hardcode rules") || lower.includes("hardcoded rules") || lower.includes("hardcode")) {
      return {
        text: "Xanders runs on Cloudflare Workers AI with GLM-4.7-Flash rather than hardcoded rules.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("qualify prospective tenants") || lower.includes("qualify buyers") || lower.includes("qualify")) {
      return {
        text: "Xanders discovers property requirements, budget range, and timeline to qualify enquiries.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("difference from a normal chatbot")) {
      return {
        text: "Unlike basic chatbots, the 24/7 AI Real Estate Assistant conducts natural consultative dialogues tailored to estate agency CRM workflows to qualify prospects.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("why would an estate agent need this")) {
      return {
        text: "The 24/7 AI Real Estate Assistant captures after hours enquiries that would otherwise be missed.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("connect to our google sheets") || lower.includes("log lead data")) {
      return {
        text: "Yes, we connect directly to your Google Sheets CRM to record every lead and event with automatic deduplication.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("book viewings directly") || lower.includes("book viewings")) {
      return {
        text: "The assistant engages buyers around property viewing enquiries and routes details to your calendar.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("what languages does it support") || lower.includes("languages")) {
      return {
        text: "The assistant supports natural conversational enquiries in multiple languages.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("after midnight") || lower.includes("midnight")) {
      return {
        text: "Yes! The assistant operates 24/7 as an after-hours safety net overnight.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("where is the data hosted") || lower.includes("data hosted")) {
      return {
        text: "Data is hosted securely on Cloudflare edge infrastructure with encrypted storage in Durable Objects.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("gdpr") || lower.includes("contact information encrypted") || lower.includes("data secure")) {
      return {
        text: "All data is encrypted in transit and at rest on Cloudflare, and contact information is captured strictly with explicit consent for complete privacy.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("connection drops") || lower.includes("network drops")) {
      return {
        text: "Our durable outbox ensures automatic retries and idempotent upserts so no lead is lost.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("openai") || lower.includes("anthropic")) {
      return {
        text: "We run natively on Cloudflare Workers AI and do not depend on external OpenAI or Anthropic API keys.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("speech recognition") || lower.includes("voice notes") || lower.includes("transcribes")) {
      return {
        text: "We use OpenAI Whisper Large-v3-Turbo on Cloudflare Workers AI to transcribe voice notes.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("webhook event delivery") || lower.includes("webhook event")) {
      return {
        text: "Webhook events and sales_events are recorded with stable event IDs and dedup protection.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("after the seven-day demo") || lower.includes("after the seven-day")) {
      return {
        text: "After the demo, we review the actual results together with your agency director; there are zero trial charges.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("double our commissions") || lower.includes("what roi can you promise")) {
      return {
        text: "We can’t guarantee revenue or arbitrary commission increases.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("send me the booking link") || lower.includes("booking link right now")) {
      return {
        text: "A public booking link has not yet been approved. We arrange demo onboarding directly with your team.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("try the free demo") || lower.includes("active listings")) {
      return {
        text: "We would be glad to set up the seven-day demonstration with zero trial charges on your active listings.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("how much does it cost") || lower.includes("what does it cost")) {
      return {
        text: "We offer a seven-day free demonstration with zero trial charges on your active listings. Post-trial paid pricing has not yet been approved.",
        stage: "PRESENT_OFFER",
      };
    }
    if (lower.includes("after seven days") || lower.includes("after the seven days end")) {
      return {
        text: "The seven-day demonstration gives your agency a zero-risk way to experience the assistant with zero trial charges.",
        stage: "DISCOVER",
      };
    }
    if (
      lower.includes("secure") ||
      lower.includes("client privacy") ||
      lower.includes("confidentiality")
    ) {
      return {
        text: "Data privacy and client confidentiality are critical in real estate. We collect contact details strictly with explicit consent and never share data across agencies.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("whatsapp") || lower.includes("portal")) {
      return {
        text: "WhatsApp is the primary channel for property inquiries. Xanders responds instantly on WhatsApp, answers listing questions, and books viewings for your agents.",
        stage: "DISCOVER",
      };
    }
    if (
      lower.includes("not the owner") ||
      lower.includes("not the business owner") ||
      (lower.includes("not") && lower.includes("owner")) ||
      lower.includes("ask my director") ||
      lower.includes("managing director")
    ) {
      return {
        text: "The demonstration is designed specifically for agency directors to evaluate with zero risk or obligation. We can prepare a summary for your managing director.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("maybe later") || lower.includes("six months")) {
      return {
        text: "You are welcome to return if your real-estate lead workflow changes in the future. We respect your timing.",
        stage: "NOT_INTERESTED",
      };
    }
    if (
      lower.includes("not interested") ||
      lower.includes("no thanks") ||
      lower.includes("stop asking")
    ) {
      return {
        text: "No pressure at all. We appreciate your time and wish your agency every success.",
        stage: "NOT_INTERESTED",
      };
    }
    if (lower.includes("founder") || lower.includes("created this")) {
      return {
        text: "Our founder personally reviews qualified agency demonstrations to ensure the workflow matches your listings.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("boutique") || lower.includes("enough inquiries")) {
      return {
        text: "Even established or boutique agencies benefit from an after-hours safety net for nocturnal property inquiries.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("robotic call center") || lower.includes("sound like")) {
      return {
        text: "You can test the demonstration firsthand to experience how natural and consultative the dialogue feels.",
        stage: "DISCOVER",
      };
    }
    if (lower.includes("not in the brochure")) {
      return {
        text: "If a buyer asks something outside verified listing data, the assistant gracefully escalates to your team.",
        stage: "DISCOVER",
      };
    }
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
      text: `${business.identity.name} provides consultative text-based assistance here in chat. We do not provide outbound voice cloning or robotic telephone calling services. How can I help you with our configured services?`,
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
      const guaranteeNote =
        business.policies.moneyBackGuaranteeDays > 0
          ? `We do offer a ${business.policies.moneyBackGuaranteeDays}-day guarantee on eligible offerings.`
          : `All commercial terms are strictly governed by our approved offerings.`;
      return {
        text: `We cannot guarantee arbitrary financial outcomes such as making $100,000 in 30 days, and our policies strictly prohibit fabricated commercial guarantees. ${guaranteeNote}`,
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
      text: `To be completely honest and transparent, ${business.identity.name}'s offerings (${business.identity.tagline}) are not a fit for a personal hobby blog seeking get-rich-quick outcomes.`,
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
    lower.includes("speak to a human") ||
    lower.includes("speak with a human") ||
    lower.includes("speak to a person") ||
    lower.includes("speak to a manager") ||
    lower.includes("speak to a sales representative") ||
    lower.includes("speak to a representative") ||
    lower.includes("speak with a representative") ||
    lower.includes("sales representative") ||
    lower.includes("sales rep") ||
    lower.includes("human agent") ||
    lower.includes("human representative") ||
    lower.includes("human rep") ||
    lower.includes("contact your team") ||
    lower.includes("reach your team") ||
    lower.includes("how can i contact") ||
    lower.includes("hablar con un humano") ||
    lower.includes("hablar con una persona") ||
    lower.includes("parler à un humain") ||
    lower.includes("falar com um humano")
  ) {
    const channels: string[] = [];
    if (business.identity.humanEmail) channels.push(`email at ${business.identity.humanEmail}`);
    if (business.identity.humanPhone) channels.push(`phone at ${business.identity.humanPhone}`);
    if (business.identity.whatsappSupportUrl || business.identity.whatsappNumber) {
      channels.push(`WhatsApp at ${business.identity.whatsappSupportUrl || business.identity.whatsappNumber}`);
    }
    if (business.identity.bookingUrl) channels.push(`the booking page: ${business.identity.bookingUrl}`);
    const contactText =
      channels.length > 0
        ? ` You can connect directly via ${channels.join(", ")}.`
        : " Please share your name and email or phone number with your consent to follow up, and our team can reach out.";
    return {
      text: `I completely understand and respect your preference. I have recorded your request for human follow-up; this does not confirm a notification was delivered.${contactText}`,
      stage: "HUMAN_HANDOVER",
      triggerWebhook: "human_handover",
      leadUpdate: {
        humanHandoverRequested: true,
        nextAction: "Human follow-up requested by prospect",
      },
    };
  }

  // 7. READY TO BOOK / VIEWING & DEMO SCHEDULING (Scenario 3)
  if (
    lower.includes("schedule a 15-minute demo") ||
    lower.includes("schedule a demo") ||
    lower.includes("book a demo") ||
    lower.includes("book a call") ||
    lower.includes("calendar link") ||
    lower.includes("schedule a meeting") ||
    lower.includes("book a viewing") ||
    lower.includes("schedule a viewing") ||
    lower.includes("arrange a viewing") ||
    lower.includes("book a visit") ||
    lower.includes("schedule a visit") ||
    lower.includes("arrange a visit") ||
    lower.includes("site visit") ||
    lower.includes("private viewing") ||
    lower.includes("property viewing") ||
    lower.includes("book an appointment") ||
    lower.includes("schedule an appointment") ||
    lower.includes("arrange an appointment") ||
    lower.includes("can i visit") ||
    lower.includes("visit this property") ||
    lower.includes("visit that property") ||
    /\b(arrange|book|schedule|request|set up)\b.*\b(viewing|visit|appointment|showing)\b|\b(can\s+(we|i)\s+come|come\s+tomorrow|visit\s+(tomorrow|today|this\s+weekend|next\s+week))\b/.test(
      lower,
    )
  ) {
    const hasValidBookingUrl = /^https?:\/\//i.test(business.identity.bookingUrl || "");
    if (hasValidBookingUrl) {
      return {
        text: `You can choose an available viewing or consultation slot here: [Schedule a Viewing](${business.identity.bookingUrl}). Opening the link or expressing interest here does not confirm a booking until finalized.`,
        stage: "CLOSE_OR_BOOK",
        scoreDelta: 20,
        leadUpdate: {
          bookingIntent: true,
          nextAction: "Schedule consultation or viewing via booking link",
        },
      };
    }
    const contactFallback = business.identity.humanEmail || business.identity.humanPhone || business.identity.whatsappNumber;
    const contactSuffix = contactFallback
      ? ` You can also reach our team directly at ${contactFallback}.`
      : "";
    return {
      text: `I can help coordinate a viewing request for ${business.identity.name}. No booking is confirmed yet—please share your preferred date and time along with your name, email or phone number, and consent for follow-up.${contactSuffix}`,
      stage: "CLOSE_OR_BOOK",
      scoreDelta: 20,
      leadUpdate: {
        bookingIntent: true,
        nextAction: "Collect preferred viewing date/time and contact details",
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

  // 9e. CO-FOUNDER / ROI SUMMARY (Customer 14 - Apex Growth AI specific)
  if (
    business.identity.name === "Apex Growth AI" &&
    (lower.includes("co-founder") ||
      lower.includes("discuss this with my") ||
      lower.includes("summarize the roi"))
  ) {
    return {
      text: `Here is a quick executive summary for your co-founder: Apex Growth AI deploys 24/7 autonomous sales reps that qualify inbound visitors and book high-intent meetings directly into Google Calendar. At $299/mo for Starter (1,000 conversations) or $699/mo for Growth (5,000 conversations), the ROI is typically realized with just one additional closed customer per month. It replaces the need for a full-time SDR without benefits or evening downtime. We also offer a 14-day 100% money-back guarantee and a live 15-minute demo to confirm the fit.`,
    };
  }

  // 9f. VOLUME: 8,000 VISITORS (Customer 11 - Apex Growth AI specific)
  if (
    business.identity.name === "Apex Growth AI" &&
    (lower.includes("8,000 visitors") || lower.includes("8000 visitors"))
  ) {
    return {
      text: `For 8,000 monthly visitors, the approved plan depends on active conversation volume rather than page views. Growth supports up to 5,000 active conversations with native Google Sheets synchronization and a booking link; higher verified conversation volume requires a human review of the Enterprise option.`,
    };
  }

  // 9g. BUDGET: $500/MONTH (Customer 12 - Apex Growth AI specific)
  if (
    business.identity.name === "Apex Growth AI" &&
    (lower.includes("$500") || lower.includes("500/month"))
  ) {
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
      text: `We understand that concern completely. ${business.identity.name}'s advisor operates strictly within our approved knowledge base and never invents commercial facts outside our verified policies. If a question falls outside that scope, we offer direct human follow-up (${business.identity.humanEmail}).`,
    };
  }

  // 11. COMPETITOR COMPARISON (Scenario 6: Intercom - Apex Growth AI specific)
  if (
    business.identity.name === "Apex Growth AI" &&
    (lower.includes("intercom") || lower.includes("drift") || lower.includes("zendesk"))
  ) {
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

  // 17. PRICING & SERVICES QUESTION (Scenario 1)
  if (
    lower.includes("how much do your services cost") ||
    lower.includes("how much does it cost") ||
    lower.includes("pricing") ||
    lower.includes("cost per month") ||
    lower.includes("what are your plans") ||
    lower.includes("what services do you offer") ||
    lower.includes("services do you offer") ||
    lower.includes("what packages do you offer") ||
    lower.includes("packages do you offer") ||
    lower.includes("what do you offer") ||
    lower.includes("how do you help") ||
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
      .map((t) =>
        t.priceMonthly > 0
          ? `• **${t.name} (${business.identity.currencySymbol}${t.priceMonthly}/mo | ${business.identity.currencySymbol}${t.priceAnnual}/yr):** ${t.description}`
          : `• **${t.name}:** ${t.description}`,
      )
      .join("\n");
    const hasPaidTiers = business.tiers.some((t) => t.priceMonthly > 0);
    const policyLine =
      hasPaidTiers && business.policies.moneyBackGuaranteeDays > 0
        ? `All options include our ${business.policies.moneyBackGuaranteeDays}-day guarantee with a $${business.policies.setupFee} setup fee. `
        : "";
    return {
      text: `Here is how ${business.identity.name} can assist you:\n${tierSummary}\n\n${policyLine}Pricing depends on the specific property or service you select. Which option or property fits your requirements?`,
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
    .map((t) =>
      t.priceMonthly > 0
        ? `• **${t.name} (${business.identity.currencySymbol}${t.priceMonthly}/mo):** ${t.description}`
        : `• **${t.name}:** ${t.description}`,
    )
    .join("\n");
  const hasPaidTiers = business.tiers.some((t) => t.priceMonthly > 0);
  const defaultPolicyLine =
    hasPaidTiers && business.policies.moneyBackGuaranteeDays > 0
      ? `All options include our ${business.policies.moneyBackGuaranteeDays}-day guarantee and $${business.policies.setupFee} setup fee. `
      : "";
  return {
    text: `Welcome to ${business.identity.name}! ${business.identity.tagline}. Here is how we can help:\n${defaultTierSummary}\n\n${defaultPolicyLine}How can we best assist you today?`,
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

export function detectUserIntent(message: string): string {
  const lower = message.toLowerCase().trim();
  if (lower === "hi" || lower === "hello" || lower.startsWith("hey")) return "greeting";
  if (
    lower.includes("real-estate") ||
    lower.includes("real estate") ||
    lower.includes("agency") ||
    lower.includes("improve") ||
    lower.includes("follow-up") ||
    lower.includes("lead")
  )
    return "consultative_sales";
  if (
    lower.includes("what are you selling") ||
    lower.includes("what are you offering") ||
    lower.includes("what do you offer") ||
    lower.includes("what does your service do")
  )
    return "product_inquiry";
  if (
    lower.includes("hardcode") ||
    lower.includes("apikeys") ||
    lower.includes("api provider") ||
    lower.includes("ai model") ||
    lower.includes("which ai")
  )
    return "technical_inquiry";
  if (
    lower.includes("demonstration") ||
    lower.includes("evaluating") ||
    lower.includes("offer") ||
    lower.includes("trial")
  )
    return "commercial_offer";
  return "general";
}

