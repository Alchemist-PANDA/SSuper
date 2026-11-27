import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowClockwise,
  CheckCircle,
  Funnel,
  LockKey,
  MagnifyingGlass,
  SignOut,
  WarningCircle,
} from "@phosphor-icons/react";

type LeadCategory = "all" | "strong" | "medium" | "weak" | "insufficient_evidence";
type FollowUpStatus = "unreviewed" | "follow_up" | "contacted" | "closed";

interface OwnerLeadSummary {
  leadId: string;
  displayName?: string;
  category: Exclude<LeadCategory, "all">;
  score: number;
  campaignSource?: string;
  lastActivity: string;
  followUpStatus?: FollowUpStatus;
  syncStatus?: string;
  syncError?: string;
}

interface OwnerMessage {
  role: "user" | "assistant";
  text: string;
  createdAt?: string;
}

interface OwnerLeadDetail {
  lead?: {
    leadId?: string;
    leadScore?: number;
    qualificationStatus?: string;
    campaignSource?: string;
    stage?: string;
    contact?: {
      consent?: boolean;
      name?: string;
      email?: string;
      phone?: string;
    };
    qualification?: {
      scoring?: {
        category?: string;
        score?: number;
        confidence?: string;
        evidence?: Array<{
          id?: string;
          dimension?: string;
          detail?: string;
          sourceText?: string;
        }>;
        missingInformation?: string[];
        needs?: string[];
        objections?: string[];
        nextAction?: string;
        handoffRecommendation?: string;
      };
    };
    bookingIntent?: boolean;
    humanHandoverRequested?: boolean;
    nextAction?: string;
    lastActivity?: string;
  };
  conversation?: OwnerMessage[];
  messages?: OwnerMessage[];
  followUpStatus?: FollowUpStatus;
  sync?: { status?: string; error?: string; pending?: number };
  outbox?: Array<{ eventId?: string; status?: string; attempts?: number }>;
  conversationUnavailable?: boolean;
}

interface LeadsResponse {
  items?: OwnerLeadSummary[];
  leads?: OwnerLeadSummary[];
  counts?: Partial<Record<Exclude<LeadCategory, "all"> | "total", number>>;
  nextCursor?: string | null;
}

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as T & {
    error?: string;
    message?: string;
  };
  if (!response.ok) {
    throw new Error(body.message || body.error || `Request failed (${response.status})`);
  }
  return body;
}

function displayCategory(category: string) {
  return category === "insufficient_evidence"
    ? "Incomplete"
    : category.charAt(0).toUpperCase() + category.slice(1);
}

function formatDate(value?: string) {
  if (!value) return "Not recorded";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

export default function OwnerApp() {
  const [checking, setChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [csrfToken, setCsrfToken] = useState("");
  const [password, setPassword] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const establishSession = useCallback(async () => {
    setChecking(true);
    try {
      const response = await fetch("/api/admin/session", {
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
      if (response.status === 401 || response.status === 403) {
        setAuthenticated(false);
        setCsrfToken("");
        return;
      }
      const body = await readJson<{
        authenticated?: boolean;
        csrfToken?: string;
      }>(response);
      setAuthenticated(body.authenticated !== false);
      setCsrfToken(body.csrfToken || "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not check owner session.");
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void establishSession();
  }, [establishSession]);

  const login = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!password || loginBusy) return;
    setLoginBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ password }),
      });
      const body = await readJson<{ csrfToken?: string }>(response);
      setPassword("");
      setCsrfToken(body.csrfToken || "");
      setAuthenticated(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Owner sign-in failed.");
    } finally {
      setLoginBusy(false);
    }
  };

  if (checking) {
    return (
      <main className="owner-loading" aria-live="polite">
        <div className="owner-brand-mark">X</div>
        <p>Checking secure owner session…</p>
      </main>
    );
  }

  if (!authenticated) {
    return (
      <main className="owner-login-shell">
        <form className="owner-login-card" onSubmit={login}>
          <div className="owner-brand-mark">
            <LockKey size={24} weight="bold" />
          </div>
          <p className="owner-kicker">Xanders owner access</p>
          <h1>Lead review</h1>
          <p className="owner-muted">
            Sign in with the owner password stored as a Cloudflare secret. It is never saved in this
            browser.
          </p>
          <label htmlFor="owner-password">Owner password</label>
          <input
            id="owner-password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={loginBusy}
            required
          />
          {error && (
            <div className="owner-alert">
              <WarningCircle size={17} />
              {error}
            </div>
          )}
          <button className="owner-primary-button" disabled={loginBusy || !password}>
            {loginBusy ? "Signing in…" : "Sign in"}
          </button>
          <a className="owner-back-link" href="/">
            Return to customer chat
          </a>
        </form>
      </main>
    );
  }

  return <OwnerDashboard csrfToken={csrfToken} onSessionExpired={() => setAuthenticated(false)} />;
}

function OwnerDashboard({
  csrfToken,
  onSessionExpired,
}: {
  csrfToken: string;
  onSessionExpired: () => void;
}) {
  const [category, setCategory] = useState<LeadCategory>("all");
  const [followUp, setFollowUp] = useState("all");
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [leads, setLeads] = useState<OwnerLeadSummary[]>([]);
  const [counts, setCounts] = useState<LeadsResponse["counts"]>({});
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [detail, setDetail] = useState<OwnerLeadDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const ownerFetch = useCallback(
    async <T,>(path: string, init?: RequestInit) => {
      const response = await fetch(path, {
        ...init,
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          ...(init?.body ? { "Content-Type": "application/json" } : {}),
          ...(init?.method && init.method !== "GET" ? { "X-CSRF-Token": csrfToken } : {}),
          ...init?.headers,
        },
      });
      if (response.status === 401 || response.status === 403) {
        onSessionExpired();
        throw new Error("Your owner session has expired. Sign in again.");
      }
      return readJson<T>(response);
    },
    [csrfToken, onSessionExpired],
  );

  const loadLeads = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: "50" });
      if (category !== "all") params.set("category", category);
      if (followUp !== "all") params.set("followUp", followUp);
      if (search) params.set("search", search);
      const body = await ownerFetch<LeadsResponse>(`/api/admin/leads?${params}`);
      setLeads(body.items || body.leads || []);
      setCounts(body.counts || {});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load leads.");
    } finally {
      setLoading(false);
    }
  }, [category, followUp, ownerFetch, search]);

  useEffect(() => {
    void loadLeads();
  }, [loadLeads]);

  useEffect(() => {
    if (!selectedLeadId) {
      setDetail(null);
      return;
    }
    let active = true;
    setDetailLoading(true);
    ownerFetch<OwnerLeadDetail>(`/api/admin/leads/${encodeURIComponent(selectedLeadId)}`)
      .then((body) => active && setDetail(body))
      .catch(
        (cause) =>
          active && setError(cause instanceof Error ? cause.message : "Could not load lead."),
      )
      .finally(() => active && setDetailLoading(false));
    return () => {
      active = false;
    };
  }, [ownerFetch, selectedLeadId]);

  const summaryCounts = useMemo(() => {
    if (counts && Object.keys(counts).length) return counts;
    return leads.reduce<Record<string, number>>((result, lead) => {
      result.total = (result.total || 0) + 1;
      result[lead.category] = (result[lead.category] || 0) + 1;
      return result;
    }, {});
  }, [counts, leads]);

  const mutate = async (path: string, body?: unknown) => {
    setActionBusy(true);
    setError(null);
    try {
      await ownerFetch(path, {
        method: "POST",
        body: body === undefined ? "{}" : JSON.stringify(body),
      });
      await loadLeads();
      if (selectedLeadId) {
        setDetail(await ownerFetch(`/api/admin/leads/${encodeURIComponent(selectedLeadId)}`));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Action failed.");
    } finally {
      setActionBusy(false);
    }
  };

  const logout = async () => {
    try {
      await ownerFetch("/api/admin/logout", { method: "POST", body: "{}" });
    } finally {
      onSessionExpired();
    }
  };

  return (
    <div className="owner-app">
      <header className="owner-header">
        <div>
          <p className="owner-kicker">Xanders owner dashboard</p>
          <h1>Qualified leads</h1>
        </div>
        <div className="owner-header-actions">
          <a href="/" target="_blank" rel="noreferrer">
            Open chat
          </a>
          <button type="button" onClick={logout}>
            <SignOut size={17} /> Log out
          </button>
        </div>
      </header>

      <main className="owner-main">
        <section className="owner-stats" aria-label="Lead totals">
          {(["total", "strong", "medium", "weak", "insufficient_evidence"] as const).map((key) => (
            <button
              key={key}
              type="button"
              className={category === (key === "total" ? "all" : key) ? "active" : ""}
              onClick={() => setCategory(key === "total" ? "all" : key)}
            >
              <span>{key === "total" ? "All leads" : displayCategory(key)}</span>
              <strong>{summaryCounts?.[key] || 0}</strong>
            </button>
          ))}
        </section>

        {error && (
          <div className="owner-alert">
            <WarningCircle size={17} />
            {error}
          </div>
        )}

        <section className="owner-workspace">
          <div className="owner-list-panel">
            <form
              className="owner-filters"
              onSubmit={(event) => {
                event.preventDefault();
                setSearch(searchDraft.trim());
              }}
            >
              <label className="owner-search">
                <MagnifyingGlass size={17} />
                <input
                  aria-label="Search leads"
                  placeholder="Search name, business or lead ID"
                  value={searchDraft}
                  onChange={(event) => setSearchDraft(event.target.value.slice(0, 100))}
                />
              </label>
              <label className="owner-select-label">
                <Funnel size={16} />
                <select
                  aria-label="Follow-up filter"
                  value={followUp}
                  onChange={(event) => setFollowUp(event.target.value)}
                >
                  <option value="all">All follow-up</option>
                  <option value="unreviewed">Unreviewed</option>
                  <option value="follow_up">Follow up</option>
                  <option value="contacted">Contacted</option>
                  <option value="closed">Closed</option>
                </select>
              </label>
              <button type="submit" className="owner-secondary-button">
                Search
              </button>
              <button
                type="button"
                className="owner-icon-button"
                aria-label="Refresh leads"
                onClick={() => void loadLeads()}
              >
                <ArrowClockwise size={18} />
              </button>
            </form>

            <div className="owner-list" aria-live="polite">
              {loading ? (
                <p className="owner-empty">Loading leads…</p>
              ) : leads.length === 0 ? (
                <p className="owner-empty">No leads match these filters.</p>
              ) : (
                leads.map((lead) => (
                  <button
                    type="button"
                    key={lead.leadId}
                    aria-label={`Review ${lead.displayName || lead.leadId}`}
                    className={`owner-lead-row ${selectedLeadId === lead.leadId ? "selected" : ""}`}
                    onClick={() => setSelectedLeadId(lead.leadId)}
                  >
                    <div>
                      <strong>{lead.displayName || "Unnamed prospect"}</strong>
                      <span>{lead.leadId}</span>
                    </div>
                    <div className="owner-lead-meta">
                      <span className={`owner-category ${lead.category}`}>
                        {displayCategory(lead.category)}
                      </span>
                      <strong>{lead.score}/100</strong>
                      <time>{formatDate(lead.lastActivity)}</time>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <aside className="owner-detail-panel" aria-live="polite">
            {!selectedLeadId ? (
              <div className="owner-empty-detail">
                <CheckCircle size={30} />
                <p>Select a lead to review its evidence and conversation.</p>
              </div>
            ) : detailLoading || !detail ? (
              <p className="owner-empty">Loading lead…</p>
            ) : (
              <LeadDetail
                detail={detail}
                busy={actionBusy}
                onFollowUp={(status) =>
                  mutate(`/api/admin/leads/${encodeURIComponent(selectedLeadId)}/follow-up`, {
                    status,
                  })
                }
                onRetry={() => mutate("/api/admin/retry")}
              />
            )}
          </aside>
        </section>
      </main>
    </div>
  );
}

function LeadDetail({
  detail,
  busy,
  onFollowUp,
  onRetry,
}: {
  detail: OwnerLeadDetail;
  busy: boolean;
  onFollowUp: (status: FollowUpStatus) => void;
  onRetry: () => void;
}) {
  const lead = detail.lead || {};
  const scoring = lead.qualification?.scoring;
  const messages = detail.conversation || detail.messages || [];
  const contact = lead.contact?.consent ? lead.contact : undefined;
  return (
    <div className="owner-detail">
      <div className="owner-detail-heading">
        <div>
          <p className="owner-kicker">{lead.leadId || "Lead detail"}</p>
          <h2>{contact?.name || "Unnamed prospect"}</h2>
          <p className="owner-muted">Last active {formatDate(lead.lastActivity)}</p>
        </div>
        <div className="owner-score">
          <strong>{scoring?.score ?? lead.leadScore ?? 0}</strong>
          <span>/100</span>
        </div>
      </div>

      <div className="owner-detail-grid">
        <InfoBlock title="Qualification">
          <p>
            <strong>
              {displayCategory(
                scoring?.category || lead.qualificationStatus || "insufficient_evidence",
              )}
            </strong>{" "}
            · {scoring?.confidence || "low"} confidence
          </p>
          <p>Stage: {lead.stage || "Not recorded"}</p>
          <p>Recommendation: {scoring?.handoffRecommendation || "none"}</p>
        </InfoBlock>
        <InfoBlock title="Contact permission">
          {contact ? (
            <>
              <p>{contact.email || "No email"}</p>
              <p>{contact.phone || "No phone"}</p>
            </>
          ) : (
            <p>No current consented contact details.</p>
          )}
        </InfoBlock>
        <InfoBlock title="Trial and handoff">
          <p>Trial interest: {lead.bookingIntent ? "Recorded" : "Not recorded"}</p>
          <p>Human review: {lead.humanHandoverRequested ? "Requested" : "Not requested"}</p>
        </InfoBlock>
        <InfoBlock title="CRM synchronization">
          <p>Status: {detail.sync?.status || "Not yet tracked"}</p>
          {detail.sync?.error && <p className="owner-error-text">{detail.sync.error}</p>}
          {(detail.sync?.status === "blocked" || detail.sync?.error) && (
            <button className="owner-secondary-button" disabled={busy} onClick={onRetry}>
              Retry failed writes
            </button>
          )}
        </InfoBlock>
      </div>

      <InfoBlock title="Recommended next action">
        <p>{scoring?.nextAction || lead.nextAction || "Continue evidence-based discovery."}</p>
      </InfoBlock>

      <InfoBlock title="Owner follow-up">
        <div className="owner-follow-up-buttons">
          {(["unreviewed", "follow_up", "contacted", "closed"] as FollowUpStatus[]).map(
            (status) => (
              <button
                type="button"
                key={status}
                disabled={busy}
                className={detail.followUpStatus === status ? "active" : ""}
                onClick={() => onFollowUp(status)}
              >
                {status.replace("_", " ")}
              </button>
            ),
          )}
        </div>
      </InfoBlock>

      <InfoBlock title="Supporting evidence">
        {scoring?.evidence?.length ? (
          <ul className="owner-evidence-list">
            {scoring.evidence.map((item, index) => (
              <li key={item.id || index}>
                <strong>{item.dimension || "Evidence"}</strong>
                <span>{item.detail || item.sourceText || "Recorded conversation evidence"}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p>No qualification evidence recorded yet.</p>
        )}
      </InfoBlock>

      <div className="owner-detail-grid">
        <InfoBlock title="Missing information">
          <StringList
            values={scoring?.missingInformation}
            empty="No missing dimensions recorded."
          />
        </InfoBlock>
        <InfoBlock title="Needs">
          <StringList values={scoring?.needs} empty="No needs recorded yet." />
        </InfoBlock>
        <InfoBlock title="Objections">
          <StringList values={scoring?.objections} empty="No objections recorded." />
        </InfoBlock>
      </div>

      <InfoBlock title="Relevant conversation">
        {detail.conversationUnavailable ? (
          <p>Conversation is unavailable for this older lead.</p>
        ) : messages.length ? (
          <div className="owner-conversation">
            {messages.map((message, index) => (
              <div key={`${message.role}-${index}`} className={message.role}>
                <strong>{message.role === "user" ? "Prospect" : "Xanders"}</strong>
                <p>{message.text}</p>
                {message.createdAt && <time>{formatDate(message.createdAt)}</time>}
              </div>
            ))}
          </div>
        ) : (
          <p>No conversation messages are available yet.</p>
        )}
      </InfoBlock>
    </div>
  );
}

function InfoBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="owner-info-block">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function StringList({ values, empty }: { values?: string[]; empty: string }) {
  return values?.length ? (
    <ul>
      {values.map((value) => (
        <li key={value}>{value}</li>
      ))}
    </ul>
  ) : (
    <p>{empty}</p>
  );
}
