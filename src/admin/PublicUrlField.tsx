import { useEffect, useState } from "react";
import { CheckCircle, Globe, SpinnerGap, WarningCircle } from "@phosphor-icons/react";
import { adminApi } from "./api";
import { normalizePublicUrlInput, validatePublicUrlAlias } from "../url_aliases";

export interface UrlAvailabilityState {
  available: boolean;
  checking: boolean;
  normalized: string;
  status: "available" | "taken" | "reserved" | "invalid_format" | "empty";
  message: string;
}

interface PublicUrlFieldProps {
  value: string;
  onChange: (val: string) => void;
  platformOrigin: string;
  excludeBusinessId?: string;
  onAvailabilityChange?: (state: UrlAvailabilityState) => void;
  label?: string;
  placeholder?: string;
}

export function PublicUrlField({
  value,
  onChange,
  platformOrigin,
  excludeBusinessId,
  onAvailabilityChange,
  label = "Custom Public URL Name *",
  placeholder = "e.g. whatsapp, consultation, admissions",
}: PublicUrlFieldProps) {
  const [availability, setAvailability] = useState<UrlAvailabilityState>({
    available: false,
    checking: false,
    normalized: "",
    status: "empty",
    message: "Public URL name is required.",
  });

  useEffect(() => {
    const clientValidation = validatePublicUrlAlias(value);
    if (!clientValidation.valid) {
      const next: UrlAvailabilityState = {
        available: false,
        checking: false,
        normalized: clientValidation.normalized,
        status: clientValidation.reason,
        message:
          clientValidation.reason === "reserved"
            ? `Reserved URL name: "${clientValidation.normalized}" cannot be used.`
            : clientValidation.reason === "invalid_format"
              ? `Invalid URL format: ${clientValidation.message}`
              : "Enter a custom public URL name.",
      };
      setAvailability(next);
      onAvailabilityChange?.(next);
      return;
    }

    let cancelled = false;
    const checkingState: UrlAvailabilityState = {
      available: false,
      checking: true,
      normalized: clientValidation.normalized,
      status: "available",
      message: "Checking availability...",
    };
    setAvailability(checkingState);
    onAvailabilityChange?.(checkingState);

    const timer = setTimeout(async () => {
      try {
        const res = await adminApi.checkUrlAvailability(
          clientValidation.normalized,
          excludeBusinessId,
        );
        if (cancelled) return;
        const statusLabel =
          res.status === "available"
            ? res.isCurrentBusiness
              ? "Current canonical URL"
              : "URL available"
            : res.status === "taken"
              ? "URL already taken"
              : res.status === "reserved"
                ? "Reserved URL name"
                : "Invalid URL format";
        const next: UrlAvailabilityState = {
          available: res.available,
          checking: false,
          normalized: res.normalized,
          status: res.status,
          message: `${statusLabel}${res.message && res.status !== "available" ? ` — ${res.message}` : ""}`,
        };
        setAvailability(next);
        onAvailabilityChange?.(next);
      } catch {
        if (cancelled) return;
        const errState: UrlAvailabilityState = {
          available: false,
          checking: false,
          normalized: clientValidation.normalized,
          status: "invalid_format",
          message: "Could not verify URL availability.",
        };
        setAvailability(errState);
        onAvailabilityChange?.(errState);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [value, excludeBusinessId]);

  const normalizedPreview = normalizePublicUrlInput(value);
  const fullPreviewUrl = `${platformOrigin}/${normalizedPreview || "your-url"}`;

  return (
    <div className="space-y-2.5">
      <div>
        <label className="block text-xs font-medium text-slate-300 mb-1">{label}</label>
        <div className="flex items-center rounded-xl bg-slate-950 border border-slate-800 focus-within:border-indigo-500 overflow-hidden">
          <span className="pl-3.5 pr-1 text-xs font-mono text-slate-500 select-none whitespace-nowrap">
            {platformOrigin}/
          </span>
          <input
            type="text"
            value={value}
            onChange={(e) => onChange(normalizePublicUrlInput(e.target.value))}
            placeholder={placeholder}
            aria-label={label}
            className="w-full bg-transparent pr-3.5 py-2.5 text-sm font-mono text-indigo-300 placeholder-slate-600 focus:outline-none"
          />
        </div>
      </div>

      {/* Real-time URL Preview */}
      <div className="rounded-xl bg-slate-950/70 border border-slate-800/80 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Globe size={15} className="text-sky-400 shrink-0" />
          <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
            Live Preview:
          </span>
          <code className="text-xs font-mono text-sky-300 truncate">{fullPreviewUrl}</code>
        </div>

        {/* Availability status indicator */}
        <div className="flex items-center gap-1.5 text-xs font-medium shrink-0">
          {availability.checking ? (
            <span className="inline-flex items-center gap-1.5 text-sky-400">
              <SpinnerGap size={14} className="animate-spin" />
              Checking availability
            </span>
          ) : availability.status === "empty" ? (
            <span className="text-slate-500">Enter a URL name</span>
          ) : availability.available ? (
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <CheckCircle size={14} weight="fill" />
              {availability.message}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-rose-400">
              <WarningCircle size={14} weight="fill" />
              {availability.message}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
