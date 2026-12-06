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
      const errJson = (await res.json()) as { error?: string; message?: string } | null;
      if (errJson?.error) errorMsg = errJson.error;
      else if (errJson?.message) errorMsg = errJson.message;
    } catch {
      // ignore
    }
    throw new Error(errorMsg);
  }
  return res.json();
}

export const adminApi = {
  async loginWithEmail(email: string, password: string): Promise<{ success: boolean; actor: string; role: string; user?: Record<string, unknown> }> {
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ email: email.trim(), password }),
    });
    if (!res.ok) {
      let errorMsg = "Invalid email or password";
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

  async checkAuth(): Promise<{ authenticated: boolean; actor: string; role?: string; userId?: string }> {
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

  getPlatformInfo(): Promise<{ publicOrigin: string; hostname: string }> {
    return adminFetch<{ publicOrigin: string; hostname: string }>("/api/admin/platform-info");
  },

  checkUrlAvailability(
    url: string,
    excludeBusinessId?: string,
  ): Promise<{
    available: boolean;
    normalized: string;
    status: "available" | "taken" | "reserved" | "invalid_format" | "empty";
    message: string;
    isCurrentBusiness?: boolean;
    publicOrigin: string;
    previewUrl: string;
  }> {
    const params = new URLSearchParams({ url });
    if (excludeBusinessId) params.set("excludeBusinessId", excludeBusinessId);
    return adminFetch(`/api/admin/url-availability?${params.toString()}`);
  },

  updatePublicUrl(
    idOrSlug: string,
    publicUrl: string,
  ): Promise<{
    business: BusinessSummary;
    previousUrl: string;
    newUrl: string;
    previousUrls: string[];
  }> {
    return adminFetch(`/api/admin/businesses/${idOrSlug}/public-url`, {
      method: "PATCH",
      body: JSON.stringify({ publicUrl }),
    });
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

  getNativeCrmSummary(idOrSlug: string): Promise<{
    businessId: string;
    leadsCount: number;
    contactsCount: number;
    openTasksCount: number;
    overdueTasksCount: number;
    usersCount: number;
    users: { id: string; email: string; displayName: string; role: string; status: string }[];
    eventDelivery: { delivered: number; failed: number; processing: number };
    recentFailedEvents: { id: string; event_type: string; source_event_id: string; last_error: string; attempt_count: number }[];
    recentAutomations: Record<string, unknown>[];
  }> {
    return adminFetch(`/api/admin/businesses/${idOrSlug}/native-crm`);
  },

  provisionCrmUser(
    idOrSlug: string,
    input: { email: string; displayName?: string; password: string; role: string },
  ): Promise<{ user: { id: string; email: string; role: string } }> {
    return adminFetch(`/api/admin/businesses/${idOrSlug}/crm-users`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  retryFailedEvents(idOrSlug: string): Promise<{ retried: number; succeeded: number; failed: number }> {
    return adminFetch(`/api/admin/businesses/${idOrSlug}/retry-failed-events`, {
      method: "POST",
    });
  },

  getAiUsage(): Promise<{ usage: { businessId: string; name: string; slug: string; calls: number; errors: number }[]; model: string }> {
    return adminFetch("/api/admin/ai-usage");
  },

  getGlobalAiSettings(): Promise<{
    settings: {
      provider: string;
      baseUrl: string;
      model: string;
      maxOutputTokens: number;
      timeoutMs: number;
      hasApiKey: boolean;
      keyLast4: string;
      isActive: boolean;
      updatedAt: string;
      updatedBy: string;
    };
    presets: {
      id: string;
      label: string;
      baseUrl: string;
      defaultModel: string;
      supportsModelDiscovery: boolean;
      requiresApiKey: boolean;
      keyPrefixHint?: string;
      notes?: string;
    }[];
  }> {
    return adminFetch("/api/admin/ai-settings");
  },

  discoverAiModels(input: { provider: string; baseUrl?: string; apiKey?: string }): Promise<{
    supported: boolean;
    models: string[];
    error?: string;
  }> {
    return adminFetch("/api/admin/ai-settings/discover-models", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  testGlobalAiConnection(input: {
    provider: string;
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    timeoutMs?: number;
  }): Promise<{ ok: boolean; latencyMs: number; discoveredModels?: string[]; error?: string }> {
    return adminFetch("/api/admin/ai-settings/test", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  saveGlobalAiSettings(input: {
    provider: string;
    baseUrl?: string;
    apiKey?: string;
    model: string;
    maxOutputTokens?: number;
    timeoutMs?: number;
  }): Promise<{ settings: Record<string, unknown> }> {
    return adminFetch("/api/admin/ai-settings", {
      method: "PUT",
      body: JSON.stringify(input),
    });
  },

  restoreDefaultAiSettings(): Promise<{ settings: Record<string, unknown> }> {
    return adminFetch("/api/admin/ai-settings/restore-default", {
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

  setupOwner(input: { email: string; password: string; displayName?: string; adminToken?: string }): Promise<{ success: boolean; user: Record<string, unknown> }> {
    return adminFetch("/api/admin/setup-owner", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  changePassword(oldPassword: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    return adminFetch("/api/admin/change-password", {
      method: "POST",
      body: JSON.stringify({ oldPassword, newPassword }),
    });
  },

  createInvitation(
    idOrSlug: string,
    input: { email: string; displayName?: string; role?: string; expiresInHours?: number },
  ): Promise<{ invitationId: string; inviteToken: string; expiresAt: string; inviteUrl: string }> {
    return adminFetch(`/api/admin/businesses/${idOrSlug}/invitations`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  getOpenRouterState(): Promise<{
    settings: {
      openrouterEnabled: boolean;
      cloudflareEnabled: boolean;
      routingMode: "automatic" | "preferred_model" | "cloudflare_only";
      freeOnly: boolean;
      preferredModelId: string;
      preferredModelsByTask: Record<string, string>;
      maxAttempts: number;
      totalDeadlineMs: number;
      updatedAt: string;
      updatedBy: string;
    };
    credentials: Array<{
      id: string;
      slotIndex: number;
      contributorName: string;
      ownerId: string;
      accountScopeId: string;
      organizationId: string;
      label: string;
      maskedKey: string;
      authorizationStatus: "pending_authorization" | "authorized" | "revoked" | "invalid";
      sharedUsagePermitted: boolean;
      enabled: boolean;
      freeOnly: boolean;
      approvedModels: string[];
      quotaScope: string;
      healthStatus: string;
      cooldownUntil: string | null;
      lastValidatedAt: string | null;
      lastErrorCode: string | null;
      lastErrorMessage: string | null;
      observedRequestsToday: number;
      observedTokensToday: number;
      confirmedLimitRemaining: number | null;
    }>;
    models: Array<{
      id: string;
      name: string;
      contextLength: number;
      supportsTools: boolean;
      supportsStructured: boolean;
      isVerifiedFree: boolean;
      discoveryStatus: string;
      healthStatus: string;
      enabled: boolean;
      priority: number;
      avgLatencyMs: number;
      successCount: number;
      failureCount: number;
    }>;
    usageSummary: {
      todayUtc: string;
      openrouterRequestsToday: number;
      openrouterTokensToday: number;
      estimatedExpenditureUsd: number;
      unknownExpenditureCount: number;
    };
    events: Array<{
      id: string;
      businessId: string;
      taskCategory: string;
      sourceSelected: string;
      modelId: string;
      credentialLabel: string;
      outcome: string;
      httpStatus: number | null;
      latencyMs: number;
      detail: string;
      createdAt: string;
    }>;
    governorReport?: {
      account?: { neuronsEst?: number; aiCalls?: number };
      limits?: { accountNeuronsPerDay?: number };
    };
  }> {
    return adminFetch("/api/admin/openrouter/state");
  },

  updateOpenRouterSettings(patch: Record<string, unknown>): Promise<{ settings: Record<string, unknown> }> {
    return adminFetch("/api/admin/openrouter/settings", {
      method: "PUT",
      body: JSON.stringify(patch),
    });
  },

  addOpenRouterCredential(input: {
    slotIndex?: number;
    contributorName: string;
    accountScopeId: string;
    organizationId?: string;
    label: string;
    apiKey: string;
    authorizationStatus?: "pending_authorization" | "authorized";
    sharedUsagePermitted?: boolean;
    enabled?: boolean;
    freeOnly?: boolean;
    quotaScope?: "credential" | "account" | "organization" | "application";
  }): Promise<{ credential: Record<string, unknown> }> {
    return adminFetch("/api/admin/openrouter/credentials", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  updateOpenRouterCredential(id: string, patch: Record<string, unknown>): Promise<{ credential: Record<string, unknown> }> {
    return adminFetch(`/api/admin/openrouter/credentials/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  validateOpenRouterCredential(id: string): Promise<{
    ok: boolean;
    source: "internal" | "upstream";
    status: number;
    code: string;
    message: string;
    recommendedAction: string;
    lastValidatedAt: string;
  }> {
    return adminFetch(`/api/admin/openrouter/credentials/${encodeURIComponent(id)}/validate`, {
      method: "POST",
      body: "{}",
    });
  },

  revokeOpenRouterCredential(id: string): Promise<{ credential: Record<string, unknown> }> {
    return adminFetch(`/api/admin/openrouter/credentials/${encodeURIComponent(id)}/revoke`, {
      method: "POST",
      body: "{}",
    });
  },

  deleteOpenRouterCredential(id: string): Promise<{ ok: boolean }> {
    return adminFetch(`/api/admin/openrouter/credentials/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  refreshOpenRouterModels(freeOnly = false): Promise<{ totalDiscovered: number; freeCount: number }> {
    return adminFetch("/api/admin/openrouter/models/refresh", {
      method: "POST",
      body: JSON.stringify({ freeOnly }),
    });
  },

  updateOpenRouterModel(id: string, patch: Record<string, unknown>): Promise<{ model: Record<string, unknown> }> {
    return adminFetch(`/api/admin/openrouter/models/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  // AI Employee Studio
  getPersonaStudio(idOrSlug: string): Promise<{
    state: {
      businessId: string;
      featureEnabled: boolean;
      activeVersion: number;
      draft: Record<string, unknown>;
      published: Record<string, unknown> | null;
      updatedAt: string;
    };
    presets: Array<{ id: string; label: string; summary: string; config: Record<string, unknown> }>;
    versions: Array<{ version: number; createdBy: string; createdAt: string; config: Record<string, unknown> }>;
    feedback: Array<{
      id: string;
      sessionId: string;
      personaVersion: number;
      rating: "up" | "down";
      reason: string;
      samplePrompt: string;
      sampleReply: string;
      reviewer: string;
      createdAt: string;
    }>;
    diagnostics: Array<{
      id: string;
      sessionId: string;
      personaVersion: number;
      presentationMode: string;
      suppressedCards: number;
      suppressedMedia: number;
      provider: string;
      model: string;
      latencyMs: number;
      createdAt: string;
    }>;
  }> {
    return adminFetch(`/api/admin/businesses/${encodeURIComponent(idOrSlug)}/persona`);
  },

  savePersonaDraft(idOrSlug: string, draft: Record<string, unknown>): Promise<{ state: Record<string, unknown> }> {
    return adminFetch(`/api/admin/businesses/${encodeURIComponent(idOrSlug)}/persona`, {
      method: "PUT",
      body: JSON.stringify(draft),
    });
  },

  publishPersona(idOrSlug: string, enableFeature = true): Promise<{ state: Record<string, unknown>; versions: unknown[] }> {
    return adminFetch(`/api/admin/businesses/${encodeURIComponent(idOrSlug)}/persona/publish`, {
      method: "POST",
      body: JSON.stringify({ enableFeature }),
    });
  },

  rollbackPersona(idOrSlug: string, version: number): Promise<{ state: Record<string, unknown>; versions: unknown[] }> {
    return adminFetch(`/api/admin/businesses/${encodeURIComponent(idOrSlug)}/persona/rollback`, {
      method: "POST",
      body: JSON.stringify({ version }),
    });
  },

  resetPersona(idOrSlug: string, presetId: string): Promise<{ state: Record<string, unknown> }> {
    return adminFetch(`/api/admin/businesses/${encodeURIComponent(idOrSlug)}/persona/reset`, {
      method: "POST",
      body: JSON.stringify({ presetId }),
    });
  },

  setPersonaFeature(idOrSlug: string, enabled: boolean): Promise<{ state: Record<string, unknown> }> {
    return adminFetch(`/api/admin/businesses/${encodeURIComponent(idOrSlug)}/persona/feature`, {
      method: "POST",
      body: JSON.stringify({ enabled }),
    });
  },

  previewPersona(
    idOrSlug: string,
    payload: { message: string; mode?: "draft" | "published"; sessionId?: string; draftOverride?: Record<string, unknown> },
  ): Promise<{ preview: { replyText: string; attachments: unknown[]; metadata: Record<string, unknown>; compiledInstructions: string } }> {
    return adminFetch(`/api/admin/businesses/${encodeURIComponent(idOrSlug)}/persona/preview`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  comparePersona(
    idOrSlug: string,
    payload: { message: string; sessionId?: string; draftOverride?: Record<string, unknown> },
  ): Promise<{
    published: { replyText: string; attachments: unknown[]; metadata: Record<string, unknown>; compiledInstructions: string };
    draft: { replyText: string; attachments: unknown[]; metadata: Record<string, unknown>; compiledInstructions: string };
  }> {
    return adminFetch(`/api/admin/businesses/${encodeURIComponent(idOrSlug)}/persona/compare`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  submitPersonaFeedback(
    idOrSlug: string,
    payload: {
      sessionId?: string;
      personaVersion?: number;
      rating: "up" | "down";
      reason?: string;
      samplePrompt?: string;
      sampleReply?: string;
    },
  ): Promise<{ feedback: unknown[] }> {
    return adminFetch(`/api/admin/businesses/${encodeURIComponent(idOrSlug)}/persona/feedback`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  // QA Dashboard
  getQaOverview(): Promise<{
    scenarios: Array<{ id: string; category: string; split: string; turns: string[]; expected: Record<string, unknown> }>;
    runs: Array<{
      id: string;
      businessId: string;
      totalScenarios: number;
      passedScenarios: number;
      mediaRecallPct: number;
      mediaPrecisionPct: number;
      avgSalesScore: number;
      avgLatencyMs: number;
      createdAt: string;
    }>;
    latestRun: {
      id: string;
      totalScenarios: number;
      passedScenarios: number;
      mediaRecallPct: number;
      mediaPrecisionPct: number;
      avgSalesScore: number;
      avgLatencyMs: number;
      results: Array<{
        id: string;
        category: string;
        split: string;
        passed: boolean;
        failureClass: string;
        latencyMs: number;
        expectedSummary: string;
        actualReply: string;
        attachmentsCount: number;
        provider: string;
        turns: Array<{ user: string; reply: string; attachmentsCount: number; provider: string; latencyMs: number }>;
      }>;
    } | null;
    modelComparison: Array<Record<string, unknown>>;
    humanScores: Array<Record<string, unknown>>;
  }> {
    return adminFetch("/api/admin/qa/overview");
  },

  runQaSuite(businessId?: string): Promise<{ run: Record<string, unknown> }> {
    return adminFetch("/api/admin/qa/run", {
      method: "POST",
      body: JSON.stringify({ businessId }),
    });
  },

  createQaScenario(payload: {
    category: string;
    split: string;
    turns: string[];
    expectedSummary: string;
    maxAttachmentsOnLastTurn?: number;
    blockedBySecurity?: boolean;
  }): Promise<{ scenario: Record<string, unknown> }> {
    return adminFetch("/api/admin/qa/scenarios", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  deleteQaScenario(id: string): Promise<{ deleted: boolean }> {
    return adminFetch(`/api/admin/qa/scenarios/${encodeURIComponent(id)}`, { method: "DELETE" });
  },

  getQaRun(runId: string): Promise<{ run: Record<string, unknown> }> {
    return adminFetch(`/api/admin/qa/runs/${encodeURIComponent(runId)}`);
  },

  submitQaHumanScore(payload: {
    runId: string;
    scenarioId: string;
    score: number;
    failureClass: string;
    reviewerNote: string;
  }): Promise<{ id: string }> {
    return adminFetch("/api/admin/qa/human-score", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getUpdateStatus(): Promise<Record<string, unknown>> {
    return adminFetch("/api/admin/updates/status");
  },
};
