import type { PlatformOverview } from "./api";
import type { BusinessSummary } from "../types/tenant";
import {
  Buildings,
  CheckCircle,
  Database,
  Lightning,
  TrendUp,
  ArrowRight,
} from "@phosphor-icons/react";

interface OverviewTabProps {
  overview: PlatformOverview | null;
  businesses: BusinessSummary[];
  loading: boolean;
  onOpenWizard: () => void;
  onSelectBusiness: (biz: BusinessSummary) => void;
}

export function OverviewTab({
  overview,
  businesses,
  loading,
  onOpenWizard,
  onSelectBusiness,
}: OverviewTabProps) {
  const totalLeadsDelivered = overview?.crmHealth.reduce((acc, h) => acc + h.delivered, 0) || 0;
  const totalPendingEvents = overview?.crmHealth.reduce((acc, h) => acc + h.pending, 0) || 0;
  const totalBlockedEvents = overview?.crmHealth.reduce((acc, h) => acc + h.blocked, 0) || 0;

  const categoriesCount = businesses.reduce(
    (acc, b) => {
      acc[b.category] = (acc[b.category] || 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );

  return (
    <div className="space-y-6">
      {/* Platform Banner */}
      <div className="relative overflow-hidden rounded-3xl border border-indigo-900/60 bg-gradient-to-r from-indigo-950/80 via-slate-900 to-slate-950 p-6 md:p-8 shadow-2xl">
        <div className="relative z-10 max-w-2xl">
          <div className="inline-flex items-center gap-2 rounded-full bg-indigo-500/10 px-3 py-1 text-xs font-semibold text-indigo-400 border border-indigo-500/20 mb-3">
            <Lightning size={14} weight="fill" /> Edge-Native Multi-Tenant Control Plane
          </div>
          <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-white">
            AI Super Sales Agent X Platform
          </h2>
          <p className="mt-2 text-sm text-slate-300 leading-relaxed">
            Manage up to 10 independent businesses with Cloudflare D1 Native CRM, per-tenant AI controls, and optional secondary Google Sheets sync.
            isolated Durable Object customer memory, and zero-code onboarding.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              onClick={onOpenWizard}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 hover:bg-indigo-500 transition-colors"
            >
              + Onboard New Business
            </button>
            <a
              href="#businesses-table"
              className="inline-flex items-center gap-2 rounded-xl bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-700 transition-colors border border-slate-700"
            >
              View All Businesses <ArrowRight size={14} />
            </a>
          </div>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Businesses */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
              Total Businesses
            </span>
            <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-400">
              <Buildings size={20} />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-white">
              {loading ? "..." : (overview?.totalBusinesses ?? businesses.length)}
            </span>
            <span className="text-xs text-slate-500">/ 10 target</span>
          </div>
          <div className="mt-2 text-xs text-slate-400 flex items-center gap-1">
            <span className="text-emerald-400 font-semibold">
              {overview?.activeBusinesses ?? 0} active
            </span>
            <span>•</span>
            <span className="text-amber-400">{overview?.pausedBusinesses ?? 0} paused</span>
          </div>
        </div>

        {/* Active Businesses */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
              Active Status
            </span>
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400">
              <CheckCircle size={20} weight="fill" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-emerald-400">
              {loading ? "..." : (overview?.activeBusinesses ?? 0)}
            </span>
            <span className="text-xs text-slate-500">serving live chat</span>
          </div>
          <div className="mt-2 text-xs text-slate-400">Public chat endpoints online</div>
        </div>

        {/* CRM Synchronized Leads */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
              CRM Leads Synced
            </span>
            <div className="p-2 rounded-xl bg-cyan-500/10 text-cyan-400">
              <Database size={20} />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-white">
              {loading ? "..." : totalLeadsDelivered}
            </span>
            <span className="text-xs text-emerald-400 font-medium">Native D1 &amp; CRM sync</span>
          </div>
          <div className="mt-2 text-xs text-slate-400">
            {totalPendingEvents} pending • {totalBlockedEvents} blocked
          </div>
        </div>

        {/* Scalability Target */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
              Concurrency Capacity
            </span>
            <div className="p-2 rounded-xl bg-purple-500/10 text-purple-400">
              <TrendUp size={20} />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-purple-400">100–200</span>
            <span className="text-xs text-slate-500">active sessions</span>
          </div>
          <div className="mt-2 text-xs text-slate-400">Distributed DO Actor model</div>
        </div>
      </div>

      {/* Industry Categories Breakdown & Quick Access */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="md:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-sm">
          <h3 className="text-base font-semibold text-white mb-4">
            Configured Businesses Directory
          </h3>
          <div className="divide-y divide-slate-800">
            {businesses.slice(0, 5).map((b) => (
              <div key={b.id} className="py-3 flex items-center justify-between">
                <div>
                  <div className="font-medium text-white text-sm">{b.name}</div>
                  <div className="text-xs text-slate-400 font-mono">
                    /{b.publicUrl || b.slug}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs capitalize px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                    {b.category.replace("_", " ")}
                  </span>
                  <button
                    onClick={() => onSelectBusiness(b)}
                    className="text-xs text-indigo-400 hover:text-indigo-300 font-medium"
                  >
                    Manage →
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Categories Pill Box */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-sm space-y-4">
          <h3 className="text-base font-semibold text-white">Categories</h3>
          <div className="space-y-2.5">
            {Object.entries(categoriesCount).map(([cat, count]) => (
              <div key={cat} className="flex items-center justify-between text-xs text-slate-300">
                <span className="capitalize">{cat.replace("_", " ")}</span>
                <span className="px-2 py-0.5 rounded-full bg-slate-800 font-semibold text-slate-200">
                  {count}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
