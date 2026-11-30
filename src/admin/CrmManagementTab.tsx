import { useState, useEffect, useCallback } from "react";
import { adminApi } from "./api";
import type { BusinessSummary } from "../types/tenant";
import { Database, ArrowsClockwise, CheckCircle, WarningCircle, UserPlus, Code } from "@phosphor-icons/react";

interface CrmManagementTabProps {
  businesses: BusinessSummary[];
  loading: boolean;
  onRefresh: () => void;
}

type NativeSummary = Awaited<ReturnType<typeof adminApi.getNativeCrmSummary>>;

export function CrmManagementTab({ businesses, loading, onRefresh }: CrmManagementTabProps) {
  const [testingBizId, setTestingBizId] = useState<string | null>(null);
  const [retryingBizId, setRetryingBizId] = useState<string | null>(null);
  const [summaries, setSummaries] = useState<Record<string, NativeSummary>>({});
  const [results, setResults] = useState<Record<string, { success: boolean; message: string }>>({});

  // CRM User Provisioning state
  const [provisioningBizId, setProvisioningBizId] = useState<string | null>(null);
  const [provMode, setProvMode] = useState<"invite" | "direct">("invite");
  const [provEmail, setProvEmail] = useState("");
  const [provName, setProvName] = useState("");
  const [provPass, setProvPass] = useState("");
  const [provRole, setProvRole] = useState("business_admin");
  const [provBusy, setProvBusy] = useState(false);
  const [generatedInviteUrl, setGeneratedInviteUrl] = useState<string | null>(null);

  const loadSummaries = useCallback(async () => {
    const entries = await Promise.all(
      businesses.slice(0, 20).map(async (b) => {
        try {
          const s = await adminApi.getNativeCrmSummary(b.id);
          return [b.id, s] as const;
        } catch {
          return null;
        }
      }),
    );
    const next: Record<string, NativeSummary> = {};
    for (const entry of entries) {
      if (entry) next[entry[0]] = entry[1];
    }
    setSummaries(next);
  }, [businesses]);

  useEffect(() => {
    if (businesses.length > 0) void loadSummaries();
  }, [businesses.length, loadSummaries]);

  const handleTestCrm = async (biz: BusinessSummary) => {
    setTestingBizId(biz.id);
    try {
      const res = await adminApi.testCrmConnection(biz.id);
      setResults((prev) => ({
        ...prev,
        [biz.id]: {
          success: res.success,
          message:
            res.message || res.error || (res.success ? "Google Sheets connection verified" : "Connection failed"),
        },
      }));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to test connection";
      setResults((prev) => ({ ...prev, [biz.id]: { success: false, message: msg } }));
    } finally {
      setTestingBizId(null);
    }
  };

  const handleRetryCrm = async (biz: BusinessSummary) => {
    setRetryingBizId(biz.id);
    try {
      const [d1Res] = await Promise.all([
        adminApi.retryFailedEvents(biz.id).catch(() => ({ retried: 0, succeeded: 0, failed: 0 })),
        adminApi.retryCrm(biz.id).catch(() => null),
      ]);
      setResults((prev) => ({
        ...prev,
        [biz.id]: {
          success: true,
          message: `Sync retry executed. D1 events retried: ${d1Res.retried} (${d1Res.succeeded} recovered, ${d1Res.failed} failed).`,
        },
      }));
      await loadSummaries();
      onRefresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Retry trigger failed";
      setResults((prev) => ({ ...prev, [biz.id]: { success: false, message: msg } }));
    } finally {
      setRetryingBizId(null);
    }
  };

  const handleProvisionSubmit = async (e: React.FormEvent, biz: BusinessSummary) => {
    e.preventDefault();
    if (!provEmail.trim()) return;
    if (provMode === "direct" && provPass.length < 8) return;
    setProvBusy(true);
    try {
      if (provMode === "invite") {
        const res = await adminApi.createInvitation(biz.id, {
          email: provEmail.trim(),
          displayName: provName.trim() || undefined,
          role: provRole,
        });
        setGeneratedInviteUrl(res.inviteUrl);
        setResults((prev) => ({
          ...prev,
          [biz.id]: {
            success: true,
            message: `One-time invite link generated for ${provEmail.trim()} (${provRole}). Plaintext passwords never exposed: ${res.inviteUrl}`,
          },
        }));
      } else {
        const res = await adminApi.provisionCrmUser(biz.id, {
          email: provEmail.trim(),
          displayName: provName.trim() || undefined,
          password: provPass,
          role: provRole,
        });
        setResults((prev) => ({
          ...prev,
          [biz.id]: {
            success: true,
            message: `Provisioned CRM user ${res.user.email} (${res.user.role}). Sign in at /crm.`,
          },
        }));
      }
      setProvisioningBizId(null);
      setProvEmail("");
      setProvName("");
      setProvPass("");
      await loadSummaries();
    } catch (err: unknown) {
      setResults((prev) => ({
        ...prev,
        [biz.id]: {
          success: false,
          message: err instanceof Error ? err.message : "Failed to provision CRM account",
        },
      }));
    } finally {
      setProvBusy(false);
    }
  };

  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-semibold text-white flex items-center gap-2">
            <Database size={18} className="text-cyan-400" /> Native D1 CRM, Access Provisioning &amp; Sync
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            Monitor D1 Native CRM health, provision client CRM logins, copy embeddable chat widgets, and manage optional Google Sheets sync.
          </p>
        </div>
        <button
          onClick={() => {
            onRefresh();
            void loadSummaries();
          }}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 border border-slate-700 transition-colors"
        >
          <ArrowsClockwise size={14} className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      <div className="space-y-4">
        {businesses.map((biz) => {
          const res = results[biz.id];
          const summary = summaries[biz.id];
          const isProvisioning = provisioningBizId === biz.id;

          return (
            <div
              key={biz.id}
              className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm space-y-4"
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-white flex items-center gap-2">
                    <span>{biz.name}</span>
                    <span className="font-mono text-xs text-slate-400">
                      /{biz.publicUrl || biz.slug}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 font-mono mt-0.5">
                    Coordinator: <span className="text-indigo-400">crm~{biz.id}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setProvisioningBizId(isProvisioning ? null : biz.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-950/80 hover:bg-indigo-900/80 text-xs font-medium text-indigo-300 border border-indigo-800 transition-colors"
                  >
                    <UserPlus size={14} /> Provision CRM User
                  </button>
                  <button
                    onClick={() => handleTestCrm(biz)}
                    disabled={testingBizId === biz.id}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700 transition-colors disabled:opacity-50"
                  >
                    {testingBizId === biz.id ? "Testing..." : "Test Sheets"}
                  </button>
                  <button
                    onClick={() => handleRetryCrm(biz)}
                    disabled={retryingBizId === biz.id}
                    className="px-3 py-1.5 rounded-xl bg-cyan-950/80 hover:bg-cyan-900/80 text-xs font-medium text-cyan-300 border border-cyan-800 transition-colors disabled:opacity-50"
                  >
                    {retryingBizId === biz.id ? "Retrying..." : "Retry Outbox & Events"}
                  </button>
                </div>
              </div>

              {/* Native CRM Metrics Bar */}
              {summary && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                  <div className="rounded-xl bg-slate-950/70 border border-slate-800/80 px-3 py-2">
                    <div className="text-slate-500">Leads / Contacts</div>
                    <div className="font-bold text-white mt-0.5">{summary.leadsCount} / {summary.contactsCount}</div>
                  </div>
                  <div className="rounded-xl bg-slate-950/70 border border-slate-800/80 px-3 py-2">
                    <div className="text-slate-500">Open / Overdue Tasks</div>
                    <div className="font-bold text-white mt-0.5">
                      {summary.openTasksCount} /{" "}
                      <span className={summary.overdueTasksCount > 0 ? "text-rose-400" : "text-slate-400"}>
                        {summary.overdueTasksCount}
                      </span>
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-950/70 border border-slate-800/80 px-3 py-2">
                    <div className="text-slate-500">CRM Users</div>
                    <div className="font-bold text-indigo-300 mt-0.5">{summary.usersCount}</div>
                  </div>
                  <div className="rounded-xl bg-slate-950/70 border border-slate-800/80 px-3 py-2">
                    <div className="text-slate-500">D1 Delivered</div>
                    <div className="font-bold text-emerald-400 mt-0.5">{summary.eventDelivery.delivered}</div>
                  </div>
                  <div className="rounded-xl bg-slate-950/70 border border-slate-800/80 px-3 py-2">
                    <div className="text-slate-500">D1 Failed Events</div>
                    <div className={`font-bold mt-0.5 ${summary.eventDelivery.failed > 0 ? "text-rose-400" : "text-slate-400"}`}>
                      {summary.eventDelivery.failed}
                    </div>
                  </div>
                </div>
              )}

              {/* Embeddable Widget Snippet */}
              <div className="rounded-xl bg-slate-950/60 border border-slate-800/70 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-400 flex items-center gap-1.5 shrink-0">
                  <Code size={14} className="text-sky-400" /> Embed Widget:
                </span>
                <code className="font-mono text-sky-300 truncate">
                  {`<script src="${origin}/embed/${biz.slug}.js" async></script>`}
                </code>
              </div>

              {/* Provision CRM User Form */}
              {isProvisioning && (
                <div className="rounded-xl border border-indigo-800/70 bg-slate-950/90 p-4 space-y-3">
                  <div className="flex items-center gap-3 text-xs">
                    <span className="text-slate-400 font-medium">Provisioning Method:</span>
                    <label className="flex items-center gap-1.5 cursor-pointer text-slate-200">
                      <input
                        type="radio"
                        name={`prov-mode-${biz.id}`}
                        checked={provMode === "invite"}
                        onChange={() => setProvMode("invite")}
                      />
                      <span>One-Time Invite Link (Zero plaintext passwords)</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer text-slate-200">
                      <input
                        type="radio"
                        name={`prov-mode-${biz.id}`}
                        checked={provMode === "direct"}
                        onChange={() => setProvMode("direct")}
                      />
                      <span>Direct Password</span>
                    </label>
                  </div>

                  <form
                    onSubmit={(e) => handleProvisionSubmit(e, biz)}
                    className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end"
                  >
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Email</label>
                      <input
                        type="email"
                        required
                        value={provEmail}
                        onChange={(e) => setProvEmail(e.target.value)}
                        placeholder="admin@company.com"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Display Name</label>
                      <input
                        type="text"
                        value={provName}
                        onChange={(e) => setProvName(e.target.value)}
                        placeholder="Administrator"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                      />
                    </div>
                    {provMode === "direct" && (
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Password (min 8)</label>
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={provPass}
                          onChange={(e) => setProvPass(e.target.value)}
                          placeholder="••••••••"
                          className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Role</label>
                      <select
                        value={provRole}
                        onChange={(e) => setProvRole(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                      >
                        <option value="business_admin">business_admin</option>
                        <option value="sales_manager">sales_manager</option>
                        <option value="sales_rep">sales_rep</option>
                      </select>
                    </div>
                    <div className={provMode === "invite" ? "sm:col-span-1" : ""}>
                      <button
                        type="submit"
                        disabled={provBusy}
                        className="w-full px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                      >
                        {provBusy ? "Processing..." : provMode === "invite" ? "Generate Invite Link" : "Create Account"}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {res && (
                <div
                  className={`rounded-xl p-3 text-xs border flex items-start gap-2 ${
                    res.success
                      ? "border-emerald-800 bg-emerald-950/40 text-emerald-300"
                      : "border-red-800 bg-red-950/40 text-red-300"
                  }`}
                >
                  {res.success ? (
                    <CheckCircle size={16} className="shrink-0 text-emerald-400 mt-0.5" />
                  ) : (
                    <WarningCircle size={16} className="shrink-0 text-red-400 mt-0.5" />
                  )}
                  <div>{res.message}</div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
