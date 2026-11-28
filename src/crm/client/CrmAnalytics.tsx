import React, { useState, useEffect } from "react";
import { useCrm } from "./CrmContext";
import {
  ChartBar,
  Sparkle,
  TrendUp,
  DownloadSimple,
  ChatCircleText,
  CheckCircle,
} from "@phosphor-icons/react";

interface AnalyticsData {
  totalLeads: number;
  newLeads: number;
  qualifiedLeads: number;
  meetingsScheduled: number;
  wonOpportunities: number;
  lostOpportunities: number;
  pipelineBreakdown: { stage: string; count: number; color: string }[];
  leadsBySource: { source: string; count: number }[];
}

export function CrmAnalytics() {
  const { apiFetch, user } = useCrm();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadAnalytics() {
      try {
        const res = await apiFetch("/api/crm/analytics");
        if (res.ok) {
          setData((await res.json()) as AnalyticsData);
        }
      } catch (err) {
        console.error("Failed to load analytics:", err);
      } finally {
        setLoading(false);
      }
    }
    void loadAnalytics();
  }, [apiFetch]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-slate-400">
        <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin mb-3" />
        <p className="text-sm">Generating analytics reports…</p>
      </div>
    );
  }

  const d = data || {
    totalLeads: 0,
    newLeads: 0,
    qualifiedLeads: 0,
    meetingsScheduled: 0,
    wonOpportunities: 0,
    lostOpportunities: 0,
    pipelineBreakdown: [],
    leadsBySource: [],
  };

  const qualificationRate =
    d.totalLeads > 0 ? Math.round((d.qualifiedLeads / d.totalLeads) * 100) : 0;
  const winRate =
    d.wonOpportunities + d.lostOpportunities > 0
      ? Math.round((d.wonOpportunities / (d.wonOpportunities + d.lostOpportunities)) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 backdrop-blur-sm">
        <h2 className="text-base font-bold text-white tracking-tight">Sales Analytics & Insights</h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Real-time metrics calculated from verified D1 database records.
        </p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">
              AI Qualification Rate
            </span>
            <Sparkle size={18} className="text-emerald-400" />
          </div>
          <div className="text-3xl font-extrabold text-white">{qualificationRate}%</div>
          <p className="text-xs text-slate-500 mt-1">
            {d.qualifiedLeads} of {d.totalLeads} prospects met budget and intent criteria
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Pipeline Win Rate</span>
            <TrendUp size={18} className="text-sky-400" />
          </div>
          <div className="text-3xl font-extrabold text-white">{winRate}%</div>
          <p className="text-xs text-slate-500 mt-1">
            {d.wonOpportunities} closed won out of {d.wonOpportunities + d.lostOpportunities} closed
            opportunities
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">
              Meetings Scheduled
            </span>
            <CheckCircle size={18} className="text-indigo-400" />
          </div>
          <div className="text-3xl font-extrabold text-white">{d.meetingsScheduled}</div>
          <p className="text-xs text-slate-500 mt-1">
            Consultative appointments booked by sales assistant
          </p>
        </div>
      </div>

      {/* Breakdown Grids */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Stage Funnel Table */}
        <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 backdrop-blur-sm">
          <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-4">
            Stage Conversion Distribution
          </h3>
          <div className="space-y-3">
            {d.pipelineBreakdown.map((s, idx) => {
              const pct = d.totalLeads > 0 ? Math.round((s.count / d.totalLeads) * 100) : 0;
              return (
                <div key={idx} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-300">{s.stage}</span>
                    <span className="font-bold text-slate-200">
                      {s.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-950 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.max(2, pct)}%`,
                        backgroundColor: s.color || "#6366f1",
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Source Breakdown Table */}
        <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 backdrop-blur-sm">
          <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-4">
            Campaign & Inflow Sources
          </h3>
          <div className="divide-y divide-slate-800/80">
            {d.leadsBySource.map((src, idx) => (
              <div key={idx} className="py-2.5 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 text-slate-300 capitalize">
                  <ChatCircleText size={16} className="text-indigo-400" />
                  <span>{src.source || "Direct Link"}</span>
                </div>
                <span className="font-bold text-white bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                  {src.count} leads
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
