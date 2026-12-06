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
import { EmployeeStudioTab } from "./EmployeeStudioTab";
import { QaDashboardTab } from "./QaDashboardTab";
import { UpdateCenterTab } from "./UpdateCenterTab";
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
  ShieldCheck,
  CloudArrowDown,
} from "@phosphor-icons/react";

type ActiveTab = "overview" | "businesses" | "crm" | "ai" | "studio" | "qa" | "updates" | "audit";

export default function ControlCenter() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [businesses, setBusinesses] = useState<BusinessSummary[]>([]);
  const [overview, setOverview] = useState<PlatformOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Auth State
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [adminUser, setAdminUser] = useState<string>("");
  const [authRole, setAuthRole] = useState<string>("");
  const [authMode, setAuthMode] = useState<"credentials" | "token" | "bootstrap">("credentials");
  const [emailInput, setEmailInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [displayNameInput, setDisplayNameInput] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginSuccess, setLoginSuccess] = useState<string | null>(null);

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
      setAuthRole(auth.role || "platform_owner");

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
    setLoggingIn(true);
    setLoginError(null);
    setLoginSuccess(null);
    try {
      if (authMode === "credentials") {
        if (!emailInput.trim() || !passwordInput) {
          throw new Error("Email and password are required");
        }
        const res = await adminApi.loginWithEmail(emailInput.trim(), passwordInput);
        setAuthenticated(true);
        setAdminUser(res.actor || emailInput.trim());
        setAuthRole(res.role || "platform_owner");
        setEmailInput("");
        setPasswordInput("");
        await loadAll();
      } else if (authMode === "token") {
        if (!tokenInput.trim()) throw new Error("Administrator access key required");
        const res = await adminApi.login(tokenInput.trim());
        setAuthenticated(true);
        setAdminUser(res.actor || "admin");
        setAuthRole("platform_owner");
        setTokenInput("");
        await loadAll();
      } else if (authMode === "bootstrap") {
        if (!emailInput.trim() || !passwordInput || passwordInput.length < 8) {
          throw new Error("Valid email and password (minimum 8 characters) required");
        }
        if (!tokenInput.trim()) {
          throw new Error("Server Administrator Access Key required to authorize initial owner setup");
        }
        await adminApi.setupOwner({
          email: emailInput.trim(),
          password: passwordInput,
          displayName: displayNameInput.trim() || undefined,
          adminToken: tokenInput.trim(),
        });
        setTokenInput("");
        setLoginSuccess("Platform owner account created! Signing you in...");
        const res = await adminApi.loginWithEmail(emailInput.trim(), passwordInput);
        setAuthenticated(true);
        setAdminUser(res.actor || emailInput.trim());
        setAuthRole("platform_owner");
        setEmailInput("");
        setPasswordInput("");
        await loadAll();
      }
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

  // Password change modal state
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordChangeStatus, setPasswordChangeStatus] = useState<{ loading: boolean; error?: string; success?: string }>({ loading: false });

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setPasswordChangeStatus({ loading: false, error: "New passwords do not match" });
      return;
    }
    if (newPassword.length < 8) {
      setPasswordChangeStatus({ loading: false, error: "New password must be at least 8 characters" });
      return;
    }
    setPasswordChangeStatus({ loading: true });
    try {
      await adminApi.changePassword(oldPassword, newPassword);
      setPasswordChangeStatus({ loading: false, success: "Password updated successfully!" });
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setTimeout(() => setShowPasswordModal(false), 1500);
    } catch (err: unknown) {
      setPasswordChangeStatus({ loading: false, error: err instanceof Error ? err.message : "Password change failed" });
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
                AI Super Sales Agent X • Platform Owner Administration
              </p>
            </div>
          </div>

          {/* Mode Switcher */}
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-950 p-1 mb-5 border border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => { setAuthMode("credentials"); setLoginError(null); }}
              className={`py-2 rounded-lg font-medium transition-all ${
                authMode === "credentials" ? "bg-indigo-600 text-white shadow-sm" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Email Login
            </button>
            <button
              type="button"
              onClick={() => { setAuthMode("token"); setLoginError(null); }}
              className={`py-2 rounded-lg font-medium transition-all ${
                authMode === "token" ? "bg-indigo-600 text-white shadow-sm" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Admin Key
            </button>
            <button
              type="button"
              onClick={() => { setAuthMode("bootstrap"); setLoginError(null); }}
              className={`py-2 rounded-lg font-medium transition-all ${
                authMode === "bootstrap" ? "bg-indigo-600 text-white shadow-sm" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              First Setup
            </button>
          </div>

          {loginError && (
            <div className="mb-4 rounded-xl border border-red-900/80 bg-red-950/60 p-3 text-xs text-red-300 flex items-center gap-2">
              <WarningCircle size={16} className="text-red-400 shrink-0" />
              <span>{loginError}</span>
            </div>
          )}

          {loginSuccess && (
            <div className="mb-4 rounded-xl border border-emerald-900/80 bg-emerald-950/60 p-3 text-xs text-emerald-300 flex items-center gap-2">
              <span>{loginSuccess}</span>
            </div>
          )}

          <form onSubmit={handleLoginSubmit} className="space-y-4">
            {authMode === "credentials" && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Platform Owner Email
                  </label>
                  <input
                    type="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="admin@platform.com"
                    autoComplete="username"
                    required
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-4 py-3 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Password
                  </label>
                  <input
                    type="password"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="••••••••••••"
                    autoComplete="current-password"
                    required
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-4 py-3 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              </>
            )}

            {authMode === "token" && (
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Server Administrator Access Key
                </label>
                <input
                  type="password"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Enter server admin key..."
                  required
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-4 py-3 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                />
                <p className="text-[11px] text-slate-500 mt-1.5">
                  Internal administrative access key for platform operators.
                </p>
              </div>
            )}

            {authMode === "bootstrap" && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Owner Display Name
                  </label>
                  <input
                    type="text"
                    value={displayNameInput}
                    onChange={(e) => setDisplayNameInput(e.target.value)}
                    placeholder="Platform Administrator"
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-4 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Owner Email
                  </label>
                  <input
                    type="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="owner@platform.com"
                    required
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-4 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Initial Password (min 8 characters)
                  </label>
                  <input
                    type="password"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="••••••••••••"
                    required
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-4 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Server Administrator Access Key
                  </label>
                  <input
                    type="password"
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder="Enter server admin key to authorize setup..."
                    required
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-4 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 disabled:opacity-50 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 transition-all cursor-pointer"
            >
              {loggingIn ? (
                <span>Authenticating...</span>
              ) : (
                <>
                  <Key size={16} />
                  <span>
                    {authMode === "credentials"
                      ? "Sign In to Control Center"
                      : authMode === "token"
                        ? "Authenticate with Key"
                        : "Initialize Platform Owner"}
                  </span>
                </>
              )}
            </button>
          </form>

          <div className="mt-6 border-t border-slate-800/80 pt-4 flex items-center justify-between text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5">
              <LockSimple size={13} className="text-emerald-400" />
              <span>PBKDF2-SHA256 • HttpOnly Cookies</span>
            </span>
            <a href="/crm" className="text-indigo-400 hover:text-indigo-300 hover:underline">
              Go to CRM Portal →
            </a>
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
            { id: "studio", label: "Employee Studio", icon: User },
            { id: "qa", label: "QA Suite", icon: ShieldCheck },
            { id: "updates", label: "Updates", icon: CloudArrowDown },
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
              <span className="ml-1 px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 text-[10px] uppercase font-bold">
                {authRole === "platform_owner" ? "Owner" : authRole}
              </span>
            </div>
          )}
          <a
            href="/crm"
            title="Open Client CRM Portal"
            className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-950/60 hover:bg-indigo-900/60 text-sky-400 border border-indigo-800/60 text-xs font-semibold transition-colors"
          >
            <Database size={14} />
            <span>CRM Portal</span>
          </a>
          <button
            onClick={() => setShowPasswordModal(true)}
            title="Change Password"
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors cursor-pointer"
          >
            <Key size={16} />
          </button>
          <button
            onClick={handleLogout}
            title="Log Out"
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors cursor-pointer"
          >
            <SignOut size={16} />
          </button>
          <button
            onClick={() => setShowWizard(true)}
            className="flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-bold text-white shadow-md shadow-indigo-500/20 transition-colors cursor-pointer"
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
          { id: "studio", label: "Employee Studio" },
          { id: "qa", label: "QA Suite" },
          { id: "updates", label: "Updates" },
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

          {activeTab === "studio" && <EmployeeStudioTab businesses={businesses} />}

          {activeTab === "qa" && <QaDashboardTab businesses={businesses} />}

          {activeTab === "updates" && <UpdateCenterTab />}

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

      {/* Change Password Modal */}
      {showPasswordModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
            <h3 className="text-base font-bold text-white mb-1">Change Account Password</h3>
            <p className="text-xs text-slate-400 mb-4">Update your platform owner credentials.</p>

            {passwordChangeStatus.error && (
              <div className="mb-3 rounded-lg border border-red-900/80 bg-red-950/60 p-2.5 text-xs text-red-300">
                {passwordChangeStatus.error}
              </div>
            )}
            {passwordChangeStatus.success && (
              <div className="mb-3 rounded-lg border border-emerald-900/80 bg-emerald-950/60 p-2.5 text-xs text-emerald-300">
                {passwordChangeStatus.success}
              </div>
            )}

            <form onSubmit={handleChangePassword} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Current Password</label>
                <input
                  type="password"
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  required
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">New Password (min 8 chars)</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Confirm New Password</label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2 text-xs text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowPasswordModal(false)}
                  className="rounded-xl px-4 py-2 text-xs font-medium text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={passwordChangeStatus.loading}
                  className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  {passwordChangeStatus.loading ? "Updating..." : "Update Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
