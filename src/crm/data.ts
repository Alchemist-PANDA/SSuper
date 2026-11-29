/**
 * CRM Data Service — CRUD operations for CRM entities in D1
 *
 * All queries are tenant-scoped by business_id. No query trusts client-supplied
 * business_id without prior authentication verification.
 */

import type { D1Like } from "../tenant_registry";
import { DEFAULT_PIPELINE_STAGES } from "./schema";

// ========== Types ==========

export interface CrmContact {
  id: string;
  businessId: string;
  fullName: string;
  email: string;
  phone: string;
  source: string;
  consentGiven: boolean;
  consentTimestamp: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface CrmLead {
  id: string;
  businessId: string;
  contactId: string | null;
  conversationSessionId: string | null;
  durableLeadId: string | null;
  source: string;
  qualificationScore: number;
  qualificationStatus: string;
  pipelineStage: string;
  assignedTo: string | null;
  aiSummary: string;
  followUpDate: string | null;
  priority: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  // Joined fields
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
}

export interface CrmActivity {
  id: string;
  businessId: string;
  leadId: string | null;
  contactId: string | null;
  userId: string | null;
  activityType: string;
  title: string;
  description: string;
  createdAt: string;
}

export interface CrmTask {
  id: string;
  businessId: string;
  leadId: string | null;
  assignedTo: string | null;
  title: string;
  description: string;
  dueDate: string | null;
  priority: string;
  status: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PipelineStage {
  id: string;
  businessId: string;
  name: string;
  displayOrder: number;
  color: string;
  isWon: boolean;
  isLost: boolean;
}

export interface LeadListQuery {
  businessId: string;
  search?: string;
  pipelineStage?: string;
  qualificationStatus?: string;
  assignedTo?: string;
  priority?: string;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  limit?: number;
  offset?: number;
}

export interface LeadListResult {
  leads: CrmLead[];
  total: number;
  limit: number;
  offset: number;
}

export interface DashboardMetrics {
  totalLeads: number;
  newLeads: number;
  qualifiedLeads: number;
  meetingsScheduled: number;
  wonOpportunities: number;
  lostOpportunities: number;
  overdueFollowUps: number;
  overdueTasks: number;
  recentActivities: CrmActivity[];
  pipelineBreakdown: { stage: string; count: number; color: string }[];
  leadsBySource: { source: string; count: number }[];
}

// ========== Service ==========

export class CrmDataService {
  constructor(private db: D1Like) {}

  // ---- Pipeline Stages ----

  async ensurePipelineStages(businessId: string): Promise<PipelineStage[]> {
    const existing = await this.getPipelineStages(businessId);
    if (existing.length > 0) return existing;

    // Create defaults
    for (const stage of DEFAULT_PIPELINE_STAGES) {
      const id = `ps_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
      await this.db
        .prepare("INSERT INTO crm_pipeline_stages (id, business_id, name, display_order, color, is_won, is_lost) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(id, businessId, stage.name, stage.display_order, stage.color, stage.is_won ? 1 : 0, stage.is_lost ? 1 : 0)
        .run();
    }
    return this.getPipelineStages(businessId);
  }

  async getPipelineStages(businessId: string): Promise<PipelineStage[]> {
    const { results } = await this.db
      .prepare("SELECT id, business_id, name, display_order, color, is_won, is_lost FROM crm_pipeline_stages WHERE business_id = ? ORDER BY display_order")
      .bind(businessId)
      .all<{ id: string; business_id: string; name: string; display_order: number; color: string; is_won: number; is_lost: number }>();
    return (results || []).map((r) => ({
      id: r.id, businessId: r.business_id, name: r.name, displayOrder: r.display_order,
      color: r.color, isWon: Boolean(r.is_won), isLost: Boolean(r.is_lost),
    }));
  }

  // ---- Contacts ----

  async upsertContact(businessId: string, input: { fullName: string; email?: string; phone?: string; source?: string; consentGiven?: boolean; consentTimestamp?: string; notes?: string }): Promise<CrmContact> {
    // Check for existing by email within same business
    if (input.email) {
      const existing = await this.db
        .prepare("SELECT id FROM crm_contacts WHERE business_id = ? AND email = ? AND deleted_at IS NULL")
        .bind(businessId, input.email.toLowerCase().trim())
        .first<{ id: string }>();
      if (existing) {
        // Update existing
        await this.db
          .prepare("UPDATE crm_contacts SET full_name = COALESCE(NULLIF(?, ''), full_name), phone = COALESCE(NULLIF(?, ''), phone), consent_given = CASE WHEN ? THEN 1 ELSE consent_given END, consent_timestamp = COALESCE(?, consent_timestamp), updated_at = datetime('now') WHERE id = ?")
          .bind(input.fullName || "", input.phone || "", input.consentGiven ? 1 : 0, input.consentTimestamp || null, existing.id)
          .run();
        return (await this.getContact(businessId, existing.id))!;
      }
    }

    const id = `ct_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const now = new Date().toISOString();
    await this.db
      .prepare("INSERT INTO crm_contacts (id, business_id, full_name, email, phone, source, consent_given, consent_timestamp, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(id, businessId, input.fullName || "", (input.email || "").toLowerCase().trim(), input.phone || "", input.source || "ai_chat", input.consentGiven ? 1 : 0, input.consentTimestamp || null, input.notes || "", now, now)
      .run();

    return { id, businessId, fullName: input.fullName || "", email: (input.email || "").toLowerCase().trim(), phone: input.phone || "", source: input.source || "ai_chat", consentGiven: Boolean(input.consentGiven), consentTimestamp: input.consentTimestamp || null, notes: input.notes || "", createdAt: now, updatedAt: now };
  }

  async getContact(businessId: string, contactId: string): Promise<CrmContact | null> {
    const r = await this.db
      .prepare("SELECT * FROM crm_contacts WHERE id = ? AND business_id = ? AND deleted_at IS NULL")
      .bind(contactId, businessId)
      .first<Record<string, unknown>>();
    return r ? this.mapContact(r) : null;
  }

  // ---- Leads ----

  async createLead(businessId: string, input: {
    contactId?: string;
    contact?: { name?: string; fullName?: string; email?: string; phone?: string; role?: string };
    conversationSessionId?: string; durableLeadId?: string;
    source?: string; qualificationScore?: number; qualificationStatus?: string;
    pipelineStage?: string; assignedTo?: string; aiSummary?: string;
    followUpDate?: string; priority?: string; tags?: string[];
  }): Promise<CrmLead> {
    let contactId = input.contactId || null;
    if (!contactId && input.contact && (input.contact.name || input.contact.fullName || input.contact.email)) {
      const c = await this.upsertContact(businessId, {
        fullName: input.contact.fullName || input.contact.name || "",
        email: input.contact.email,
        phone: input.contact.phone,
        source: input.source || "ai_chat",
      });
      contactId = c.id;
    }

    // Idempotency: if durableLeadId exists, update instead
    if (input.durableLeadId) {
      const existing = await this.db
        .prepare("SELECT id FROM crm_leads WHERE business_id = ? AND durable_lead_id = ? AND deleted_at IS NULL")
        .bind(businessId, input.durableLeadId)
        .first<{ id: string }>();
      if (existing) {
        return this.updateLead(businessId, existing.id, { ...input, contactId: contactId || undefined });
      }
    }

    const id = `ld_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const now = new Date().toISOString();
    await this.db
      .prepare(`INSERT INTO crm_leads (id, business_id, contact_id, conversation_session_id, durable_lead_id, source, qualification_score, qualification_status, pipeline_stage, assigned_to, ai_summary, follow_up_date, priority, tags, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, businessId, contactId, input.conversationSessionId || null, input.durableLeadId || null, input.source || "ai_chat", input.qualificationScore || 0, input.qualificationStatus || "unqualified", input.pipelineStage || "new", input.assignedTo || null, input.aiSummary || "", input.followUpDate || null, input.priority || "medium", JSON.stringify(input.tags || []), now, now)
      .run();

    const created = await this.getLead(businessId, id);
    if (created) return created;

    return {
      id, businessId, contactId, conversationSessionId: input.conversationSessionId || null,
      durableLeadId: input.durableLeadId || null, source: input.source || "ai_chat",
      qualificationScore: input.qualificationScore || 0, qualificationStatus: input.qualificationStatus || "unqualified",
      pipelineStage: input.pipelineStage || "new", assignedTo: input.assignedTo || null,
      aiSummary: input.aiSummary || "", followUpDate: input.followUpDate || null,
      priority: input.priority || "medium", tags: input.tags || [],
      createdAt: now, updatedAt: now, closedAt: null,
    };
  }

  async updateLead(businessId: string, leadId: string, updates: Partial<{
    contactId: string; pipelineStage: string; qualificationScore: number; qualificationStatus: string;
    assignedTo: string; aiSummary: string; followUpDate: string; priority: string; tags: string[];
    source: string; conversationSessionId: string; durableLeadId: string;
  }>): Promise<CrmLead> {
    const setClauses: string[] = ["updated_at = datetime('now')"];
    const values: unknown[] = [];

    if (updates.contactId !== undefined) { setClauses.push("contact_id = ?"); values.push(updates.contactId); }
    if (updates.pipelineStage !== undefined) { setClauses.push("pipeline_stage = ?"); values.push(updates.pipelineStage); }
    if (updates.qualificationScore !== undefined) { setClauses.push("qualification_score = ?"); values.push(updates.qualificationScore); }
    if (updates.qualificationStatus !== undefined) { setClauses.push("qualification_status = ?"); values.push(updates.qualificationStatus); }
    if (updates.assignedTo !== undefined) { setClauses.push("assigned_to = ?"); values.push(updates.assignedTo); }
    if (updates.aiSummary !== undefined) { setClauses.push("ai_summary = ?"); values.push(updates.aiSummary); }
    if (updates.followUpDate !== undefined) { setClauses.push("follow_up_date = ?"); values.push(updates.followUpDate); }
    if (updates.priority !== undefined) { setClauses.push("priority = ?"); values.push(updates.priority); }
    if (updates.tags !== undefined) { setClauses.push("tags = ?"); values.push(JSON.stringify(updates.tags)); }
    if (updates.source !== undefined) { setClauses.push("source = ?"); values.push(updates.source); }

    // Detect won/lost for closedAt
    if (updates.pipelineStage) {
      const stage = await this.db
        .prepare("SELECT is_won, is_lost FROM crm_pipeline_stages WHERE business_id = ? AND name = ?")
        .bind(businessId, updates.pipelineStage)
        .first<{ is_won: number; is_lost: number }>();
      if (stage && (stage.is_won || stage.is_lost)) {
        setClauses.push("closed_at = COALESCE(closed_at, datetime('now'))");
      }
    }

    values.push(leadId, businessId);
    await this.db
      .prepare(`UPDATE crm_leads SET ${setClauses.join(", ")} WHERE id = ? AND business_id = ? AND deleted_at IS NULL`)
      .bind(...values)
      .run();

    return (await this.getLead(businessId, leadId))!;
  }

  async getLead(businessId: string, leadId: string): Promise<CrmLead | null> {
    const r = await this.db
      .prepare(`SELECT l.*, c.full_name as contact_name, c.email as contact_email, c.phone as contact_phone
        FROM crm_leads l LEFT JOIN crm_contacts c ON l.contact_id = c.id AND c.business_id = l.business_id
        WHERE l.id = ? AND l.business_id = ? AND l.deleted_at IS NULL`)
      .bind(leadId, businessId)
      .first<Record<string, unknown>>();
    return r ? this.mapLead(r) : null;
  }

  async listLeads(query: LeadListQuery): Promise<LeadListResult> {
    const where = ["l.business_id = ?", "l.deleted_at IS NULL"];
    const params: unknown[] = [query.businessId];

    if (query.search) {
      where.push("(c.full_name LIKE ? OR c.email LIKE ? OR l.ai_summary LIKE ? OR l.id LIKE ?)");
      const s = `%${query.search.replace(/[\\%_]/g, "\\$&")}%`;
      params.push(s, s, s, s);
    }
    if (query.pipelineStage) { where.push("l.pipeline_stage = ?"); params.push(query.pipelineStage); }
    if (query.qualificationStatus) { where.push("l.qualification_status = ?"); params.push(query.qualificationStatus); }
    if (query.assignedTo) { where.push("l.assigned_to = ?"); params.push(query.assignedTo); }
    if (query.priority) { where.push("l.priority = ?"); params.push(query.priority); }

    const sortCol = { created_at: "l.created_at", updated_at: "l.updated_at", qualification_score: "l.qualification_score", follow_up_date: "l.follow_up_date", contact_name: "c.full_name" }[query.sortBy || "updated_at"] || "l.updated_at";
    const sortDir = query.sortDir === "asc" ? "ASC" : "DESC";
    const limit = Math.min(100, Math.max(1, query.limit || 25));
    const offset = Math.max(0, query.offset || 0);

    const countResult = await this.db
      .prepare(`SELECT COUNT(*) as total FROM crm_leads l LEFT JOIN crm_contacts c ON l.contact_id = c.id AND c.business_id = l.business_id WHERE ${where.join(" AND ")}`)
      .bind(...params)
      .first<{ total: number }>();

    const { results } = await this.db
      .prepare(`SELECT l.*, c.full_name as contact_name, c.email as contact_email, c.phone as contact_phone
        FROM crm_leads l LEFT JOIN crm_contacts c ON l.contact_id = c.id AND c.business_id = l.business_id
        WHERE ${where.join(" AND ")} ORDER BY ${sortCol} ${sortDir} LIMIT ? OFFSET ?`)
      .bind(...params, limit, offset)
      .all<Record<string, unknown>>();

    return {
      leads: (results || []).map((r) => this.mapLead(r)),
      total: countResult?.total || 0,
      limit,
      offset,
    };
  }

  async deleteLead(businessId: string, leadId: string): Promise<void> {
    await this.db
      .prepare("UPDATE crm_leads SET deleted_at = datetime('now') WHERE id = ? AND business_id = ?")
      .bind(leadId, businessId)
      .run();
  }

  // ---- Activities ----

  async createActivity(businessId: string, input: {
    leadId?: string; contactId?: string; userId?: string;
    activityType: string; title: string; description?: string;
  }): Promise<CrmActivity> {
    const id = `act_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const now = new Date().toISOString();
    await this.db
      .prepare("INSERT INTO crm_activities (id, business_id, lead_id, contact_id, user_id, activity_type, title, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(id, businessId, input.leadId || null, input.contactId || null, input.userId || null, input.activityType, input.title, input.description || "", now)
      .run();
    return { id, businessId, leadId: input.leadId || null, contactId: input.contactId || null, userId: input.userId || null, activityType: input.activityType, title: input.title, description: input.description || "", createdAt: now };
  }

  async getActivities(businessId: string, leadId?: string, limit = 50): Promise<CrmActivity[]> {
    let query = "SELECT * FROM crm_activities WHERE business_id = ?";
    const params: unknown[] = [businessId];
    if (leadId) { query += " AND lead_id = ?"; params.push(leadId); }
    query += " ORDER BY created_at DESC LIMIT ?";
    params.push(limit);

    const { results } = await this.db.prepare(query).bind(...params).all<Record<string, unknown>>();
    return (results || []).map((r) => ({
      id: String(r.id), businessId: String(r.business_id), leadId: r.lead_id ? String(r.lead_id) : null,
      contactId: r.contact_id ? String(r.contact_id) : null, userId: r.user_id ? String(r.user_id) : null,
      activityType: String(r.activity_type), title: String(r.title), description: String(r.description || ""),
      createdAt: String(r.created_at),
    }));
  }

  // ---- Tasks ----

  async createTask(businessId: string, input: {
    leadId?: string; assignedTo?: string; title: string;
    description?: string; dueDate?: string; priority?: string;
  }): Promise<CrmTask> {
    const id = `tsk_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const now = new Date().toISOString();
    await this.db
      .prepare("INSERT INTO crm_tasks (id, business_id, lead_id, assigned_to, title, description, due_date, priority, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)")
      .bind(id, businessId, input.leadId || null, input.assignedTo || null, input.title, input.description || "", input.dueDate || null, input.priority || "medium", now, now)
      .run();
    return { id, businessId, leadId: input.leadId || null, assignedTo: input.assignedTo || null, title: input.title, description: input.description || "", dueDate: input.dueDate || null, priority: input.priority || "medium", status: "pending", completedAt: null, createdAt: now, updatedAt: now };
  }

  async updateTask(businessId: string, taskId: string, updates: Partial<{
    title: string; description: string; dueDate: string; priority: string;
    status: string; assignedTo: string;
  }>): Promise<CrmTask | null> {
    const setClauses: string[] = ["updated_at = datetime('now')"];
    const values: unknown[] = [];

    if (updates.title !== undefined) { setClauses.push("title = ?"); values.push(updates.title); }
    if (updates.description !== undefined) { setClauses.push("description = ?"); values.push(updates.description); }
    if (updates.dueDate !== undefined) { setClauses.push("due_date = ?"); values.push(updates.dueDate); }
    if (updates.priority !== undefined) { setClauses.push("priority = ?"); values.push(updates.priority); }
    if (updates.assignedTo !== undefined) { setClauses.push("assigned_to = ?"); values.push(updates.assignedTo); }
    if (updates.status !== undefined) {
      setClauses.push("status = ?");
      values.push(updates.status);
      if (updates.status === "completed") {
        setClauses.push("completed_at = datetime('now')");
      }
    }

    values.push(taskId, businessId);
    await this.db.prepare(`UPDATE crm_tasks SET ${setClauses.join(", ")} WHERE id = ? AND business_id = ?`).bind(...values).run();
    return this.getTask(businessId, taskId);
  }

  async getTask(businessId: string, taskId: string): Promise<CrmTask | null> {
    const r = await this.db
      .prepare("SELECT * FROM crm_tasks WHERE id = ? AND business_id = ?")
      .bind(taskId, businessId)
      .first<Record<string, unknown>>();
    return r ? this.mapTask(r) : null;
  }

  async listTasks(businessId: string, filters?: { leadId?: string; status?: string; assignedTo?: string }, limit = 50): Promise<CrmTask[]> {
    const where = ["business_id = ?"];
    const params: unknown[] = [businessId];
    if (filters?.leadId) { where.push("lead_id = ?"); params.push(filters.leadId); }
    if (filters?.status) { where.push("status = ?"); params.push(filters.status); }
    if (filters?.assignedTo) { where.push("assigned_to = ?"); params.push(filters.assignedTo); }

    params.push(limit);
    const { results } = await this.db
      .prepare(`SELECT * FROM crm_tasks WHERE ${where.join(" AND ")} ORDER BY CASE WHEN due_date IS NOT NULL AND status != 'completed' THEN 0 ELSE 1 END, due_date ASC, created_at DESC LIMIT ?`)
      .bind(...params)
      .all<Record<string, unknown>>();
    return (results || []).map((r) => this.mapTask(r));
  }

  // ---- Dashboard ----

  async getDashboard(businessId: string): Promise<DashboardMetrics> {
    const stages = await this.ensurePipelineStages(businessId);
    const now = new Date().toISOString();

    const totalRow = await this.db.prepare("SELECT COUNT(*) as c FROM crm_leads WHERE business_id = ? AND deleted_at IS NULL").bind(businessId).first<{ c: number }>();
    const newRow = await this.db.prepare("SELECT COUNT(*) as c FROM crm_leads WHERE business_id = ? AND pipeline_stage = 'new' AND deleted_at IS NULL").bind(businessId).first<{ c: number }>();
    const qualifiedRow = await this.db.prepare("SELECT COUNT(*) as c FROM crm_leads WHERE business_id = ? AND qualification_status IN ('qualified','strong','medium') AND deleted_at IS NULL").bind(businessId).first<{ c: number }>();
    const meetingsRow = await this.db.prepare("SELECT COUNT(*) as c FROM crm_leads WHERE business_id = ? AND pipeline_stage = 'Meeting Scheduled' AND deleted_at IS NULL").bind(businessId).first<{ c: number }>();
    const wonRow = await this.db.prepare("SELECT COUNT(*) as c FROM crm_leads WHERE business_id = ? AND pipeline_stage = 'Won' AND deleted_at IS NULL").bind(businessId).first<{ c: number }>();
    const lostRow = await this.db.prepare("SELECT COUNT(*) as c FROM crm_leads WHERE business_id = ? AND pipeline_stage = 'Lost' AND deleted_at IS NULL").bind(businessId).first<{ c: number }>();
    const overdueFollowups = await this.db.prepare("SELECT COUNT(*) as c FROM crm_leads WHERE business_id = ? AND follow_up_date < ? AND follow_up_date IS NOT NULL AND closed_at IS NULL AND deleted_at IS NULL").bind(businessId, now).first<{ c: number }>();
    const overdueTasks = await this.db.prepare("SELECT COUNT(*) as c FROM crm_tasks WHERE business_id = ? AND due_date < ? AND due_date IS NOT NULL AND status != 'completed'").bind(businessId, now).first<{ c: number }>();

    const recentActivities = await this.getActivities(businessId, undefined, 10);

    const { results: pipelineRows } = await this.db
      .prepare("SELECT pipeline_stage, COUNT(*) as count FROM crm_leads WHERE business_id = ? AND deleted_at IS NULL GROUP BY pipeline_stage")
      .bind(businessId)
      .all<{ pipeline_stage: string; count: number }>();
    const stageMap = new Map(stages.map((s) => [s.name, s.color]));
    const pipelineBreakdown = (pipelineRows || []).map((r) => ({ stage: r.pipeline_stage, count: r.count, color: stageMap.get(r.pipeline_stage) || "#6366f1" }));

    const { results: sourceRows } = await this.db
      .prepare("SELECT source, COUNT(*) as count FROM crm_leads WHERE business_id = ? AND deleted_at IS NULL GROUP BY source")
      .bind(businessId)
      .all<{ source: string; count: number }>();

    return {
      totalLeads: totalRow?.c || 0,
      newLeads: newRow?.c || 0,
      qualifiedLeads: qualifiedRow?.c || 0,
      meetingsScheduled: meetingsRow?.c || 0,
      wonOpportunities: wonRow?.c || 0,
      lostOpportunities: lostRow?.c || 0,
      overdueFollowUps: overdueFollowups?.c || 0,
      overdueTasks: overdueTasks?.c || 0,
      recentActivities,
      pipelineBreakdown,
      leadsBySource: (sourceRows || []).map((r) => ({ source: r.source, count: r.count })),
    };
  }

  // ---- CSV Export ----

  exportLeadsCsv(leads: CrmLead[]): string {
    const escapeCell = (val: string): string => {
      const s = String(val || "");
      // Formula injection protection
      const dangerous = /^[=+\-@\t\r]/.test(s);
      const needsQuote = s.includes(",") || s.includes('"') || s.includes("\n") || dangerous;
      const escaped = s.replace(/"/g, '""');
      return needsQuote ? `"${dangerous ? "'" : ""}${escaped}"` : escaped;
    };

    const headers = ["ID", "Contact Name", "Email", "Phone", "Source", "Score", "Status", "Stage", "Assigned To", "Priority", "Follow-Up Date", "Created", "Updated"];
    const rows = leads.map((l) => [
      l.id, l.contactName || "", l.contactEmail || "", l.contactPhone || "",
      l.source, String(l.qualificationScore), l.qualificationStatus, l.pipelineStage,
      l.assignedTo || "", l.priority, l.followUpDate || "", l.createdAt, l.updatedAt,
    ].map(escapeCell).join(","));

    return [headers.map(escapeCell).join(","), ...rows].join("\n");
  }

  // ---- Audit ----

  async logCrmAudit(businessId: string, userId: string | null, action: string, entityType?: string, entityId?: string, details?: Record<string, unknown>, ip?: string): Promise<void> {
    try {
      await this.db
        .prepare("INSERT INTO crm_audit_logs (id, business_id, user_id, action, entity_type, entity_id, details_json, ip_address) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), businessId, userId, action, entityType || null, entityId || null, details ? JSON.stringify(details) : null, ip || null)
        .run();
    } catch { /* non-critical */ }
  }

  // ---- Event Delivery (DO -> D1 sync) ----

  async processLeadEvent(businessId: string, event: {
    sourceEventId: string;
    sourceLeadId: string;
    eventType: string;
    contactName?: string;
    contactEmail?: string;
    contactPhone?: string;
    consentGiven?: boolean;
    consentTimestamp?: string;
    qualificationScore?: number;
    qualificationStatus?: string;
    pipelineStage?: string;
    aiSummary?: string;
    conversationSessionId?: string;
    source?: string;
    bookingIntent?: boolean;
    humanHandoverRequested?: boolean;
  }): Promise<{ leadId: string; contactId: string | null; created: boolean; assignedTo?: string | null; autoTaskCreated?: boolean }> {
    // Idempotency check
    const existingDelivery = await this.db
      .prepare("SELECT id FROM crm_event_delivery WHERE business_id = ? AND source_event_id = ? AND processing_status = 'delivered'")
      .bind(businessId, event.sourceEventId)
      .first<{ id: string }>();
    if (existingDelivery) {
      const existingLead = await this.db
        .prepare("SELECT id FROM crm_leads WHERE business_id = ? AND durable_lead_id = ? AND deleted_at IS NULL")
        .bind(businessId, event.sourceLeadId)
        .first<{ id: string }>();
      return { leadId: existingLead?.id || "", contactId: null, created: false };
    }

    // Record delivery attempt
    const deliveryId = crypto.randomUUID();
    await this.db
      .prepare("INSERT INTO crm_event_delivery (id, business_id, event_type, source_event_id, source_lead_id, processing_status, payload_json) VALUES (?, ?, ?, ?, ?, 'processing', ?) ON CONFLICT(business_id, source_event_id) DO UPDATE SET attempt_count = attempt_count + 1, last_attempt_at = datetime('now'), processing_status = 'processing'")
      .bind(deliveryId, businessId, event.eventType, event.sourceEventId, event.sourceLeadId, JSON.stringify(event))
      .run();

    try {
      // Handle consent withdrawal: redact any previously retained contact PII
      let contactId: string | null = null;
      if (event.consentGiven === false) {
        const existingLead = await this.db
          .prepare("SELECT contact_id FROM crm_leads WHERE business_id = ? AND durable_lead_id = ? AND deleted_at IS NULL")
          .bind(businessId, event.sourceLeadId)
          .first<{ contact_id: string | null }>();
        if (existingLead?.contact_id) {
          await this.db
            .prepare("UPDATE crm_contacts SET full_name = '[Consent Withdrawn]', email = '', phone = '', consent_given = 0, consent_timestamp = NULL, updated_at = datetime('now') WHERE id = ? AND business_id = ?")
            .bind(existingLead.contact_id, businessId)
            .run();
          contactId = existingLead.contact_id;
        }
      } else if (event.contactName || event.contactEmail || event.contactPhone) {
        const contact = await this.upsertContact(businessId, {
          fullName: event.contactName || "",
          email: event.contactEmail,
          phone: event.contactPhone,
          source: event.source || "ai_chat",
          consentGiven: event.consentGiven,
          consentTimestamp: event.consentTimestamp,
        });
        contactId = contact.id;
      }

      // Determine priority & automatic assignee if unassigned
      const score = event.qualificationScore || 0;
      const computedPriority =
        event.humanHandoverRequested && score >= 75
          ? "urgent"
          : event.humanHandoverRequested || score >= 75 || event.bookingIntent
            ? "high"
            : score >= 45
              ? "medium"
              : "low";

      const existingBeforeUpsert = await this.db
        .prepare("SELECT id, assigned_to FROM crm_leads WHERE business_id = ? AND durable_lead_id = ? AND deleted_at IS NULL")
        .bind(businessId, event.sourceLeadId)
        .first<{ id: string; assigned_to: string | null }>();

      const assignedTo =
        existingBeforeUpsert?.assigned_to || (await this.pickRoundRobinAssignee(businessId)) || undefined;

      // Upsert lead (idempotent via durableLeadId)
      const lead = await this.createLead(businessId, {
        contactId: contactId || undefined,
        conversationSessionId: event.conversationSessionId,
        durableLeadId: event.sourceLeadId,
        source: event.source || "ai_chat",
        qualificationScore: event.qualificationScore,
        qualificationStatus: event.qualificationStatus,
        pipelineStage: event.pipelineStage || "New",
        assignedTo,
        priority: computedPriority,
        aiSummary: event.aiSummary,
      });

      // Record activity
      await this.createActivity(businessId, {
        leadId: lead.id,
        contactId: contactId || undefined,
        activityType: "system",
        title: `Lead ${event.eventType === "lead_created" ? "captured" : "updated"} from AI conversation`,
        description: event.aiSummary || "",
      });

      // Auto-create follow-up task for qualified leads, handovers, or appointment requests (idempotent)
      let autoTaskCreated = false;
      const needsFollowUp =
        event.consentGiven !== false &&
        (event.humanHandoverRequested || event.bookingIntent || score >= 60);
      if (needsFollowUp) {
        const taskTitle = event.humanHandoverRequested
          ? "Urgent: Human handover requested by prospect"
          : event.bookingIntent
            ? "Follow up on appointment / demonstration request"
            : "Follow up with qualified AI sales lead";
        const existingTask = await this.db
          .prepare("SELECT id FROM crm_tasks WHERE business_id = ? AND lead_id = ? AND title = ? AND status != 'completed'")
          .bind(businessId, lead.id, taskTitle)
          .first<{ id: string }>();
        if (!existingTask) {
          const hoursUntilDue = event.humanHandoverRequested ? 2 : event.bookingIntent ? 4 : 24;
          await this.createTask(businessId, {
            leadId: lead.id,
            assignedTo: assignedTo || undefined,
            title: taskTitle,
            description: event.aiSummary || "Automatically generated from AI sales qualification.",
            dueDate: new Date(Date.now() + hoursUntilDue * 3600 * 1000).toISOString(),
            priority: computedPriority,
          });
          autoTaskCreated = true;
        }
      }

      // Mark delivery as successful
      await this.db
        .prepare("UPDATE crm_event_delivery SET processing_status = 'delivered', acknowledged_at = datetime('now') WHERE business_id = ? AND source_event_id = ?")
        .bind(businessId, event.sourceEventId)
        .run();

      return { leadId: lead.id, contactId, created: !existingBeforeUpsert, assignedTo: assignedTo || null, autoTaskCreated };
    } catch (error) {
      await this.db
        .prepare("UPDATE crm_event_delivery SET processing_status = 'failed', last_error = ?, last_attempt_at = datetime('now') WHERE business_id = ? AND source_event_id = ?")
        .bind(error instanceof Error ? error.message : "unknown", businessId, event.sourceEventId)
        .run();
      throw error;
    }
  }

  // ---- Automation Rules, Assignment & Missed Follow-Up Detection ----

  async pickRoundRobinAssignee(businessId: string): Promise<string | null> {
    try {
      const { results } = await this.db
        .prepare(`SELECT m.user_id, COUNT(l.id) as lead_count
          FROM crm_memberships m
          LEFT JOIN crm_leads l ON l.assigned_to = m.user_id AND l.business_id = m.business_id AND l.deleted_at IS NULL
          WHERE m.business_id = ? AND m.status = 'active' AND m.role IN ('sales_rep', 'sales_manager', 'business_admin')
          GROUP BY m.user_id
          ORDER BY CASE WHEN m.role = 'sales_rep' THEN 0 WHEN m.role = 'sales_manager' THEN 1 ELSE 2 END, lead_count ASC, m.created_at ASC
          LIMIT 1`)
        .bind(businessId)
        .all<{ user_id: string }>();
      return results?.[0]?.user_id || null;
    } catch {
      return null;
    }
  }

  async recordAutomationExecution(
    businessId: string,
    input: {
      eventId: string;
      automationType: string;
      executionState: "requested" | "queued" | "processing" | "executed" | "failed" | "cancelled";
      leadId?: string;
      httpStatus?: number;
      message: string;
    },
  ): Promise<void> {
    await this.logCrmAudit(
      businessId,
      "system",
      `automation.${input.automationType}`,
      "automation",
      input.eventId,
      {
        executionState: input.executionState,
        automationType: input.automationType,
        leadId: input.leadId || null,
        httpStatus: input.httpStatus || null,
        message: input.message,
        recordedAt: new Date().toISOString(),
      },
    );
  }

  async listAutomationExecutions(businessId: string, limit = 50): Promise<Record<string, unknown>[]> {
    const { results } = await this.db
      .prepare("SELECT id, action, entity_id, details_json, created_at FROM crm_audit_logs WHERE business_id = ? AND entity_type = 'automation' ORDER BY created_at DESC LIMIT ?")
      .bind(businessId, limit)
      .all<{ id: string; action: string; entity_id: string; details_json: string; created_at: string }>();
    return (results || []).map((r) => {
      let details: Record<string, unknown> = {};
      try { details = JSON.parse(r.details_json || "{}"); } catch { details = {}; }
      return {
        id: r.id,
        eventId: r.entity_id,
        action: r.action,
        createdAt: r.created_at,
        ...details,
      };
    });
  }

  async detectMissedFollowUps(businessId: string): Promise<{ overdueTasks: CrmTask[]; escalatedCount: number }> {
    const nowIso = new Date().toISOString();
    const { results } = await this.db
      .prepare("SELECT * FROM crm_tasks WHERE business_id = ? AND status != 'completed' AND due_date IS NOT NULL AND due_date < ? ORDER BY due_date ASC LIMIT 50")
      .bind(businessId, nowIso)
      .all<Record<string, unknown>>();
    const overdueTasks = (results || []).map((r) => this.mapTask(r));
    let escalatedCount = 0;

    for (const task of overdueTasks) {
      if (task.priority !== "urgent") {
        await this.db
          .prepare("UPDATE crm_tasks SET priority = 'urgent', updated_at = datetime('now') WHERE id = ? AND business_id = ?")
          .bind(task.id, businessId)
          .run();
        await this.createActivity(businessId, {
          leadId: task.leadId || undefined,
          activityType: "system",
          title: "Missed follow-up detected & escalated",
          description: `Task "${task.title}" passed due date (${task.dueDate}) and was escalated to urgent priority.`,
        });
        escalatedCount++;
      }
    }
    return { overdueTasks, escalatedCount };
  }

  // ---- Helpers ----

  private mapContact(r: Record<string, unknown>): CrmContact {
    return {
      id: String(r.id), businessId: String(r.business_id), fullName: String(r.full_name || ""),
      email: String(r.email || ""), phone: String(r.phone || ""), source: String(r.source || ""),
      consentGiven: Boolean(r.consent_given), consentTimestamp: r.consent_timestamp ? String(r.consent_timestamp) : null,
      notes: String(r.notes || ""), createdAt: String(r.created_at), updatedAt: String(r.updated_at),
    };
  }

  private mapLead(r: Record<string, unknown>): CrmLead {
    let tags: string[] = [];
    try { tags = JSON.parse(String(r.tags || "[]")); } catch { tags = []; }
    return {
      id: String(r.id), businessId: String(r.business_id), contactId: r.contact_id ? String(r.contact_id) : null,
      conversationSessionId: r.conversation_session_id ? String(r.conversation_session_id) : null,
      durableLeadId: r.durable_lead_id ? String(r.durable_lead_id) : null,
      source: String(r.source || ""), qualificationScore: Number(r.qualification_score || 0),
      qualificationStatus: String(r.qualification_status || ""), pipelineStage: String(r.pipeline_stage || ""),
      assignedTo: r.assigned_to ? String(r.assigned_to) : null, aiSummary: String(r.ai_summary || ""),
      followUpDate: r.follow_up_date ? String(r.follow_up_date) : null, priority: String(r.priority || "medium"),
      tags, createdAt: String(r.created_at), updatedAt: String(r.updated_at),
      closedAt: r.closed_at ? String(r.closed_at) : null,
      contactName: r.contact_name ? String(r.contact_name) : undefined,
      contactEmail: r.contact_email ? String(r.contact_email) : undefined,
      contactPhone: r.contact_phone ? String(r.contact_phone) : undefined,
    };
  }

  private mapTask(r: Record<string, unknown>): CrmTask {
    return {
      id: String(r.id), businessId: String(r.business_id), leadId: r.lead_id ? String(r.lead_id) : null,
      assignedTo: r.assigned_to ? String(r.assigned_to) : null, title: String(r.title || ""),
      description: String(r.description || ""), dueDate: r.due_date ? String(r.due_date) : null,
      priority: String(r.priority || "medium"), status: String(r.status || "pending"),
      completedAt: r.completed_at ? String(r.completed_at) : null,
      createdAt: String(r.created_at), updatedAt: String(r.updated_at),
    };
  }
}
