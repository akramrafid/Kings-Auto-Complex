"use client";

import React, { useActionState } from "react";
import { Lock, User, AlertCircle, ArrowRight } from "lucide-react";
import { loginAction, type LoginActionState } from "@/app/actions/auth";

const INITIAL_STATE: LoginActionState = { error: null };

export function LoginForm({ nextPath }: { nextPath?: string }) {
  const [state, formAction, pending] = useActionState(loginAction, INITIAL_STATE);

  return (
    <form action={formAction} className="space-y-4">
      {nextPath ? <input type="hidden" name="next" value={nextPath} /> : null}

      {state.error ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border px-3.5 py-2.5 text-sm font-medium"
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
          className="block text-xs font-semibold uppercase tracking-wider mb-1.5"
          style={{ color: "var(--fg-secondary)" }}
        >
          Username
        </label>
        <div className="relative">
          <User
            className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: "var(--fg-muted)" }}
            aria-hidden="true"
          />
          <input
            id="username"
            name="username"
            type="text"
            autoComplete="username"
            required
            placeholder="Enter username"
            className="kac-input pl-9"
          />
        </div>
      </div>

      <div>
        <label
          htmlFor="password"
          className="block text-xs font-semibold uppercase tracking-wider mb-1.5"
          style={{ color: "var(--fg-secondary)" }}
        >
          Password
        </label>
        <div className="relative">
          <Lock
            className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: "var(--fg-muted)" }}
            aria-hidden="true"
          />
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            placeholder="Enter password"
            className="kac-input pl-9"
          />
        </div>
      </div>

      <button
        type="submit"
        disabled={pending}
        className="kac-btn kac-btn-primary w-full py-2.5 text-sm"
      >
        <span>{pending ? "Signing in..." : "Sign in to Counter"}</span>
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </form>
  );
}
