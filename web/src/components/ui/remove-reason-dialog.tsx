"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  KeyRound,
  PaperPlane,
  ShieldCheck,
  Trash2,
  X,
} from "@/components/ui/icons";

const QUICK_REASONS = [
  "Customer cancelled",
  "Duplicate entry",
  "Wrong car or service",
  "Entered by mistake",
] as const;

export interface RemovalOtpRequestResult {
  ok: true;
  otpId: number;
  maskedTo: string;
  expiresInSeconds: number;
}

export interface RemoveReasonDialogOtpMode {
  requestCode: (reason: string) => Promise<RemovalOtpRequestResult | { ok: false; error: string }>;
}

interface RemoveReasonDialogProps {
  open: boolean;
  title: string;
  summary?: string;
  /** What else is lost with this entry. */
  warning?: string;
  confirmLabel?: string;
  pending?: boolean;
  /** When set (e.g. @admin removing a filled counter row), requires 6-digit email OTP verification. */
  otpMode?: RemoveReasonDialogOtpMode;
  /** Return an error message string to display it inline inside the dialog without closing. */
  onConfirm: (
    reason: string,
    otp?: { otpId: number; otpCode: string }
  ) => void | Promise<string | null | void>;
  onCancel: () => void;
}

export function RemoveReasonDialog(props: RemoveReasonDialogProps) {
  if (!props.open) return null;
  return <RemoveReasonDialogOpen {...props} />;
}

function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

function RemoveReasonDialogOpen({
  title,
  summary,
  warning,
  confirmLabel = "Remove & Log",
  pending = false,
  otpMode,
  onConfirm,
  onCancel,
}: RemoveReasonDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const otpInputRef = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const fieldId = useId();
  const otpFieldId = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sendingCode, setSendingCode] = useState(false);
  const [otpSession, setOtpSession] = useState<{
    otpId: number;
    maskedTo: string;
    expiresAtMs: number;
    resendAtMs: number;
  } | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) {
      dialog.showModal();
      inputRef.current?.focus();
    }
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    if (!otpSession) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [otpSession]);

  const summaryParts = summary
    ? summary
        .split("·")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const busy = pending || sendingCode;
  const expiresLeftSec = otpSession ? Math.max(0, Math.ceil((otpSession.expiresAtMs - nowMs) / 1000)) : 0;
  const resendLeftSec = otpSession ? Math.max(0, Math.ceil((otpSession.resendAtMs - nowMs) / 1000)) : 0;

  const sendCode = async (cleanReason: string) => {
    if (!otpMode) return;
    setSendingCode(true);
    setError(null);
    try {
      const res = await otpMode.requestCode(cleanReason);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const now = Date.now();
      setNowMs(now);
      setOtpSession({
        otpId: res.otpId,
        maskedTo: res.maskedTo,
        expiresAtMs: now + res.expiresInSeconds * 1000,
        resendAtMs: now + 25_000,
      });
      setOtpCode("");
      window.setTimeout(() => otpInputRef.current?.focus(), 20);
    } finally {
      setSendingCode(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const clean = reason.trim();
    if (clean.length < 2) {
      setError("Please explain why you are removing this entry (at least 2 characters).");
      inputRef.current?.focus();
      return;
    }

    if (otpMode && !otpSession) {
      await sendCode(clean);
      return;
    }

    if (otpMode && otpSession) {
      const digits = otpCode.replace(/\D/g, "");
      if (digits.length !== 6) {
        setError("Enter the 6-digit verification code sent to the owner's email.");
        otpInputRef.current?.focus();
        return;
      }
      if (expiresLeftSec <= 0) {
        setError("This code has expired. Click Resend code to get a fresh one.");
        return;
      }
      setError(null);
      const maybeErr = await onConfirm(clean, { otpId: otpSession.otpId, otpCode: digits });
      if (typeof maybeErr === "string" && maybeErr) {
        setError(maybeErr);
        otpInputRef.current?.focus();
      }
      return;
    }

    setError(null);
    const maybeErr = await onConfirm(clean);
    if (typeof maybeErr === "string" && maybeErr) {
      setError(maybeErr);
    }
  };

  return (
    <dialog
      ref={ref}
      className="kac-dialog kac-dialog-audit"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
      aria-labelledby={headingId}
    >
      <form onSubmit={handleSubmit}>
        {/* Reversed Obsidian Audit Header Plate */}
        <div
          className="px-5 pt-5 pb-4 border-b"
          style={{
            background:
              "radial-gradient(ellipse 55% 110% at 94% 0%, rgba(220, 38, 38, 0.2), transparent 72%), linear-gradient(155deg, #16181c 0%, #0e0f12 68%, #151010 100%)",
            borderColor: "#262930",
            color: "#F4F3EF",
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className="inline-flex items-center justify-center h-9 w-9 rounded-[10px] shrink-0"
                style={{
                  backgroundColor: "rgba(220, 38, 38, 0.16)",
                  border: "1px solid rgba(248, 113, 113, 0.34)",
                  color: "#FCA5A5",
                }}
                aria-hidden="true"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 pt-0.5">
                <h2
                  id={headingId}
                  className="text-[16px] font-bold tracking-[-0.015em] text-white leading-snug"
                >
                  {title}
                </h2>
                <p className="text-[11.5px] text-[#A8A59E] mt-0.5">
                  {otpMode
                    ? "Requires a removal reason and a 6-digit owner email verification code."
                    : "Requires a mandatory audit reason before removing."}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              aria-label="Close dialog"
              className="p-1.5 rounded-lg text-[#B5B2A8] hover:bg-white/10 hover:text-white transition-colors cursor-pointer shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {summaryParts.length > 0 ? (
            <div
              className="mt-3.5 rounded-[10px] border px-3 py-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs"
              style={{
                backgroundColor: "rgba(255, 255, 255, 0.045)",
                borderColor: "rgba(255, 255, 255, 0.09)",
              }}
            >
              {summaryParts.map((part, idx) => {
                const isMoney = part.includes("৳");
                return (
                  <React.Fragment key={`${part}-${idx}`}>
                    {idx > 0 ? (
                      <span className="text-white/25" aria-hidden="true">
                        /
                      </span>
                    ) : null}
                    <span
                      className={
                        isMoney
                          ? "font-bold num text-[#F5CA4C]"
                          : idx === 0
                            ? "font-semibold text-white"
                            : "text-[#D5D3CB]"
                      }
                    >
                      {part}
                    </span>
                  </React.Fragment>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* Precision Form Body */}
        <div className="px-5 py-4 space-y-3.5">
          {warning ? (
            <div
              role="alert"
              className="rounded-lg border px-3 py-2 flex items-start gap-2 text-xs font-semibold"
              style={{
                backgroundColor: "var(--danger-soft)",
                borderColor: "var(--status-unpaid-bd)",
                color: "var(--danger-fg)",
              }}
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{warning}</span>
            </div>
          ) : null}

          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <label
                htmlFor={fieldId}
                className="text-[11px] font-bold uppercase tracking-[0.09em]"
                style={{ color: "var(--fg-secondary)" }}
              >
                Why are you removing this? *
              </label>
              {otpSession ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setOtpSession(null);
                    setOtpCode("");
                    setError(null);
                    window.setTimeout(() => inputRef.current?.focus(), 10);
                  }}
                  className="text-[11px] font-semibold hover:underline cursor-pointer"
                  style={{ color: "var(--gold-text)" }}
                >
                  Edit reason
                </button>
              ) : (
                <span
                  className="text-[11px] num"
                  style={{ color: "var(--fg-muted)" }}
                  aria-hidden="true"
                >
                  {reason.length}/500
                </span>
              )}
            </div>

            {otpSession ? (
              <div
                className="rounded-[9px] border px-3 py-2 text-xs font-medium"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--fg-primary)",
                }}
              >
                {reason.trim()}
              </div>
            ) : (
              <>
                {/* Balanced 2x2 Tactile Quick-Reason Grid (1-col on narrow phones to prevent truncation) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2.5">
                  {QUICK_REASONS.map((preset) => {
                    const active = reason.trim() === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        disabled={busy}
                        aria-pressed={active}
                        onClick={() => {
                          setReason(preset);
                          setError(null);
                          inputRef.current?.focus();
                        }}
                        className="group rounded-[9px] border px-3 py-2 text-left text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer"
                        style={
                          active
                            ? {
                                backgroundColor: "var(--gold-soft)",
                                borderColor: "var(--gold-fill)",
                                color: "var(--gold-text)",
                                boxShadow:
                                  "0 0 0 1px color-mix(in srgb, var(--gold-fill) 35%, transparent)",
                              }
                            : {
                                backgroundColor: "var(--bg-subtle)",
                                borderColor: "var(--border-subtle)",
                                color: "var(--fg-secondary)",
                              }
                        }
                      >
                        <span className="truncate">{preset}</span>
                        <span
                          className="inline-flex items-center justify-center h-4 w-4 rounded-full shrink-0 transition-colors"
                          style={
                            active
                              ? { backgroundColor: "var(--gold-fill)", color: "var(--gold-ink)" }
                              : {
                                  border: "1px solid var(--border-strong)",
                                  backgroundColor: "var(--bg-surface)",
                                }
                          }
                          aria-hidden="true"
                        >
                          {active ? <Check className="h-2.5 w-2.5" /> : null}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <textarea
                  ref={inputRef}
                  id={fieldId}
                  rows={3}
                  maxLength={500}
                  value={reason}
                  data-gramm="false"
                  data-gramm_editor="false"
                  data-enable-grammarly="false"
                  onChange={(e) => {
                    setReason(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Write the exact reason (e.g. customer cancelled wash, duplicate entry, wrong vehicle)..."
                  className="kac-input w-full py-2.5 px-3 text-[13.5px] leading-relaxed resize-none"
                  style={
                    error
                      ? {
                          borderColor: "var(--danger-bg)",
                          boxShadow:
                            "0 0 0 2px color-mix(in srgb, var(--danger-bg) 16%, transparent)",
                        }
                      : undefined
                  }
                  aria-invalid={error ? "true" : undefined}
                  disabled={busy}
                />
              </>
            )}
          </div>

          {/* Step 2: 6-Digit Email Verification Code Box */}
          {otpMode && otpSession ? (
            <div
              className="rounded-[11px] border p-3.5 space-y-2.5"
              style={{
                backgroundColor: "var(--gold-soft)",
                borderColor: "color-mix(in srgb, var(--gold-text) 30%, var(--border-subtle))",
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <KeyRound
                    className="h-4 w-4 shrink-0 mt-0.5"
                    style={{ color: "var(--gold-text)" }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div
                      className="text-xs font-bold leading-snug"
                      style={{ color: "var(--fg-primary)" }}
                    >
                      Verification code sent to {otpSession.maskedTo}
                    </div>
                    <div className="text-[11px] mt-0.5 num" style={{ color: "var(--fg-secondary)" }}>
                      {expiresLeftSec > 0
                        ? `Expires in ${formatCountdown(expiresLeftSec)}`
                        : "Code expired — click Resend code"}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy || resendLeftSec > 0}
                  onClick={() => void sendCode(reason.trim())}
                  className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2.5 text-[11px] shrink-0"
                >
                  {sendingCode
                    ? "Sending..."
                    : resendLeftSec > 0
                      ? `Resend (${resendLeftSec}s)`
                      : "Resend code"}
                </button>
              </div>

              <div>
                <label
                  htmlFor={otpFieldId}
                  className="block text-[11px] font-bold uppercase tracking-[0.09em] mb-1"
                  style={{ color: "var(--gold-text)" }}
                >
                  Enter 6-Digit Email Code *
                </label>
                <input
                  ref={otpInputRef}
                  id={otpFieldId}
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otpCode}
                  disabled={busy}
                  onChange={(e) => {
                    const next = e.target.value.replace(/\D/g, "").slice(0, 6);
                    setOtpCode(next);
                    if (error) setError(null);
                  }}
                  placeholder="000000"
                  aria-invalid={error ? "true" : undefined}
                  className="kac-input w-full text-center font-mono text-xl font-bold tracking-[0.35em] py-2"
                  style={{ backgroundColor: "var(--bg-surface)" }}
                />
              </div>
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="rounded-lg border px-3 py-2 flex items-center gap-2 text-xs font-semibold"
              style={{
                backgroundColor: "var(--danger-soft)",
                borderColor: "var(--status-unpaid-bd)",
                color: "var(--danger-fg)",
              }}
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}

          {/* Permanent Audit Trail Strip */}
          <div
            className="rounded-[9px] border px-3 py-2 flex items-start gap-2.5 text-[11.5px] leading-snug"
            style={{
              backgroundColor: "var(--bg-subtle)",
              borderColor: "var(--border-subtle)",
              color: "var(--fg-muted)",
            }}
          >
            <ShieldCheck
              className="h-4 w-4 shrink-0 mt-0.5"
              style={{ color: "var(--gold-text)" }}
              aria-hidden="true"
            />
            <span>
              {otpMode
                ? "The owner will receive this car's details and reason by email. Once verified, it is logged permanently under "
                : "Reason, exact Bangladesh date & time, and vehicle info are recorded permanently under "}
              <strong style={{ color: "var(--fg-primary)" }}>Reports → Removed Data</strong>.
            </span>
          </div>
        </div>

        {/* Recessed Action Footer */}
        <div
          className="px-5 py-3.5 border-t flex items-center justify-between gap-3"
          style={{
            backgroundColor: "var(--bg-subtle)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <span className="hidden sm:inline text-[11px]" style={{ color: "var(--fg-muted)" }}>
            Press <kbd className="font-semibold">Esc</kbd> to cancel
          </span>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="kac-btn kac-btn-secondary kac-btn-sm h-9 px-3.5"
            >
              Cancel
            </button>
            {otpMode && !otpSession ? (
              <button
                type="submit"
                disabled={busy}
                className="kac-btn kac-btn-primary kac-btn-sm h-9 px-4 inline-flex items-center gap-1.5 font-semibold"
              >
                <PaperPlane className="h-3.5 w-3.5" aria-hidden="true" />
                {sendingCode ? "Sending Code..." : "Send Verification Code"}
              </button>
            ) : (
              <button
                type="submit"
                disabled={busy || (Boolean(otpMode) && otpCode.replace(/\D/g, "").length !== 6)}
                className="kac-btn kac-btn-sm h-9 px-4 text-white inline-flex items-center gap-1.5 font-semibold disabled:opacity-50"
                style={{
                  background: "linear-gradient(180deg, #dc2626 0%, #b91c1c 100%)",
                  borderColor: "#991b1b",
                  boxShadow:
                    "inset 0 1px 0 rgba(255, 255, 255, 0.2), 0 1px 2px rgba(153, 27, 27, 0.35)",
                }}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                {pending
                  ? "Removing..."
                  : otpMode
                    ? "Verify & Remove Row"
                    : confirmLabel}
              </button>
            )}
          </div>
        </div>
      </form>
    </dialog>
  );
}
