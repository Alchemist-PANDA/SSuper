import { useState } from "react";
import { adminApi } from "./api";
import type { BusinessSummary } from "../types/tenant";
import { Database, ArrowsClockwise, CheckCircle, WarningCircle } from "@phosphor-icons/react";

interface CrmManagementTabProps {
  businesses: BusinessSummary[];
  loading: boolean;
  onRefresh: () => void;
}

export function CrmManagementTab({ businesses, loading, onRefresh }: CrmManagementTabProps) {
  const [testingBizId, setTestingBizId] = useState<string | null>(null);
  const [retryingBizId, setRetryingBizId] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, { success: boolean; message: string }>>({});

  const handleTestCrm = async (biz: BusinessSummary) => {
    setTestingBizId(biz.id);
    try {
      const res = await adminApi.testCrmConnection(biz.id);
      setResults((prev) => ({
        ...prev,
        [biz.id]: {
          success: res.success,
          message:
            res.message || res.error || (res.success ? "Connection verified" : "Connection failed"),
        },
      }));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to test connection";
      setResults((prev) => ({
        ...prev,
        [biz.id]: {
          success: false,
          message: msg,
        },
      }));
    } finally {
      setTestingBizId(null);
    }
  };

  const handleRetryCrm = async (biz: BusinessSummary) => {
    setRetryingBizId(biz.id);
    try {
      await adminApi.retryCrm(biz.id);
      setResults((prev) => ({
        ...prev,
        [biz.id]: {
          success: true,
          message: "CRM retry triggered successfully. Local outbox unblocked.",
        },
      }));
      onRefresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Retry trigger failed";
      setResults((prev) => ({
        ...prev,
        [biz.id]: {
          success: false,
          message: msg,
        },
      }));
    } finally {
      setRetryingBizId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-semibold text-white flex items-center gap-2">
            <Database size={18} className="text-cyan-400" /> Multi-Tenant Google Sheets CRM
            Management
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            Each business is bound to an independent Google Spreadsheet and isolated Durable Object
            queue.
          </p>
        </div>
        <button
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 border border-slate-700 transition-colors"
        >
          <ArrowsClockwise size={14} className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      <div className="space-y-4">
        {businesses.map((biz) => {
          const res = results[biz.id];
          return (
            <div
              key={biz.id}
              className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-white flex items-center gap-2">
                    <span>{biz.name}</span>
                    <span className="font-mono text-xs text-slate-400">/b/{biz.slug}</span>
                  </div>
                  <div className="text-xs text-slate-400 font-mono mt-0.5">
                    Coordinator Actor: <span className="text-indigo-400">crm~{biz.id}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleTestCrm(biz)}
                    disabled={testingBizId === biz.id}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700 transition-colors disabled:opacity-50"
                  >
                    {testingBizId === biz.id ? "Testing..." : "Test Connection"}
                  </button>
                  <button
                    onClick={() => handleRetryCrm(biz)}
                    disabled={retryingBizId === biz.id}
                    className="px-3 py-1.5 rounded-xl bg-cyan-950/80 hover:bg-cyan-900/80 text-xs font-medium text-cyan-300 border border-cyan-800 transition-colors disabled:opacity-50"
                  >
                    {retryingBizId === biz.id ? "Retrying..." : "Force Drain / Retry"}
                  </button>
                </div>
              </div>

              {res && (
                <div
                  className={`rounded-xl p-3 text-xs border flex items-start gap-2 ${
                    res.success
                      ? "border-emerald-800 bg-emerald-950/40 text-emerald-300"
                      : "border-red-800 bg-red-950/40 text-red-300"
                  }`}
                >
                  {res.success ? (
                    <CheckCircle size={16} className="shrink-0 text-emerald-400 mt-0.5" />
                  ) : (
                    <WarningCircle size={16} className="shrink-0 text-red-400 mt-0.5" />
                  )}
                  <div>{res.message}</div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
