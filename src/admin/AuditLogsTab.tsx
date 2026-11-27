import { useState, useEffect, useCallback } from "react";
import { adminApi } from "./api";
import type { AuditLogRecord, BusinessSummary } from "../types/tenant";
import { ClockCounterClockwise, ArrowsClockwise } from "@phosphor-icons/react";

interface AuditLogsTabProps {
  businesses: BusinessSummary[];
}

export function AuditLogsTab({ businesses }: AuditLogsTabProps) {
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedBizId, setSelectedBizId] = useState<string>("all");

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const bizParam = selectedBizId !== "all" ? selectedBizId : undefined;
      const res = await adminApi.getAuditLogs(bizParam, 100);
      setLogs(res);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [selectedBizId]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-white flex items-center gap-2">
            <ClockCounterClockwise size={18} className="text-purple-400" /> Platform Administrative
            Audit Trail
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            Immutable log of business creations, activations, rulebook changes, and CRM
            configuration updates.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedBizId}
            onChange={(e) => setSelectedBizId(e.target.value)}
            className="px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-300 focus:outline-none focus:border-indigo-500"
          >
            <option value="all">All Businesses</option>
            {businesses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <button
            onClick={loadLogs}
            disabled={loading}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors disabled:opacity-50"
            title="Refresh logs"
          >
            <ArrowsClockwise size={16} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/80 shadow-xl">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            {/* Header */}
            <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-medium">
              <th className="px-4 py-3.5">Timestamp</th>
              <th className="px-4 py-3.5">Actor</th>
              <th className="px-4 py-3.5">Action</th>
              <th className="px-4 py-3.5">Business ID</th>
              <th className="px-4 py-3.5">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {logs.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-12 text-center text-slate-500">
                  {loading ? "Loading audit logs..." : "No audit records found."}
                </td>
              </tr>
            ) : (
              logs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-800/40">
                  <td className="px-4 py-3 font-mono text-slate-400 whitespace-nowrap">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-200">{log.actor}</td>
                  <td className="px-4 py-3">
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-indigo-950/80 text-indigo-300 border border-indigo-800/60">
                      {log.action}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-400">{log.businessId || "—"}</td>
                  <td className="px-4 py-3 text-slate-400 max-w-xs truncate">
                    {log.details ? JSON.stringify(log.details) : "—"}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
