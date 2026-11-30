/**
 * Shared public URL alias normalization, validation, and reserved route registry.
 * Used across both Cloudflare Worker backend and React frontend components.
 */

export const RESERVED_PUBLIC_URLS = new Set<string>([
  "admin",
  "crm",
  "api",
  "login",
  "logout",
  "register",
  "assets",
  "health",
  "static",
  "settings",
  "dashboard",
  "auth",
  "b",
  "robots.txt",
  "sitemap.xml",
  "embed",
  "agents",
  "oauth",
  "favicon.ico",
  "manifest.json",
  "app",
  "portal",
  "widget",
  "public",
]);

export const PUBLIC_URL_ALIAS_REGEX = /^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/;

export interface UrlAliasValidationResult {
  valid: boolean;
  normalized: string;
  reason: "valid" | "empty" | "invalid_format" | "reserved";
  message?: string;
}

/**
 * Generates a clean suggested URL alias from a business name.
 */
export function suggestPublicUrlAlias(businessName: string): string {
  const cleaned = businessName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63);
  if (cleaned.length >= 2 && !RESERVED_PUBLIC_URLS.has(cleaned)) {
    return cleaned;
  }
  return cleaned.length === 1 ? `${cleaned}-chat` : "";
}

/**
 * Normalizes user-entered URL alias (lowercase + whitespace to hyphens)
 * without silently stripping unsafe characters so validation can reject them.
 */
export function normalizePublicUrlInput(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, "-");
}

/**
 * Validates a custom public URL alias against format, security, and reserved-route rules.
 */
export function validatePublicUrlAlias(raw: string): UrlAliasValidationResult {
  const normalized = normalizePublicUrlInput(raw);

  if (!normalized) {
    return {
      valid: false,
      normalized,
      reason: "empty",
      message: "Public URL name is required.",
    };
  }

  // Reject path traversal, slashes, query strings, fragments, and percent-encoding
  if (
    normalized.includes("..") ||
    normalized.includes("/") ||
    normalized.includes("\\") ||
    normalized.includes("%") ||
    normalized.includes("?") ||
    normalized.includes("#")
  ) {
    return {
      valid: false,
      normalized,
      reason: "invalid_format",
      message: "Invalid URL format: path characters and encodings are not allowed.",
    };
  }

  if (RESERVED_PUBLIC_URLS.has(normalized)) {
    return {
      valid: false,
      normalized,
      reason: "reserved",
      message: `"${normalized}" is a reserved system route name.`,
    };
  }

  if (!PUBLIC_URL_ALIAS_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      reason: "invalid_format",
      message:
        "Use 2–63 lowercase letters, numbers, and hyphens (must start and end with a letter or number).",
    };
  }

  return {
    valid: true,
    normalized,
    reason: "valid",
  };
}
