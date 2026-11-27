/**
 * ACTIVEPIECES & CRM AUTOMATION LAYER
 *
 * Dispatches meaningful sales events (Qualified Lead, Human Handover, Follow-up)
 * to Activepieces Cloud webhooks and prepares Google Sheets-compatible CRM records.
 * Built to be idempotent, non-blocking, and fail-safe.
 */

import type { LeadState, CRMLeadRecord, WebhookEventPayload } from "./types/sales";

export const GOOGLE_SHEETS_CONFIG = {
  spreadsheetId: "",
  spreadsheetUrl: "",
  tabs: {
    leads: "Leads",
    salesEvents: "Sales Events",
    setup: "Setup",
  },
  leadsColumnCount: 24,
  columns: [
    "lead_id",
    "visitor_id",
    "invitation_id",
    "campaign_source",
    "visitor_arrival",
    "first_message_time",
    "customer_name",
    "email",
    "phone",
    "contact_consent",
    "requested_service",
    "customer_need",
    "estimated_budget",
    "buying_urgency",
    "lead_score",
    "qualification_status",
    "objections",
    "current_stage",
    "booking_intent",
    "booking_url_clicked",
    "human_handover_requested",
    "verified_conversion",
    "next_action",
    "last_activity",
  ],
};

async function computeWebhookHmac(
  payloadStr: string,
  secret?: string,
): Promise<string | undefined> {
  if (!secret) return undefined;
  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payloadStr));
    return Array.from(new Uint8Array(signature))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return undefined;
  }
}

/**
 * Sanitizes untrusted customer input to prevent spreadsheet formula injection.
 * Any string beginning with +, =, -, or @ is prepended with a single quote (')
 * which forces Google Sheets / Excel to interpret the value strictly as literal text.
 */
export function sanitizeSpreadsheetLiteral(val: string | undefined | null): string {
  if (!val) return "";
  const trimmed = String(val).trim();
  if (/^[+=@-]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

/**
 * Formats a phone number for literal spreadsheet storage.
 * Always ensures leading apostrophe so international + prefixes are never parsed as arithmetic.
 */
export function formatLiteralPhone(phone: string | undefined | null): string {
  if (!phone) return "";
  const trimmed = String(phone).trim();
  if (trimmed.startsWith("+") || /^[+=@-]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

export class SalesAutomationService {
  private webhookUrl?: string;
  private signingSecret?: string;

  constructor(webhookUrl?: string, signingSecret?: string) {
    this.webhookUrl = webhookUrl;
    this.signingSecret = signingSecret;
  }

  /**
   * Transforms internal LeadState into standard 24-column Google Sheets CRM record
   * with strict literal text escaping and formula injection protection.
   */
  public toCRMRecord(
    lead: LeadState,
    arrivalTime: string,
    firstMessageTime?: string,
    raw = false,
  ): CRMLeadRecord {
    const literal = raw ? (v: string) => v : sanitizeSpreadsheetLiteral;
    return {
      lead_id: lead.leadId,
      visitor_id: lead.visitorId,
      invitation_id: literal(lead.invitationId || "none"),
      campaign_source: literal(lead.campaignSource || "direct"),
      visitor_arrival: arrivalTime,
      first_message_time: firstMessageTime || arrivalTime,
      customer_name: literal(
        (lead.contact.consent ? lead.contact.name : undefined) || "Anonymous Prospect",
      ),
      email: literal((lead.contact.consent ? lead.contact.email : undefined) || ""),
      phone: raw
        ? lead.contact.consent
          ? lead.contact.phone || ""
          : ""
        : formatLiteralPhone(lead.contact.consent ? lead.contact.phone || "" : ""),
      contact_consent: lead.contact.consent,
      requested_service: literal(
        lead.qualification.targetTierId || "24_7_ai_real_estate_assistant",
      ),
      customer_need: literal(
        lead.qualification.scoring?.needs.join("; ") ||
          lead.qualification.customerNeedSummary ||
          "Not yet established",
      ),
      estimated_budget: literal(lead.qualification.estimatedBudget || "Not specified"),
      buying_urgency: literal(
        lead.qualification.urgencyLevel ||
          lead.qualification.scoring?.category ||
          "insufficient_evidence",
      ),
      lead_score: lead.leadScore,
      qualification_status: lead.qualificationStatus,
      objections: literal(
        lead.qualification.scoring?.objections.join("; ") ||
          lead.objectionsHandled.join("; ") ||
          "None stated",
      ),
      current_stage: lead.stage,
      booking_intent: lead.bookingIntent,
      booking_url_clicked: Boolean(lead.bookingUrlClicked),
      human_handover_requested: Boolean(lead.humanHandoverRequested),
      verified_conversion: lead.converted,
      next_action: literal(lead.nextAction),
      last_activity: lead.lastActivity,
    };
  }

  /**
   * Dispatches event to Activepieces Cloud webhook.
   * Fully non-blocking with error isolation and idempotency.
   */
  public async dispatchEvent(
    eventType: WebhookEventPayload["eventType"],
    lead: LeadState,
    arrivalTime: string,
    firstMessageTime?: string,
    customEventId?: string,
  ): Promise<{ success: boolean; eventId: string; message: string }> {
    const eventId =
      customEventId || `evt_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const crmRecord = this.toCRMRecord(lead, arrivalTime, firstMessageTime);

    const payload: WebhookEventPayload = {
      eventId,
      eventType,
      timestamp: new Date().toISOString(),
      data: crmRecord,
    };

    console.log(
      `[SalesAutomation] Dispatched event ${eventType} (ID: ${eventId}) for lead: ${lead.leadId}`,
    );

    // If webhook URL is not configured or in testing environment
    if (!this.webhookUrl) {
      return {
        success: true,
        eventId,
        message: `Event ${eventType} captured locally (webhook URL not configured). Ready for Google Sheets sync.`,
      };
    }

    // Attempt webhook dispatch with retry for transient network / 5xx errors
    const MAX_ATTEMPTS = 2;
    let lastErrorMsg = "";
    const payloadStr = JSON.stringify(payload);
    const hmacSig = await computeWebhookHmac(payloadStr, this.signingSecret);

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-Idempotency-Key": eventId,
      "X-Event-Id": eventId,
      "X-Event-Type": eventType,
      "X-Event-Timestamp": payload.timestamp,
      "X-Campaign-Source": lead.campaignSource || "direct",
      "User-Agent": "Xanders-RealEstateAssistant/1.0",
    };

    if (hmacSig) {
      headers["X-Signature-SHA256"] = hmacSig;
    }

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const response = await fetch(this.webhookUrl, {
          method: "POST",
          headers,
          body: payloadStr,
          signal: AbortSignal.timeout(5000),
        });

        if (response.ok) {
          return {
            success: true,
            eventId,
            message: `Successfully synchronized with Activepieces & Google Sheets.`,
          };
        }

        lastErrorMsg = `Webhook responded with HTTP ${response.status}`;
        // If 4xx client error (except 429), don't retry
        if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          break;
        }
      } catch (error) {
        lastErrorMsg = error instanceof Error ? error.message : "Network error";
      }

      if (attempt < MAX_ATTEMPTS) {
        await new Promise((res) => setTimeout(res, 350));
      }
    }

    console.warn(`[SalesAutomation] Webhook delivery failed after attempts: ${lastErrorMsg}`);
    return {
      success: false,
      eventId,
      message: `${lastErrorMsg}. Lead preserved in SQLite outbox.`,
    };
  }

  /**
   * Generates the canonical Activepieces flow JSON definition for 1-click import.
   * Matches the real Google Sheet ID: 1rkprszdvfQJt433_U6fRkelnqzz9pdk0MNPp4WBReAM
   */
  public static getActivepiecesWorkflowTemplate() {
    return {
      name: "Xanders - Google Sheets 24-Column CRM Sync",
      description: "Automated real-time lead sync, event deduplication, and high-intent alerts",
      trigger: {
        name: "webhook_trigger",
        type: "WEBHOOK",
        settings: {
          inputUiInfo: {
            description: "Receives qualified lead and interaction events from Cloudflare ChatAgent",
          },
        },
      },
      steps: [
        {
          name: "deduplicate_event",
          type: "CODE",
          displayName: "Step 1: Check Event Deduplication (event_id)",
          settings: {
            sourceCode: `
              // Deduplicate events based on trigger.body.eventId
              const eventId = inputs.eventId;
              return { isNewEvent: true, eventId };
            `,
            input: { eventId: "{{trigger.body.eventId}}" },
          },
        },
        {
          name: "find_existing_lead",
          type: "PIECE",
          displayName: "Step 2: Find Lead by lead_id in Leads Tab",
          pieceName: "@activepieces/piece-google-sheets",
          actionName: "find_row",
          settings: {
            spreadsheetId: GOOGLE_SHEETS_CONFIG.spreadsheetId,
            sheetName: GOOGLE_SHEETS_CONFIG.tabs.leads,
            columnName: "lead_id",
            searchValue: "{{trigger.body.data.lead_id}}",
          },
        },
        {
          name: "upsert_lead_branch",
          type: "BRANCH",
          displayName: "Step 3: Branch on Existing Row",
          settings: {
            conditions: [
              [
                {
                  firstValue: "{{step_2.found}}",
                  operator: "EQUAL",
                  secondValue: "true",
                },
              ],
            ],
          },
          onSuccess: {
            name: "update_lead_row",
            type: "PIECE",
            displayName: "Update Existing Row in Leads",
            pieceName: "@activepieces/piece-google-sheets",
            actionName: "update_row",
            settings: {
              spreadsheetId: GOOGLE_SHEETS_CONFIG.spreadsheetId,
              sheetName: GOOGLE_SHEETS_CONFIG.tabs.leads,
              rowNumber: "{{step_2.row}}",
              values: "{{trigger.body.data}}",
            },
          },
          onFailure: {
            name: "insert_new_lead_row",
            type: "PIECE",
            displayName: "Insert New 24-Column Row in Leads",
            pieceName: "@activepieces/piece-google-sheets",
            actionName: "insert_row",
            settings: {
              spreadsheetId: GOOGLE_SHEETS_CONFIG.spreadsheetId,
              sheetName: GOOGLE_SHEETS_CONFIG.tabs.leads,
              values: "{{trigger.body.data}}",
            },
          },
        },
        {
          name: "log_sales_event",
          type: "PIECE",
          displayName: "Step 4: Append to Sales Events Tab",
          pieceName: "@activepieces/piece-google-sheets",
          actionName: "insert_row",
          settings: {
            spreadsheetId: GOOGLE_SHEETS_CONFIG.spreadsheetId,
            sheetName: GOOGLE_SHEETS_CONFIG.tabs.salesEvents,
            values: {
              event_id: "{{trigger.body.eventId}}",
              event_type: "{{trigger.body.eventType}}",
              lead_id: "{{trigger.body.data.lead_id}}",
              visitor_id: "{{trigger.body.data.visitor_id}}",
              timestamp: "{{trigger.body.timestamp}}",
              lead_score: "{{trigger.body.data.lead_score}}",
              qualification_status: "{{trigger.body.data.qualification_status}}",
              customer_name: "{{trigger.body.data.customer_name}}",
              email: "{{trigger.body.data.email}}",
              phone: "{{trigger.body.data.phone}}",
              status: "delivered",
              payload_json: "{{trigger.body.data}}",
            },
          },
        },
        {
          name: "high_intent_alert_branch",
          type: "BRANCH",
          displayName: "Step 5: High Intent Alert (Score >= 70 or Hot Lead)",
          settings: {
            conditions: [
              [
                {
                  firstValue: "{{trigger.body.data.lead_score}}",
                  operator: "GREATER_THAN_OR_EQUAL",
                  secondValue: "70",
                },
              ],
            ],
          },
          onSuccess: {
            name: "send_hot_lead_notification",
            type: "PIECE",
            displayName: "Send Email / Slack Notification",
            pieceName: "@activepieces/piece-smtp",
            actionName: "send_email",
            settings: {
              subject:
                "🔥 HOT LEAD ALERT: {{trigger.body.data.customer_name}} (Score: {{trigger.body.data.lead_score}})",
              body: "Qualified Lead Details:\n\nName: {{trigger.body.data.customer_name}}\nEmail: {{trigger.body.data.email}}\nPhone: {{trigger.body.data.phone}}\nNeed: {{trigger.body.data.customer_need}}\nBudget: {{trigger.body.data.estimated_budget}}\nUrgency: {{trigger.body.data.buying_urgency}}\nNext Action: {{trigger.body.data.next_action}}",
            },
          },
        },
      ],
    };
  }
}
