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
    const requestedBiz = url.searchParams.get("business_id") || request.headers.get("X-Business-Id");
    if (requestedBiz && requestedBiz !== user.businessId) {
      return error("Forbidden: Cross-tenant access denied", 403);
    }
  }

  // Resolve target business for operations (platform_owner can specify business_id)
  const getTargetBiz = (body?: Record<string, unknown>): string => {
    if (user.role === "platform_owner") {
      const q = url.searchParams.get("business_id");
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

  // ---- Dashboard ----
  if (url.pathname === "/api/crm/dashboard" && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.analytics.read")) return error("Forbidden", 403);
    const dashboard = await data.getDashboard(user.businessId);
    return json(dashboard);
  }

  // ---- Leads ----
  if (url.pathname === "/api/crm/leads" && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.leads.read")) return error("Forbidden", 403);
    const result = await data.listLeads({
      businessId: user.businessId,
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
      const contact = await data.getContact(user.businessId, body.contactId);
      if (!contact) return error("Contact not found", 404);
    }
    const lead = await data.createLead(user.businessId, body as Parameters<typeof data.createLead>[1]);
    await data.logCrmAudit(user.businessId, user.id, "lead.create", "lead", lead.id);
    return json(lead, 201);
  }

  // Single lead operations
  const leadMatch = url.pathname.match(/^\/api\/crm\/leads\/([^/]+)(.*)$/);
  if (leadMatch) {
    const leadId = leadMatch[1];
    const subPath = leadMatch[2];

    if (!subPath && request.method === "GET") {
      if (!hasPermission(user.role as CrmRole, "crm.leads.read")) return error("Forbidden", 403);
      const lead = await data.getLead(user.businessId, leadId);
      if (!lead) return error("Lead not found", 404);
      return json(lead);
    }

    if (!subPath && (request.method === "PUT" || request.method === "PATCH")) {
      if (!hasPermission(user.role as CrmRole, "crm.leads.write")) return error("Forbidden", 403);
      const existing = await data.getLead(user.businessId, leadId);
      if (!existing) return error("Lead not found", 404);
      const body = await request.json() as Record<string, unknown>;
      if (typeof body.contactId === "string" && body.contactId) {
        const contact = await data.getContact(user.businessId, body.contactId);
        if (!contact) return error("Contact not found", 404);
      }
      const lead = await data.updateLead(user.businessId, leadId, body);
      await data.logCrmAudit(user.businessId, user.id, "lead.update", "lead", leadId, { changes: Object.keys(body) });
      return json(lead);
    }

    if (!subPath && request.method === "DELETE") {
      if (!hasPermission(user.role as CrmRole, "crm.leads.delete")) return error("Forbidden", 403);
      const existing = await data.getLead(user.businessId, leadId);
      if (!existing) return error("Lead not found", 404);
      await data.deleteLead(user.businessId, leadId);
      await data.logCrmAudit(user.businessId, user.id, "lead.delete", "lead", leadId);
      return json({ success: true });
    }

    // Activities for a lead
    if (subPath === "/activities" && request.method === "GET") {
      if (!hasPermission(user.role as CrmRole, "crm.activities.read")) return error("Forbidden", 403);
      const existing = await data.getLead(user.businessId, leadId);
      if (!existing) return error("Lead not found", 404);
      const activities = await data.getActivities(user.businessId, leadId);
      return json(activities);
    }

    if (subPath === "/activities" && request.method === "POST") {
      if (!hasPermission(user.role as CrmRole, "crm.activities.write")) return error("Forbidden", 403);
      const existing = await data.getLead(user.businessId, leadId);
      if (!existing) return error("Lead not found", 404);
      const body = await request.json() as { activityType?: string; title?: string; subject?: string; description?: string; body?: string };
      const title = body.title || body.subject || "Note";
      const description = body.description || body.body || "";
      const activityType = body.activityType || "note";
      const activity = await data.createActivity(user.businessId, { leadId, userId: user.id, activityType, title, description });
      await data.logCrmAudit(user.businessId, user.id, "activity.create", "activity", activity.id, { leadId });
      return json(activity, 201);
    }

    // Tasks for a lead
    if (subPath === "/tasks" && request.method === "GET") {
      if (!hasPermission(user.role as CrmRole, "crm.tasks.read")) return error("Forbidden", 403);
      const existing = await data.getLead(user.businessId, leadId);
      if (!existing) return error("Lead not found", 404);
      const tasks = await data.listTasks(user.businessId, { leadId });
      return json(tasks);
    }

    if (subPath === "/tasks" && request.method === "POST") {
      if (!hasPermission(user.role as CrmRole, "crm.tasks.write")) return error("Forbidden", 403);
      const existing = await data.getLead(user.businessId, leadId);
      if (!existing) return error("Lead not found", 404);
      const body = await request.json() as { title: string; description?: string; dueDate?: string; priority?: string; assignedTo?: string };
      const task = await data.createTask(user.businessId, { leadId, title: body.title, description: body.description, dueDate: body.dueDate, priority: body.priority, assignedTo: body.assignedTo });
      await data.logCrmAudit(user.businessId, user.id, "task.create", "task", task.id, { leadId });
      return json(task, 201);
    }
  }

  // ---- Pipeline ----
  if (url.pathname === "/api/crm/pipeline" && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.pipeline.read")) return error("Forbidden", 403);
    const stages = await data.ensurePipelineStages(user.businessId);
    // Get leads grouped by stage
    const leadsResult = await data.listLeads({ businessId: user.businessId, limit: 100 });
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
    const tasks = await data.listTasks(user.businessId, {
      status: url.searchParams.get("status") || undefined,
      assignedTo: url.searchParams.get("assigned") || undefined,
    });
    return json(tasks);
  }

  if (url.pathname === "/api/crm/tasks" && request.method === "POST") {
    if (!hasPermission(user.role as CrmRole, "crm.tasks.write")) return error("Forbidden", 403);
    const body = await request.json() as { leadId?: string; title: string; description?: string; dueDate?: string; priority?: string; assignedTo?: string };
    if (body.leadId) {
      const existingLead = await data.getLead(user.businessId, body.leadId);
      if (!existingLead) return error("Lead not found", 404);
    }
    const task = await data.createTask(user.businessId, { leadId: body.leadId, title: body.title, description: body.description, dueDate: body.dueDate, priority: body.priority, assignedTo: body.assignedTo });
    await data.logCrmAudit(user.businessId, user.id, "task.create", "task", task.id, { leadId: body.leadId });
    return json(task, 201);
  }

  const taskMatch = url.pathname.match(/^\/api\/crm\/tasks\/([^/]+)$/);
  if (taskMatch && (request.method === "PUT" || request.method === "PATCH")) {
    if (!hasPermission(user.role as CrmRole, "crm.tasks.write")) return error("Forbidden", 403);
    const existingTask = await data.getTask(user.businessId, taskMatch[1]);
    if (!existingTask) return error("Task not found", 404);
    const body = await request.json() as Record<string, unknown>;
    const task = await data.updateTask(user.businessId, taskMatch[1], body as Parameters<typeof data.updateTask>[2]);
    await data.logCrmAudit(user.businessId, user.id, "task.update", "task", taskMatch[1]);
    return json(task);
  }

  // ---- Export ----
  if ((url.pathname === "/api/crm/export/leads" || url.pathname === "/api/crm/export/csv") && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.leads.export")) return error("Forbidden", 403);
    const result = await data.listLeads({
      businessId: user.businessId,
      pipelineStage: url.searchParams.get("stage") || undefined,
      limit: 1000,
    });
    const csv = data.exportLeadsCsv(result.leads);
    await data.logCrmAudit(user.businessId, user.id, "leads.export", "export", undefined, { count: result.leads.length });
    return new Response(csv, {
      headers: {
        ...corsHeaders,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="leads-${user.businessId}-${new Date().toISOString().slice(0, 10)}.csv"`,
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
    const executions = await data.listAutomationExecutions(user.businessId);
    return json({ executions });
  }

  if (url.pathname === "/api/crm/automations/check-followups" && request.method === "POST") {
    if (!hasPermission(user.role as CrmRole, "crm.tasks.write")) return error("Forbidden", 403);
    const result = await data.detectMissedFollowUps(user.businessId);
    if (result.escalatedCount > 0) {
      await data.recordAutomationExecution(user.businessId, {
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
    const dashboard = await data.getDashboard(user.businessId);
    return json(dashboard);
  }

  // ---- Audit Logs ----
  if (url.pathname === "/api/crm/audit" && request.method === "GET") {
    if (!hasPermission(user.role as CrmRole, "crm.audit.read")) return error("Forbidden", 403);
    const { results } = await db
      .prepare("SELECT * FROM crm_audit_logs WHERE business_id = ? ORDER BY created_at DESC LIMIT 100")
      .bind(user.businessId)
      .all<Record<string, unknown>>();
    return json(results || []);
  }

  return null; // Route not matched
}
