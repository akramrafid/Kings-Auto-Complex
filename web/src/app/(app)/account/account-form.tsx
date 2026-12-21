"use client";

import React, { useActionState } from "react";
import { CheckCircle2, AlertCircle, ShieldCheck } from "@/components/ui/icons";
import { changePasswordAction, type PasswordActionState } from "@/app/actions/auth";

const INITIAL: PasswordActionState = { ok: false, message: null };

export function ChangePasswordForm({ minLength }: { minLength: number }) {
  const [state, action, pending] = useActionState(changePasswordAction, INITIAL);

  return (
    <form action={action} className="space-y-4">
      {state.message ? (
        <div
          role={state.ok ? "status" : "alert"}
          className="flex items-start gap-2.5 rounded-md border px-3.5 py-2.5 text-sm font-medium"
          style={{
            backgroundColor: state.ok ? "var(--status-cash-bg)" : "var(--status-unpaid-bg)",
            color: state.ok ? "var(--status-cash-fg)" : "var(--status-unpaid-fg)",
            borderColor: state.ok ? "var(--status-cash-bd)" : "var(--status-unpaid-bd)",
          }}
        >
          {state.ok ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          )}
          <span>{state.message}</span>
        </div>
      ) : null}

      <div>
        <label htmlFor="currentPassword" className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: "var(--fg-secondary)" }}>
          Current Password
        </label>
        <input
          id="currentPassword"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          required
          className="kac-input"
        />
      </div>

      <div>
        <label htmlFor="newPassword" className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: "var(--fg-secondary)" }}>
          New Password
        </label>
        <input
          id="newPassword"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          minLength={minLength}
          required
          className="kac-input"
        />
      </div>

      <div>
        <label htmlFor="confirmPassword" className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: "var(--fg-secondary)" }}>
          Confirm New Password
        </label>
        <input
          id="confirmPassword"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          minLength={minLength}
          required
          className="kac-input"
        />
      </div>

      <button type="submit" disabled={pending} className="kac-btn kac-btn-primary">
        <ShieldCheck className="h-4 w-4" />
        {pending ? "Updating Password..." : "Update Password"}
      </button>
    </form>
  );
}
