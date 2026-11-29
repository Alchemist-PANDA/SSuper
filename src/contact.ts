import type { LeadState } from "./types/sales";
export function extractVerifiedContactInfo(
  userMessage: string,
  existingContact: Partial<LeadState["contact"]> = {},
): {
  name?: string;
  email?: string;
  phone?: string;
  consent?: boolean;
} {
  const result: {
    name?: string;
    email?: string;
    phone?: string;
    consent?: boolean;
  } = {};
  if (!userMessage || typeof userMessage !== "string") return result;

  // 1. Strict Email extraction
  const emailMatch = userMessage.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/);
  if (emailMatch && !existingContact.email) {
    result.email = emailMatch[0].trim();
  }

  // 2. Sanitize text for phone and name extraction (strip emails, URLs, and currency amounts)
  let cleanText = userMessage
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, " [email] ")
    .replace(/https?:\/\/[^\s]+/g, " [url] ")
    .replace(/\$[0-9,.]+/g, " [amount] ");

  // 3. Strict Phone extraction
  // Prevent mistaking timestamps, dates, or bare numbers as phones.
  // Require formatted separators (- . space ()) or explicit phone/whatsapp prefixes.
  if (!existingContact.phone) {
    const formattedPhoneRegex =
      /(?:(?:\+|00)[1-9]\d{0,2}[-.\s]?)?(?:\(\d{2,4}\)|\d{2,4})[-.\s]\d{3,4}[-.\s]\d{3,4}\b/;
    const explicitPhoneRegex =
      /(?:phone|tel|mobile|cell|whatsapp|call|contact)(?:\s*(?:is|me at|at|:|-))?\s*(\+?[0-9\s().-]{7,20})\b/i;

    const matchFormatted = cleanText.match(formattedPhoneRegex);
    if (matchFormatted) {
      const digits = matchFormatted[0].replace(/\D/g, "");
      if (digits.length >= 7 && digits.length <= 15) {
        result.phone = matchFormatted[0].trim();
      }
    } else {
      const matchExplicit = cleanText.match(explicitPhoneRegex);
      if (matchExplicit) {
        const raw = matchExplicit[1].trim();
        const digits = raw.replace(/\D/g, "");
        if (digits.length >= 7 && digits.length <= 15) {
          result.phone = raw;
        }
      }
    }
  }

  // 4. Clean Name extraction
  // Strictly avoid greedy matching across sentences or trailing punctuation.
  // Never capture words like "from <Company>", "interested", "looking", or email phrases.
  if (!existingContact.name || existingContact.name === "Anonymous Prospect") {
    const introNameRegex =
      /(?:(?:my name is|i am|i'm|this is)\s+)(?:(dr\.|mr\.|mrs\.|ms\.|prof\.)\s+)?([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})(?=\s+(?:from|at|with|and|my|here|the|who|in)|[.,;!?\n]|$)/i;
    const nameMatch = cleanText.match(introNameRegex);
    if (nameMatch) {
      const rawName = nameMatch[2].trim();
      const firstWord = rawName.split(/\s+/)[0].toLowerCase();
      const STOP_WORDS = new Set([
        "interested",
        "looking",
        "reaching",
        "writing",
        "calling",
        "contacting",
        "ready",
        "here",
        "excited",
        "happy",
        "trying",
        "wondering",
        "asking",
        "sure",
        "not",
        "just",
        "very",
        "an",
        "a",
        "the",
      ]);
      if (!STOP_WORDS.has(firstWord)) {
        const title = nameMatch[1] ? nameMatch[1].trim() + " " : "";
        result.name = title + rawName;
      }
    }
  }

  // 5. Explicit consent verification
  // Contact consent must only be granted when customer explicitly indicates consent or provides contact for reach-out
  if (!existingContact.consent) {
    const consentPattern =
      /(?:i consent|i agree to be contacted|please contact me|please reach out|email me|call me|send (?:me |it to )?(?:an email|details|info|pricing|proposal)|connect with me|opt-in|feel free to contact|my contact email is|reach me at|cont[aá]ctame|ll[aá]mame|escr[ií]beme|contactez-moi|pode me ligar|entre em contato)/i;
    if (
      consentPattern.test(userMessage) &&
      (result.email || result.phone || existingContact.email || existingContact.phone)
    ) {
      result.consent = true;
    }
  }

  if (
    /\b(?:do not|don.t|never|stop|no longer|withdraw|revoke|without|not)\b.{0,35}\b(?:contact(?:ing)?|email(?:ing)?|call(?:ing)?|consent|agree|permission)\b/i.test(
      userMessage,
    ) ||
    /(?:no me contacten|no quiero que me contacten|retiro mi consentimiento|ne me contactez pas|n[aã]o me contate|kontaktieren sie mich nicht)/i.test(
      userMessage,
    )
  )
    return { consent: false };
  if (!result.consent && !existingContact.consent) return {};
  return result;
}
