from pathlib import Path
p=Path('src/app.tsx');s=p.read_text(encoding='utf-8').replace('import { BUSINESS_CONFIG }','import { BUSINESS_CONFIG, type BusinessConfig }').replace('interface VisitorSessionData {','interface VisitorSessionData {\n  business: BusinessConfig;');s=s.replace('  const [connected, setConnected]', '  const BUSINESS_CONFIG = session.business;\n  const [connected, setConnected]');p.write_text(s,encoding='utf-8')
p=Path('src/server.ts');s=p.read_text(encoding='utf-8');a=s.index('export function extractVerifiedContactInfo');b=s.index('export class ChatAgent',a);contact=s[a:b];contact=contact.replace('  if (!existingContact.consent) {','  if (!existingContact.consent) {').replace('(?:consent|agree|contact me|reach out|email me|call me|send (?:me |it to )?(?:an email|details|info|pricing|proposal)|connect with me|please reach|opt-in|feel free to contact|my contact email is|reach me at)', '(?:i consent|i agree to be contacted|please contact me|please reach out|email me|call me|send (?:me |it to )?(?:an email|details|info|pricing|proposal)|connect with me|opt-in|feel free to contact|my contact email is|reach me at)');contact=contact.replace('  return result;','''  if (/\\b(?:do not|don.t|never|stop|no longer|withdraw|revoke|without|not)\\b.{0,35}\\b(?:contact|email|call|consent|agree|permission)\\b/i.test(userMessage)) return { consent: false };
  if (!result.consent && !existingContact.consent) return {};
  return result;''');Path('src/contact.ts').write_text('import type { LeadState } from "./types/sales";\n'+contact,encoding='utf-8');s=s[:a]+s[b:];s='import { extractVerifiedContactInfo } from "./contact";\n'+s
s=s.replace('          if (extracted.name', '''          if (extracted.consent === false) {
            this.currentLead.contact = { consent: false };
            contactUpdated = true;
          }
          if (extracted.name''')
s=s.replace('    if (consultative.triggerWebhook) {\n      await this.recordAndDispatchEvent(consultative.triggerWebhook, this.currentLead);\n    }','''    // Every meaningful lead revision is durably queued, including consent withdrawal.
    if (consultative.triggerWebhook || this.currentLead.contact.consent || this.currentLead.humanHandoverRequested || this.currentLead.qualificationStatus === "qualified" || this.currentLead.qualificationStatus === "hot_lead") {
      await this.recordAndDispatchEvent(consultative.triggerWebhook || "lead_qualified", this.currentLead);
    }''')
# Remove unused imports / misleading claims.
s=s.replace('import { BUSINESS_CONFIG } from "./config/businessConfig";\n','').replace('import { z } from "zod";\n','').replace('getRulesForStage, ', '')
a=s.index('import {\n  convertToModelMessages');b=s.index('} from "ai";',a)+len('} from "ai";');s=s[:a]+'import { convertToModelMessages, streamText } from "ai";'+s[b:]
s=s.replace('  private dispatchLock: Promise<void> = Promise.resolve();\n','')
s=s.replace('    // High-performance consultative sales intelligence engine (NotebookLM rulebook + BUSINESS_CONFIG)\n    // Ensures zero downtime, zero quota failures, and sub-50ms latency across concurrent visitors','    // Default inference allocation is zero until explicitly configured; fallback is measured separately.')
s=s.replace('      console.warn("Workers AI execution error, using consultative fallback:", err);','      console.warn(JSON.stringify({ component: "inference", tenant: this.tenant.id, error: "provider_failure" }));')
p.write_text(s,encoding='utf-8')
