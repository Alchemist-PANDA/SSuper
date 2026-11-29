import React, { useState, useEffect } from "react";
import { useCrm } from "./CrmContext";
import { LockKey, EnvelopeSimple, ArrowRight, WarningCircle, ShieldCheck, CheckCircle, User } from "@phosphor-icons/react";

export function CrmLogin() {
  const { login } = useCrm();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Modes: "login" | "invite" | "forgot" | "reset"
  const [mode, setMode] = useState<"login" | "invite" | "forgot" | "reset">("login");
  const [tokenParam, setTokenParam] = useState<string>("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const invite = params.get("invite");
    const reset = params.get("reset");
    if (invite) {
      setMode("invite");
      setTokenParam(invite);
    } else if (reset) {
      setMode("reset");
      setTokenParam(reset);
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      if (mode === "login") {
        if (!email || !password) {
          setError("Please enter your email and password.");
          setSubmitting(false);
          return;
        }
        const result = await login(email, password);
        if (!result.success) {
          setError(result.error || "Invalid email or password.");
        }
      } else if (mode === "invite") {
        if (!password || password.length < 8) {
          setError("Password must be at least 8 characters.");
          setSubmitting(false);
          return;
        }
        if (password !== confirmPassword) {
          setError("Passwords do not match.");
          setSubmitting(false);
          return;
        }
        const res = await fetch("/api/crm/accept-invite", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: tokenParam, password, displayName: displayName.trim() || undefined }),
        });
        const data = await res.json() as { error?: string; user?: { email: string } };
        if (!res.ok) {
          throw new Error(data.error || "Invitation setup failed");
        }
        setSuccess("Account activated successfully! Logging you in...");
        // Auto-login with new password
        if (data.user?.email) {
          const logRes = await login(data.user.email, password);
          if (!logRes.success) {
            setMode("login");
            setEmail(data.user.email);
            setSuccess("Account activated! Please sign in with your password.");
          }
        }
      } else if (mode === "forgot") {
        if (!email) {
          setError("Please enter your email address.");
          setSubmitting(false);
          return;
        }
        const res = await fetch("/api/crm/forgot-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: email.trim() }),
        });
        const data = await res.json() as { message?: string; resetToken?: string };
        setSuccess(data.message || "Password recovery initiated.");
        if (data.resetToken) {
          setSuccess(`Recovery token generated: ${data.resetToken}. You may use the Reset Password form.`);
        }
      } else if (mode === "reset") {
        if (!password || password.length < 8) {
          setError("Password must be at least 8 characters.");
          setSubmitting(false);
          return;
        }
        if (password !== confirmPassword) {
          setError("Passwords do not match.");
          setSubmitting(false);
          return;
        }
        const res = await fetch("/api/crm/reset-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: tokenParam, newPassword: password }),
        });
        const data = await res.json() as { error?: string; message?: string };
        if (!res.ok) throw new Error(data.error || "Password reset failed");
        setSuccess("Password reset successfully! Please sign in.");
        setMode("login");
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Operation failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4 text-slate-100">
      <div className="w-full max-w-md">
        {/* Brand header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-tr from-sky-400 to-indigo-600 shadow-lg shadow-indigo-500/20 mb-4">
            <ShieldCheck size={32} weight="bold" className="text-slate-950" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">AI-10-Sales CRM</h1>
          <p className="text-sm text-slate-400 mt-1">
            {mode === "invite"
              ? "Complete Your Account Setup"
              : mode === "forgot"
                ? "Account Password Recovery"
                : mode === "reset"
                  ? "Reset Your Password"
                  : "Client Sales Management & Pipeline Portal"}
          </p>
        </div>

        {/* Card */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 sm:p-8 backdrop-blur-xl shadow-2xl">
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-rose-950/50 border border-rose-800 text-rose-300 text-sm">
                <WarningCircle size={18} className="shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {success && (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-950/50 border border-emerald-800 text-emerald-300 text-sm">
                <CheckCircle size={18} className="shrink-0" />
                <span>{success}</span>
              </div>
            )}

            {mode === "invite" && (
              <>
                <div>
                  <label className="block text-xs font-medium uppercase tracking-wider text-slate-300 mb-1.5">
                    Your Name
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                      <User size={18} />
                    </div>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Jane Doe"
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-slate-100 placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium uppercase tracking-wider text-slate-300 mb-1.5">
                    Set Password (min 8 chars)
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                      <LockKey size={18} />
                    </div>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      required
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-slate-100 placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium uppercase tracking-wider text-slate-300 mb-1.5">
                    Confirm Password
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                      <LockKey size={18} />
                    </div>
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••••••••"
                      required
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-slate-100 placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>
              </>
            )}

            {mode === "login" && (
              <>
                <div>
                  <label className="block text-xs font-medium uppercase tracking-wider text-slate-300 mb-1.5">
                    Work Email
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                      <EnvelopeSimple size={18} />
                    </div>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="agent@company.com"
                      autoComplete="username"
                      required
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-slate-100 placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium uppercase tracking-wider text-slate-300">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => { setMode("forgot"); setError(null); }}
                      className="text-xs text-indigo-400 hover:text-indigo-300 hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                      <LockKey size={18} />
                    </div>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      autoComplete="current-password"
                      required
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-slate-100 placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                    />
                  </div>
                </div>
              </>
            )}

            {mode === "forgot" && (
              <div>
                <label className="block text-xs font-medium uppercase tracking-wider text-slate-300 mb-1.5">
                  Your Account Email
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                    <EnvelopeSimple size={18} />
                  </div>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="agent@company.com"
                    required
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-slate-100 placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
            )}

            {mode === "reset" && (
              <>
                <div>
                  <label className="block text-xs font-medium uppercase tracking-wider text-slate-300 mb-1.5">
                    Reset Token
                  </label>
                  <input
                    type="text"
                    value={tokenParam}
                    onChange={(e) => setTokenParam(e.target.value)}
                    placeholder="Enter reset token..."
                    required
                    className="w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-slate-100 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium uppercase tracking-wider text-slate-300 mb-1.5">
                    New Password (min 8 chars)
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    required
                    className="w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-slate-100 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium uppercase tracking-wider text-slate-300 mb-1.5">
                    Confirm New Password
                  </label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••••••"
                    required
                    className="w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-slate-100 text-sm"
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full mt-2 py-3 px-4 bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 text-slate-950 font-semibold rounded-xl text-sm transition shadow-lg shadow-indigo-500/20 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {submitting ? (
                <span>Processing…</span>
              ) : (
                <>
                  <span>
                    {mode === "invite"
                      ? "Complete Setup & Sign In"
                      : mode === "forgot"
                        ? "Request Recovery Token"
                        : mode === "reset"
                          ? "Update Password"
                          : "Sign In to CRM"}
                  </span>
                  <ArrowRight size={16} weight="bold" />
                </>
              )}
            </button>
          </form>

          {mode !== "login" && (
            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={() => { setMode("login"); setError(null); setSuccess(null); }}
                className="text-xs text-indigo-400 hover:underline"
              >
                ← Back to CRM Sign In
              </button>
            </div>
          )}

          <div className="mt-6 pt-6 border-t border-slate-800 flex items-center justify-between text-xs text-slate-500">
            <span>PBKDF2-SHA256 • Tenant Isolation</span>
            <a href="/admin" className="text-indigo-400 hover:text-indigo-300 hover:underline">
              Platform Admin? →
            </a>
          </div>
        </div>

        {/* Back link */}
        <div className="text-center mt-6">
          <a href="/" className="text-xs text-slate-400 hover:text-slate-200 transition">
            ← Back to Platform Homepage
          </a>
        </div>
      </div>
    </div>
  );
}
