import { useEffect, useState, useCallback } from "react";
import { adminApi } from "./api";
import type { BusinessSummary } from "../types/tenant";
import {
  UserCircle,
  Sparkle,
  FloppyDisk,
  RocketLaunch,
  ArrowsCounterClockwise,
  Play,
  ThumbsUp,
  ThumbsDown,
  GitDiff,
  CheckCircle,
  WarningCircle,
} from "@phosphor-icons/react";

interface Props {
  businesses: BusinessSummary[];
}

const TRAIT_FIELDS: Array<{ key: string; label: string; low: string; high: string }> = [
  { key: "warmth", label: "Warmth", low: "Crisp", high: "Warm & Welcoming" },
  { key: "formality", label: "Formality", low: "Casual", high: "Executive" },
  { key: "assertiveness", label: "Assertiveness", low: "Gentle", high: "Decisive" },
  { key: "persuasiveness", label: "Persuasiveness", low: "Neutral", high: "Persuasive" },
  { key: "responseDetail", label: "Response Detail", low: "Ultra-Brief", high: "Detailed" },
  { key: "proactivity", label: "Conversational Initiative", low: "Reactive", high: "Consultant-Led" },
  { key: "discoveryDepth", label: "Discovery Depth", low: "Minimal", high: "Deep Discovery" },
  { key: "counterQuestioning", label: "Counter-Questioning", low: "Rare", high: "Diagnostic" },
  { key: "constructiveDisagreement", label: "Constructive Debate", low: "Agreeable", high: "Challenges Assumptions" },
  { key: "negotiationConfidence", label: "Negotiation Confidence", low: "Cautious", high: "Commercial" },
  { key: "followUpFrequency", label: "Follow-Up Frequency", low: "Answer-Only", high: "Guided" },
  { key: "objectionIntensity", label: "Objection Exploration", low: "Light", high: "Thorough" },
];

export function EmployeeStudioTab({ businesses }: Props) {
  const [selectedSlug, setSelectedSlug] = useState<string>(
    businesses.find((b) => b.slug === "faxzus")?.slug || businesses[0]?.slug || "",
  );
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [featureEnabled, setFeatureEnabled] = useState(false);
  const [activeVersion, setActiveVersion] = useState(0);
  const [draft, setDraft] = useState<Record<string, any> | null>(null);
  const [presets, setPresets] = useState<Array<{ id: string; label: string; summary: string; config: Record<string, any> }>>([]);
  const [versions, setVersions] = useState<Array<{ version: number; createdBy: string; createdAt: string }>>([]);
  const [feedback, setFeedback] = useState<Array<any>>([]);
  const [diagnostics, setDiagnostics] = useState<Array<any>>([]);

  // Preview & Compare
  const [testPrompt, setTestPrompt] = useState("Why is Royal Palm Villa expensive?");
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewResult, setPreviewResult] = useState<{
    replyText: string;
    attachments: any[];
    metadata: Record<string, any>;
    compiledInstructions: string;
  } | null>(null);
  const [compareResult, setCompareResult] = useState<{
    published: { replyText: string; attachments: any[]; metadata: Record<string, any> };
    draft: { replyText: string; attachments: any[]; metadata: Record<string, any> };
  } | null>(null);

  useEffect(() => {
    if (!selectedSlug && businesses.length > 0) {
      setSelectedSlug(businesses.find((b) => b.slug === "faxzus")?.slug || businesses[0].slug);
    }
  }, [businesses, selectedSlug]);

  const loadStudio = useCallback(async () => {
    if (!selectedSlug) return;
    setLoading(true);
    setBanner(null);
    try {
      const res = await adminApi.getPersonaStudio(selectedSlug);
      setFeatureEnabled(Boolean(res.state.featureEnabled));
      setActiveVersion(Number(res.state.activeVersion || 0));
      setDraft(res.state.draft);
      setPresets(res.presets || []);
      setVersions(res.versions || []);
      setFeedback(res.feedback || []);
      setDiagnostics(res.diagnostics || []);
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Failed to load Employee Studio" });
    } finally {
      setLoading(false);
    }
  }, [selectedSlug]);

  useEffect(() => {
    loadStudio();
  }, [loadStudio]);

  const handleApplyPreset = (presetId: string) => {
    const found = presets.find((p) => p.id === presetId);
    if (!found || !draft) return;
    setDraft({
      ...found.config,
      customDescription: draft.customDescription || found.config.customDescription || "",
    });
    setBanner({ type: "ok", text: `Loaded preset "${found.label}" into draft (not yet published).` });
  };

  const handleSaveDraft = async () => {
    if (!selectedSlug || !draft) return;
    setSaving(true);
    setBanner(null);
    try {
      await adminApi.savePersonaDraft(selectedSlug, draft);
      setBanner({ type: "ok", text: "Draft saved cleanly." });
      await loadStudio();
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Failed to save draft" });
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    if (!selectedSlug || !draft) return;
    setSaving(true);
    setBanner(null);
    try {
      await adminApi.savePersonaDraft(selectedSlug, draft);
      await adminApi.publishPersona(selectedSlug, true);
      setBanner({ type: "ok", text: "Published new persona version and enabled Employee Studio for this tenant." });
      await loadStudio();
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Failed to publish" });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFeature = async (enabled: boolean) => {
    if (!selectedSlug) return;
    setSaving(true);
    try {
      await adminApi.setPersonaFeature(selectedSlug, enabled);
      setFeatureEnabled(enabled);
      setBanner({
        type: "ok",
        text: enabled
          ? "AI Employee Studio persona is now ACTIVE for live chat on this business."
          : "AI Employee Studio disabled for this business (using baseline default).",
      });
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Toggle failed" });
    } finally {
      setSaving(false);
    }
  };

  const handleRollback = async (version: number) => {
    if (!selectedSlug) return;
    setSaving(true);
    try {
      await adminApi.rollbackPersona(selectedSlug, version);
      setBanner({ type: "ok", text: `Rolled back active persona to v${version}.` });
      await loadStudio();
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Rollback failed" });
    } finally {
      setSaving(false);
    }
  };

  const handlePreview = async () => {
    if (!selectedSlug || !testPrompt.trim() || !draft) return;
    setPreviewBusy(true);
    setCompareResult(null);
    try {
      const res = await adminApi.previewPersona(selectedSlug, {
        message: testPrompt.trim(),
        mode: "draft",
        draftOverride: draft,
      });
      setPreviewResult(res.preview);
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Preview failed" });
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleCompare = async () => {
    if (!selectedSlug || !testPrompt.trim() || !draft) return;
    setPreviewBusy(true);
    setPreviewResult(null);
    try {
      const res = await adminApi.comparePersona(selectedSlug, {
        message: testPrompt.trim(),
        draftOverride: draft,
      });
      setCompareResult(res);
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Comparison failed" });
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleFeedback = async (rating: "up" | "down") => {
    if (!selectedSlug) return;
    const reply = previewResult?.replyText || compareResult?.draft.replyText || "";
    try {
      await adminApi.submitPersonaFeedback(selectedSlug, {
        rating,
        personaVersion: activeVersion || 1,
        samplePrompt: testPrompt,
        sampleReply: reply,
        reason: rating === "up" ? "Approved in Employee Studio" : "Needs tone/presentation adjustment",
      });
      setBanner({ type: "ok", text: `Recorded ${rating === "up" ? "positive" : "needs-work"} review feedback.` });
      await loadStudio();
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Feedback failed" });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Tenant Selector */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
            <UserCircle size={22} />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">AI Employee Studio</h2>
            <p className="text-xs text-slate-400">
              Configure per-tenant persona, 10 behavioural sliders, presentation discipline, draft/compare &amp; rollback.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedSlug}
            onChange={(e) => setSelectedSlug(e.target.value)}
            aria-label="Select business"
            className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white"
          >
            {businesses.map((b) => (
              <option key={b.id} value={b.slug}>
                {b.name} ({b.slug})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => handleToggleFeature(!featureEnabled)}
            disabled={saving || loading}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold border transition cursor-pointer ${
              featureEnabled
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                : "bg-slate-800 border-slate-700 text-slate-300"
            }`}
          >
            {featureEnabled ? `Persona Active (v${activeVersion || 1})` : "Staged: Disabled"}
          </button>

          <button
            type="button"
            onClick={handleSaveDraft}
            disabled={saving || !draft}
            className="flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            <FloppyDisk size={15} />
            <span>Save Draft</span>
          </button>

          <button
            type="button"
            onClick={handlePublish}
            disabled={saving || !draft}
            className="flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-bold text-white shadow-lg shadow-indigo-500/20 cursor-pointer"
          >
            <RocketLaunch size={15} />
            <span>Publish Persona</span>
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-xl border p-3 text-xs flex items-center gap-2 ${
            banner.type === "ok"
              ? "border-emerald-800 bg-emerald-950/60 text-emerald-300"
              : "border-red-800 bg-red-950/60 text-red-300"
          }`}
        >
          {banner.type === "ok" ? <CheckCircle size={16} /> : <WarningCircle size={16} />}
          <span>{banner.text}</span>
        </div>
      )}

      {loading || !draft ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-8 text-center text-xs text-slate-400">
          Loading AI Employee Studio configuration...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Sections A-E */}
          <div className="lg:col-span-7 space-y-6">
            {/* Section A: Employee Identity & 8 Presets */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Sparkle size={16} className="text-indigo-400" />
                  <span>A. Employee Identity &amp; Role Presets</span>
                </h3>
                <button
                  type="button"
                  onClick={() => handleApplyPreset(draft.presetId || "luxury_real_estate_advisor")}
                  className="text-[11px] text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <ArrowsCounterClockwise size={13} />
                  <span>Reset to Preset</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {presets.map((p) => {
                  const active = draft.presetId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleApplyPreset(p.id)}
                      className={`text-left rounded-xl p-2.5 border text-[11px] transition cursor-pointer ${
                        active
                          ? "bg-indigo-600/20 border-indigo-500 text-white"
                          : "bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <div className="font-semibold truncate">{p.label}</div>
                      <div className="text-[10px] text-slate-400 line-clamp-2 mt-0.5">{p.summary}</div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Employee Name</label>
                  <input
                    type="text"
                    value={draft.employeeName || ""}
                    onChange={(e) => setDraft({ ...draft, employeeName: e.target.value })}
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Role Title</label>
                  <input
                    type="text"
                    value={draft.roleTitle || ""}
                    onChange={(e) => setDraft({ ...draft, roleTitle: e.target.value })}
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>
            </section>

            {/* Section B: 10 Personality & Tone Sliders */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
              <h3 className="text-sm font-bold text-white">B. Personality &amp; Emotional Tone (0–100)</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3">
                {TRAIT_FIELDS.map((f) => {
                  const val = Number(draft.traits?.[f.key] ?? 50);
                  return (
                    <div key={f.key} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-slate-200">{f.label}</span>
                        <span className="font-mono text-indigo-400">{val}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={val}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            traits: { ...(draft.traits || {}), [f.key]: Number(e.target.value) },
                          })
                        }
                        className="w-full accent-indigo-500"
                      />
                      <div className="flex justify-between text-[10px] text-slate-500">
                        <span>{f.low}</span>
                        <span>{f.high}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Section C & D: Sales Behaviour & Presentation Discipline */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-4">
              <h3 className="text-sm font-bold text-white">C &amp; D. Sales Strategy &amp; Presentation Discipline</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Sales Method</label>
                  <select
                    value={draft.salesBehaviour?.methodology || "consultative"}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        salesBehaviour: { ...(draft.salesBehaviour || {}), methodology: e.target.value },
                      })
                    }
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                  >
                    <option value="consultative">Consultative</option>
                    <option value="spin">SPIN Discovery</option>
                    <option value="sandler">Sandler Qualification</option>
                    <option value="challenger">Challenger Insight</option>
                    <option value="meddic">MEDDIC Enterprise</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Communication Initiative</label>
                  <select
                    value={draft.salesBehaviour?.communicationInitiative || "balanced"}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        salesBehaviour: { ...(draft.salesBehaviour || {}), communicationInitiative: e.target.value },
                      })
                    }
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                  >
                    <option value="customer_led">Customer-Led (Minimal Questions)</option>
                    <option value="balanced">Balanced</option>
                    <option value="consultant_led">Consultant-Led (Proactive)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Response Length</label>
                  <select
                    value={draft.presentationBehaviour?.defaultResponseLength || "concise"}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        presentationBehaviour: {
                          ...(draft.presentationBehaviour || {}),
                          defaultResponseLength: e.target.value,
                        },
                      })
                    }
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                  >
                    <option value="concise">Concise (1-3 sentences)</option>
                    <option value="balanced">Balanced</option>
                    <option value="detailed">Detailed</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-xs">
                {[
                  { key: "suppressRepeatedCards", label: "Suppress Repeated Cards" },
                  { key: "suppressRepeatedMedia", label: "Suppress Duplicate Media" },
                  { key: "preferVisualsWhenRequested", label: "Prefer Visuals on Request" },
                ].map((opt) => (
                  <label
                    key={opt.key}
                    className="flex items-center gap-2 rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(draft.presentationBehaviour?.[opt.key])}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          presentationBehaviour: {
                            ...(draft.presentationBehaviour || {}),
                            [opt.key]: e.target.checked,
                          },
                        })
                      }
                      className="accent-indigo-500"
                    />
                    <span className="text-[11px] text-slate-200">{opt.label}</span>
                  </label>
                ))}
              </div>
            </section>

            {/* Section E: Custom Description & Boundaries */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
              <h3 className="text-sm font-bold text-white">E. Custom Instructions &amp; Business Boundaries</h3>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Custom Persona Description (max 2,000 chars — lowest priority below factual &amp; safety rules)
                </label>
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={draft.customDescription || ""}
                  onChange={(e) => setDraft({ ...draft, customDescription: e.target.value })}
                  placeholder="Describe your ideal sales consultant style, local market context, or communication nuances..."
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Handover Policy</label>
                <input
                  type="text"
                  value={draft.salesBehaviour?.handoverPolicy || ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      salesBehaviour: { ...(draft.salesBehaviour || {}), handoverPolicy: e.target.value },
                    })
                  }
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                />
              </div>
            </section>
          </div>

          {/* Right Column: Sections F & G */}
          <div className="lg:col-span-5 space-y-6">
            {/* Section F: Live Preview & Draft vs Published Compare */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Play size={16} className="text-emerald-400" />
                <span>F. Live Preview &amp; Draft vs Published Compare</span>
              </h3>

              <div className="flex flex-wrap gap-1.5">
                {[
                  "Why is Royal Palm Villa expensive?",
                  "Show me other pictures",
                  "I am not interested anymore",
                  "Speak to a human advisor",
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setTestPrompt(q)}
                    className="rounded-lg bg-slate-950 border border-slate-800 hover:border-indigo-500/50 px-2 py-1 text-[10px] text-slate-300 cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <textarea
                rows={2}
                value={testPrompt}
                onChange={(e) => setTestPrompt(e.target.value)}
                className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
              />

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePreview}
                  disabled={previewBusy}
                  className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  <Play size={14} />
                  <span>{previewBusy ? "Running..." : "Test Draft"}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCompare}
                  disabled={previewBusy}
                  className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <GitDiff size={14} />
                  <span>Compare Published vs Draft</span>
                </button>
              </div>

              {previewResult && (
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>
                      {String(previewResult.metadata?.provider || "preview")} •{" "}
                      {previewResult.attachments?.length || 0} attachment(s)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleFeedback("up")}
                        className="p-1 rounded hover:bg-slate-800 text-emerald-400 cursor-pointer"
                        title="Approve response"
                      >
                        <ThumbsUp size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleFeedback("down")}
                        className="p-1 rounded hover:bg-slate-800 text-rose-400 cursor-pointer"
                        title="Flag response"
                      >
                        <ThumbsDown size={13} />
                      </button>
                    </div>
                  </div>
                  <div className="text-xs text-slate-100 whitespace-pre-wrap">{previewResult.replyText}</div>
                </div>
              )}

              {compareResult && (
                <div className="grid grid-cols-1 gap-2">
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                    <div className="text-[10px] font-bold text-slate-400 mb-1">
                      Published / Baseline ({compareResult.published.attachments.length} attachments)
                    </div>
                    <div className="text-xs text-slate-300 whitespace-pre-wrap">{compareResult.published.replyText}</div>
                  </div>
                  <div className="rounded-xl border border-indigo-500/40 bg-indigo-950/20 p-3">
                    <div className="text-[10px] font-bold text-indigo-300 mb-1">
                      Draft ({compareResult.draft.attachments.length} attachments)
                    </div>
                    <div className="text-xs text-white whitespace-pre-wrap">{compareResult.draft.replyText}</div>
                  </div>
                </div>
              )}
            </section>

            {/* Section G: Version History, Rollback & Diagnostics */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
              <h3 className="text-sm font-bold text-white">G. Version History &amp; Runtime Diagnostics</h3>
              {versions.length === 0 ? (
                <p className="text-xs text-slate-500">No published versions yet. Save &amp; Publish to create v1.</p>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {versions.map((v) => (
                    <div
                      key={v.version}
                      className="flex items-center justify-between rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-bold text-white">v{v.version}</span>
                        <span className="text-slate-400 ml-2 text-[11px]">{v.createdAt}</span>
                      </div>
                      {v.version === activeVersion ? (
                        <span className="text-[10px] font-semibold text-emerald-400">Active</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleRollback(v.version)}
                          className="text-[11px] text-indigo-400 hover:underline cursor-pointer"
                        >
                          Rollback
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-2 border-t border-slate-800">
                <div className="text-[11px] font-semibold text-slate-300 mb-1.5">
                  Recent Diagnostics ({diagnostics.length}) • Feedback ({feedback.length})
                </div>
                {diagnostics.length === 0 ? (
                  <p className="text-[11px] text-slate-500">No runtime turns logged yet for this persona.</p>
                ) : (
                  <div className="space-y-1 max-h-36 overflow-y-auto text-[10px] text-slate-400">
                    {diagnostics.slice(0, 6).map((d) => (
                      <div key={d.id} className="flex justify-between rounded bg-slate-950 px-2 py-1">
                        <span>{d.presentation_mode || d.presentationMode}</span>
                        <span>
                          {d.repetition_suppressed ? "deduped" : "normal"} • {d.ai_source || d.provider || "chat"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
