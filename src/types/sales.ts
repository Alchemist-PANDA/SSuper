/**
 * SALES & SESSION TYPES
 */

export type SalesStage =
  | "ENGAGE"
  | "DISCOVER"
  | "QUALIFY"
  | "PRESENT_OFFER"
  | "HANDLE_OBJECTIONS"
  | "CLOSE_OR_BOOK"
  | "HUMAN_HANDOVER"
  | "FOLLOW_UP_REQUESTED"
  | "NOT_INTERESTED"
  | "CONVERTED";

export interface ContactInfo {
  name?: string;
  email?: string;
  phone?: string;
  consent: boolean;
  consentTimestamp?: string;
}

export interface ConversationMemory {
  agencyName?: string;
  visitorRole?: string;
  statedPain?: string;
  statedInterest?: string;
  topicsDiscussed: string[];
  questionsAsked: string[];
  lastQuestionAsked?: string;
  facts: string[];
}

export interface QualificationDetails {
  needCategory?: string;
  customerNeedSummary?: string;
  estimatedBudget?: string;
  budgetRangeMin?: number;
  budgetRangeMax?: number;
  urgencyLevel?: string;
  targetTierId?: string;
  teamSize?: string;
  scoring?: LeadQualificationAssessment;
  conversationMemory?: ConversationMemory;
}

export type QualificationCategory = "insufficient_evidence" | "weak" | "medium" | "strong";

export type QualificationDimension =
  | "fit"
  | "operationalPain"
  | "roleAccess"
  | "interestReadiness"
  | "engagement"
  | "followUpPermission";

export interface QualificationEvidenceItem {
  id: string;
  dimension: QualificationDimension;
  value: "positive" | "negative";
  detail: string;
  sourceText: string;
  observedAt: string;
}

export interface LeadQualificationAssessment {
  version: 1;
  score: number;
  category: QualificationCategory;
  confidence: "low" | "medium" | "high";
  dimensions: Record<QualificationDimension, number>;
  evidence: QualificationEvidenceItem[];
  missingInformation: QualificationDimension[];
  needs: string[];
  objections: string[];
  nextAction: string;
  handoffRecommendation: "none" | "nurture" | "offer_demo" | "human_review";
  messageCount: number;
  evaluatedAt: string;
}

export interface LeadState {
  recordVersion?: number;
  leadId: string;
  visitorId: string;
  sessionId: string;
  campaignSource: string;
  invitationId?: string;
  stage: SalesStage;
  leadScore: number; // 0 to 100
  qualificationStatus:
    | "insufficient_evidence"
    | "weak"
    | "medium"
    | "strong"
    | "unqualified"
    | "in_progress"
    | "qualified"
    | "hot_lead";
  qualification: QualificationDetails;
  contact: ContactInfo;
  objectionsHandled: string[];
  bookingIntent: boolean;
  bookingUrlClicked?: boolean;
  humanHandoverRequested: boolean;
  converted: boolean;
  nextAction: string;
  createdAt: string;
  lastActivity: string;
}

export interface VisitorArrivalRecord {
  sessionId: string;
  campaignSource: string;
  invitationId?: string;
  arrivalTimestamp: string;
  userAgent?: string;
  referrer?: string;
  isVerified: boolean;
}

export interface CRMLeadRecord {
  lead_id: string;
  visitor_id: string;
  invitation_id: string;
  campaign_source: string;
  visitor_arrival: string;
  first_message_time: string;
  customer_name: string;
  email: string;
  phone: string;
  contact_consent: boolean;
  requested_service: string;
  customer_need: string;
  estimated_budget: string;
  buying_urgency: string;
  lead_score: number;
  qualification_status: string;
  objections: string;
  current_stage: string;
  booking_intent: boolean;
  booking_url_clicked: boolean;
  human_handover_requested: boolean;
  verified_conversion: boolean;
  next_action: string;
  last_activity: string;
}

export interface SalesEventRecord {
  event_id: string;
  session_id: string;
  lead_id: string;
  event_type: string;
  timestamp: string;
  lead_score: number;
  qualification_status: string;
  customer_name: string;
  email: string;
  phone: string;
  delivery_status: string;
  payload_json: string;
}

export interface WebhookEventPayload {
  eventId: string;
  eventType: "lead_qualified" | "human_handover" | "followup_requested" | "conversion_verified";
  timestamp: string;
  data: CRMLeadRecord;
}

export type OwnerFollowUpStatus = "unreviewed" | "follow_up" | "contacted" | "closed";

export interface OwnerLeadSummary {
  leadId: string;
  sessionId: string;
  visitorId: string;
  category: QualificationCategory;
  score: number;
  campaignSource: string;
  displayName: string;
  lastActivity: string;
  recordVersion: number;
  followUpStatus: OwnerFollowUpStatus;
  syncStatus: string;
  syncError?: string;
}

export interface OwnerConversationMessage {
  role: "user" | "assistant";
  text: string;
}

export interface OwnerLeadSnapshot {
  lead: LeadState;
  messages: OwnerConversationMessage[];
  outbox: { eventId: string; status: string; attempts: number }[];
}
