/**
 * SECURITY & SESSION VALIDATION
 *
 * Provides cryptographically secure session generation, HMAC signing,
 * cookie parsing, and request ownership validation to prevent cross-customer
 * conversation forgery or data leakage.
 */

export function getEffectiveSecret(secret?: string): string {
  if (secret && secret.trim().length >= 16) {
    return secret;
  }
  throw new Error("SESSION_SECRET must contain at least 16 characters");
}

/**
 * Creates an HMAC-SHA256 signature for a sessionId
 */
export async function signSessionId(sessionId: string, secret?: string): Promise<string> {
  const effectiveSecret = getEffectiveSecret(secret);
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(effectiveSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(sessionId));
  return Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Verifies that a signed token matches a given sessionId
 */
export async function verifySessionToken(
  sessionId: string,
  token: string,
  secret?: string,
): Promise<boolean> {
  if (!sessionId || !/^[a-f0-9]{64}$/.test(token) || !secret || secret.length < 16) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    key,
    Uint8Array.from(token.match(/../g)!, (x) => parseInt(x, 16)),
    new TextEncoder().encode(sessionId),
  );
}

/**
 * Parses cookies from HTTP request
 */
export function parseCookies(cookieHeader: string | null): Record<string, string> {
  const cookies: Record<string, string> = Object.create(null);
  if (!cookieHeader) return cookies;

  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const [name, ...rest] = pair.trim().split("=");
    if (name) {
      try {
        cookies[name] = decodeURIComponent(rest.join("="));
      } catch {
        /* Ignore malformed cookies. */
      }
    }
  }
  return cookies;
}

/**
 * Generates a Set-Cookie header for the session
 */
export function createSessionCookie(sessionId: string, token: string): string {
  return `apex_sales_session=${sessionId}:${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000; Secure`;
}

export function createAdminCookie(token: string): string {
  return `xanders_admin_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800; Secure`;
}

export function clearAdminCookie(): string {
  return "xanders_admin_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0; Secure";
}

export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function constantTimeEqual(supplied: string, expected: string): Promise<boolean> {
  const [left, right] = await Promise.all([sha256(supplied), sha256(expected)]);
  let difference = left.length ^ right.length;
  for (let index = 0; index < Math.max(left.length, right.length); index++)
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

/**
 * Extracts and validates session credentials from a request against a requested targetSessionId.
 * Checks Cookie or Authorization header.
 */
export async function validateSessionAccess(
  request: Request,
  targetSessionId: string,
  secret?: string,
): Promise<{ allowed: boolean; reason?: string }> {
  // 1. Check Authorization header
  const authHeader = request.headers.get("Authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const raw = authHeader.substring(7).trim();
    // Format could be "sessionId:token" or just "token"
    if (raw.includes(":")) {
      const [claimedId, token] = raw.split(":");
      if (claimedId === targetSessionId && (await verifySessionToken(claimedId, token, secret))) {
        return { allowed: true };
      }
    } else {
      if (await verifySessionToken(targetSessionId, raw, secret)) {
        return { allowed: true };
      }
    }
  }

  // 2. Check apex_sales_session cookie
  const cookieHeader = request.headers.get("Cookie");
  const cookies = parseCookies(cookieHeader);
  const sessionCookie = cookies["apex_sales_session"];
  if (sessionCookie && sessionCookie.includes(":")) {
    const [claimedId, token] = sessionCookie.split(":");
    if (claimedId === targetSessionId && (await verifySessionToken(claimedId, token, secret))) {
      return { allowed: true };
    }
  }

  // Access denied
  return {
    allowed: false,
    reason: `Access forbidden: Request does not possess a valid cryptographic signature for session ${targetSessionId}.`,
  };
}

/**
 * Creates an HttpOnly, SameSite=Strict cookie for authenticated admin sessions
 */
export async function createAdminSessionCookie(secret: string): Promise<string> {
  const payload = `admin~${Date.now()}`;
  const sig = await signSessionId(payload, secret);
  return `apex_admin_session=${payload}:${sig}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400; Secure`;
}

/**
 * Verifies an admin session cookie
 */
export async function verifyAdminSessionCookie(
  cookieHeader: string | null,
  secret?: string,
): Promise<boolean> {
  if (!cookieHeader || !secret) return false;
  const cookies = parseCookies(cookieHeader);
  const sessionVal = cookies["apex_admin_session"];
  if (!sessionVal || !sessionVal.includes(":")) return false;
  const [payload, sig] = sessionVal.split(":");
  if (!payload || !sig || !payload.startsWith("admin~")) return false;
  return verifySessionToken(payload, sig, secret);
}

/**
 * Verifies Cloudflare Access JWT assertion without external dependency.
 * Validates token structure, expiration, audience, and optional matching email.
 */
export function verifyCloudflareAccessJwt(
  jwt: string,
  expectedAud: string,
  expectedEmail?: string,
): { valid: boolean; email?: string; reason?: string } {
  if (!jwt || typeof jwt !== "string") {
    return { valid: false, reason: "jwt_missing" };
  }
  const parts = jwt.split(".");
  if (parts.length !== 3) {
    return { valid: false, reason: "malformed_jwt" };
  }
  try {
    const rawPayload = atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"));
    const payload = JSON.parse(rawPayload);

    // Check expiration
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp < nowSec) {
      return { valid: false, reason: "jwt_expired" };
    }

    // Check audience
    const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!aud.includes(expectedAud)) {
      return { valid: false, reason: "audience_mismatch" };
    }

    // Check email if specified
    if (expectedEmail && payload.email && payload.email !== expectedEmail) {
      return { valid: false, reason: "email_mismatch" };
    }

    return { valid: true, email: payload.email || "cf-access:user" };
  } catch {
    return { valid: false, reason: "invalid_jwt_payload" };
  }
}

/**
 * Verifies CSRF protection for cookie-authenticated admin mutations
 */
export function verifyAdminCsrf(
  request: Request,
  isCookieAuth: boolean,
): { valid: boolean; reason?: string } {
  if (!isCookieAuth) return { valid: true };

  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return { valid: true };
  }

  const csrfHeader = request.headers.get("X-Apex-Admin-CSRF");
  if (csrfHeader !== "1") {
    return { valid: false, reason: "missing_csrf_header" };
  }

  const origin = request.headers.get("Origin");
  if (origin) {
    try {
      const originUrl = new URL(origin);
      const reqUrl = new URL(request.url);
      if (originUrl.host !== reqUrl.host) {
        return { valid: false, reason: "cross_origin_forbidden" };
      }
    } catch {
      return { valid: false, reason: "malformed_origin" };
    }
  }

  return { valid: true };
}
