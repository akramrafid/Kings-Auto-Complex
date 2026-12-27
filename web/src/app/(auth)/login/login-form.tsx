"use client";

import React, { useActionState, useState } from "react";
import { AlertCircle, Eye, EyeOff } from "@/components/ui/icons";
import { loginAction, type LoginActionState } from "@/app/actions/auth";

const INITIAL_STATE: LoginActionState = { error: null };

export function LoginForm({
  nextPath,
  hasOwner = true,
}: {
  nextPath?: string;
  hasOwner?: boolean;
}) {
  const [state, formAction, pending] = useActionState(loginAction, INITIAL_STATE);
  const [showPassword, setShowPassword] = useState(false);
  const [showResetHelp, setShowResetHelp] = useState(!hasOwner);

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        const field = e.currentTarget.elements.namedItem("touchOnly");
        if (field instanceof HTMLInputElement) {
          field.value = window.matchMedia("(pointer: coarse) and (hover: none)").matches ? "1" : "";
        }
      }}
      className="space-y-4"
    >
      <input type="hidden" name="touchOnly" defaultValue="" />
      {nextPath ? <input type="hidden" name="next" value={nextPath} /> : null}

      {state.error ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[8px] border px-3 py-2.5 text-xs sm:text-sm font-medium"
          style={{
            backgroundColor: "var(--status-unpaid-bg)",
            color: "var(--status-unpaid-fg)",
            borderColor: "var(--status-unpaid-bd)",
          }}
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{state.error}</span>
        </div>
      ) : null}

      <div>
        <label
          htmlFor="username"
          className="block text-xs font-medium mb-1.5"
          style={{ color: "var(--fg-secondary)" }}
        >
          Username
        </label>
        <input
          id="username"
          name="username"
          type="text"
          autoComplete="username"
          required
          placeholder="Enter your username"
          className="kac-login-input"
        />
      </div>

      <div>
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <label
            htmlFor="password"
            className="block text-xs font-medium"
            style={{ color: "var(--fg-secondary)" }}
          >
            Password
          </label>
          <button
            type="button"
            onClick={() => setShowResetHelp((prev) => !prev)}
            className="text-[11.5px] font-medium hover:underline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] rounded-sm"
            style={{ color: "var(--fg-muted)" }}
          >
            Forgot password?
          </button>
        </div>
        <div className="relative">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            placeholder="Enter your password"
            className="kac-login-input pr-11"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? "Hide characters" : "Show characters"}
            aria-pressed={showPassword}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 inline-flex items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
            style={{ color: "var(--fg-muted)" }}
          >
            {showPassword ? (
              <Eye className="h-4 w-4" aria-hidden="true" />
            ) : (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {showResetHelp ? (
          <p
            className="mt-2 rounded-[8px] border px-3 py-2 text-xs leading-relaxed"
            style={{
              backgroundColor: "var(--bg-subtle)",
              borderColor: "var(--border-subtle)",
              color: "var(--fg-secondary)",
            }}
          >
            {hasOwner
              ? "To reset your password, Contact The Developer."
              : "No account yet. Contact The Developer."}
          </p>
        ) : null}
      </div>

      <div className="pt-2">
        <button type="submit" disabled={pending} className="kac-login-cta">
          {pending ? "Signing in..." : "Sign in"}
        </button>
      </div>
    </form>
  );
}
