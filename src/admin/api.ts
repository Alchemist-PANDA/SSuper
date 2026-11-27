import type {
  BusinessSummary,
  TenantConfig,
  ConfigVersionRecord,
  AuditLogRecord,
  CreateBusinessInput,
  UpdateBusinessConfigInput,
} from "../types/tenant";
import type { BusinessTemplate } from "../config/templates";

export interface PlatformOverview {
  totalBusinesses: number;
  activeBusinesses: number;
  pausedBusinesses: number;
  onboardingBusinesses: number;
  crmHealth: {
    businessId: string;
    slug: string;
    pending: number;
    delivered: number;
    blocked: number;
  }[];
  serverTimestamp: string;
}

let _memoryToken: string | null = null;

export function getMemoryToken(): string | null {
  return _memoryToken;
}

export function setMemoryToken(token: string | null): void {
  _memoryToken = token ? token.trim() : null;
}

async function adminFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set("X-Apex-Admin-CSRF", "1");

  const token = getMemoryToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (options.body && typeof options.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(path, { ...options, headers, credentials: "include" });
  if (!res.ok) {
    let errorMsg = `Admin API error (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: string } | null;
      if (errJson?.error) errorMsg = errJson.error;
    } catch {
      // ignore
    }
    throw new Error(errorMsg);
  }
  return res.json();
}

export const adminApi = {
  async login(token: string): Promise<{ success: boolean; actor: string }> {
    setMemoryToken(token);
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ token: token.trim() }),
    });
    if (!res.ok) {
      setMemoryToken(null);
      let errorMsg = "Invalid administrator token";
      try {
        const errJson = (await res.json()) as { error?: string };
        if (errJson?.error) errorMsg = errJson.error;
      } catch {
        // ignore
      }
      throw new Error(errorMsg);
    }
    return res.json();
  },

  async logout(): Promise<void> {
    setMemoryToken(null);
    try {
      await fetch("/api/admin/logout", {
        method: "POST",
        credentials: "include",
      });
    } catch {
      // ignore
    }
  },

  async checkAuth(): Promise<{ authenticated: boolean; actor: string }> {
    try {
      const res = await fetch("/api/admin/auth-check", {
        method: "GET",
        credentials: "include",
        headers: _memoryToken ? { Authorization: `Bearer ${_memoryToken}` } : {},
      });
      if (res.ok) {
        return res.json();
      }
      return { authenticated: false, actor: "" };
    } catch {
      return { authenticated: false, actor: "" };
    }
  },

  getOverview(): Promise<PlatformOverview> {
    return adminFetch<PlatformOverview>("/api/admin/overview");
  },

  listBusinesses(status?: string, search?: string): Promise<BusinessSummary[]> {
    const params = new URLSearchParams();
    if (status && status !== "all") params.set("status", status);
    if (search) params.set("search", search);
    return adminFetch<BusinessSummary[]>(`/api/admin/businesses?${params.toString()}`);
  },

  getBusiness(idOrSlug: string): Promise<{ summary: BusinessSummary; config: TenantConfig }> {
    return adminFetch<{ summary: BusinessSummary; config: TenantConfig }>(
      `/api/admin/businesses/${idOrSlug}`,
    );
  },

  createBusiness(
    input: CreateBusinessInput,
  ): Promise<{ business: BusinessSummary; config: TenantConfig }> {
    return adminFetch<{ business: BusinessSummary; config: TenantConfig }>(
      "/api/admin/businesses",
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
  },

  updateBusinessConfig(idOrSlug: string, input: UpdateBusinessConfigInput): Promise<TenantConfig> {
    return adminFetch<TenantConfig>(`/api/admin/businesses/${idOrSlug}`, {
      method: "PUT",
      body: JSON.stringify(input),
    });
  },

  setBusinessStatus(
    idOrSlug: string,
    status: "active" | "paused" | "suspended",
  ): Promise<BusinessSummary> {
    return adminFetch<BusinessSummary>(`/api/admin/businesses/${idOrSlug}/status`, {
      method: "POST",
      body: JSON.stringify({ status }),
    });
  },

  getConfigHistory(idOrSlug: string): Promise<ConfigVersionRecord[]> {
    return adminFetch<ConfigVersionRecord[]>(`/api/admin/businesses/${idOrSlug}/history`);
  },

  rollbackVersion(idOrSlug: string, version: number): Promise<TenantConfig> {
    return adminFetch<TenantConfig>(`/api/admin/businesses/${idOrSlug}/rollback`, {
      method: "POST",
      body: JSON.stringify({ version }),
    });
  },

  testCrmConnection(idOrSlug: string): Promise<{
    success: boolean;
    message?: string;
    error?: string;
    spreadsheetId?: string;
    existingLeadsCount?: number;
    existingEventsCount?: number;
    nextLeadRow?: number;
    nextEventRow?: number;
  }> {
    return adminFetch(`/api/admin/businesses/${idOrSlug}/test-crm`, {
      method: "POST",
    });
  },

  getCrmMetrics(idOrSlug: string): Promise<unknown> {
    return adminFetch(`/api/admin/businesses/${idOrSlug}/crm-metrics`);
  },

  retryCrm(idOrSlug: string): Promise<unknown> {
    return adminFetch(`/api/admin/businesses/${idOrSlug}/retry-crm`, {
      method: "POST",
    });
  },

  getAuditLogs(businessId?: string, limit = 50): Promise<AuditLogRecord[]> {
    const params = new URLSearchParams();
    if (businessId) params.set("businessId", businessId);
    params.set("limit", String(limit));
    return adminFetch<AuditLogRecord[]>(`/api/admin/audit-logs?${params.toString()}`);
  },

  getTemplates(): Promise<BusinessTemplate[]> {
    return adminFetch<BusinessTemplate[]>("/api/admin/templates");
  },

  saveDraft(
    draftId: string,
    step: number,
    data: Record<string, unknown>,
  ): Promise<{ success: boolean }> {
    return adminFetch<{ success: boolean }>(`/api/admin/drafts/${draftId}`, {
      method: "POST",
      body: JSON.stringify({ step, data }),
    });
  },

  getDraft(draftId: string): Promise<{ step: number; data: Record<string, unknown> } | null> {
    return adminFetch<{ step: number; data: Record<string, unknown> } | null>(
      `/api/admin/drafts/${draftId}`,
    );
  },

  deleteDraft(draftId: string): Promise<{ success: boolean }> {
    return adminFetch<{ success: boolean }>(`/api/admin/drafts/${draftId}`, {
      method: "DELETE",
    });
  },
};
