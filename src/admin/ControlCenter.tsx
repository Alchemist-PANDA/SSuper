import { useState, useEffect, useCallback } from "react";
import { adminApi, type PlatformOverview } from "./api";
import type { BusinessSummary } from "../types/tenant";
import { OverviewTab } from "./OverviewTab";
import { BusinessesTable } from "./BusinessesTable";
import { OnboardingWizard } from "./OnboardingWizard";
import { ConfigEditor } from "./ConfigEditor";
import { CrmManagementTab } from "./CrmManagementTab";
import { AiManagementTab } from "./AiManagementTab";
import { AuditLogsTab } from "./AuditLogsTab";
import {
  Buildings,
  ChartPieSlice,
  Database,
  Lightning,
  ClockCounterClockwise,
  Plus,
  Key,
  WarningCircle,
  SignOut,
  User,
  LockSimple,
} from "@phosphor-icons/react";

type ActiveTab = "overview" | "businesses" | "crm" | "ai" | "audit";

export default function ControlCenter() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [businesses, setBusinesses] = useState<BusinessSummary[]>([]);
  const [overview, setOverview] = useState<PlatformOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Auth State
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [adminUser, setAdminUser] = useState<string>("");
  const [tokenInput, setTokenInput] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Modals
  const [showWizard, setShowWizard] = useState(false);
  const [editingBusiness, setEditingBusiness] = useState<BusinessSummary | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // First check auth
      const auth = await adminApi.checkAuth();
      if (!auth.authenticated) {
        setAuthenticated(false);
        setLoading(false);
        return;
      }
      setAuthenticated(true);
      setAdminUser(auth.actor || "admin");

      const [bizList, ov] = await Promise.all([
        adminApi.listBusinesses(),
        adminApi.getOverview().catch(() => null),
      ]);
      setBusinesses(bizList);
      setOverview(ov);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to connect to Control Center API";
      if (msg.includes("401") || msg.toLowerCase().includes("unauthorized")) {
        setAuthenticated(false);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    setLoggingIn(true);
    setLoginError(null);
    try {
      const res = await adminApi.login(tokenInput.trim());
      setAuthenticated(true);
      setAdminUser(res.actor || "admin");
      setTokenInput("");
      await loadAll();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Authentication failed";
      setLoginError(msg);
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await adminApi.logout();
    setAuthenticated(false);
    setAdminUser("");
    setBusinesses([]);
    setOverview(null);
  };

  const handleToggleStatus = async (biz: BusinessSummary) => {
    const newStatus = biz.status === "active" ? "paused" : "active";
    try {
      await adminApi.setBusinessStatus(biz.id, newStatus);
      await loadAll();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to update status";
      alert(`Failed to update status: ${msg}`);
    }
  };

  // Login view when unauthenticated
  if (authenticated === false) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-slate-950 text-slate-100 p-4 selection:bg-indigo-500/30">
        <div className="w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900/90 p-8 shadow-2xl backdrop-blur-xl">
          <div className="flex flex-col items-center text-center space-y-3 mb-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-cyan-500 to-indigo-600 shadow-lg shadow-indigo-500/30 text-white font-bold text-xl">
              X
            </div>
            <div>
              <h2 className="text-xl font-bold tracking-tight text-white">Control Center Login</h2>
              <p className="text-xs text-slate-400 mt-1">
                AI Super Sales Agent X • Multi-Tenant Administration
              </p>
            </div>
          </div>

          {loginError && (
            <div className="mb-4 rounded-xl border border-red-900/80 bg-red-950/60 p-3 text-xs text-red-300 flex items-center gap-2">
              <WarningCircle size={16} className="text-red-400 shrink-0" />
              <span>{loginError}</span>
            </div>
          )}

          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Administrator Access Key
              </label>
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Enter admin token..."
                required
                className="w-full rounded-xl bg-slate-950 border border-slate-800 px-4 py-3 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
              />
            </div>

            <button
              type="submit"
              disabled={loggingIn || !tokenInput.trim()}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 transition-all"
            >
              {loggingIn ? (
                <span>Authenticating...</span>
              ) : (
                <>
                  <Key size={16} />
                  <span>Access Control Center</span>
                </>
              )}
            </button>
          </form>

          <div className="mt-6 border-t border-slate-800/80 pt-4 text-center">
            <p className="text-[11px] text-slate-400 flex items-center justify-center gap-1.5">
              <LockSimple size={13} className="text-emerald-400" />
              <span>Secured by Cloudflare Access & HttpOnly Session Cookies</span>
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-full flex-col bg-slate-950 text-slate-100 font-sans selection:bg-indigo-500/30 overflow-hidden">
      {/* Top Navbar */}
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-slate-800/80 bg-slate-900/90 px-4 md:px-8 backdrop-blur-md z-20">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-tr from-cyan-500 to-indigo-600 shadow-md shadow-indigo-500/20 text-white font-bold text-lg">
            X
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold tracking-tight text-white">Control Center</h1>
              <span className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold text-indigo-400 border border-indigo-500/20">
                AI Super Sales Agent X
              </span>
            </div>
            <p className="text-[11px] text-slate-400">10-Business Multi-Tenant Administration</p>
          </div>
        </div>

        {/* Tab Switcher */}
        <nav className="hidden md:flex items-center gap-1 rounded-2xl bg-slate-950/80 p-1 border border-slate-800">
          {[
            { id: "overview", label: "Overview", icon: ChartPieSlice },
            { id: "businesses", label: `Businesses (${businesses.length})`, icon: Buildings },
            { id: "crm", label: "CRM Sync", icon: Database },
            { id: "ai", label: "AI Policies", icon: Lightning },
            { id: "audit", label: "Audit Logs", icon: ClockCounterClockwise },
          ].map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id as ActiveTab)}
                className={`flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900"
                }`}
              >
                <Icon size={15} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right CTA */}
        <div className="flex items-center gap-2">
          {adminUser && (
            <div className="hidden lg:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700 text-xs text-slate-300">
              <User size={14} className="text-indigo-400" />
              <span>{adminUser}</span>
            </div>
          )}
          <button
            onClick={() => setShowTokenModal(true)}
            title="Configure Admin Key"
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors"
          >
            <Key size={16} />
          </button>
          <button
            onClick={handleLogout}
            title="Log Out"
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors"
          >
            <SignOut size={16} />
          </button>
          <button
            onClick={() => setShowWizard(true)}
            className="flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-bold text-white shadow-md shadow-indigo-500/20 transition-colors"
          >
            <Plus size={15} weight="bold" />
            <span>Add Business</span>
          </button>
        </div>
      </header>

      {/* Mobile Tab Nav */}
      <div className="md:hidden flex overflow-x-auto no-scrollbar border-b border-slate-800 bg-slate-900/60 px-4 py-2 gap-2 text-xs">
        {[
          { id: "overview", label: "Overview" },
          { id: "businesses", label: `Businesses (${businesses.length})` },
          { id: "crm", label: "CRM Sync" },
          { id: "ai", label: "AI Policies" },
          { id: "audit", label: "Audit" },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id as ActiveTab)}
            className={`px-3 py-1.5 rounded-lg whitespace-nowrap ${
              activeTab === t.id ? "bg-indigo-600 text-white" : "text-slate-400 bg-slate-800"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto p-4 md:p-8">
        <div className="mx-auto max-w-6xl space-y-6">
          {error && (
            <div className="rounded-2xl border border-red-900 bg-red-950/60 p-4 text-xs text-red-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <WarningCircle size={18} className="text-red-400" />
                <span>{error}</span>
              </div>
              <button onClick={loadAll} className="underline text-red-300 hover:text-white">
                Retry
              </button>
            </div>
          )}

          {activeTab === "overview" && (
            <OverviewTab
              overview={overview}
              businesses={businesses}
              loading={loading}
              onOpenWizard={() => setShowWizard(true)}
              onSelectBusiness={(biz) => setEditingBusiness(biz)}
            />
          )}

          {activeTab === "businesses" && (
            <div id="businesses-table">
              <BusinessesTable
                businesses={businesses}
                loading={loading}
                onRefresh={loadAll}
                onSelectBusiness={(biz) => setEditingBusiness(biz)}
                onToggleStatus={handleToggleStatus}
                onOpenWizard={() => setShowWizard(true)}
              />
            </div>
          )}

          {activeTab === "crm" && (
            <CrmManagementTab businesses={businesses} loading={loading} onRefresh={loadAll} />
          )}

          {activeTab === "ai" && <AiManagementTab businesses={businesses} />}

          {activeTab === "audit" && <AuditLogsTab businesses={businesses} />}
        </div>
      </main>

      {/* Onboarding Wizard Modal */}
      {showWizard && (
        <OnboardingWizard
          onClose={() => setShowWizard(false)}
          onSuccess={(newBiz) => {
            setShowWizard(false);
            loadAll();
            setEditingBusiness(newBiz);
          }}
        />
      )}

      {/* Configuration Editor Modal */}
      {editingBusiness && (
        <ConfigEditor
          business={editingBusiness}
          onClose={() => setEditingBusiness(null)}
          onSaved={() => {
            loadAll();
          }}
        />
      )}

      {/* Admin Token Modal */}
      {showTokenModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Key size={18} className="text-indigo-400" /> Administrative Authentication
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Enter your platform administrative token. In production, this can also be
              authenticated transparently via Cloudflare Access identity headers.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Admin Bearer Token
              </label>
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="dev-admin-secret-token-change-in-prod"
                className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm font-mono text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowTokenModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveToken}
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white shadow-md shadow-indigo-500/20"
              >
                Save Token
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
