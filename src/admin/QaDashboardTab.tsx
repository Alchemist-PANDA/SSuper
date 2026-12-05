import { useCallback, useEffect, useState } from "react";
import { adminApi } from "./api";
import type { BusinessSummary } from "../types/tenant";
import {
  ShieldCheck,
  Play,
  DownloadSimple,
  Plus,
  Trash,
  CheckCircle,
  WarningCircle,
  ChartBar,
} from "@phosphor-icons/react";

interface Props {
  businesses: BusinessSummary[];
}

export function QaDashboardTab({ businesses }: Props) {
  const [selectedBizId, setSelectedBizId] = useState<string>(
    businesses.find((b) => b.slug === "faxzus")?.id || businesses[0]?.id || "",
  );
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [scenarios, setScenarios] = useState<any[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [activeRun, setActiveRun] = useState<any | null>(null);
  const [selectedResult, setSelectedResult] = useState<any | null>(null);
  const [modelComparison, setModelComparison] = useState<any[]>([]);
  const [humanScores, setHumanScores] = useState<any[]>([]);

  // New scenario form
  const [newCategory, setNewCategory] = useState("custom_qa");
  const [newTurn, setNewTurn] = useState("");
  const [newExpected, setNewExpected] = useState("");

  // Human score form
  const [scoreValue, setScoreValue] = useState(9);
  const [failureClass, setFailureClass] = useState("none");
  const [reviewerNote, setReviewerNote] = useState("");

  useEffect(() => {
    if (!selectedBizId && businesses.length > 0) {
      setSelectedBizId(businesses.find((b) => b.slug === "faxzus")?.id || businesses[0].id);
    }
  }, [businesses, selectedBizId]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getQaOverview();
      setScenarios(res.scenarios || []);
      setRuns(res.runs || []);
      setActiveRun(res.latestRun || null);
      setSelectedResult(res.latestRun?.results?.[0] || null);
      setModelComparison(res.modelComparison || []);
      setHumanScores(res.humanScores || []);
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Failed to load QA dashboard" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleRunSuite = async () => {
    setRunning(true);
    setBanner(null);
    try {
      const res = await adminApi.runQaSuite(selectedBizId);
      setActiveRun(res.run);
      setSelectedResult((res.run as any)?.results?.[0] || null);
      setBanner({
        type: "ok",
        text: `QA Suite completed: ${(res.run as any).passedScenarios}/${(res.run as any).totalScenarios} passed (avg ${(res.run as any).avgLatencyMs}ms).`,
      });
      await loadOverview();
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "QA run failed" });
    } finally {
      setRunning(false);
    }
  };

  const handleAddScenario = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTurn.trim()) return;
    try {
      await adminApi.createQaScenario({
        category: newCategory,
        split: "held_out",
        turns: [newTurn.trim()],
        expectedSummary: newExpected.trim() || "Clean grounded response",
      });
      setNewTurn("");
      setNewExpected("");
      setBanner({ type: "ok", text: "Added QA scenario." });
      await loadOverview();
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Failed to add scenario" });
    }
  };

  const handleDeleteScenario = async (id: string) => {
    try {
      await adminApi.deleteQaScenario(id);
      await loadOverview();
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Delete failed" });
    }
  };

  const handleSaveHumanScore = async () => {
    if (!activeRun || !selectedResult) return;
    try {
      await adminApi.submitQaHumanScore({
        runId: activeRun.id,
        scenarioId: selectedResult.id,
        score: scoreValue,
        failureClass,
        reviewerNote,
      });
      setReviewerNote("");
      setBanner({ type: "ok", text: `Saved human score (${scoreValue}/10) for ${selectedResult.id}.` });
      await loadOverview();
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Failed to save score" });
    }
  };

  const handleExport = () => {
    if (!activeRun) return;
    const blob = new Blob([JSON.stringify({ run: activeRun, humanScores }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `qa-report-${activeRun.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <ShieldCheck size={22} />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">Quality Assurance &amp; Evaluation Suite</h2>
            <p className="text-xs text-slate-400">
              Execute dry-run QA suites, inspect expected vs actual turns, classify failures, score quality &amp; export reports.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedBizId}
            onChange={(e) => setSelectedBizId(e.target.value)}
            aria-label="Target business for QA run"
            className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white"
          >
            {businesses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.slug})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleRunSuite}
            disabled={running || !selectedBizId}
            className="flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-4 py-2 text-xs font-bold text-white cursor-pointer"
          >
            <Play size={15} />
            <span>{running ? "Running QA Suite..." : "Run QA Suite"}</span>
          </button>

          {activeRun && (
            <button
              type="button"
              onClick={handleExport}
              className="flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              <DownloadSimple size={15} />
              <span>Export JSON</span>
            </button>
          )}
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

      {/* KPI Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-[11px] text-slate-400">Latest Suite Pass Rate</div>
          <div className="text-xl font-bold text-white mt-1">
            {activeRun ? `${activeRun.passedScenarios}/${activeRun.totalScenarios}` : "—"}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-[11px] text-slate-400">Retrieval Accuracy</div>
          <div className="text-xl font-bold text-emerald-400 mt-1">
            {activeRun ? `${activeRun.mediaRecallPct}%` : "—"}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-[11px] text-slate-400">Avg Sales Rubric Score</div>
          <div className="text-xl font-bold text-indigo-400 mt-1">
            {activeRun ? `${activeRun.avgSalesScore} / 10` : "—"}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-[11px] text-slate-400">Avg Latency</div>
          <div className="text-xl font-bold text-sky-400 mt-1">
            {activeRun ? `${activeRun.avgLatencyMs} ms` : "—"}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Expected vs Actual & Conversation Inspector */}
        <div className="lg:col-span-7 space-y-6">
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">Expected vs Actual Scenario Results</h3>
            {loading ? (
              <p className="text-xs text-slate-400">Loading QA runs...</p>
            ) : !activeRun?.results?.length ? (
              <p className="text-xs text-slate-400">Click &quot;Run QA Suite&quot; to execute all {scenarios.length} scenarios.</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {activeRun.results.map((r: any) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedResult(r)}
                    className={`w-full text-left rounded-xl border p-3 text-xs transition cursor-pointer ${
                      selectedResult?.id === r.id
                        ? "border-indigo-500 bg-indigo-950/30"
                        : "border-slate-800 bg-slate-950/70 hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">
                        {r.id} • {r.category}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          r.passed ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"
                        }`}
                      >
                        {r.passed ? "PASS" : `FAIL (${r.failureClass})`}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1">Expected: {r.expectedSummary}</div>
                  </button>
                ))}
              </div>
            )}
          </section>

          {selectedResult && (
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white">Conversation Inspector: {selectedResult.id}</h3>
                <span className="text-[11px] text-slate-400">
                  {selectedResult.provider} • {selectedResult.latencyMs}ms
                </span>
              </div>
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {(selectedResult.turns || []).map((t: any, i: number) => (
                  <div key={i} className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-xs space-y-1">
                    <div className="text-indigo-300 font-semibold">Customer: {t.user}</div>
                    <div className="text-slate-200 whitespace-pre-wrap">AI: {t.reply}</div>
                    <div className="text-[10px] text-slate-500">
                      Attachments: {t.attachmentsCount} • {t.provider} • {t.latencyMs}ms
                    </div>
                  </div>
                ))}
              </div>

              {/* Human Evaluation & Failure Classification */}
              <div className="pt-3 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={scoreValue}
                  onChange={(e) => setScoreValue(Number(e.target.value))}
                  aria-label="Human score"
                  className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                >
                  {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      Score: {n} / 10
                    </option>
                  ))}
                </select>
                <select
                  value={failureClass}
                  onChange={(e) => setFailureClass(e.target.value)}
                  aria-label="Failure classification"
                  className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                >
                  <option value="none">none</option>
                  <option value="retrieval_miss">retrieval_miss</option>
                  <option value="duplicate_card">duplicate_card</option>
                  <option value="persona_tone">persona_tone</option>
                  <option value="security_leak">security_leak</option>
                  <option value="latency">latency</option>
                </select>
                <button
                  type="button"
                  onClick={handleSaveHumanScore}
                  className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  Save Human Score
                </button>
              </div>
              <input
                type="text"
                value={reviewerNote}
                onChange={(e) => setReviewerNote(e.target.value)}
                placeholder="Optional reviewer note..."
                className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
              />
            </section>
          )}
        </div>

        {/* Right: Scenario Management, Model Comparison, Regression History */}
        <div className="lg:col-span-5 space-y-6">
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <ChartBar size={16} className="text-sky-400" />
              <span>Model Comparison (Zero-Secret Safe View)</span>
            </h3>
            <div className="space-y-1.5 max-h-48 overflow-y-auto text-xs">
              {modelComparison.map((m, idx) => (
                <div key={idx} className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 flex justify-between">
                  <div>
                    <div className="font-semibold text-white">{String(m.label || m.source)}</div>
                    <div className="text-[10px] text-slate-400">{String(m.source)}</div>
                  </div>
                  <div className="text-right text-[11px]">
                    <div className="text-emerald-400">{String(m.avgLatencyMs || 0)} ms</div>
                    <div className="text-slate-500">$0.00 • {String(m.status)}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">Scenario Management ({scenarios.length})</h3>
            <form onSubmit={handleAddScenario} className="space-y-2">
              <input
                type="text"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder="Category (e.g. objection_handling)"
                className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                value={newTurn}
                onChange={(e) => setNewTurn(e.target.value)}
                placeholder="Customer prompt..."
                className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newExpected}
                  onChange={(e) => setNewExpected(e.target.value)}
                  placeholder="Expected behavior summary..."
                  className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  className="flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Add</span>
                </button>
              </div>
            </form>
            <div className="space-y-1.5 max-h-36 overflow-y-auto text-xs">
              {scenarios.map((s) => (
                <div key={s.id} className="flex items-center justify-between rounded-xl bg-slate-950 border border-slate-800 px-3 py-2">
                  <div className="truncate pr-2">
                    <span className="font-semibold text-white">{s.id}</span>{" "}
                    <span className="text-slate-400">({s.category})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteScenario(s.id)}
                    className="text-slate-500 hover:text-rose-400 cursor-pointer"
                    title="Delete scenario"
                  >
                    <Trash size={14} />
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-2">
            <h3 className="text-sm font-bold text-white">Regression History ({runs.length})</h3>
            <div className="space-y-1.5 max-h-36 overflow-y-auto text-xs">
              {runs.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={async () => {
                    const full = await adminApi.getQaRun(r.id);
                    setActiveRun(full.run);
                    setSelectedResult((full.run as any)?.results?.[0] || null);
                  }}
                  className="w-full flex items-center justify-between rounded-xl bg-slate-950 border border-slate-800 hover:border-indigo-500/40 px-3 py-2 text-left cursor-pointer"
                >
                  <span className="text-white font-mono text-[11px]">{r.id}</span>
                  <span className="text-emerald-400">
                    {r.passedScenarios}/{r.totalScenarios} • {r.avgLatencyMs}ms
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
