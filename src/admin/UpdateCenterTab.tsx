import { useCallback, useEffect, useState } from "react";
import { adminApi } from "./api";
import { CloudArrowDown, ArrowsClockwise, CheckCircle, WarningCircle, TerminalWindow, ShieldCheck } from "@phosphor-icons/react";

export function UpdateCenterTab() {
  const [status, setStatus] = useState<Record<string, any> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getUpdateStatus();
      setStatus(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to check release manifest");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
            <CloudArrowDown size={22} />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">Update Center</h2>
            <p className="text-xs text-slate-400">
              Signed release manifest status, version compatibility, update policy &amp; recovery guidance (v1.1.0).
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadStatus}
          disabled={loading}
          className="flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
        >
          <ArrowsClockwise size={15} className={loading ? "animate-spin" : ""} />
          <span>Check Releases</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-800 bg-red-950/60 p-3 text-xs text-red-300 flex items-center gap-2">
          <WarningCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {status && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="text-[11px] text-slate-400">Current Installed Version</div>
              <div className="text-lg font-bold text-white mt-1">v{status.installedVersion}</div>
              <div className="text-[11px] text-slate-500 mt-0.5 font-mono">commit {status.installedCommit}</div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="text-[11px] text-slate-400">Latest Eligible Release ({status.channel})</div>
              <div className="text-lg font-bold text-emerald-400 mt-1">
                {status.latest?.version ? `v${status.latest.version}` : "Unavailable"}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {status.signatureVerified ? "Ed25519 signature verified" : "Manifest not yet published or unverified"}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="text-[11px] text-slate-400">Update Availability</div>
              <div className="text-sm font-bold mt-2 flex items-center gap-1.5">
                {status.updateAvailable ? (
                  <span className="text-amber-300 flex items-center gap-1">
                    <WarningCircle size={16} /> Update Available (v{status.latest?.version})
                  </span>
                ) : (
                  <span className="text-emerald-400 flex items-center gap-1">
                    <CheckCircle size={16} /> Up to Date
                  </span>
                )}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="text-[11px] text-slate-400">Update Policy &amp; Recovery</div>
              <div className="text-sm font-bold text-white mt-1">{status.updatePolicy}</div>
              <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1">
                <ShieldCheck size={13} className="text-emerald-400" />
                <span>Pre-upgrade D1 backup + `ai10 rollback`</span>
              </div>
            </div>
          </div>

          {status.latest?.releaseNotes && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-2">
              <h3 className="text-sm font-bold text-white">Latest Release Notes (v{status.latest.version})</h3>
              <p className="text-xs text-slate-300 whitespace-pre-wrap">{status.latest.releaseNotes}</p>
            </div>
          )}

          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <TerminalWindow size={16} className="text-indigo-400" />
              <span>Authorized Upgrade &amp; Recovery Commands</span>
            </h3>
            <p className="text-xs text-slate-400">
              Cloudflare deployment tokens are never stored in the browser. Run updates using the local CLI or your private GitHub Actions Cloud Auto-Updater:
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
              <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-emerald-300">
                <div className="text-[10px] text-slate-500 font-sans mb-1">Manual / Scheduled Local Update</div>
                ai10 update
              </div>
              <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-sky-300">
                <div className="text-[10px] text-slate-500 font-sans mb-1">Safe Code Rollback (Schema-Checked)</div>
                ai10 rollback
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
