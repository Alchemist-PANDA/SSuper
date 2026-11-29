import { useState, useEffect } from "react";
import { adminApi } from "./api";
import type { BusinessSummary } from "../types/tenant";
import { Lightning, ShieldCheck, Cpu } from "@phosphor-icons/react";

interface AiManagementTabProps {
  businesses: BusinessSummary[];
}

export function AiManagementTab({ businesses }: AiManagementTabProps) {
  const [usageMap, setUsageMap] = useState<Record<string, { calls: number; errors: number }>>({});

  useEffect(() => {
    adminApi
      .getAiUsage()
      .then((res) => {
        const next: Record<string, { calls: number; errors: number }> = {};
        for (const u of res.usage || []) {
          next[u.businessId] = { calls: u.calls, errors: u.errors };
        }
        setUsageMap(next);
      })
      .catch(() => {});
  }, [businesses.length]);
  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-base font-semibold text-white flex items-center gap-2">
          <Lightning size={18} className="text-amber-400" /> Platform AI Inference & Policy Controls
        </h3>
        <p className="text-xs text-slate-400 mt-1">
          Monitor and configure AI model policies, concurrency limits, and fair-share scheduling
          across all 10 businesses.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-2">
          <div className="text-xs text-slate-400 uppercase tracking-wider font-medium">
            Default Model
          </div>
          <div className="text-base font-bold text-white font-mono">@cf/zai-org/glm-4.7-flash</div>
          <div className="text-xs text-emerald-400">Edge-accelerated via Workers AI</div>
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
            Queue Timeout & Fallback
          </div>
          <div className="text-base font-bold text-purple-400">60,000 ms</div>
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
                    <td className="px-4 py-3 font-mono text-slate-300">@cf/zai-org/glm-4.7-flash</td>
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
