/**
 * CRM Authentication — Client-facing authentication for business CRM users
 *
 * Uses PBKDF2-SHA256 for password hashing and HMAC-SHA256 for session tokens.
 * Completely separate from the platform admin authentication.
 */

import type { D1Like } from "../tenant_registry";

const PBKDF2_ITERATIONS = 100_000;

/** Hash a password with PBKDF2-SHA256 */
export async function hashPassword(password: string, salt?: string): Promise<{ hash: string; salt: string }> {
  const passwordSalt = salt || bufToHex(crypto.getRandomValues(new Uint8Array(32)));
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: encoder.encode(passwordSalt), iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    keyMaterial,
    256,
  );
  return { hash: bufToHex(new Uint8Array(bits)), salt: passwordSalt };
}

/** Verify a password against stored hash and salt */
export async function verifyPassword(password: string, storedHash: string, storedSalt: string): Promise<boolean> {
  const { hash } = await hashPassword(password, storedSalt);
  // Constant-time comparison
  if (hash.length !== storedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) diff |= hash.charCodeAt(i) ^ storedHash.charCodeAt(i);
  return diff === 0;
}

/** Generate a secure session token */
export function generateSessionToken(): string {
  return bufToHex(crypto.getRandomValues(new Uint8Array(32)));
}

/** Generate a CSRF token */
export function generateCsrfToken(): string {
  return bufToHex(crypto.getRandomValues(new Uint8Array(16)));
}

function bufToHex(buf: Uint8Array): string {
  return Array.from(buf).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** SHA-256 hash for token storage */
export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bufToHex(new Uint8Array(digest));
}

export type CrmRole = "platform_owner" | "business_admin" | "sales_manager" | "sales_rep";

export interface CrmUser {
  id: string;
  businessId: string;
  email: string;
  displayName: string;
  role: CrmRole;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface CrmSession {
  id: string;
  userId: string;
  businessId: string;
  csrfToken: string;
  expiresAt: string;
}

/** Permission definitions per role */
const ROLE_PERMISSIONS: Record<CrmRole, Set<string>> = {
  platform_owner: new Set([
    "crm.leads.read", "crm.leads.write", "crm.leads.delete", "crm.leads.export",
    "crm.contacts.read", "crm.contacts.write", "crm.contacts.delete",
    "crm.pipeline.read", "crm.pipeline.write", "crm.pipeline.configure",
    "crm.tasks.read", "crm.tasks.write", "crm.tasks.delete",
    "crm.activities.read", "crm.activities.write",
    "crm.analytics.read",
    "crm.users.read", "crm.users.write", "crm.users.delete",
    "crm.settings.read", "crm.settings.write",
    "crm.audit.read",
    "crm.export",
  ]),
  business_admin: new Set([
    "crm.leads.read", "crm.leads.write", "crm.leads.delete", "crm.leads.export",
    "crm.contacts.read", "crm.contacts.write", "crm.contacts.delete",
    "crm.pipeline.read", "crm.pipeline.write", "crm.pipeline.configure",
    "crm.tasks.read", "crm.tasks.write", "crm.tasks.delete",
    "crm.activities.read", "crm.activities.write",
    "crm.analytics.read",
    "crm.users.read", "crm.users.write",
    "crm.settings.read", "crm.settings.write",
    "crm.audit.read",
    "crm.export",
  ]),
  sales_manager: new Set([
    "crm.leads.read", "crm.leads.write", "crm.leads.export",
    "crm.contacts.read", "crm.contacts.write",
    "crm.pipeline.read", "crm.pipeline.write",
    "crm.tasks.read", "crm.tasks.write", "crm.tasks.delete",
    "crm.activities.read", "crm.activities.write",
    "crm.analytics.read",
    "crm.users.read",
    "crm.export",
  ]),
  sales_rep: new Set([
    "crm.leads.read", "crm.leads.write",
    "crm.contacts.read",
    "crm.pipeline.read", "crm.pipeline.write",
    "crm.tasks.read", "crm.tasks.write",
    "crm.activities.read", "crm.activities.write",
    "crm.analytics.read",
  ]),
};

export function hasPermission(role: CrmRole, permission: string): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function getRolePermissions(role: CrmRole): string[] {
  return Array.from(ROLE_PERMISSIONS[role] ?? []);
}

/** CRM Auth Service — manages users and sessions in D1 */
export class CrmAuthService {
  constructor(private db: D1Like) {}

  async createUser(input: {
    businessId: string;
    email: string;
    displayName: string;
    password: string;
    role: CrmRole;
  }): Promise<CrmUser> {
    const existing = await this.db
      .prepare("SELECT id FROM crm_memberships WHERE email = ?")
      .bind(input.email.toLowerCase().trim())
      .first<{ id: string }>();
    if (existing) throw new Error("Email already registered");

    const userId = `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const { hash, salt } = await hashPassword(input.password);
    const now = new Date().toISOString();

    await this.db
      .prepare(`INSERT INTO crm_memberships (id, business_id, user_id, email, display_name, role, password_hash, password_salt, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`)
      .bind(userId, input.businessId, userId, input.email.toLowerCase().trim(), input.displayName, input.role, hash, salt, now, now)
      .run();

    return {
      id: userId,
      businessId: input.businessId,
      email: input.email.toLowerCase().trim(),
      displayName: input.displayName,
      role: input.role as CrmRole,
      status: "active",
      lastLoginAt: null,
      createdAt: now,
    };
  }

  async login(email: string, password: string, ip?: string): Promise<{ user: CrmUser; sessionToken: string; csrfToken: string; expiresAt: string } | null> {
    const row = await this.db
      .prepare("SELECT id, business_id, user_id, email, display_name, role, password_hash, password_salt, status FROM crm_memberships WHERE email = ? AND status = 'active'")
      .bind(email.toLowerCase().trim())
      .first<{ id: string; business_id: string; user_id: string; email: string; display_name: string; role: string; password_hash: string; password_salt: string; status: string }>();

    if (!row) return null;
    const valid = await verifyPassword(password, row.password_hash, row.password_salt);
    if (!valid) return null;

    // Create session
    const sessionId = `csess_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const sessionToken = generateSessionToken();
    const csrfToken = generateCsrfToken();
    const tokenHash = await sha256(sessionToken);
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(); // 24h

    await this.db
      .prepare(`INSERT INTO crm_sessions (id, user_id, business_id, token_hash, csrf_token, ip_address, created_at, expires_at, last_seen_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(sessionId, row.user_id, row.business_id, tokenHash, csrfToken, ip || null, now, expiresAt, now)
      .run();

    // Update last login
    await this.db.prepare("UPDATE crm_memberships SET last_login_at = ?, updated_at = ? WHERE id = ?").bind(now, now, row.id).run();

    return {
      user: {
        id: row.user_id,
        businessId: row.business_id,
        email: row.email,
        displayName: row.display_name,
        role: row.role as CrmRole,
        status: row.status,
        lastLoginAt: now,
        createdAt: now,
      },
      sessionToken,
      csrfToken,
      expiresAt,
    };
  }

  async validateSession(sessionToken: string): Promise<{ user: CrmUser; session: CrmSession } | null> {
    const tokenHash = await sha256(sessionToken);
    const nowIso = new Date().toISOString();
    const row = await this.db
      .prepare(`SELECT s.id as session_id, s.user_id, s.business_id, s.csrf_token, s.expires_at, s.last_seen_at,
        m.email, m.display_name, m.role, m.status as user_status, m.last_login_at, m.created_at as user_created_at
        FROM crm_sessions s JOIN crm_memberships m ON m.user_id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ? AND m.status = 'active'`)
      .bind(tokenHash, nowIso)
      .first<{
        session_id: string; user_id: string; business_id: string; csrf_token: string; expires_at: string; last_seen_at: string;
        email: string; display_name: string; role: string; user_status: string; last_login_at: string; user_created_at: string;
      }>();

    if (!row) return null;

    // Sliding window: reject if idle > 2h
    const lastSeenStr = row.last_seen_at.endsWith("Z") ? row.last_seen_at : `${row.last_seen_at}Z`;
    const lastSeen = new Date(lastSeenStr).getTime();
    if (Date.now() - lastSeen > 2 * 60 * 60 * 1000) {
      await this.db.prepare("DELETE FROM crm_sessions WHERE id = ?").bind(row.session_id).run();
      return null;
    }

    // Touch last_seen with ISO timestamp
    await this.db.prepare("UPDATE crm_sessions SET last_seen_at = ? WHERE id = ?").bind(nowIso, row.session_id).run();

    return {
      user: {
        id: row.user_id,
        businessId: row.business_id,
        email: row.email,
        displayName: row.display_name,
        role: row.role as CrmRole,
        status: row.user_status,
        lastLoginAt: row.last_login_at,
        createdAt: row.user_created_at,
      },
      session: {
        id: row.session_id,
        userId: row.user_id,
        businessId: row.business_id,
        csrfToken: row.csrf_token,
        expiresAt: row.expires_at,
      },
    };
  }

  async logout(sessionToken: string): Promise<void> {
    const tokenHash = await sha256(sessionToken);
    await this.db.prepare("DELETE FROM crm_sessions WHERE token_hash = ?").bind(tokenHash).run();
  }

  async revokeAllSessions(userId: string): Promise<void> {
    await this.db.prepare("DELETE FROM crm_sessions WHERE user_id = ?").bind(userId).run();
  }

  async listUsers(businessId: string): Promise<CrmUser[]> {
    const { results } = await this.db
      .prepare("SELECT user_id as id, business_id, email, display_name, role, status, last_login_at, created_at FROM crm_memberships WHERE business_id = ? ORDER BY created_at")
      .bind(businessId)
      .all<{ id: string; business_id: string; email: string; display_name: string; role: string; status: string; last_login_at: string; created_at: string }>();

    return (results || []).map((r) => ({
      id: r.id,
      businessId: r.business_id,
      email: r.email,
      displayName: r.display_name,
      role: r.role as CrmRole,
      status: r.status,
      lastLoginAt: r.last_login_at,
      createdAt: r.created_at,
    }));
  }

  async changePassword(userId: string, newPassword: string): Promise<void> {
    const { hash, salt } = await hashPassword(newPassword);
    await this.db
      .prepare("UPDATE crm_memberships SET password_hash = ?, password_salt = ?, updated_at = datetime('now') WHERE user_id = ?")
      .bind(hash, salt, userId)
      .run();
    // Revoke all sessions for security
    await this.revokeAllSessions(userId);
  }

  async updateUserRole(userId: string, role: CrmRole): Promise<void> {
    await this.db.prepare("UPDATE crm_memberships SET role = ?, updated_at = datetime('now') WHERE user_id = ?").bind(role, userId).run();
  }

  async deactivateUser(userId: string): Promise<void> {
    await this.db.prepare("UPDATE crm_memberships SET status = 'inactive', updated_at = datetime('now') WHERE user_id = ?").bind(userId).run();
    await this.revokeAllSessions(userId);
  }

  async cleanupExpiredSessions(): Promise<void> {
    await this.db.prepare("DELETE FROM crm_sessions WHERE expires_at < ?").bind(new Date().toISOString()).run();
  }
}
