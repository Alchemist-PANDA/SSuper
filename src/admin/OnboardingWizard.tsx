import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { adminApi } from "./api";
import { BUSINESS_TEMPLATES, type BusinessTemplate } from "../config/templates";
import type { BusinessSummary, CreateBusinessInput } from "../types/tenant";
import { suggestPublicUrlAlias } from "../url_aliases";
import { PublicUrlField, type UrlAvailabilityState } from "./PublicUrlField";
import {
  CheckCircle,
  X,
  ArrowRight,
  ArrowLeft,
  Sparkle,
  Database,
  ShieldCheck,
  Check,
  LinkSimple,
  ArrowSquareOut,
} from "@phosphor-icons/react";

interface OnboardingWizardProps {
  onClose: () => void;
  onSuccess: (biz: BusinessSummary) => void;
}

export function OnboardingWizard({ onClose, onSuccess }: OnboardingWizardProps) {
  const [step, setStep] = useState(1);
  const [templates, setTemplates] = useState<BusinessTemplate[]>(Object.values(BUSINESS_TEMPLATES));
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("real_estate");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adminEmail, setAdminEmail] = useState<string>("");
  const [enableSecondarySheets, setEnableSecondarySheets] = useState(false);
  const [aiProvider, setAiProvider] = useState<"cloudflare" | "openai-compatible">("cloudflare");
  const [maxConcurrency, setMaxConcurrency] = useState(5);
  const [aiCallsPerDay, setAiCallsPerDay] = useState(1000);
  const [fallbackEnabled, setFallbackEnabled] = useState(true);
  const [platformOrigin, setPlatformOrigin] = useState<string>(() =>
    typeof window !== "undefined" ? window.location.origin : "",
  );
  const [publicUrl, setPublicUrl] = useState<string>("");
  const [publicUrlTouched, setPublicUrlTouched] = useState(false);
  const [urlAvailability, setUrlAvailability] = useState<UrlAvailabilityState>({
    available: false,
    checking: false,
    normalized: "",
    status: "empty",
    message: "Enter a custom public URL name.",
  });
  const [createdBizResult, setCreatedBizResult] = useState<{
    business: BusinessSummary;
    inviteUrl?: string;
  } | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<CreateBusinessInput>({
    defaultValues: {
      name: "",
      slug: "",
      category: "real_estate",
      templateId: "real_estate",
      identity: {
        name: "",
        tagline: "",
        description: "",
        websiteUrl: "",
        logoUrl: "",
        currency: "USD",
        currencySymbol: "$",
        bookingUrl: "",
        humanEmail: "",
        humanPhone: "",
        whatsappNumber: "",
        whatsappSupportUrl: "",
      },
      googleSheetId: "",
    },
  });

  // Watch form fields
  const watchedName = watch("name");
  const watchedSlug = watch("slug");
  const watchedSheetId = watch("googleSheetId");

  // Load templates & platform hostname on mount
  useEffect(() => {
    adminApi
      .getTemplates()
      .then((tpls) => {
        if (tpls && tpls.length > 0) setTemplates(tpls);
      })
      .catch(() => undefined);
    adminApi
      .getPlatformInfo()
      .then((info) => {
        if (info?.publicOrigin) setPlatformOrigin(info.publicOrigin);
      })
      .catch(() => undefined);
  }, []);

  // When template changes, auto-fill reasonable defaults
  const handleTemplateChange = (tplId: string) => {
    setSelectedTemplateId(tplId);
    setValue("templateId", tplId);
    const tpl = BUSINESS_TEMPLATES[tplId];
    if (tpl) {
      setValue("category", tpl.category);
      if (!watchedName) {
        setValue("name", tpl.config.identity.name);
      }
      setValue("identity.tagline", tpl.config.identity.tagline);
      setValue("identity.description", tpl.config.identity.description);
      setValue("identity.websiteUrl", tpl.config.identity.websiteUrl);
      setValue("identity.bookingUrl", tpl.config.identity.bookingUrl);
      setValue("identity.humanEmail", tpl.config.identity.humanEmail);
      setValue("identity.humanPhone", tpl.config.identity.humanPhone);
      setValue("identity.whatsappNumber", tpl.config.identity.whatsappNumber);
      setValue("identity.whatsappSupportUrl", tpl.config.identity.whatsappSupportUrl);
    }
  };

  // Auto-suggest public URL from name until manually edited
  const handleNameChange = (val: string) => {
    setValue("name", val);
    const suggested = suggestPublicUrlAlias(val);
    if (!publicUrlTouched) {
      setPublicUrl(suggested);
      setValue("slug", suggested);
    }
  };

  const onSubmit = async (data: CreateBusinessInput) => {
    if (urlAvailability.checking || !urlAvailability.available) {
      setError(urlAvailability.message || "Please choose an available, valid public URL.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const targetUrl = urlAvailability.normalized || publicUrl.trim().toLowerCase();
      const payload = {
        name: data.name.trim(),
        publicUrl: targetUrl,
        category: data.category || "generic",
        templateId: selectedTemplateId,
        identity: { ...data.identity, name: data.name },
        googleSheetId: enableSecondarySheets ? data.googleSheetId?.trim() || undefined : undefined,
        ai: {
          provider: aiProvider,
          maxConcurrency: Number(maxConcurrency) || 5,
          callsPerDay: Number(aiCallsPerDay) || 1000,
          fallbackEnabled,
        },
        adminEmail: adminEmail.trim() || undefined,
      };

      const res = (await adminApi.createBusiness(payload)) as {
        business: BusinessSummary;
        invitation?: { inviteToken?: string; inviteUrl?: string } | null;
      };
      const inviteUrl =
        res.invitation?.inviteUrl ||
        (res.invitation?.inviteToken ? `${window.location.origin}/crm?invite=${res.invitation.inviteToken}` : undefined);
      if (inviteUrl) {
        setCreatedBizResult({ business: res.business, inviteUrl });
        setSubmitting(false);
        return;
      }
      onSuccess(res.business);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to create business";
      setError(msg);
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
      <div className="relative w-full max-w-3xl overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 shadow-2xl flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4 bg-slate-950/60">
          <div>
            <h3 className="text-lg font-bold text-white">Add New Business Wizard</h3>
            <p className="text-xs text-slate-400">
              Zero-code onboarding for AI Super Sales Agent X
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        {/* Step Progress Bar */}
        <div className="px-6 py-3 bg-slate-950/30 border-b border-slate-800 flex items-center justify-between text-xs">
          {[
            { num: 1, title: "Identity" },
            { num: 2, title: "Template" },
            { num: 3, title: "CRM Config" },
            { num: 4, title: "AI Limits" },
            { num: 5, title: "Activation" },
          ].map((s) => (
            <div key={s.num} className="flex items-center gap-2">
              <span
                className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold ${
                  step === s.num
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/20"
                    : step > s.num
                      ? "bg-emerald-600 text-white"
                      : "bg-slate-800 text-slate-400"
                }`}
              >
                {step > s.num ? <Check size={12} weight="bold" /> : s.num}
              </span>
              <span
                className={`hidden sm:inline ${step === s.num ? "text-white font-medium" : "text-slate-400"}`}
              >
                {s.title}
              </span>
            </div>
          ))}
        </div>

        {/* Form Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="rounded-xl border border-red-900 bg-red-950/50 p-4 text-xs text-red-200">
              {error}
            </div>
          )}

          {/* STEP 1: Identity */}
          {step === 1 && (
            <div className="space-y-4">
              <h4 className="text-sm font-semibold text-white">
                Step 1 — Business Identity &amp; Public URL
              </h4>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Business Name *
                </label>
                <input
                  type="text"
                  value={watchedName}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="e.g. Horizon Real Estate"
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
                {errors.name && (
                  <span className="text-[11px] text-red-400">{errors.name.message}</span>
                )}
              </div>

              <div className="rounded-2xl border border-indigo-500/30 bg-indigo-950/20 p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <LinkSimple size={16} className="text-indigo-400" />
                  <h5 className="text-xs font-bold uppercase tracking-wider text-indigo-300">
                    Public URL Customization
                  </h5>
                </div>
                <p className="text-xs text-slate-400">
                  Choose any available custom URL path for this business. It can be completely
                  independent from the Business Name (for example,{" "}
                  <code className="text-indigo-300">whatsapp</code>,{" "}
                  <code className="text-indigo-300">consultation</code>, or{" "}
                  <code className="text-indigo-300">admissions</code>).
                </p>
                <PublicUrlField
                  value={publicUrl}
                  onChange={(val) => {
                    setPublicUrlTouched(true);
                    setPublicUrl(val);
                    setValue("slug", val);
                  }}
                  platformOrigin={platformOrigin}
                  onAvailabilityChange={setUrlAvailability}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Website URL
                  </label>
                  <input
                    type="url"
                    {...register("identity.websiteUrl")}
                    placeholder="https://example.com"
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Booking Appointment URL
                  </label>
                  <input
                    type="url"
                    {...register("identity.bookingUrl")}
                    placeholder="https://calendar.google.com/..."
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Human Sales Email
                  </label>
                  <input
                    type="email"
                    {...register("identity.humanEmail")}
                    placeholder="sales@example.com"
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Human Phone / WhatsApp
                  </label>
                  <input
                    type="text"
                    {...register("identity.humanPhone")}
                    placeholder="+1 (555) 019-2834"
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: Template Selection */}
          {step === 2 && (
            <div className="space-y-4">
              <h4 className="text-sm font-semibold text-white">
                Step 2 — Select Industry Template
              </h4>
              <p className="text-xs text-slate-400">
                Choose a pre-configured sales rulebook, objection handlers, pricing tiers, and
                qualification questions.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {templates.map((tpl) => (
                  <button
                    type="button"
                    key={tpl.id}
                    onClick={() => handleTemplateChange(tpl.id)}
                    className={`cursor-pointer w-full text-left rounded-2xl p-4 border transition-all ${
                      selectedTemplateId === tpl.id
                        ? "border-indigo-500 bg-indigo-950/30 shadow-md"
                        : "border-slate-800 bg-slate-950/50 hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white text-sm">{tpl.name}</span>
                      {selectedTemplateId === tpl.id && (
                        <CheckCircle size={18} weight="fill" className="text-indigo-400" />
                      )}
                    </div>
                    <p className="text-xs text-slate-400 mt-2 line-clamp-2">{tpl.description}</p>
                    <div className="mt-3 flex items-center gap-2 text-[11px] text-indigo-400 font-medium">
                      <span>{tpl.config.tiers.length} Pre-configured Tiers</span>
                      <span>•</span>
                      <span>{tpl.config.objections.length} Objections</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* STEP 3: Native CRM Configuration */}
          {step === 3 && (
            <div className="space-y-4">
              <h4 className="text-sm font-semibold text-white">
                Step 3 — Native CRM Configuration
              </h4>
              <p className="text-xs text-slate-400">
                Every business is automatically provisioned with our built-in Cloudflare D1 Native CRM.
                No Google Spreadsheet ID, Google Cloud credentials, or external CRM setup is required.
              </p>

              <div className="rounded-xl border border-emerald-800/70 bg-emerald-950/30 p-4 text-xs space-y-2 text-emerald-200">
                <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
                  <Database size={15} className="text-emerald-400" /> Cloudflare D1 Native CRM (Default &amp; Auto-Provisioned)
                </div>
                <div>• Automatic 7-stage sales pipeline (New, Qualified, Contacted, Meeting Scheduled, Proposal Sent, Won, Lost)</div>
                <div>• Automatic lead capture, round-robin rep assignment, activities, and follow-up tasks</div>
                <div>• Strict tenant isolation &amp; role-based access control at /crm</div>
              </div>

              <div className="pt-2">
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Business Administrator Email (Optional)
                </label>
                <input
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="admin@mybusiness.com"
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Generates a one-time business_admin invitation link for this tenant upon creation.
                </p>
              </div>

              <div className="pt-3 border-t border-slate-800 space-y-3">
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enableSecondarySheets}
                    onChange={(e) => setEnableSecondarySheets(e.target.checked)}
                    className="rounded bg-slate-900 border-slate-700 text-indigo-600"
                  />
                  <span>Enable Optional Secondary Google Sheets Sync (Disabled by default)</span>
                </label>

                {enableSecondarySheets && (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Google Spreadsheet ID (Optional)
                    </label>
                    <input
                      type="text"
                      {...register("googleSheetId")}
                      placeholder="e.g. 1AbCdEfGhIjKlMnOpQrStUvWxYz_1234567890"
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm font-mono text-cyan-300 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      Optional secondary sync only. Native D1 CRM works 100% independently.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 4: AI Settings */}
          {step === 4 && (
            <div className="space-y-4">
              <h4 className="text-sm font-semibold text-white">
                Step 4 — AI Model &amp; Concurrency Policy
              </h4>
              <p className="text-xs text-slate-400">
                Configure model limits, fair-share concurrency controls, and fallback rules for this
                business.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    AI Provider &amp; Model
                  </label>
                  <select
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500"
                    value={aiProvider}
                    onChange={(e) => setAiProvider(e.target.value as "cloudflare" | "openai-compatible")}
                  >
                    <option value="cloudflare">
                      Cloudflare Workers AI (@cf/zai-org/glm-4.7-flash)
                    </option>
                    <option value="openai-compatible">OpenAI-Compatible Custom Endpoint</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Max Concurrent LLM Calls
                  </label>
                  <input
                    type="number"
                    value={maxConcurrency}
                    onChange={(e) => setMaxConcurrency(Number(e.target.value))}
                    min={1}
                    max={20}
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Prevents this business from monopolizing platform capacity.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Daily AI Call Quota
                  </label>
                  <input
                    type="number"
                    value={aiCallsPerDay}
                    onChange={(e) => setAiCallsPerDay(Number(e.target.value))}
                    min={50}
                    max={100000}
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Deterministic Fallback
                  </label>
                  <div className="flex items-center gap-2 pt-2">
                    <input
                      type="checkbox"
                      checked={fallbackEnabled}
                      onChange={(e) => setFallbackEnabled(e.target.checked)}
                      id="fb"
                      className="rounded bg-slate-900 border-slate-800 text-indigo-600"
                    />
                    <label htmlFor="fb" className="text-xs text-slate-300">
                      Fall back to consultative engine when AI budget or queue limit is reached
                    </label>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 5: Activation */}
          {step === 5 && (
            <div className="space-y-4">
              <h4 className="text-sm font-semibold text-white">
                Step 5 — Pre-Flight Review &amp; Activation
              </h4>
              <p className="text-xs text-slate-400">
                Confirm your configuration summary. Clicking Activate will publish the new tenant
                configuration immediately with zero code changes or restarts.
              </p>

              <div className="rounded-2xl border border-slate-800 bg-slate-950/80 p-5 space-y-3 text-xs text-slate-300">
                <div className="flex justify-between py-1 border-b border-slate-800/60">
                  <span className="text-slate-400">Business Name:</span>
                  <span className="font-semibold text-white">{watchedName || "Untitled"}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-800/60">
                  <span className="text-slate-400">Canonical Public URL:</span>
                  <span className="font-mono text-sky-400">
                    {platformOrigin}/{urlAvailability.normalized || publicUrl || "untitled"}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-800/60">
                  <span className="text-slate-400">Template Applied:</span>
                  <span className="capitalize">{selectedTemplateId.replace("_", " ")}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-800/60">
                  <span className="text-slate-400">Primary CRM:</span>
                  <span className="font-medium text-emerald-400">
                    Cloudflare D1 Native CRM (Auto-Provisioned)
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-800/60">
                  <span className="text-slate-400">Secondary Google Sheets Sync:</span>
                  <span className="font-mono text-slate-400">
                    {enableSecondarySheets && watchedSheetId ? watchedSheetId : "Disabled (Optional)"}
                  </span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-400">Isolation Status:</span>
                  <span className="text-emerald-400 font-medium flex items-center gap-1">
                    <ShieldCheck size={14} /> D1 Tenant Isolation + Scoped HMAC Session Token
                  </span>
                </div>
              </div>

              {createdBizResult && (
                <div className="rounded-2xl border border-emerald-700 bg-emerald-950/40 p-4 text-xs space-y-3">
                  <div className="font-bold text-emerald-300">
                    ✓ Business Activated &amp; Admin Invitation Generated
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950/80 border border-slate-800 px-3 py-2">
                    <span className="text-slate-400">Public Chat URL:</span>
                    <a
                      href={`/${createdBizResult.business.publicUrl || createdBizResult.business.slug}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-sky-300 hover:text-sky-200"
                    >
                      {platformOrigin}/{createdBizResult.business.publicUrl || createdBizResult.business.slug}
                      <ArrowSquareOut size={13} />
                    </a>
                  </div>
                  <p className="text-slate-300">
                    Share this one-time invitation link with the business administrator to set their password:
                  </p>
                  <div className="rounded-lg bg-slate-950 border border-slate-800 p-2.5 font-mono text-indigo-300 break-all select-all">
                    {createdBizResult.inviteUrl}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <div className="flex items-center justify-between border-t border-slate-800 px-6 py-4 bg-slate-950/80">
          {createdBizResult ? (
            <button
              type="button"
              onClick={() => onSuccess(createdBizResult.business)}
              className="ml-auto inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition-colors"
            >
              Done &amp; Open Control Center
            </button>
          ) : (
            <>
          <button
            type="button"
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            disabled={step === 1 || submitting}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300 disabled:opacity-40 transition-colors"
          >
            <ArrowLeft size={14} /> Back
          </button>

          {step < 5 ? (
            <button
              type="button"
              onClick={() => {
                if (step === 1) {
                  if (!watchedName || watchedName.trim().length < 2) {
                    setError("Please enter a Business Name (at least 2 characters).");
                    return;
                  }
                  if (urlAvailability.checking) {
                    setError("Please wait for URL availability check to finish.");
                    return;
                  }
                  if (!urlAvailability.available) {
                    setError(urlAvailability.message || "Please enter an available, valid Public URL.");
                    return;
                  }
                }
                setError(null);
                setStep((s) => Math.min(5, s + 1));
              }}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white shadow-md shadow-indigo-500/20 transition-colors"
            >
              Continue <ArrowRight size={14} />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmit(onSubmit)}
              disabled={submitting || !urlAvailability.available || urlAvailability.checking}
              className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white shadow-lg shadow-emerald-500/25 transition-colors disabled:opacity-50"
            >
              <Sparkle size={15} weight="fill" />
              {submitting ? "Publishing Tenant..." : "Activate Business Now"}
            </button>
          )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
