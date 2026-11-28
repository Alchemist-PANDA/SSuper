import React, { useEffect, useState } from "react";
import { useCrm } from "./CrmContext";
import {
  Users,
  UserPlus,
  Sparkle,
  CalendarCheck,
  Trophy,
  WarningCircle,
  Clock,
  ArrowRight,
  ChatCircleText,
} from "@phosphor-icons/react";

interface DashboardData {
  totalLeads: number;
  newLeads: number;
  qualifiedLeads: number;
  meetingsScheduled: number;
  wonOpportunities: number;
  lostOpportunities: number;
  overdueFollowUps: number;
  overdueTasks: number;
  recentActivities: {
    id: string;
    activityType: string;
    title: string;
    description: string;
    createdAt: string;
    leadId: string | null;
  }[];
  pipelineBreakdown: { stage: string; count: number; color: string }[];
  leadsBySource: { source: string; count: number }[];
}

interface CrmDashboardProps {
  onNavigateToLeads: () => void;
  onNavigateToPipeline: () => void;
  onNavigateToTasks: () => void;
}

export function CrmDashboard({
  onNavigateToLeads,
  onNavigateToPipeline,
  onNavigateToTasks,
}: CrmDashboardProps) {
  const { apiFetch } = useCrm();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    async function loadDashboard() {
      try {
        const res = await apiFetch("/api/crm/dashboard");
        if (res.ok) {
          const json = (await res.json()) as DashboardData;
          if (mounted) setData(json);
        }
      } catch (err) {
        console.error("Failed to load dashboard:", err);
      } finally {
        if (mounted) setLoading(false);
      }
    }
    void loadDashboard();
    return () => {
      mounted = false;
    };
  }, [apiFetch]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-slate-400">
        <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin mb-3" />
        <p className="text-sm">Loading CRM performance analytics…</p>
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
    overdueFollowUps: 0,
    overdueTasks: 0,
    recentActivities: [],
    pipelineBreakdown: [],
    leadsBySource: [],
  };

  const statCards = [
    {
      title: "Total Leads",
      value: d.totalLeads,
      icon: Users,
      color: "from-sky-500/20 to-sky-500/5",
      borderColor: "border-sky-500/30",
      textColor: "text-sky-400",
      onClick: onNavigateToLeads,
    },
    {
      title: "New AI Inquiries",
      value: d.newLeads,
      icon: UserPlus,
      color: "from-indigo-500/20 to-indigo-500/5",
      borderColor: "border-indigo-500/30",
      textColor: "text-indigo-400",
      onClick: onNavigateToLeads,
    },
    {
      title: "Qualified Prospects",
      value: d.qualifiedLeads,
      icon: Sparkle,
      color: "from-emerald-500/20 to-emerald-500/5",
      borderColor: "border-emerald-500/30",
      textColor: "text-emerald-400",
      onClick: onNavigateToPipeline,
    },
    {
      title: "Meetings Booked",
      value: d.meetingsScheduled,
      icon: CalendarCheck,
      color: "from-amber-500/20 to-amber-500/5",
      borderColor: "border-amber-500/30",
      textColor: "text-amber-400",
      onClick: onNavigateToPipeline,
    },
    {
      title: "Deals Won",
      value: d.wonOpportunities,
      icon: Trophy,
      color: "from-violet-500/20 to-violet-500/5",
      borderColor: "border-violet-500/30",
      textColor: "text-violet-400",
      onClick: onNavigateToPipeline,
    },
    {
      title: "Overdue Items",
      value: d.overdueFollowUps + d.overdueTasks,
      icon: WarningCircle,
      color: "from-rose-500/20 to-rose-500/5",
      borderColor: "border-rose-500/30",
      textColor: "text-rose-400",
      onClick: onNavigateToTasks,
    },
  ];

  const totalPipelineLeads = d.pipelineBreakdown.reduce((sum, item) => sum + item.count, 0) || 1;

  return (
    <div className="space-y-6">
      {/* Metric Cards Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
        {statCards.map((card, idx) => {
          const Icon = card.icon;
          return (
            <button
              key={idx}
              onClick={card.onClick}
              className={`p-4 rounded-2xl bg-gradient-to-b ${card.color} border ${card.borderColor} text-left transition hover:scale-[1.02] cursor-pointer`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-slate-400">{card.title}</span>
                <Icon size={18} className={card.textColor} />
              </div>
              <div className="text-2xl font-bold text-white tracking-tight">{card.value}</div>
            </button>
          );
        })}
      </div>

      {/* Middle Row: Pipeline Stages & Sources */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Pipeline Distribution */}
        <div className="lg:col-span-2 bg-slate-900/60 border border-slate-800 rounded-2xl p-5 sm:p-6 backdrop-blur-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
                Sales Pipeline Funnel
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Active opportunities across pipeline stages
              </p>
            </div>
            <button
              onClick={onNavigateToPipeline}
              className="text-xs text-indigo-400 hover:text-indigo-300 font-medium flex items-center gap-1 cursor-pointer"
            >
              <span>View Pipeline</span>
              <ArrowRight size={14} />
            </button>
          </div>

          {d.pipelineBreakdown.length === 0 ? (
            <div className="py-12 text-center text-slate-500 text-sm">
              No leads currently in the pipeline.
            </div>
          ) : (
            <div className="space-y-3">
              {/* Stacked Progress Bar */}
              <div className="h-3 w-full rounded-full bg-slate-800 flex overflow-hidden">
                {d.pipelineBreakdown.map((stage, idx) => {
                  const widthPct = Math.max(3, (stage.count / totalPipelineLeads) * 100);
                  return (
                    <div
                      key={idx}
                      style={{
                        width: `${widthPct}%`,
                        backgroundColor: stage.color || "#6366f1",
                      }}
                      title={`${stage.stage}: ${stage.count}`}
                      className="h-full transition-all"
                    />
                  );
                })}
              </div>

              {/* Stage Items List */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-2">
                {d.pipelineBreakdown.map((stage, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <div
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: stage.color || "#6366f1" }}
                      />
                      <span className="text-xs text-slate-300 truncate font-medium">
                        {stage.stage}
                      </span>
                    </div>
                    <span className="text-xs font-bold text-white shrink-0 ml-2">
                      {stage.count}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Lead Sources */}
        <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 sm:p-6 backdrop-blur-sm">
          <h2 className="text-sm font-bold text-slate-100 uppercase tracking-wider mb-1">
            Lead Capture Channels
          </h2>
          <p className="text-xs text-slate-400 mb-4">Inflow breakdown by campaign & assistant</p>

          {d.leadsBySource.length === 0 ? (
            <div className="py-12 text-center text-slate-500 text-sm">
              No channel data captured yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {d.leadsBySource.map((src, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80"
                >
                  <div className="flex items-center gap-2">
                    <ChatCircleText size={16} className="text-indigo-400" />
                    <span className="text-xs text-slate-300 font-medium capitalize">
                      {src.source || "Direct Chat"}
                    </span>
                  </div>
                  <span className="text-xs font-bold text-indigo-300 bg-indigo-950/60 border border-indigo-900 px-2 py-0.5 rounded-md">
                    {src.count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Activity Timeline */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 sm:p-6 backdrop-blur-sm">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
              Recent Sales Activity
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Real-time audit log of AI consultations, stage transitions, and team actions
            </p>
          </div>
          <button
            onClick={onNavigateToLeads}
            className="text-xs text-indigo-400 hover:text-indigo-300 font-medium flex items-center gap-1 cursor-pointer"
          >
            <span>Open Leads</span>
            <ArrowRight size={14} />
          </button>
        </div>

        {d.recentActivities.length === 0 ? (
          <div className="py-8 text-center text-slate-500 text-sm">
            No recent activity recorded yet. As customers interact with your assistant, activities
            will log here automatically.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/60">
            {d.recentActivities.map((act) => (
              <div key={act.id} className="py-3 flex items-start gap-3 first:pt-0 last:pb-0">
                <div className="w-7 h-7 rounded-lg bg-indigo-950/80 border border-indigo-800/60 flex items-center justify-center text-indigo-400 shrink-0 mt-0.5">
                  <Clock size={14} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-200 truncate">{act.title}</p>
                    <time className="text-[10px] text-slate-500 shrink-0">
                      {new Date(act.createdAt).toLocaleString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  </div>
                  {act.description && (
                    <p className="text-xs text-slate-400 mt-0.5 line-clamp-1">{act.description}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
