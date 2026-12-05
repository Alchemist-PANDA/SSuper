import { useState, useEffect } from "react";
import { adminApi } from "./api";
import type { BusinessSummary } from "../types/tenant";
import {
  Lightning,
  ShieldCheck,
  Cpu,
  ArrowsClockwise,
  CheckCircle,
  WarningCircle,
  Key,
  Trash,
  Prohibit,
} from "@phosphor-icons/react";

interface AiManagementTabProps {
  businesses: BusinessSummary[];
}

type OpenRouterState = Awaited<ReturnType<typeof adminApi.getOpenRouterState>>;

export function AiManagementTab({ businesses }: AiManagementTabProps) {
  const [orState, setOrState] = useState<OpenRouterState | null>(null);
  const [usageMap, setUsageMap] = useState<Record<string, { calls: number; errors: number }>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Credential Form (6 Contributor Slots)
  const [slotIndex, setSlotIndex] = useState<number>(1);
  const [contributorName, setContributorName] = useState("");
  const [accountScopeId, setAccountScopeId] = useState("");
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [authorizedNow, setAuthorizedNow] = useState(true);
  const [sharedPermitted, setSharedPermitted] = useState(false);

  // Model Filter
  const [modelSearch, setModelSearch] = useState("");
  const [freeOnlyFilter, setFreeOnlyFilter] = useState(true);

  const loadAll = async () => {
    try {
      const [stateRes, usageRes] = await Promise.all([
        adminApi.getOpenRouterState(),
        adminApi.getAiUsage().catch(() => ({ usage: [] as Array<{ businessId: string; calls: number; errors: number }> })),
      ]);
      setOrState(stateRes);
      const next: Record<string, { calls: number; errors: number }> = {};
      for (const u of usageRes.usage || []) {
        next[u.businessId] = { calls: u.calls, errors: u.errors };
      }
      setUsageMap(next);
    } catch (err) {
      setStatusMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to load AI routing state",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [businesses.length]);

  const handleUpdateSettings = async (patch: Record<string, unknown>, okText: string) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await adminApi.updateOpenRouterSettings(patch);
      await loadAll();
      setStatusMsg({ type: "ok", text: okText });
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Update failed" });
    } finally {
      setBusy(false);
    }
  };

  const handleAddCredential = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contributorName.trim() || !accountScopeId.trim() || !label.trim() || !apiKey.trim()) {
      setStatusMsg({ type: "err", text: "Contributor name, account scope, label, and API key are required." });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      await adminApi.addOpenRouterCredential({
        slotIndex,
        contributorName: contributorName.trim(),
        accountScopeId: accountScopeId.trim(),
        label: label.trim(),
        apiKey: apiKey.trim(),
        authorizationStatus: authorizedNow ? "authorized" : "pending_authorization",
        sharedUsagePermitted: sharedPermitted,
        enabled: authorizedNow,
        freeOnly: true,
        quotaScope: "account",
      });
      setApiKey("");
      setContributorName("");
      setAccountScopeId("");
      setLabel("");
      await loadAll();
      setStatusMsg({ type: "ok", text: `Saved OpenRouter credential in slot #${slotIndex} (AES-256-GCM encrypted).` });
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Failed to save credential" });
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshModels = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await adminApi.refreshOpenRouterModels(freeOnlyFilter);
      await loadAll();
      setStatusMsg({
        type: "ok",
        text: `Refreshed OpenRouter catalogue: ${res.totalDiscovered} discovered (${res.freeCount} verified free).`,
      });
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Model refresh failed" });
    } finally {
      setBusy(false);
    }
  };

  const settings = orState?.settings;
  const credentials = orState?.credentials || [];
  const models = orState?.models || [];
  const events = orState?.events || [];
  const usageSummary = orState?.usageSummary;
  const cfNeuronsUsed = orState?.governorReport?.account?.neuronsEst ?? 0;
  const cfNeuronsCap = orState?.governorReport?.limits?.accountNeuronsPerDay ?? 9000;
  const cfCallsToday = orState?.governorReport?.account?.aiCalls ?? 0;

  const filteredModels = models.filter((m) => {
    if (freeOnlyFilter && !m.isVerifiedFree) return false;
    if (modelSearch.trim()) {
      const q = modelSearch.toLowerCase();
      return m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q);
    }
    return true;
  });

  if (loading && !orState) {
    return <div className="p-6 text-sm text-slate-400">Loading Two-Source AI Routing Console...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Cpu size={22} className="text-indigo-400" /> Two-Source AI Routing Control
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Source 1: OpenRouter (6 contributor slots, strict free-only guard) → Source 2: Cloudflare{" "}
            <code className="text-indigo-300">@cf/zai-org/glm-4.7-flash</code> → Deterministic fallback.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={busy}
          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 inline-flex items-center gap-1.5"
        >
          <ArrowsClockwise size={14} /> Refresh
        </button>
      </div>

      {statusMsg && (
        <div
          className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs border ${
            statusMsg.type === "ok"
              ? "bg-emerald-950/60 border-emerald-700 text-emerald-200"
              : "bg-rose-950/60 border-rose-700 text-rose-200"
          }`}
        >
          {statusMsg.type === "ok" ? <CheckCircle size={15} /> : <WarningCircle size={15} />}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* PANEL A — AI SOURCE CONTROL */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Panel A — AI Source Control</h2>
            <p className="text-xs text-slate-400">
              Active Mode: <strong className="text-indigo-300">{settings?.routingMode || "automatic"}</strong> · OpenRouter:{" "}
              <strong>{settings?.openrouterEnabled ? "Enabled" : "Disabled"}</strong> · Cloudflare GLM-4.7-Flash:{" "}
              <strong>{settings?.cloudflareEnabled ? "Enabled" : "Disabled"}</strong>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void handleUpdateSettings(
                  { openrouterEnabled: !settings?.openrouterEnabled },
                  `OpenRouter ${settings?.openrouterEnabled ? "disabled" : "enabled"}.`,
                )
              }
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                settings?.openrouterEnabled
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              OpenRouter: {settings?.openrouterEnabled ? "ON" : "OFF"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void handleUpdateSettings(
                  { routingMode: "cloudflare_only" },
                  "Switched to Cloudflare-Only mode (@cf/zai-org/glm-4.7-flash).",
                )
              }
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                settings?.routingMode === "cloudflare_only"
                  ? "bg-amber-600 text-white"
                  : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              Cloudflare-Only
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void handleUpdateSettings(
                  { routingMode: "automatic" },
                  "Restored Automatic two-source routing.",
                )
              }
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                settings?.routingMode === "automatic"
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              Automatic Mode
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void handleUpdateSettings(
                  { routingMode: "preferred_model" },
                  "Switched to Preferred Model mode.",
                )
              }
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                settings?.routingMode === "preferred_model"
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              Preferred Model Mode
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300 pt-2 border-t border-slate-800">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings?.freeOnly ?? true}
              onChange={(e) =>
                void handleUpdateSettings(
                  { freeOnly: e.target.checked },
                  `Strict Free-Only protection ${e.target.checked ? "enabled" : "disabled"}.`,
                )
              }
            />
            <span className="inline-flex items-center gap-1">
              <ShieldCheck size={14} className="text-emerald-400" />
              Strict Free-Only Protection (OPENROUTER_FREE_ONLY)
            </span>
          </label>
          <span className="text-slate-500">
            Endpoint locked to <code className="text-slate-300">https://openrouter.ai/api/v1</code>
          </span>
        </div>
      </div>

      {/* PANEL B — OPENROUTER CREDENTIALS (6 CONTRIBUTOR SLOTS) */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Key size={16} className="text-indigo-400" /> Panel B — OpenRouter Credentials (6 Contributor Slots)
          </h2>
          <p className="text-xs text-slate-400">
            Keys are AES-256-GCM encrypted in D1 and never returned in plaintext. Shared accounts share quota counters.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {[1, 2, 3, 4, 5, 6].map((slot) => {
            const c = credentials.find((x) => x.slotIndex === slot);
            return (
              <div
                key={slot}
                className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">Slot #{slot}</span>
                  {c ? (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                        c.healthStatus === "healthy"
                          ? "bg-emerald-950 text-emerald-300"
                          : c.authorizationStatus === "revoked"
                            ? "bg-rose-950 text-rose-300"
                            : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {c.healthStatus} ({c.authorizationStatus})
                    </span>
                  ) : (
                    <span className="text-[10px] text-slate-500">Empty</span>
                  )}
                </div>
                {c ? (
                  <>
                    <div className="text-slate-300">
                      <strong>{c.contributorName}</strong> · {c.label}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">{c.maskedKey}</div>
                    <div className="text-[11px] text-slate-400">
                      Scope: {c.quotaScope} ({c.accountScopeId}) · Today: {c.observedRequestsToday} req /{" "}
                      {c.observedTokensToday} tok
                    </div>
                    {c.confirmedLimitRemaining !== null && (
                      <div className="text-[11px] text-slate-400">
                        Key USD Spend Limit: ${c.confirmedLimitRemaining} (not free request count)
                      </div>
                    )}
                    {c.lastValidatedAt && (
                      <div className="text-[10px] text-slate-500">
                        Validated: {c.lastValidatedAt.slice(0, 19).replace("T", " ")} UTC
                      </div>
                    )}
                    {c.lastErrorMessage && (
                      <div className="text-[11px] text-rose-300 bg-rose-950/40 border border-rose-900/50 rounded px-2 py-1">
                        [{c.lastErrorCode || "error"}] {c.lastErrorMessage}
                      </div>
                    )}
                    {c.cooldownUntil && (
                      <div className="text-[11px] text-amber-300">Cooldown until {c.cooldownUntil}</div>
                    )}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void adminApi
                            .updateOpenRouterCredential(c.id, { enabled: !c.enabled })
                            .then(loadAll)
                        }
                        className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px]"
                      >
                        {c.enabled ? "Disable" : "Enable"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            const r = await adminApi.validateOpenRouterCredential(c.id);
                            await loadAll();
                            setStatusMsg({
                              type: r.ok ? "ok" : "err",
                              text: `Slot #${c.slotIndex} (${c.label}) [${r.source} HTTP ${r.status}]: ${r.message}${r.recommendedAction ? ` — ${r.recommendedAction}` : ""}`,
                            });
                          } catch (e) {
                            await loadAll();
                            setStatusMsg({
                              type: "err",
                              text: `Slot #${c.slotIndex}: ${e instanceof Error ? e.message : String(e)}`,
                            });
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="px-2 py-1 rounded bg-indigo-900/70 hover:bg-indigo-800 text-[11px]"
                      >
                        Test
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void adminApi.revokeOpenRouterCredential(c.id).then(loadAll)}
                        className="px-2 py-1 rounded bg-amber-900/60 hover:bg-amber-800 text-[11px] inline-flex items-center gap-1"
                      >
                        <Prohibit size={11} /> Revoke
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void adminApi.deleteOpenRouterCredential(c.id).then(loadAll)}
                        className="px-2 py-1 rounded bg-rose-900/60 hover:bg-rose-800 text-[11px] inline-flex items-center gap-1"
                      >
                        <Trash size={11} /> Remove
                      </button>
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSlotIndex(slot)}
                    className="w-full py-2 rounded border border-dashed border-slate-700 hover:border-indigo-500 text-slate-400 hover:text-indigo-300"
                  >
                    + Assign Slot #{slot}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <form onSubmit={handleAddCredential} className="grid grid-cols-1 md:grid-cols-5 gap-2 pt-3 border-t border-slate-800 text-xs">
          <select
            value={slotIndex}
            onChange={(e) => setSlotIndex(Number(e.target.value))}
            className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-2 text-white"
          >
            {[1, 2, 3, 4, 5, 6].map((s) => (
              <option key={s} value={s}>
                Slot #{s}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Contributor Name"
            value={contributorName}
            onChange={(e) => setContributorName(e.target.value)}
            className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-2 text-white"
          />
          <input
            type="text"
            placeholder="Account Scope ID (e.g. acct_ali)"
            value={accountScopeId}
            onChange={(e) => setAccountScopeId(e.target.value)}
            className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-2 text-white"
          />
          <input
            type="text"
            placeholder="Credential Label"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-2 text-white"
          />
          <input
            type="password"
            placeholder="OpenRouter API Key (sk-or-...)"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-2 text-white"
          />
          <div className="md:col-span-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-4 text-slate-300">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={authorizedNow}
                  onChange={(e) => setAuthorizedNow(e.target.checked)}
                />
                Owner authorized
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={sharedPermitted}
                  onChange={(e) => setSharedPermitted(e.target.checked)}
                />
                Shared-account usage permitted
              </label>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium"
            >
              Add / Replace Credential
            </button>
          </div>
        </form>
      </div>

      {/* PANEL C — OPENROUTER MODEL REGISTRY */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">Panel C — OpenRouter Model Registry</h2>
            <p className="text-xs text-slate-400">
              Cached catalogue from <code className="text-slate-300">/api/v1/models</code>. Free-only mode requires verified zero prompt/completion pricing.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs text-slate-300 inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={freeOnlyFilter}
                onChange={(e) => setFreeOnlyFilter(e.target.checked)}
              />
              Free only
            </label>
            <input
              type="text"
              placeholder="Search models..."
              value={modelSearch}
              onChange={(e) => setModelSearch(e.target.value)}
              className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 text-xs text-white"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRefreshModels()}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs text-white font-medium"
            >
              Refresh Models
            </button>
          </div>
        </div>

        <div className="max-h-64 overflow-y-auto border border-slate-800 rounded-lg divide-y divide-slate-800/70">
          {filteredModels.length === 0 ? (
            <div className="p-4 text-xs text-slate-500">No models cached yet. Click Refresh Models to fetch from OpenRouter.</div>
          ) : (
            filteredModels.slice(0, 40).map((m) => (
              <div key={m.id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-medium text-slate-200">{m.name}</div>
                  <div className="text-[11px] font-mono text-slate-400">
                    {m.id} · ctx {m.contextLength.toLocaleString()} ·{" "}
                    <span className={m.isVerifiedFree ? "text-emerald-400" : "text-amber-300"}>
                      {m.isVerifiedFree ? "Verified Free" : "Paid"}
                    </span>{" "}
                    · {m.healthStatus}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleUpdateSettings(
                        { preferredModelId: m.id, routingMode: "preferred_model" },
                        `Preferred model set to ${m.id}`,
                      )
                    }
                    className={`px-2 py-1 rounded text-[11px] ${
                      settings?.preferredModelId === m.id
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                    }`}
                  >
                    {settings?.preferredModelId === m.id ? "Preferred" : "Set Preferred"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void adminApi.updateOpenRouterModel(m.id, { enabled: !m.enabled }).then(loadAll)
                    }
                    className={`px-2 py-1 rounded text-[11px] ${
                      m.enabled ? "bg-emerald-700 text-white" : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {m.enabled ? "Enabled" : "Disabled"}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* PANEL D — USAGE & HEALTH */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-xs text-slate-400">OpenRouter Today (Est.)</div>
          <div className="text-xl font-bold text-white mt-1">{usageSummary?.openrouterRequestsToday ?? 0} req</div>
          <div className="text-[11px] text-slate-400">{usageSummary?.openrouterTokensToday ?? 0} tokens</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-xs text-slate-400">Cloudflare GLM-4.7-Flash</div>
          <div className="text-xl font-bold text-white mt-1">{cfCallsToday} req</div>
          <div className="text-[11px] text-slate-400">
            {cfNeuronsUsed} / {cfNeuronsCap} neurons ({Math.max(0, cfNeuronsCap - cfNeuronsUsed)} left)
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-xs text-slate-400">Active Businesses</div>
          <div className="text-xl font-bold text-white mt-1">{businesses.length}</div>
          <div className="text-[11px] text-slate-400">
            Total AI calls: {Object.values(usageMap).reduce((s, x) => s + x.calls, 0)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-xs text-slate-400 flex items-center gap-1">
            <Lightning size={13} className="text-emerald-400" /> Estimated Spend
          </div>
          <div className="text-xl font-bold text-emerald-400 mt-1">
            ${(usageSummary?.estimatedExpenditureUsd ?? 0).toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-400">Free-only policy enforced</div>
        </div>
      </div>

      {/* PANEL E — ROUTING EVENTS */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
        <h2 className="text-sm font-semibold text-white">Panel E — Recent Routing Events (Bounded)</h2>
        <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/70 text-xs">
          {events.length === 0 ? (
            <div className="py-3 text-slate-500">No routing events recorded yet.</div>
          ) : (
            events.map((ev) => (
              <div key={ev.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-indigo-300">{ev.sourceSelected}</span> ·{" "}
                  <span className="text-slate-200">{ev.modelId || "-"}</span> ·{" "}
                  <span className="text-slate-400">{ev.outcome}</span>
                  {ev.credentialLabel ? <span className="text-slate-500"> ({ev.credentialLabel})</span> : null}
                  {ev.detail ? <div className="text-[11px] text-slate-500 truncate max-w-xl">{ev.detail}</div> : null}
                </div>
                <div className="text-[11px] text-slate-500">
                  {ev.latencyMs}ms · {ev.createdAt.slice(0, 19).replace("T", " ")}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
