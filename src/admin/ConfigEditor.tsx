import { useState, useEffect, useCallback } from "react";
import { adminApi } from "./api";
import type { BusinessSummary, TenantConfig, ConfigVersionRecord } from "../types/tenant";
import { PublicUrlField, type UrlAvailabilityState } from "./PublicUrlField";
import {
  FloppyDisk,
  ArrowCounterClockwise,
  ArrowSquareOut,
  X,
  ClockCounterClockwise,
  Database,
  Lightning,
  Sparkle,
  LinkSimple,
  Copy,
  Check,
} from "@phosphor-icons/react";

interface ConfigEditorProps {
  business: BusinessSummary;
  onClose: () => void;
  onSaved: () => void;
}

export function ConfigEditor({ business, onClose, onSaved }: ConfigEditorProps) {
  const [config, setConfig] = useState<TenantConfig | null>(null);
  const [history, setHistory] = useState<ConfigVersionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(
    null,
  );

  // Form states
  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [description, setDescription] = useState("");
  const [bookingUrl, setBookingUrl] = useState("");
  const [humanEmail, setHumanEmail] = useState("");
  const [humanPhone, setHumanPhone] = useState("");
  const [welcomeMessage, setWelcomeMessage] = useState("");
  const [spreadsheetId, setSpreadsheetId] = useState("");
  const [maxConcurrency, setMaxConcurrency] = useState(5);
  const [aiModel, setAiModel] = useState("@cf/zai-org/glm-4.7-flash");
  const [changeSummary, setChangeSummary] = useState("");
  const [platformOrigin, setPlatformOrigin] = useState<string>(() =>
    typeof window !== "undefined" ? window.location.origin : "",
  );
  const [currentPublicUrl, setCurrentPublicUrl] = useState(business.publicUrl || business.slug);
  const [draftPublicUrl, setDraftPublicUrl] = useState(business.publicUrl || business.slug);
  const [previousUrls, setPreviousUrls] = useState<string[]>(business.previousUrls || []);
  const [urlAvailability, setUrlAvailability] = useState<UrlAvailabilityState>({
    available: true,
    checking: false,
    normalized: business.publicUrl || business.slug,
    status: "available",
    message: "Current canonical URL",
  });
  const [confirmUrlChange, setConfirmUrlChange] = useState(false);
  const [publishingUrl, setPublishingUrl] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [bizRes, histRes, infoRes] = await Promise.all([
        adminApi.getBusiness(business.id),
        adminApi.getConfigHistory(business.id),
        adminApi.getPlatformInfo().catch(() => null),
      ]);
      if (infoRes?.publicOrigin) setPlatformOrigin(infoRes.publicOrigin);
      const cfg = bizRes.config;
      setConfig(cfg);
      setHistory(histRes);

      const resolvedUrl = bizRes.summary.publicUrl || bizRes.summary.slug;
      setCurrentPublicUrl(resolvedUrl);
      setDraftPublicUrl(resolvedUrl);
      setPreviousUrls(bizRes.summary.previousUrls || []);

      // Populate form
      setName(bizRes.summary.name);
      setTagline(cfg.identity.tagline);
      setDescription(cfg.identity.description);
      setBookingUrl(cfg.identity.bookingUrl);
      setHumanEmail(cfg.identity.humanEmail);
      setHumanPhone(cfg.identity.humanPhone);
      setWelcomeMessage(cfg.welcome.defaultMessage);
      setSpreadsheetId(cfg.crm.spreadsheetId || "");
      setMaxConcurrency(cfg.ai.maxConcurrency);
      setAiModel(cfg.ai.model);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to load config";
      setFeedback({
        type: "error",
        message: msg,
      });
    } finally {
      setLoading(false);
    }
  }, [business.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await adminApi.updateBusinessConfig(business.id, {
        name,
        identity: {
          name,
          tagline,
          description,
          bookingUrl,
          humanEmail,
          humanPhone,
        },
        welcome: {
          defaultMessage: welcomeMessage,
          campaignWelcome: config?.welcome.campaignWelcome || {},
        },
        crm: {
          provider: spreadsheetId.trim() ? "sheets" : "local",
          spreadsheetId: spreadsheetId.trim(),
          leadsTab: config?.crm.leadsTab || "Leads",
          eventsTab: config?.crm.eventsTab || "Sales Events",
          maxRows: config?.crm.maxRows || 1000,
        },
        ai: {
          provider: config?.ai.provider || "cloudflare",
          model: aiModel,
          fallbackEnabled: config?.ai.fallbackEnabled ?? true,
          maxConcurrency: Number(maxConcurrency),
          queueTimeoutMs: config?.ai.queueTimeoutMs || 60000,
          callsPerDay: config?.ai.callsPerDay || 1000,
        },
        changeSummary: changeSummary.trim() || "Updated business settings in Control Center",
      });

      setFeedback({
        type: "success",
        message: "Configuration saved and version published successfully!",
      });
      setChangeSummary("");
      await loadData();
      onSaved();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to save configuration";
      setFeedback({
        type: "error",
        message: msg,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRollback = async (version: number) => {
    if (
      !confirm(
        `Are you sure you want to roll back to Version ${version}? This will create a new version with those settings.`,
      )
    ) {
      return;
    }
    setRollingBack(true);
    setFeedback(null);
    try {
      await adminApi.rollbackVersion(business.id, version);
      setFeedback({
        type: "success",
        message: `Rolled back successfully to snapshot from version ${version}!`,
      });
      await loadData();
      onSaved();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Rollback failed";
      setFeedback({ type: "error", message: msg });
    } finally {
      setRollingBack(false);
    }
  };

  const handleCopyPublicUrl = async () => {
    const full = `${platformOrigin}/${currentPublicUrl}`;
    await navigator.clipboard?.writeText(full).catch(() => undefined);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1800);
  };

  const handlePublishPublicUrl = async () => {
    if (urlAvailability.checking || !urlAvailability.available) return;
    if (urlAvailability.normalized === currentPublicUrl) return;
    if (!confirmUrlChange) {
      setConfirmUrlChange(true);
      return;
    }
    setPublishingUrl(true);
    setFeedback(null);
    try {
      const res = await adminApi.updatePublicUrl(business.id, urlAvailability.normalized);
      setCurrentPublicUrl(res.newUrl);
      setDraftPublicUrl(res.newUrl);
      setPreviousUrls(res.previousUrls || []);
      setConfirmUrlChange(false);
      setFeedback({
        type: "success",
        message: `Public URL updated to ${platformOrigin}/${res.newUrl}. Previous URL (${res.previousUrl}) preserved as an alias.`,
      });
      onSaved();
    } catch (err: unknown) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to update Public URL",
      });
    } finally {
      setPublishingUrl(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
      <div className="relative w-full max-w-4xl overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 shadow-2xl flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4 bg-slate-950/60">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-bold text-white">{business.name}</h3>
              <span className="font-mono text-xs text-indigo-400 bg-indigo-950/60 px-2 py-0.5 rounded border border-indigo-800/60">
                v{config?.version || business.currentVersion}
              </span>
            </div>
            <p className="text-xs text-slate-400 font-mono">
              /{currentPublicUrl} • ID: {business.id}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={`/${currentPublicUrl}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 transition-colors border border-slate-700"
            >
              Open Live Chat <ArrowSquareOut size={13} />
            </a>
            <button
              onClick={onClose}
              className="rounded-full p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {feedback && (
            <div
              className={`rounded-xl p-3.5 text-xs border ${
                feedback.type === "success"
                  ? "border-emerald-800 bg-emerald-950/40 text-emerald-300"
                  : "border-red-800 bg-red-950/40 text-red-300"
              }`}
            >
              {feedback.message}
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-slate-400 text-sm">Loading configuration...</div>
          ) : (
            <div className="space-y-6">
              {/* Public URL Settings */}
              <div className="space-y-4 rounded-2xl border border-indigo-500/30 bg-indigo-950/15 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                    <LinkSimple size={16} className="text-sky-400" /> Public URL Settings
                  </h4>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyPublicUrl}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700 transition-colors"
                    >
                      {copiedUrl ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                      {copiedUrl ? "Copied" : "Copy Public URL"}
                    </button>
                    <a
                      href={`/${currentPublicUrl}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600/20 hover:bg-sky-600/30 text-xs text-sky-300 border border-sky-500/30 transition-colors"
                    >
                      Open Live Chat <ArrowSquareOut size={13} />
                    </a>
                  </div>
                </div>

                <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-400">Current Public URL:</span>
                  <code className="font-mono text-emerald-300">
                    {platformOrigin}/{currentPublicUrl}
                  </code>
                </div>

                <PublicUrlField
                  value={draftPublicUrl}
                  onChange={(val) => {
                    setDraftPublicUrl(val);
                    setConfirmUrlChange(false);
                  }}
                  platformOrigin={platformOrigin}
                  excludeBusinessId={business.id}
                  onAvailabilityChange={setUrlAvailability}
                  label="Editable Custom URL Name"
                />

                {confirmUrlChange && (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Confirm changing published URL from <strong>/{currentPublicUrl}</strong> to{" "}
                      <strong>/{urlAvailability.normalized}</strong>? Previous URLs remain active as
                      preserved aliases.
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmUrlChange(false)}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handlePublishPublicUrl}
                        disabled={publishingUrl}
                        className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold"
                      >
                        {publishingUrl ? "Publishing..." : "Confirm & Publish"}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-400">
                    {previousUrls.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>Previous URL aliases:</span>
                        {previousUrls.map((alias) => (
                          <span
                            key={alias}
                            className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700"
                          >
                            /{alias}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span>No previous URL aliases yet.</span>
                    )}
                  </div>

                  {!confirmUrlChange && (
                    <button
                      type="button"
                      onClick={handlePublishPublicUrl}
                      disabled={
                        publishingUrl ||
                        urlAvailability.checking ||
                        !urlAvailability.available ||
                        urlAvailability.normalized === currentPublicUrl
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-xs font-semibold text-white transition-colors"
                    >
                      <FloppyDisk size={14} />
                      Save and Publish URL
                    </button>
                  )}
                </div>
              </div>

            <form onSubmit={handleSave} className="space-y-6">
              {/* Identity & Contact */}
              <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950/40 p-5">
                <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Sparkle size={16} className="text-indigo-400" /> Identity & Contact Settings
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Business Name
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">Tagline</label>
                    <input
                      type="text"
                      value={tagline}
                      onChange={(e) => setTagline(e.target.value)}
                      className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Description
                  </label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Booking Appointment URL
                    </label>
                    <input
                      type="url"
                      value={bookingUrl}
                      onChange={(e) => setBookingUrl(e.target.value)}
                      className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Human Email
                    </label>
                    <input
                      type="email"
                      value={humanEmail}
                      onChange={(e) => setHumanEmail(e.target.value)}
                      className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Human Phone
                    </label>
                    <input
                      type="text"
                      value={humanPhone}
                      onChange={(e) => setHumanPhone(e.target.value)}
                      className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              {/* Welcome Message */}
              <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950/40 p-5">
                <h4 className="text-sm font-semibold text-white">
                  Default Welcome Message (Zero AI Tokens Spent)
                </h4>
                <textarea
                  rows={3}
                  value={welcomeMessage}
                  onChange={(e) => setWelcomeMessage(e.target.value)}
                  className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              {/* CRM Connection */}
              <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950/40 p-5">
                <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Database size={16} className="text-cyan-400" /> Native D1 CRM &amp; Optional Google Sheets Sync
                </h4>
                <div className="text-xs text-emerald-300 bg-emerald-950/30 border border-emerald-900/60 rounded-xl p-3">
                  Primary CRM: Cloudflare D1 Native CRM is active automatically for this business.
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Google Spreadsheet ID (Optional Secondary Sync)
                  </label>
                  <input
                    type="text"
                    value={spreadsheetId}
                    onChange={(e) => setSpreadsheetId(e.target.value)}
                    placeholder="Leave blank to use Native D1 CRM only"
                    className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2 text-sm font-mono text-cyan-300 focus:outline-none focus:border-indigo-500"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Optional: Only enter a Google Spreadsheet ID if you want secondary Google Sheets synchronization.
                  </p>
                </div>
              </div>

              {/* AI Policy */}
              <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950/40 p-5">
                <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Lightning size={16} className="text-amber-400" /> AI Policy & Concurrency Limits
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Model Name
                    </label>
                    <input
                      type="text"
                      value={aiModel}
                      onChange={(e) => setAiModel(e.target.value)}
                      className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Max Concurrency (1-20)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={maxConcurrency}
                      onChange={(e) => setMaxConcurrency(Number(e.target.value))}
                      className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              {/* Change Note */}
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Change Summary (for Audit History)
                </label>
                <input
                  type="text"
                  value={changeSummary}
                  onChange={(e) => setChangeSummary(e.target.value)}
                  placeholder="e.g. Updated consultation pricing and booking URL"
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>

              {/* Save Button */}
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white shadow-md shadow-indigo-500/20 disabled:opacity-50 transition-colors"
                >
                  <FloppyDisk size={15} />
                  {saving ? "Publishing..." : "Save & Publish Version"}
                </button>
              </div>
            </form>
            </div>
          )}

          {/* Version History & Rollback Table */}
          <div className="mt-8 border-t border-slate-800 pt-6 space-y-4">
            <h4 className="text-sm font-semibold text-white flex items-center gap-2">
              <ClockCounterClockwise size={16} className="text-purple-400" /> Version History & Safe
              Rollback
            </h4>
            <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-950/60">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-900/60 text-slate-400 font-medium">
                    <th className="px-4 py-3">Version</th>
                    <th className="px-4 py-3">Summary</th>
                    <th className="px-4 py-3">Author</th>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {history.map((ver) => (
                    <tr key={ver.id} className="hover:bg-slate-900/40">
                      <td className="px-4 py-3 font-mono font-semibold text-indigo-400">
                        v{ver.version}
                      </td>
                      <td className="px-4 py-3 text-slate-300">{ver.changeSummary}</td>
                      <td className="px-4 py-3 text-slate-400">{ver.changedBy}</td>
                      <td className="px-4 py-3 text-slate-500 font-mono">
                        {new Date(ver.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {ver.version !== config?.version ? (
                          <button
                            onClick={() => handleRollback(ver.version)}
                            disabled={rollingBack}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 transition-colors border border-slate-700"
                          >
                            <ArrowCounterClockwise size={12} /> Rollback
                          </button>
                        ) : (
                          <span className="text-[11px] text-emerald-400 font-medium">Current</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
