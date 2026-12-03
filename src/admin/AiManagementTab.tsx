import { useState, useEffect } from "react";
import { adminApi } from "./api";
import type { BusinessSummary } from "../types/tenant";
import { Lightning, ShieldCheck, Cpu, ArrowsClockwise, CheckCircle, WarningCircle } from "@phosphor-icons/react";

interface AiManagementTabProps {
  businesses: BusinessSummary[];
}

interface PresetInfo {
  id: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
  supportsModelDiscovery: boolean;
  requiresApiKey: boolean;
  notes?: string;
}

function detectKeySuggestion(rawKey: string): { suggested?: string; unsupported?: string } {
  const k = rawKey.trim();
  if (!k) return {};
  if (k.startsWith("sk-ant-")) {
    return {
      unsupported:
        "Anthropic native keys (sk-ant-) use the Anthropic Messages API, which is not directly supported. Use OpenRouter or an OpenAI-compatible proxy.",
    };
  }
  if (k.startsWith("sk-or-")) return { suggested: "openrouter" };
  if (k.startsWith("gsk_")) return { suggested: "groq" };
  if (k.startsWith("AIza")) return { suggested: "gemini" };
  if (k.startsWith("sk-")) return { suggested: "openai" };
  return {};
}

export function AiManagementTab({ businesses }: AiManagementTabProps) {
  const [usageMap, setUsageMap] = useState<Record<string, { calls: number; errors: number }>>({});
  const [presets, setPresets] = useState<PresetInfo[]>([]);
  const [provider, setProvider] = useState("cloudflare");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("@cf/zai-org/glm-4.7-flash");
  const [maxOutputTokens, setMaxOutputTokens] = useState(220);
  const [timeoutMs, setTimeoutMs] = useState(12000);
  const [hasStoredKey, setHasStoredKey] = useState(false);
  const [keyLast4, setKeyLast4] = useState("");
  const [activeSummary, setActiveSummary] = useState({ provider: "cloudflare", model: "@cf/zai-org/glm-4.7-flash" });

  const [discoveredModels, setDiscoveredModels] = useState<string[]>([]);
  const [discovering, setDiscovering] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [keyHint, setKeyHint] = useState<{ suggested?: string; unsupported?: string }>({});

  const loadSettingsAndUsage = async () => {
    try {
      const [usageRes, settingsRes] = await Promise.all([
        adminApi.getAiUsage().catch(() => ({ usage: [], model: "@cf/zai-org/glm-4.7-flash" })),
        adminApi.getGlobalAiSettings().catch(() => null),
      ]);
      const next: Record<string, { calls: number; errors: number }> = {};
      for (const u of usageRes.usage || []) {
        next[u.businessId] = { calls: u.calls, errors: u.errors };
      }
      setUsageMap(next);
      if (settingsRes) {
        setPresets(settingsRes.presets || []);
        const s = settingsRes.settings;
        setProvider(s.provider || "cloudflare");
        setBaseUrl(s.baseUrl || "");
        setModel(s.model || "@cf/zai-org/glm-4.7-flash");
        setMaxOutputTokens(s.maxOutputTokens || 220);
        setTimeoutMs(s.timeoutMs || 12000);
        setHasStoredKey(Boolean(s.hasApiKey));
        setKeyLast4(s.keyLast4 || "");
        setActiveSummary({ provider: s.provider || "cloudflare", model: s.model || "@cf/zai-org/glm-4.7-flash" });
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadSettingsAndUsage();
  }, [businesses.length]);

  const selectedPreset = presets.find((p) => p.id === provider);

  const handleProviderChange = (nextId: string) => {
    setProvider(nextId);
    setDiscoveredModels([]);
    setStatusMsg(null);
    const preset = presets.find((p) => p.id === nextId);
    if (preset) {
      setBaseUrl(preset.baseUrl);
      if (preset.defaultModel) setModel(preset.defaultModel);
      else if (nextId === "custom") setModel("");
    }
  };

  const handleApiKeyChange = (val: string) => {
    setApiKey(val);
    setKeyHint(detectKeySuggestion(val));
  };

  const handleFetchModels = async () => {
    setDiscovering(true);
    setStatusMsg(null);
    try {
      const res = await adminApi.discoverAiModels({ provider, baseUrl, apiKey: apiKey || undefined });
      setDiscoveredModels(res.models || []);
      if (res.models?.length > 0) {
        if (!model.trim()) setModel(res.models[0]);
        setStatusMsg({ type: "ok", text: `Discovered ${res.models.length} models.` });
      } else {
        setStatusMsg({ type: "err", text: res.error || "No models returned; enter model ID manually." });
      }
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Model discovery failed" });
    } finally {
      setDiscovering(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await adminApi.testGlobalAiConnection({
        provider,
        baseUrl,
        apiKey: apiKey || undefined,
        model: model || undefined,
        timeoutMs,
      });
      if (res.discoveredModels?.length) setDiscoveredModels(res.discoveredModels);
      if (res.ok) {
        setStatusMsg({ type: "ok", text: `Connection verified in ${res.latencyMs} ms.` });
      } else {
        setStatusMsg({ type: "err", text: res.error || "Connection test failed." });
      }
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Connection test failed" });
    } finally {
      setTesting(false);
    }
  };

  const handleActivateGlobally = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      await adminApi.saveGlobalAiSettings({
        provider,
        baseUrl,
        apiKey: apiKey || undefined,
        model,
        maxOutputTokens,
        timeoutMs,
      });
      setApiKey("");
      setKeyHint({});
      await loadSettingsAndUsage();
      setStatusMsg({ type: "ok", text: `Activated ${provider} (${model}) globally for all businesses.` });
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Failed to save AI settings" });
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreDefault = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      await adminApi.restoreDefaultAiSettings();
      setApiKey("");
      setKeyHint({});
      setDiscoveredModels([]);
      await loadSettingsAndUsage();
      setStatusMsg({ type: "ok", text: "Restored Cloudflare Workers AI default (@cf/zai-org/glm-4.7-flash)." });
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Failed to restore default" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-base font-semibold text-white flex items-center gap-2">
          <Lightning size={18} className="text-amber-400" /> Platform AI Inference & Policy Controls
        </h3>
        <p className="text-xs text-slate-400 mt-1">
          Configure the global AI provider across all 10 businesses or retain Cloudflare Workers AI as default.
        </p>
      </div>

      {/* Global AI Settings Card */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold text-white">Global AI Provider Settings</h4>
            <p className="text-xs text-slate-400">
              Active globally: <span className="font-mono text-emerald-400">{activeSummary.provider}</span> /{" "}
              <span className="font-mono text-white">{activeSummary.model}</span>
            </p>
          </div>
          {hasStoredKey && provider !== "cloudflare" && (
            <span className="text-xs px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 font-mono">
              Encrypted Key Stored (••••{keyLast4})
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block space-y-1">
            <span className="text-xs text-slate-300 font-medium">Provider</span>
            <select
              value={provider}
              onChange={(e) => handleProviderChange(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              {(presets.length > 0
                ? presets
                : [{ id: "cloudflare", label: "Cloudflare Workers AI (Default)", baseUrl: "", defaultModel: "@cf/zai-org/glm-4.7-flash", supportsModelDiscovery: false, requiresApiKey: false }]
              ).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>

          {provider !== "cloudflare" && (
            <label className="block space-y-1">
              <span className="text-xs text-slate-300 font-medium">API Base URL (HTTPS)</span>
              <input
                type="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                readOnly={provider !== "custom"}
                placeholder="https://api.example.com/v1"
                className={`w-full rounded-xl border border-slate-700 px-3 py-2 text-xs font-mono text-white ${
                  provider === "custom" ? "bg-slate-950" : "bg-slate-900/60 text-slate-300"
                }`}
              />
            </label>
          )}
        </div>

        {provider !== "cloudflare" && (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="block space-y-1">
                <span className="text-xs text-slate-300 font-medium">
                  API Key {hasStoredKey ? "(leave blank to keep stored key)" : ""}
                </span>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={apiKey}
                  onChange={(e) => handleApiKeyChange(e.target.value)}
                  placeholder={hasStoredKey ? `Stored ••••${keyLast4}` : "Enter provider API key"}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white"
                />
              </label>

              <div className="space-y-1">
                <span className="text-xs text-slate-300 font-medium">Model Identifier</span>
                <div className="flex gap-2">
                  {discoveredModels.length > 0 ? (
                    <select
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white"
                    >
                      {!discoveredModels.includes(model) && model && (
                        <option value={model}>{model}</option>
                      )}
                      {discoveredModels.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder="e.g. gpt-4o-mini or gemini-2.5-flash"
                      className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white"
                    />
                  )}
                  <button
                    type="button"
                    onClick={handleFetchModels}
                    disabled={discovering}
                    className="rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs text-slate-200 flex items-center gap-1 disabled:opacity-50"
                  >
                    <ArrowsClockwise size={14} className={discovering ? "animate-spin" : ""} />
                    <span>Models</span>
                  </button>
                </div>
              </div>
            </div>

            {keyHint.unsupported && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                {keyHint.unsupported}
              </div>
            )}

            {keyHint.suggested && keyHint.suggested !== provider && (
              <div className="rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs text-indigo-200 flex items-center justify-between gap-2">
                <span>
                  Key prefix looks like <strong>{keyHint.suggested}</strong>. Confirm before switching provider?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    handleProviderChange(keyHint.suggested!);
                    setKeyHint({});
                  }}
                  className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-xs font-medium text-white"
                >
                  Confirm {keyHint.suggested}
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <label className="block space-y-1">
                <span className="text-xs text-slate-400">Max Output Tokens</span>
                <input
                  type="number"
                  min={50}
                  max={4096}
                  value={maxOutputTokens}
                  onChange={(e) => setMaxOutputTokens(Number(e.target.value) || 220)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-mono text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-400">Timeout (ms)</span>
                <input
                  type="number"
                  min={2000}
                  max={30000}
                  step={500}
                  value={timeoutMs}
                  onChange={(e) => setTimeoutMs(Number(e.target.value) || 12000)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-mono text-white"
                />
              </label>
            </div>
          </>
        )}

        {selectedPreset?.notes && (
          <p className="text-xs text-slate-400">{selectedPreset.notes}</p>
        )}

        {statusMsg && (
          <div
            className={`rounded-xl border px-3 py-2 text-xs flex items-center gap-2 ${
              statusMsg.type === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border-rose-500/40 bg-rose-500/10 text-rose-300"
            }`}
          >
            {statusMsg.type === "ok" ? <CheckCircle size={15} /> : <WarningCircle size={15} />}
            <span>{statusMsg.text}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={testing || saving}
            className="rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 disabled:opacity-50"
          >
            {testing ? "Testing..." : "Test Connection"}
          </button>
          <button
            type="button"
            onClick={handleActivateGlobally}
            disabled={saving || testing}
            className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            {saving ? "Saving..." : "Activate Globally"}
          </button>
          <button
            type="button"
            onClick={handleRestoreDefault}
            disabled={saving || testing}
            className="rounded-xl border border-slate-700 bg-slate-950 hover:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-300 disabled:opacity-50"
          >
            Restore Cloudflare Default
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-2">
          <div className="text-xs text-slate-400 uppercase tracking-wider font-medium">
            Active Global Model
          </div>
          <div className="text-base font-bold text-white font-mono">{activeSummary.model}</div>
          <div className="text-xs text-emerald-400">
            {activeSummary.provider === "cloudflare"
              ? "Edge-accelerated via Workers AI"
              : `External OpenAI-compatible (${activeSummary.provider})`}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-2">
          <div className="text-xs text-slate-400 uppercase tracking-wider font-medium">
            Fairness Concurrency Cap
          </div>
          <div className="text-base font-bold text-amber-400">5 Max Concurrency / Biz</div>
          <div className="text-xs text-slate-400">
            Prevents any single business from monopolizing tokens
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-2">
          <div className="text-xs text-slate-400 uppercase tracking-wider font-medium">
            Inference Timeout & Fallback
          </div>
          <div className="text-base font-bold text-purple-400">{timeoutMs.toLocaleString()} ms</div>
          <div className="text-xs text-slate-400">Automatic consultative engine failover</div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4">
        <h4 className="text-sm font-semibold text-white flex items-center gap-2">
          <Cpu size={16} className="text-indigo-400" /> Per-Business Inference Allocation Table
        </h4>
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/60">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-900/60 text-slate-400 font-medium">
                <th className="px-4 py-3">Business</th>
                <th className="px-4 py-3">Assigned Model</th>
                <th className="px-4 py-3">Concurrency Limit</th>
                <th className="px-4 py-3">Live Calls / Errors</th>
                <th className="px-4 py-3">Fallback Engine</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {businesses.map((b) => {
                const stats = usageMap[b.id] || { calls: 0, errors: 0 };
                return (
                  <tr key={b.id} className="hover:bg-slate-900/40">
                    <td className="px-4 py-3 font-semibold text-white">{b.name}</td>
                    <td className="px-4 py-3 font-mono text-slate-300">{activeSummary.model}</td>
                    <td className="px-4 py-3 font-mono text-amber-400">5 concurrent</td>
                    <td className="px-4 py-3 font-mono text-slate-300">
                      <span className="text-cyan-400">{stats.calls}</span> calls /{" "}
                      <span className={stats.errors > 0 ? "text-rose-400" : "text-slate-400"}>{stats.errors}</span> err
                    </td>
                    <td className="px-4 py-3 text-emerald-400 flex items-center gap-1">
                      <ShieldCheck size={14} /> Consultative Engine Active
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
