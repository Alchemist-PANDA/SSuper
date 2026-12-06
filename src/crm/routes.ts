/**
 * CRM API Routes — Server-side route handler for /api/crm/* endpoints
 *
 * All routes enforce tenant-scoped authorization. No endpoint trusts
 * a business_id from the frontend without session verification.
 */

import { CrmAuthService, hasPermission, sha256, verifyPassword, type CrmRole, type CrmUser, type CrmSession } from "./auth";
import { CrmDataService } from "./data";
import { CRM_MIGRATION_SQL, parseMigrationStatements } from "./schema";
import type { D1Like } from "../tenant_registry";
import { PropertyMediaService, suggestMediaTags } from "../property_retrieval";
import { ResourceGovernor, MEDIA_QUOTA_CAPS } from "../resource_governor";
import {
  buildPropertyMediaKey,
  sanitizeFilename,
  serveR2MediaWithRange,
  validateExternalMediaUrl,
  validateMediaUpload,
  verifyMagicBytes,
  type R2BucketLike,
  type R2UploadedPart,
} from "../media_storage";

/** Constant-time string comparison */
function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_LOGIN_PER_EMAIL = 5;
const MAX_FAILED_LOGIN_PER_IP = 15;
const loginFailuresMemory = new Map<string, number[]>();

async function isRateLimited(db: D1Like, key: string, maxAttempts: number): Promise<boolean> {
  const now = Date.now();
  const cutoff = now - LOGIN_WINDOW_MS;
  const mem = (loginFailuresMemory.get(key) || []).filter((t) => t > cutoff);
  loginFailuresMemory.set(key, mem);
  if (mem.length >= maxAttempts) return true;

  try {
    const cutoffIso = new Date(cutoff).toISOString();
    const row = await db
      .prepare("SELECT COUNT(*) as cnt FROM crm_audit_logs WHERE business_id = 'auth_rate_limit' AND entity_id = ? AND created_at > ?")
      .bind(key, cutoffIso)
      .first<{ cnt: number }>();
    if ((row?.cnt || 0) >= maxAttempts) return true;
  } catch { /* ignore if audit table not ready */ }
  return false;
}

async function recordFailedAuthAttempt(db: D1Like, key: string): Promise<void> {
  const now = Date.now();
  const cutoff = now - LOGIN_WINDOW_MS;
  const mem = (loginFailuresMemory.get(key) || []).filter((t) => t > cutoff);
  mem.push(now);
  loginFailuresMemory.set(key, mem);

  try {
    const id = `rl_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    await db
      .prepare("INSERT INTO crm_audit_logs (id, business_id, user_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'auth_rate_limit', 'anonymous', 'auth.failed', 'rate_limit', ?, '{}', ?)")
      .bind(id, key, new Date(now).toISOString())
      .run();
  } catch { /* non-fatal */ }
}

interface CrmRouteContext {
  db: D1Like;
  request: Request;
  url: URL;
  corsHeaders: Record<string, string>;
  adminToken?: string;
  mediaBucket?: R2BucketLike;
}

interface AuthenticatedContext extends CrmRouteContext {
  user: CrmUser;
  session: CrmSession;
  auth: CrmAuthService;
  data: CrmDataService;
}

// Ensure CRM schema exists
let schemaMigrated = false;
async function ensureCrmSchema(db: D1Like): Promise<void> {
  if (schemaMigrated) return;
  const statements = parseMigrationStatements(CRM_MIGRATION_SQL);
  for (const stmt of statements) {
    try { await db.prepare(stmt).run(); } catch { /* IF NOT EXISTS handles idempotency */ }
  }
  schemaMigrated = true;
}

/** Extract session token from cookie or Authorization header */
function extractCrmToken(request: Request): string | null {
  // Cookie
  const cookieHeader = request.headers.get("Cookie");
  if (cookieHeader) {
    const match = cookieHeader.match(/crm_session=([^;]+)/);
    if (match) return decodeURIComponent(match[1]);
  }
  // Authorization header
  const auth = request.headers.get("Authorization");
  if (auth?.startsWith("Bearer crm:")) return auth.slice(11);
  return null;
}

/** Create HttpOnly session cookie */
function crmSessionCookie(token: string, maxAge = 86400): string {
  return `crm_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}; Secure`;
}

function clearCrmCookie(): string {
  return "crm_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure";
}

/** Verify CSRF for mutation requests */
function verifyCrmCsrf(request: Request, session: CrmSession): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  const csrfHeader = request.headers.get("X-CRM-CSRF");
  return csrfHeader === session.csrfToken;
}

/** Main CRM route handler — returns Response or null if route not matched */
export async function handleCrmRoutes(ctx: CrmRouteContext): Promise<Response | null> {
  const { db, request, url, corsHeaders } = ctx;
  if (!url.pathname.startsWith("/api/crm")) return null;

  await ensureCrmSchema(db);

  const auth = new CrmAuthService(db);
  const data = new CrmDataService(db);
  const json = (body: unknown, status = 200, headers?: Record<string, string>) =>
    Response.json(body, { status, headers: { ...corsHeaders, ...headers } });
  const error = (msg: string, status: number) => json({ error: msg }, status);

  // ---- Public Routes ----

  // POST /api/crm/login
  if (url.pathname === "/api/crm/login" && request.method === "POST") {
    try {
      const body = await request.json() as { email?: string; password?: string };
      if (!body.email || !body.password) return error("Email and password required", 400);

      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      const emailKey = `email:${await sha256(body.email.toLowerCase().trim())}`;
      const ipKey = `ip:${await sha256(ip)}`;

      if ((await isRateLimited(db, emailKey, MAX_FAILED_LOGIN_PER_EMAIL)) || (await isRateLimited(db, ipKey, MAX_FAILED_LOGIN_PER_IP))) {
        return json({ error: "Too many failed login attempts. Please try again later." }, 429, { "Retry-After": "900" });
      }

      const result = await auth.login(body.email, body.password, ip === "unknown" ? undefined : ip);
      if (!result) {
        await recordFailedAuthAttempt(db, emailKey);
        await recordFailedAuthAttempt(db, ipKey);
        return error("Invalid credentials", 401);
      }

      return json(
        { user: result.user, csrfToken: result.csrfToken, expiresAt: result.expiresAt },
        200,
        { "Set-Cookie": crmSessionCookie(result.sessionToken) },
      );
    } catch { return error("Login failed", 500); }
  }

  // POST /api/crm/logout
  if (url.pathname === "/api/crm/logout" && request.method === "POST") {
    const token = extractCrmToken(request);
    if (token) await auth.logout(token);
    return json({ success: true }, 200, { "Set-Cookie": clearCrmCookie() });
  }

  // POST /api/crm/setup — Initial setup (creates first business_admin from admin token)
  if (url.pathname === "/api/crm/setup" && request.method === "POST") {
    try {
      const body = await request.json() as { adminToken?: string; businessId?: string; email?: string; password?: string; displayName?: string };
      if (!body.adminToken || !body.businessId || !body.email || !body.password) {
        return error("Missing required fields", 400);
      }
      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      const setupIpKey = `setup_ip:${await sha256(ip)}`;
      if (await isRateLimited(db, setupIpKey, 5)) {
        return json({ error: "Too many setup attempts. Please try again later." }, 429, { "Retry-After": "900" });
      }
      // Verify admin token with constant-time comparison
      if (!ctx.adminToken || !timingSafeEqualStr(body.adminToken, ctx.adminToken)) {
        await recordFailedAuthAttempt(db, setupIpKey);
        return error("Invalid admin token", 403);
      }
      if (body.password.length < 8) {
        return error("Password must be at least 8 characters", 400);
      }
      // Check if business exists
      const bizRow = await db.prepare("SELECT id FROM businesses WHERE id = ? OR slug = ?").bind(body.businessId, body.businessId).first<{ id: string }>();
      if (!bizRow) return error("Business not found", 404);

      const user = await auth.createUser({
        businessId: bizRow.id,
        email: body.email,
        displayName: body.displayName || body.email.split("@")[0],
        password: body.password,
        role: "business_admin",
      });

      // Initialize pipeline stages
      await data.ensurePipelineStages(bizRow.id);

      return json({ user, message: "CRM user created. Use /api/crm/login to sign in." }, 201);
    } catch (e) {
      return error(e instanceof Error ? e.message : "Setup failed", 400);
    }
  }

  // POST /api/crm/accept-invite — Accept invitation and set initial password
  if (url.pathname === "/api/crm/accept-invite" && request.method === "POST") {
    try {
      const body = (await request.json()) as { token?: string; password?: string; displayName?: string };
      if (!body.token || !body.password) return error("Invitation token and password required", 400);
      if (body.password.length < 8) return error("Password must be at least 8 characters", 400);

      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      const ipKey = `accept_invite_ip:${await sha256(ip)}`;
      if (await isRateLimited(db, ipKey, 10)) {
        return json({ error: "Too many attempts. Please try again later." }, 429);
      }

      const newUser = await auth.acceptInvitation(body.token, body.password, body.displayName);
      await data.ensurePipelineStages(newUser.businessId);
      await data.logCrmAudit(newUser.businessId, newUser.id, "invitation.accept", "user", newUser.id, {
        email: newUser.email,
        role: newUser.role,
      });

      return json({ success: true, message: "Account created successfully. Please log in.", user: newUser }, 201);
    } catch (e) {
      return error(e instanceof Error ? e.message : "Invitation acceptance failed", 400);
    }
  }

  // POST /api/crm/forgot-password — Request password recovery
  if (url.pathname === "/api/crm/forgot-password" && request.method === "POST") {
    try {
      const body = (await request.json()) as { email?: string };
      if (!body.email) return error("Email required", 400);

      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      const ipKey = `pw_reset_ip:${await sha256(ip)}`;
      if (await isRateLimited(db, ipKey, 5)) {
        return json({ error: "Too many reset attempts. Please try again later." }, 429);
      }

      const result = await auth.createPasswordReset(body.email);
      if (result) {
        const targetUser = await auth.getUserByEmail(body.email);
        if (targetUser) {
          await data.logCrmAudit(
            targetUser.businessId,
            targetUser.id,
            "password_reset.requested",
            "user",
            targetUser.id,
            { ip: ip === "unknown" ? undefined : ip },
          );
        }
      }

      // Security: Never expose resetToken in the public response; always return a uniform message
      return json({
        success: true,
        message: "If an active account exists with this email, a recovery request has been logged. Contact your administrator for your one-time recovery link.",
      });
    } catch {
      return error("Password recovery request failed", 500);
    }
  }

  // POST /api/crm/reset-password — Complete password reset with token
  if (url.pathname === "/api/crm/reset-password" && request.method === "POST") {
    try {
      const body = (await request.json()) as { token?: string; newPassword?: string };
      if (!body.token || !body.newPassword) return error("Reset token and new password required", 400);
      if (body.newPassword.length < 8) return error("Password must be at least 8 characters", 400);

      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      const ipKey = `pw_reset_exec_ip:${await sha256(ip)}`;
      if (await isRateLimited(db, ipKey, 5)) {
        return json({ error: "Too many attempts. Please try again later." }, 429);
      }

      const ok = await auth.resetPassword(body.token, body.newPassword);
      if (!ok) return error("Invalid or expired password reset token", 400);

      return json({ success: true, message: "Password updated successfully. Please sign in with your new password." });
    } catch (e) {
      return error(e instanceof Error ? e.message : "Password reset failed", 400);
    }
  }

  // ---- Authenticated Routes ----

  const token = extractCrmToken(request);
  if (!token) return error("Authentication required", 401);

  const sessionResult = await auth.validateSession(token);
  if (!sessionResult) return json({ error: "Session expired" }, 401, { "Set-Cookie": clearCrmCookie() });

  const { user, session } = sessionResult;

  // Strict cross-tenant isolation enforcement:
  // Non-platform users cannot access data of another business
  if (user.role !== "platform_owner") {
    const requestedBiz = url.searchParams.get("business_id") || url.searchParams.get("businessId") || request.headers.get("X-Business-Id");
    if (requestedBiz && requestedBiz !== user.businessId) {
      return error("Forbidden: Cross-tenant access denied", 403);
    }
  }

  // Resolve target business for operations (platform_owner can specify business_id)
  const getTargetBiz = (body?: Record<string, unknown>): string => {
    if (user.role === "platform_owner") {
      const q = url.searchParams.get("business_id") || url.searchParams.get("businessId");
      if (q) return q;
      const h = request.headers.get("X-Business-Id");
      if (h) return h;
      if (body && typeof body.businessId === "string" && body.businessId) return body.businessId;
    }
    return user.businessId;
  };

  // CSRF check for mutations
  if (!verifyCrmCsrf(request, session)) {
    return error("CSRF validation failed", 403);
  }

  const actx: AuthenticatedContext = { ...ctx, user, session, auth, data };

  // GET /api/crm/me
  if (url.pathname === "/api/crm/me" && request.method === "GET") {
    let businesses: { id: string; slug: string; name: string }[] | undefined = undefined;
    if (user.role === "platform_owner") {
      try {
        const { results } = await db.prepare("SELECT id, slug, name FROM businesses ORDER BY name ASC").all<{ id: string; slug: string; name: string }>();
        businesses = results || [];
      } catch {
        businesses = [];
      }
    }
    return json({ user, csrfToken: session.csrfToken, businesses });
  }

  // POST /api/crm/change-password (Authenticated user changes their own password)
  if (url.pathname === "/api/crm/change-password" && request.method === "POST") {
    try {
      const body = (await request.json()) as { oldPassword?: string; currentPassword?: string; newPassword?: string };
      const currentPass = body.oldPassword || body.currentPassword;
      if (!currentPass || !body.newPassword) return error("Old and new passwords required", 400);
      if (body.newPassword.length < 8) return error("New password must be at least 8 characters", 400);

      const fullUser = await db
        .prepare("SELECT password_hash, password_salt FROM crm_memberships WHERE user_id = ?")
        .bind(user.id)
        .first<{ password_hash: string; password_salt: string }>();
      if (!fullUser) return error("User not found", 404);

      const valid = await verifyPassword(currentPass, fullUser.password_hash, fullUser.password_salt);
      if (!valid) return error("Current password is incorrect", 400);

      await auth.changePassword(user.id, body.newPassword);
      return json({ success: true, message: "Password updated successfully. Please sign in again." });
    } catch (e) {
      return error(e instanceof Error ? e.message : "Password change failed", 400);
    }
  }

  const targetBiz = getTargetBiz();

  // ---- Dashboard ----
  if (url.pathname === "/api/crm/dashboard" && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.analytics.read")) return error("Forbidden", 403);
    const dashboard = await data.getDashboard(targetBiz);
    return json(dashboard);
  }

  // ---- Leads ----
  if (url.pathname === "/api/crm/leads" && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.leads.read")) return error("Forbidden", 403);
    const result = await data.listLeads({
      businessId: targetBiz,
      search: url.searchParams.get("search") || undefined,
      pipelineStage: url.searchParams.get("stage") || undefined,
      qualificationStatus: url.searchParams.get("status") || undefined,
      assignedTo: url.searchParams.get("assigned") || undefined,
      priority: url.searchParams.get("priority") || undefined,
      sortBy: url.searchParams.get("sort") || undefined,
      sortDir: (url.searchParams.get("dir") as "asc" | "desc") || undefined,
      limit: Number(url.searchParams.get("limit")) || 25,
      offset: Number(url.searchParams.get("offset")) || 0,
    });
    return json(result);
  }

  if (url.pathname === "/api/crm/leads" && request.method === "POST") {
    if (!hasPermission(user.role as CrmRole, "crm.leads.write")) return error("Forbidden", 403);
    const body = await request.json() as Record<string, unknown>;
    if (typeof body.contactId === "string" && body.contactId) {
      const contact = await data.getContact(targetBiz, body.contactId);
      if (!contact) return error("Contact not found", 404);
    }
    const lead = await data.createLead(targetBiz, body as Parameters<typeof data.createLead>[1]);
    await data.logCrmAudit(targetBiz, user.id, "lead.create", "lead", lead.id);
    return json(lead, 201);
  }

  // Single lead operations
  const leadMatch = url.pathname.match(/^\/api\/crm\/leads\/([^/]+)(.*)$/);
  if (leadMatch) {
    const leadId = leadMatch[1];
    const subPath = leadMatch[2];

    if (!subPath && request.method === "GET") {
      if (!hasPermission(user.role as CrmRole, "crm.leads.read")) return error("Forbidden", 403);
      const lead = await data.getLead(targetBiz, leadId);
      if (!lead) return error("Lead not found", 404);
      return json(lead);
    }

    if (!subPath && (request.method === "PUT" || request.method === "PATCH")) {
      if (!hasPermission(user.role as CrmRole, "crm.leads.write")) return error("Forbidden", 403);
      const existing = await data.getLead(targetBiz, leadId);
      if (!existing) return error("Lead not found", 404);
      const body = await request.json() as Record<string, unknown>;
      if (typeof body.contactId === "string" && body.contactId) {
        const contact = await data.getContact(targetBiz, body.contactId);
        if (!contact) return error("Contact not found", 404);
      }
      const lead = await data.updateLead(targetBiz, leadId, body);
      await data.logCrmAudit(targetBiz, user.id, "lead.update", "lead", leadId, { changes: Object.keys(body) });
      return json(lead);
    }

    if (!subPath && request.method === "DELETE") {
      if (!hasPermission(user.role as CrmRole, "crm.leads.delete")) return error("Forbidden", 403);
      const existing = await data.getLead(targetBiz, leadId);
      if (!existing) return error("Lead not found", 404);
      await data.deleteLead(targetBiz, leadId);
      await data.logCrmAudit(targetBiz, user.id, "lead.delete", "lead", leadId);
      return json({ success: true });
    }

    // Activities for a lead
    if (subPath === "/activities" && request.method === "GET") {
      if (!hasPermission(user.role as CrmRole, "crm.activities.read")) return error("Forbidden", 403);
      const existing = await data.getLead(targetBiz, leadId);
      if (!existing) return error("Lead not found", 404);
      const activities = await data.getActivities(targetBiz, leadId);
      return json(activities);
    }

    if (subPath === "/activities" && request.method === "POST") {
      if (!hasPermission(user.role as CrmRole, "crm.activities.write")) return error("Forbidden", 403);
      const existing = await data.getLead(targetBiz, leadId);
      if (!existing) return error("Lead not found", 404);
      const body = await request.json() as { activityType?: string; title?: string; subject?: string; description?: string; body?: string };
      const title = body.title || body.subject || "Note";
      const description = body.description || body.body || "";
      const activityType = body.activityType || "note";
      const activity = await data.createActivity(targetBiz, { leadId, userId: user.id, activityType, title, description });
      await data.logCrmAudit(targetBiz, user.id, "activity.create", "activity", activity.id, { leadId });
      return json(activity, 201);
    }

    // Tasks for a lead
    if (subPath === "/tasks" && request.method === "GET") {
      if (!hasPermission(user.role as CrmRole, "crm.tasks.read")) return error("Forbidden", 403);
      const existing = await data.getLead(targetBiz, leadId);
      if (!existing) return error("Lead not found", 404);
      const tasks = await data.listTasks(targetBiz, { leadId });
      return json(tasks);
    }

    if (subPath === "/tasks" && request.method === "POST") {
      if (!hasPermission(user.role as CrmRole, "crm.tasks.write")) return error("Forbidden", 403);
      const existing = await data.getLead(targetBiz, leadId);
      if (!existing) return error("Lead not found", 404);
      const body = await request.json() as { title: string; description?: string; dueDate?: string; priority?: string; assignedTo?: string };
      const task = await data.createTask(targetBiz, { leadId, title: body.title, description: body.description, dueDate: body.dueDate, priority: body.priority, assignedTo: body.assignedTo });
      await data.logCrmAudit(targetBiz, user.id, "task.create", "task", task.id, { leadId });
      return json(task, 201);
    }
  }

  // ---- Pipeline ----
  if (url.pathname === "/api/crm/pipeline" && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.pipeline.read")) return error("Forbidden", 403);
    const stages = await data.ensurePipelineStages(targetBiz);
    // Get leads grouped by stage
    const leadsResult = await data.listLeads({ businessId: targetBiz, limit: 100 });
    const pipeline = stages.map((s) => ({
      ...s,
      leads: leadsResult.leads.filter((l) => {
        const lStage = (l.pipelineStage || "").toLowerCase();
        const sName = s.name.toLowerCase();
        return lStage === sName || lStage.startsWith(sName) || sName.startsWith(lStage);
      }),
    }));
    return json(pipeline);
  }

  // ---- Tasks ----
  if (url.pathname === "/api/crm/tasks" && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.tasks.read")) return error("Forbidden", 403);
    const tasks = await data.listTasks(targetBiz, {
      status: url.searchParams.get("status") || undefined,
      assignedTo: url.searchParams.get("assigned") || undefined,
      leadId: url.searchParams.get("lead_id") || undefined,
    });
    return json(tasks);
  }

  if (url.pathname === "/api/crm/tasks" && request.method === "POST") {
    if (!hasPermission(user.role as CrmRole, "crm.tasks.write")) return error("Forbidden", 403);
    const body = await request.json() as { leadId?: string; title: string; description?: string; dueDate?: string; priority?: string; assignedTo?: string };
    if (body.leadId) {
      const existingLead = await data.getLead(targetBiz, body.leadId);
      if (!existingLead) return error("Lead not found", 404);
    }
    const task = await data.createTask(targetBiz, { leadId: body.leadId, title: body.title, description: body.description, dueDate: body.dueDate, priority: body.priority, assignedTo: body.assignedTo });
    await data.logCrmAudit(targetBiz, user.id, "task.create", "task", task.id, { leadId: body.leadId });
    return json(task, 201);
  }

  const taskMatch = url.pathname.match(/^\/api\/crm\/tasks\/([^/]+)$/);
  if (taskMatch && (request.method === "PUT" || request.method === "PATCH")) {
    if (!hasPermission(user.role as CrmRole, "crm.tasks.write")) return error("Forbidden", 403);
    const existingTask = await data.getTask(targetBiz, taskMatch[1]);
    if (!existingTask) return error("Task not found", 404);
    const body = await request.json() as Record<string, unknown>;
    const task = await data.updateTask(targetBiz, taskMatch[1], body as Parameters<typeof data.updateTask>[2]);
    await data.logCrmAudit(targetBiz, user.id, "task.update", "task", taskMatch[1]);
    return json(task);
  }

  // ---- Export ----
  if ((url.pathname === "/api/crm/export/leads" || url.pathname === "/api/crm/export/csv") && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.leads.export")) return error("Forbidden", 403);
    const result = await data.listLeads({
      businessId: targetBiz,
      pipelineStage: url.searchParams.get("stage") || undefined,
      limit: 1000,
    });
    const csv = data.exportLeadsCsv(result.leads);
    await data.logCrmAudit(targetBiz, user.id, "leads.export", "export", undefined, { count: result.leads.length });
    return new Response(csv, {
      headers: {
        ...corsHeaders,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="leads-${targetBiz}-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  }

  // ---- Users (business admin & platform owner) ----
  if (url.pathname === "/api/crm/users" && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.users.read")) return error("Forbidden", 403);
    const targetBiz = getTargetBiz();
    const users = await auth.listUsers(targetBiz);
    return json(users);
  }

  if (url.pathname === "/api/crm/users" && request.method === "POST") {
    if (!hasPermission(user.role as CrmRole, "crm.users.write")) return error("Forbidden", 403);
    const body = (await request.json()) as { email?: string; displayName?: string; password?: string; role?: string; businessId?: string };
    if (!body.email || !body.password || body.password.length < 8) {
      return error("Valid email and password (min 8 chars) required", 400);
    }
    const targetBiz = getTargetBiz(body as Record<string, unknown>);
    const requestedRole = (body.role || "sales_rep") as CrmRole;

    // Strict role hierarchy:
    // business_admin can ONLY create sales_manager or sales_rep
    if (user.role === "business_admin") {
      if (!["sales_manager", "sales_rep"].includes(requestedRole)) {
        return error("Business administrators can only provision sales managers or sales representatives", 403);
      }
    } else if (user.role !== "platform_owner") {
      return error("Forbidden: Insufficient privileges to create users", 403);
    }

    try {
      const newUser = await auth.createUser({
        businessId: targetBiz,
        email: body.email,
        displayName: body.displayName || body.email.split("@")[0],
        password: body.password,
        role: requestedRole,
      });
      await data.logCrmAudit(targetBiz, user.id, "user.create", "user", newUser.id, { email: newUser.email, role: newUser.role });
      return json(newUser, 201);
    } catch (e) {
      return error(e instanceof Error ? e.message : "User creation failed", 400);
    }
  }

  // POST /api/crm/users/:userId/reset-link (Admin-issued out-of-band recovery link)
  if (url.pathname.startsWith("/api/crm/users/") && url.pathname.endsWith("/reset-link") && request.method === "POST") {
    if (!hasPermission(user.role as CrmRole, "crm.users.write")) return error("Forbidden", 403);
    const targetUserId = url.pathname.slice("/api/crm/users/".length, -"/reset-link".length);
    if (!targetUserId) return error("User ID required", 400);

    const targetUser = await auth.getUserById(targetUserId);
    if (!targetUser) return error("User not found", 404);

    if (user.role !== "platform_owner") {
      if (targetUser.businessId !== user.businessId) {
        return error("Forbidden: Cross-tenant user recovery denied", 403);
      }
      if (targetUser.role === "platform_owner" || targetUser.role === "business_admin") {
        return error("Business administrators can only issue recovery links for sales managers or sales representatives", 403);
      }
    }

    const reset = await auth.createPasswordReset(targetUser.email);
    if (!reset) return error("Cannot generate recovery link for inactive user", 400);

    await data.logCrmAudit(targetUser.businessId, user.id, "password_reset.admin_issued", "user", targetUser.id, {
      targetEmail: targetUser.email,
    });
    return json({
      success: true,
      expiresAt: reset.expiresAt,
      resetUrl: `/crm?reset=${reset.resetToken}`,
    });
  }

  // ---- Invitations (Initial password setup without plaintext transmission) ----
  if (url.pathname === "/api/crm/invitations" && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.invitations.read")) return error("Forbidden", 403);
    const targetBiz = getTargetBiz();
    const invitations = await auth.listInvitations(targetBiz);
    return json(invitations);
  }

  if (url.pathname === "/api/crm/invitations" && request.method === "POST") {
    if (!hasPermission(user.role as CrmRole, "crm.invitations.write")) return error("Forbidden", 403);
    const body = (await request.json()) as { email?: string; displayName?: string; role?: string; businessId?: string; expiresInHours?: number };
    if (!body.email) return error("Email required", 400);
    const targetBiz = getTargetBiz(body as Record<string, unknown>);
    const requestedRole = (body.role || "sales_rep") as CrmRole;

    // Strict role hierarchy for invitations:
    if (user.role === "business_admin") {
      if (!["sales_manager", "sales_rep"].includes(requestedRole)) {
        return error("Business administrators can only invite sales managers or sales representatives", 403);
      }
    } else if (user.role !== "platform_owner") {
      return error("Forbidden", 403);
    }

    try {
      const result = await auth.createInvitation({
        businessId: targetBiz,
        email: body.email,
        role: requestedRole,
        displayName: body.displayName,
        invitedBy: user.email,
        expiresInHours: body.expiresInHours,
      });
      await data.logCrmAudit(targetBiz, user.id, "invitation.create", "invitation", result.invitationId, { email: body.email, role: requestedRole });
      return json({
        ...result,
        inviteUrl: `/crm?invite=${result.inviteToken}`,
      }, 201);
    } catch (e) {
      return error(e instanceof Error ? e.message : "Invitation creation failed", 400);
    }
  }

  // ---- Automations & Missed Follow-Up Detection ----
  if (url.pathname === "/api/crm/automations" && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.analytics.read")) return error("Forbidden", 403);
    const executions = await data.listAutomationExecutions(targetBiz);
    return json({ executions });
  }

  if (url.pathname === "/api/crm/automations/check-followups" && request.method === "POST") {
    if (!hasPermission(user.role as CrmRole, "crm.tasks.write")) return error("Forbidden", 403);
    const result = await data.detectMissedFollowUps(targetBiz);
    if (result.escalatedCount > 0) {
      await data.recordAutomationExecution(targetBiz, {
        eventId: `followup_${Date.now()}`,
        automationType: "missed_followup_escalation",
        executionState: "executed",
        message: `Detected ${result.overdueTasks.length} overdue tasks; escalated ${result.escalatedCount} to urgent.`,
      });
    }
    return json(result);
  }

  // ---- Analytics ----
  if (url.pathname === "/api/crm/analytics" && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.analytics.read")) return error("Forbidden", 403);
    const dashboard = await data.getDashboard(targetBiz);
    return json(dashboard);
  }

  // ---- Audit Logs ----
  if (url.pathname === "/api/crm/audit" && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.audit.read")) return error("Forbidden", 403);
    const { results } = await db
      .prepare("SELECT * FROM crm_audit_logs WHERE business_id = ? ORDER BY created_at DESC LIMIT 100")
      .bind(targetBiz)
      .all<Record<string, unknown>>();
    return json(results || []);
  }

  // ---- Property & Media Library ----
  if (url.pathname === "/api/crm/media/usage" && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.leads.read")) return error("Forbidden", 403);
    const governor = new ResourceGovernor(db);
    const usage = await governor.getMediaUsageSummary(targetBiz);
    return json({
      ...usage,
      r2Enabled: Boolean(ctx.mediaBucket),
    });
  }

  if (url.pathname === "/api/crm/properties" && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.leads.read")) return error("Forbidden", 403);
    const propSvc = new PropertyMediaService(db);
    const publishStatus = url.searchParams.get("status") || "all";
    const search = url.searchParams.get("search") || undefined;
    const properties = await propSvc.listProperties(targetBiz, { publishStatus, search });
    // Attach media counts & cover preview
    const enriched = await Promise.all(
      properties.map(async (p) => {
        const media = await propSvc.listMediaForProperty(targetBiz, p.id, false);
        return { ...p, mediaCount: media.length, media };
      }),
    );
    return json({ properties: enriched });
  }

  if (url.pathname === "/api/crm/properties" && request.method === "POST") {
    if (!hasPermission(user.role as CrmRole, "crm.leads.write")) return error("Forbidden", 403);
    if (targetBiz === "__platform__") {
      return error("Please select a tenant business before creating a property.", 400);
    }
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body.name !== "string" || body.name.trim().length < 2) {
      return error("Property name must be at least 2 characters", 400);
    }
    const rawCurrency = typeof body.currency === "string" ? body.currency.trim().toUpperCase() : "USD";
    if (!/^[A-Z]{2,6}$/.test(rawCurrency)) {
      return error("Currency must be a valid 2-6 letter code (e.g. USD, AED, EUR).", 400);
    }
    const rawPrice = body.price === null || body.price === undefined || body.price === "" ? null : Number(body.price);
    if (rawPrice !== null && (!Number.isFinite(rawPrice) || rawPrice < 0)) {
      return error("Price must be a valid non-negative number.", 400);
    }
    const propSvc = new PropertyMediaService(db);
    const created = await propSvc.createProperty(targetBiz, {
      name: body.name,
      aliases: Array.isArray(body.aliases) ? body.aliases.map(String) : [],
      keywords: Array.isArray(body.keywords) ? body.keywords.map(String) : [],
      description: typeof body.description === "string" ? body.description : "",
      location: typeof body.location === "string" ? body.location : "",
      address: typeof body.address === "string" ? body.address : "",
      propertyType: typeof body.propertyType === "string" ? body.propertyType : "residential",
      price: rawPrice,
      currency: rawCurrency,
      bedrooms: typeof body.bedrooms === "number" ? body.bedrooms : null,
      bathrooms: typeof body.bathrooms === "number" ? body.bathrooms : null,
      areaSqft: typeof body.areaSqft === "number" ? body.areaSqft : null,
      amenities: Array.isArray(body.amenities) ? body.amenities.map(String) : [],
      availabilityStatus: (body.availabilityStatus as "available") || "available",
      publishStatus: (body.publishStatus as "published") || "published",
    });
    return json({ property: created }, 201);
  }

  const propMatch = url.pathname.match(/^\/api\/crm\/properties\/([^/]+)$/);
  if (propMatch) {
    const propertyId = propMatch[1];
    const propSvc = new PropertyMediaService(db);
    if (request.method === "GET") {
      if (!hasPermission(user.role as CrmRole, "crm.leads.read")) return error("Forbidden", 403);
      const property = await propSvc.getProperty(targetBiz, propertyId);
      if (!property) return error("Property not found", 404);
      const media = await propSvc.listMediaForProperty(targetBiz, propertyId, false);
      return json({ property, media });
    }
    if (request.method === "PUT") {
      if (!hasPermission(user.role as CrmRole, "crm.leads.write")) return error("Forbidden", 403);
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body) return error("Invalid JSON body", 400);
      if (body.currency !== undefined) {
        const rawCur = String(body.currency).trim().toUpperCase();
        if (!/^[A-Z]{2,6}$/.test(rawCur)) {
          return error("Currency must be a valid 2-6 letter code (e.g. USD, AED, EUR).", 400);
        }
        body.currency = rawCur;
      }
      if (body.price !== undefined && body.price !== null && body.price !== "") {
        const pNum = Number(body.price);
        if (!Number.isFinite(pNum) || pNum < 0) {
          return error("Price must be a valid non-negative number.", 400);
        }
        body.price = pNum;
      }
      const updated = await propSvc.updateProperty(targetBiz, propertyId, body as never);
      if (!updated) return error("Property not found", 404);
      return json({ property: updated });
    }
    if (request.method === "DELETE") {
      if (!hasPermission(user.role as CrmRole, "crm.leads.write")) return error("Forbidden", 403);
      const existingMedia = await propSvc.listMediaForProperty(targetBiz, propertyId, false);
      let freedBytes = 0;
      for (const m of existingMedia) {
        if (m.storageKind === "r2" && m.r2ObjectKey) {
          if (ctx.mediaBucket) await ctx.mediaBucket.delete(m.r2ObjectKey).catch(() => undefined);
          freedBytes += m.fileSize;
        }
      }
      const deleted = await propSvc.deleteProperty(targetBiz, propertyId);
      if (!deleted) return error("Property not found", 404);
      if (freedBytes > 0) {
        await new ResourceGovernor(db).releaseMediaStorage(targetBiz, 0, freedBytes);
      }
      return json({ deleted: true });
    }
  }

  const propUploadMatch = url.pathname.match(/^\/api\/crm\/properties\/([^/]+)\/media\/upload$/);
  if (propUploadMatch && request.method === "POST") {
    if (!hasPermission(user.role as CrmRole, "crm.leads.write")) return error("Forbidden", 403);
    if (!ctx.mediaBucket) {
      return json(
        {
          error: "Cloudflare R2 is not enabled on this account yet. Use approved external media URLs or enable R2 in the Cloudflare Dashboard.",
          code: "r2_not_enabled",
        },
        503,
      );
    }
    const propertyId = propUploadMatch[1];
    const propSvc = new PropertyMediaService(db);
    const property = await propSvc.getProperty(targetBiz, propertyId);
    if (!property) return error("Property not found", 404);

    const formData = await request.formData().catch(() => null);
    if (!formData) return error("Expected multipart/form-data upload", 400);
    const file = formData.get("file");
    if (!file || typeof file === "string") return error("Missing file field", 400);

    const fileObj = file as unknown as File;
    const arrayBuf = await fileObj.arrayBuffer();
    const bytes = new Uint8Array(arrayBuf);
    const caption = String(formData.get("caption") || "");
    const rawTags = String(formData.get("tags") || "");
    const requestedType = String(formData.get("mediaType") || "");
    const isCustomerVisible = String(formData.get("isCustomerVisible") || "true") !== "false";

    const rawMime = (fileObj.type || "").toLowerCase().split(";")[0].trim();
    const extMimeMap: Record<string, string> = {
      webp: "image/webp",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      gif: "image/gif",
      mp4: "video/mp4",
      webm: "video/webm",
      pdf: "application/pdf",
    };
    const fileExt = (fileObj.name || "").split(".").pop()?.toLowerCase() || "";
    const resolvedMime =
      rawMime && rawMime !== "application/octet-stream"
        ? rawMime
        : extMimeMap[fileExt] || "application/octet-stream";

    const validation = validateMediaUpload({
      filename: fileObj.name || "upload",
      mimeType: resolvedMime,
      bytes,
      requestedMediaType: requestedType,
    });
    if (!validation.valid) {
      return error(validation.error || "Invalid media file", 400);
    }

    const idempotencyKey =
      request.headers.get("X-Idempotency-Key")?.trim() ||
      String(formData.get("clientUploadId") || "").trim();
    const mediaId = idempotencyKey
      ? `med_${(await sha256(`${targetBiz}:${propertyId}:${idempotencyKey}`)).slice(0, 16)}`
      : `med_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

    if (idempotencyKey) {
      const existingMedia = await propSvc.getMediaRecord(targetBiz, mediaId);
      if (existingMedia) {
        return json({ media: existingMedia, deduplicated: true }, 200);
      }
    }

    const governor = new ResourceGovernor(db);
    let reservation: { allowed: boolean; reason?: string };
    try {
      reservation = await governor.reserveMediaStorage(targetBiz, bytes.byteLength, 1);
    } catch (err) {
      return error(err instanceof Error ? `Quota check failed: ${err.message}` : "Quota check failed", 500);
    }
    if (!reservation.allowed) {
      return error(reservation.reason || "Media storage quota exceeded", 429);
    }

    const objectKey = buildPropertyMediaKey(targetBiz, propertyId, mediaId, validation.ext);

    try {
      await ctx.mediaBucket.put(objectKey, bytes, {
        httpMetadata: { contentType: resolvedMime },
        customMetadata: { businessId: targetBiz, propertyId, mediaId },
      });
      await governor.commitMediaStorage(targetBiz, bytes.byteLength, bytes.byteLength);
    } catch (err) {
      await governor.releaseMediaStorage(targetBiz, bytes.byteLength, 0).catch(() => undefined);
      await ctx.mediaBucket.delete(objectKey).catch(() => undefined);
      return error(err instanceof Error ? `Failed to store media in R2: ${err.message}` : "Failed to store media object in R2", 500);
    }

    const parsedTags = rawTags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    const finalTags =
      parsedTags.length > 0
        ? parsedTags
        : suggestMediaTags(validation.sanitizedFilename, caption, validation.normalizedKind);

    let thumbnailUrl: string | undefined;
    const posterFile = formData.get("poster");
    if (
      validation.normalizedKind === "video" &&
      posterFile &&
      typeof posterFile === "object" &&
      "arrayBuffer" in posterFile &&
      posterFile.size > 0 &&
      posterFile.size <= 512 * 1024
    ) {
      try {
        const posterBytes = new Uint8Array(await (posterFile as File).arrayBuffer());
        const posterResv = await governor.reserveMediaStorage(targetBiz, posterBytes.byteLength, 1);
        if (posterResv.allowed) {
          await ctx.mediaBucket.put(`${objectKey}.poster.webp`, posterBytes, {
            httpMetadata: { contentType: "image/webp" },
            customMetadata: { businessId: targetBiz, propertyId, mediaId, role: "video_poster" },
          });
          await governor.commitMediaStorage(targetBiz, posterBytes.byteLength, posterBytes.byteLength);
          thumbnailUrl = `/api/b/${encodeURIComponent(targetBiz)}/media/${encodeURIComponent(mediaId)}?poster=1`;
        }
      } catch {
        // Non-fatal: existing videos without posters continue working
      }
    }

    try {
      const media = await propSvc.addMediaRecord({
        id: mediaId,
        businessId: targetBiz,
        propertyId,
        mediaType: validation.normalizedKind,
        storageKind: "r2",
        r2ObjectKey: objectKey,
        filename: validation.sanitizedFilename,
        caption,
        tags: finalTags,
        mimeType: resolvedMime,
        fileSize: bytes.byteLength,
        thumbnailUrl,
        isCustomerVisible,
      });

      return json({ media }, 201);
    } catch (err) {
      await governor.releaseMediaStorage(targetBiz, 0, bytes.byteLength).catch(() => undefined);
      await ctx.mediaBucket.delete(objectKey).catch(() => undefined);
      return error(err instanceof Error ? `Failed to save media record: ${err.message}` : "Failed to save media record", 500);
    }
  }

  // R2 Multipart Video Upload (for videos > 15 MiB up to 100 MiB)
  const mpuInitMatch = url.pathname.match(/^\/api\/crm\/properties\/([^/]+)\/media\/multipart\/init$/);
  if (mpuInitMatch && request.method === "POST") {
    if (!hasPermission(user.role as CrmRole, "crm.leads.write")) return error("Forbidden", 403);
    if (!ctx.mediaBucket || !ctx.mediaBucket.createMultipartUpload) {
      return error("Multipart R2 upload is not available on this environment", 503);
    }
    const propertyId = mpuInitMatch[1];
    const propSvc = new PropertyMediaService(db);
    const property = await propSvc.getProperty(targetBiz, propertyId);
    if (!property) return error("Property not found", 404);

    const body = (await request.json().catch(() => null)) as {
      filename?: string;
      mimeType?: string;
      fileSize?: number;
      clientUploadId?: string;
    } | null;
    if (!body) return error("Invalid JSON body", 400);

    const mime = (body.mimeType || "").toLowerCase().split(";")[0].trim();
    if (mime !== "video/mp4" && mime !== "video/webm") {
      return error("Multipart upload supports MP4 and WebM videos only.", 400);
    }
    const fileSize = Number(body.fileSize || 0);
    if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MEDIA_QUOTA_CAPS.maxVideoBytes) {
      return error(
        `Video size (${Math.ceil(fileSize / (1024 * 1024))} MiB) exceeds the ${Math.round(MEDIA_QUOTA_CAPS.maxVideoBytes / (1024 * 1024))} MiB limit.`,
        400,
      );
    }

    const partSizeBytes = 6 * 1024 * 1024;
    const expectedParts = Math.max(1, Math.ceil(fileSize / partSizeBytes));
    const idempKey = body.clientUploadId?.trim() || "";
    const mediaId = idempKey
      ? `med_${(await sha256(`${targetBiz}:${propertyId}:${idempKey}`)).slice(0, 16)}`
      : `med_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

    if (idempKey) {
      const existingMedia = await propSvc.getMediaRecord(targetBiz, mediaId);
      if (existingMedia) {
        return json({ media: existingMedia, deduplicated: true }, 200);
      }
    }

    const governor = new ResourceGovernor(db);
    const reservation = await governor.reserveMediaStorage(targetBiz, fileSize, expectedParts + 2);
    if (!reservation.allowed) {
      return error(reservation.reason || "Media storage quota exceeded", 429);
    }

    const ext = mime === "video/webm" ? "webm" : "mp4";
    const objectKey = buildPropertyMediaKey(targetBiz, propertyId, mediaId, ext);
    try {
      const mpu = await ctx.mediaBucket.createMultipartUpload(objectKey, {
        httpMetadata: { contentType: mime },
        customMetadata: { businessId: targetBiz, propertyId, mediaId },
      });
      return json({ uploadId: mpu.uploadId, mediaId, objectKey, partSizeBytes }, 201);
    } catch (err) {
      await governor.releaseMediaStorage(targetBiz, fileSize, 0).catch(() => undefined);
      return error(err instanceof Error ? `Failed to initialize multipart upload: ${err.message}` : "Failed to initialize multipart upload", 500);
    }
  }

  const mpuPartMatch = url.pathname.match(/^\/api\/crm\/properties\/([^/]+)\/media\/multipart\/([^/]+)\/part$/);
  if (mpuPartMatch && request.method === "PUT") {
    if (!hasPermission(user.role as CrmRole, "crm.leads.write")) return error("Forbidden", 403);
    if (!ctx.mediaBucket || !ctx.mediaBucket.resumeMultipartUpload) {
      return error("Multipart R2 upload is not available", 503);
    }
    const propertyId = mpuPartMatch[1];
    const uploadId = decodeURIComponent(mpuPartMatch[2]);
    const partNumber = Number(url.searchParams.get("partNumber") || 0);
    const objectKey = url.searchParams.get("objectKey") || "";
    const mimeType = (url.searchParams.get("mimeType") || "video/mp4").toLowerCase();
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 1000) {
      return error("Invalid partNumber", 400);
    }
    if (!objectKey.startsWith(`tenants/${targetBiz}/properties/${propertyId}/`)) {
      return error("Forbidden: Invalid object key scope", 403);
    }
    if (!request.body) return error("Missing part body", 400);

    try {
      const mpu = ctx.mediaBucket.resumeMultipartUpload(objectKey, uploadId);
      let partPayload: ArrayBuffer | ReadableStream<Uint8Array> = request.body;
      if (partNumber === 1) {
        const buf = await request.arrayBuffer();
        if (!verifyMagicBytes(new Uint8Array(buf), mimeType)) {
          return error(`Video signature does not match declared MIME type "${mimeType}".`, 400);
        }
        partPayload = buf;
      }
      const uploaded = await mpu.uploadPart(partNumber, partPayload);
      return json(uploaded, 200);
    } catch (err) {
      return error(err instanceof Error ? `Part ${partNumber} failed: ${err.message}` : "Part upload failed", 500);
    }
  }

  const mpuCompleteMatch = url.pathname.match(/^\/api\/crm\/properties\/([^/]+)\/media\/multipart\/([^/]+)\/complete$/);
  if (mpuCompleteMatch && request.method === "POST") {
    if (!hasPermission(user.role as CrmRole, "crm.leads.write")) return error("Forbidden", 403);
    if (!ctx.mediaBucket || !ctx.mediaBucket.resumeMultipartUpload) {
      return error("Multipart R2 upload is not available", 503);
    }
    const propertyId = mpuCompleteMatch[1];
    const uploadId = decodeURIComponent(mpuCompleteMatch[2]);
    const propSvc = new PropertyMediaService(db);
    const property = await propSvc.getProperty(targetBiz, propertyId);
    if (!property) return error("Property not found", 404);

    const body = (await request.json().catch(() => null)) as {
      mediaId?: string;
      objectKey?: string;
      filename?: string;
      mimeType?: string;
      fileSize?: number;
      caption?: string;
      tags?: string[];
      isCustomerVisible?: boolean;
      parts?: R2UploadedPart[];
      posterDataUrl?: string;
      durationSec?: number;
      videoWidth?: number;
      videoHeight?: number;
    } | null;
    if (!body || !body.objectKey || !Array.isArray(body.parts) || body.parts.length === 0) {
      return error("Invalid multipart completion payload", 400);
    }
    if (!body.objectKey.startsWith(`tenants/${targetBiz}/properties/${propertyId}/`)) {
      return error("Forbidden: Invalid object key scope", 403);
    }

    const fileSize = Number(body.fileSize || 0);
    const mime = (body.mimeType || "video/mp4").toLowerCase().split(";")[0].trim();
    const governor = new ResourceGovernor(db);
    let posterSize = 0;
    try {
      const mpu = ctx.mediaBucket.resumeMultipartUpload(body.objectKey, uploadId);
      await mpu.complete(body.parts);
      if (typeof body.posterDataUrl === "string" && body.posterDataUrl.startsWith("data:image/webp;base64,")) {
        const b64 = body.posterDataUrl.slice("data:image/webp;base64,".length);
        const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        if (bin.byteLength > 0 && bin.byteLength <= 512 * 1024) {
          posterSize = bin.byteLength;
          await ctx.mediaBucket.put(`${body.objectKey}.poster.webp`, bin.buffer, {
            httpMetadata: { contentType: "image/webp" },
          });
        }
      }
      await governor.commitMediaStorage(targetBiz, fileSize, fileSize + posterSize);

      const cleanName = sanitizeFilename(body.filename || "video.mp4");
      const finalTags =
        body.tags && body.tags.length > 0
          ? body.tags
          : suggestMediaTags(cleanName, body.caption || "", "video");

      const media = await propSvc.addMediaRecord({
        id: body.mediaId,
        businessId: targetBiz,
        propertyId,
        mediaType: "video",
        storageKind: "r2",
        r2ObjectKey: body.objectKey,
        filename: cleanName,
        caption: body.caption || "",
        tags: finalTags,
        mimeType: mime,
        fileSize,
        isCustomerVisible: body.isCustomerVisible !== false,
      });
      return json({ media }, 201);
    } catch (err) {
      await governor.releaseMediaStorage(targetBiz, fileSize, 0).catch(() => undefined);
      await ctx.mediaBucket.delete(body.objectKey).catch(() => undefined);
      await ctx.mediaBucket.delete(`${body.objectKey}.poster.webp`).catch(() => undefined);
      return error(err instanceof Error ? `Failed to complete multipart upload: ${err.message}` : "Failed to complete multipart upload", 500);
    }
  }

  const mpuAbortMatch = url.pathname.match(/^\/api\/crm\/properties\/([^/]+)\/media\/multipart\/([^/]+)$/);
  if (mpuAbortMatch && request.method === "DELETE") {
    if (!hasPermission(user.role as CrmRole, "crm.leads.write")) return error("Forbidden", 403);
    const propertyId = mpuAbortMatch[1];
    const uploadId = decodeURIComponent(mpuAbortMatch[2]);
    const objectKey = url.searchParams.get("objectKey") || "";
    const fileSize = Number(url.searchParams.get("fileSize") || 0);
    if (!objectKey.startsWith(`tenants/${targetBiz}/properties/${propertyId}/`)) {
      return error("Forbidden: Invalid object key scope", 403);
    }
    if (ctx.mediaBucket?.resumeMultipartUpload) {
      await ctx.mediaBucket.resumeMultipartUpload(objectKey, uploadId).abort().catch(() => undefined);
    }
    if (fileSize > 0) {
      await new ResourceGovernor(db).releaseMediaStorage(targetBiz, fileSize, 0).catch(() => undefined);
    }
    return json({ aborted: true }, 200);
  }

  const propExtMatch = url.pathname.match(/^\/api\/crm\/properties\/([^/]+)\/media\/external$/);
  if (propExtMatch && request.method === "POST") {
    if (!hasPermission(user.role as CrmRole, "crm.leads.write")) return error("Forbidden", 403);
    const propertyId = propExtMatch[1];
    const propSvc = new PropertyMediaService(db);
    const property = await propSvc.getProperty(targetBiz, propertyId);
    if (!property) return error("Property not found", 404);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body.url !== "string") return error("External url is required", 400);
    const urlCheck = validateExternalMediaUrl(body.url);
    if (!urlCheck.valid || !urlCheck.normalized) {
      return error(urlCheck.error || "Invalid external URL", 400);
    }

    const mediaType = (
      typeof body.mediaType === "string" &&
      ["image", "video", "document", "floor_plan", "brochure"].includes(body.mediaType)
        ? body.mediaType
        : "image"
    ) as "image" | "video" | "document" | "floor_plan" | "brochure";
    const filename = typeof body.filename === "string" && body.filename.trim()
      ? body.filename.trim().slice(0, 120)
      : urlCheck.normalized.split("/").pop()?.split("?")[0] || "external-media";
    const caption = typeof body.caption === "string" ? body.caption : "";
    const tags = Array.isArray(body.tags) ? body.tags.map(String) : suggestMediaTags(filename, caption, mediaType);

    const media = await propSvc.addMediaRecord({
      businessId: targetBiz,
      propertyId,
      mediaType,
      storageKind: "external",
      externalUrl: urlCheck.normalized,
      filename,
      caption,
      tags,
      mimeType:
        mediaType === "video"
          ? "video/mp4"
          : mediaType === "document" || mediaType === "brochure"
            ? "application/pdf"
            : "image/webp",
      fileSize: 0,
      isCustomerVisible: body.isCustomerVisible !== false,
    });
    return json({ media }, 201);
  }

  const propReorderMatch = url.pathname.match(/^\/api\/crm\/properties\/([^/]+)\/media\/reorder$/);
  if (propReorderMatch && request.method === "POST") {
    if (!hasPermission(user.role as CrmRole, "crm.leads.write")) return error("Forbidden", 403);
    const body = (await request.json().catch(() => null)) as { orderedIds?: string[] } | null;
    if (!body || !Array.isArray(body.orderedIds)) return error("orderedIds array required", 400);
    await new PropertyMediaService(db).reorderMedia(targetBiz, propReorderMatch[1], body.orderedIds);
    return json({ reordered: true });
  }

  const mediaFileMatch = url.pathname.match(/^\/api\/crm\/media\/([^/]+)\/file$/);
  if (mediaFileMatch && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.leads.read")) return error("Forbidden", 403);
    const media = await new PropertyMediaService(db).getMediaRecord(targetBiz, mediaFileMatch[1]);
    if (!media) return error("Media not found", 404);
    if (media.storageKind === "external" && media.externalUrl) {
      return Response.redirect(media.externalUrl, 302);
    }
    if (!ctx.mediaBucket || !media.r2ObjectKey) return error("Media storage unavailable", 503);
    return serveR2MediaWithRange(ctx.mediaBucket, media.r2ObjectKey, request, {
      mimeType: media.mimeType,
      filename: media.filename,
      isCustomerVisible: false,
      corsHeaders,
    });
  }

  const mediaItemMatch = url.pathname.match(/^\/api\/crm\/media\/([^/]+)$/);
  if (mediaItemMatch) {
    const mediaId = mediaItemMatch[1];
    const propSvc = new PropertyMediaService(db);
    if (request.method === "PATCH") {
      if (!hasPermission(user.role as CrmRole, "crm.leads.write")) return error("Forbidden", 403);
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body) return error("Invalid JSON body", 400);
      const updated = await propSvc.updateMediaRecord(targetBiz, mediaId, body as never);
      if (!updated) return error("Media not found", 404);
      return json({ media: updated });
    }
    if (request.method === "DELETE") {
      if (!hasPermission(user.role as CrmRole, "crm.leads.write")) return error("Forbidden", 403);
      const deleted = await propSvc.deleteMediaRecord(targetBiz, mediaId);
      if (!deleted) return error("Media not found", 404);
      if (deleted.storageKind === "r2" && deleted.r2ObjectKey) {
        if (ctx.mediaBucket) {
          await ctx.mediaBucket.delete(deleted.r2ObjectKey).catch(() => undefined);
          if (deleted.mediaType === "video") {
            await ctx.mediaBucket.delete(`${deleted.r2ObjectKey}.poster.webp`).catch(() => undefined);
          }
        }
        if (deleted.fileSize > 0) {
          await new ResourceGovernor(db).releaseMediaStorage(targetBiz, 0, deleted.fileSize);
        }
      }
      return json({ deleted: true });
    }
  }

  return null; // Route not matched
}
