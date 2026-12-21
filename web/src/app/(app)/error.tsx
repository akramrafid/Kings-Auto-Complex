"use client";

import React from "react";
import { AlertCircle, RotateCcw } from "@/components/ui/icons";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="kac-sheet p-8 max-w-lg mx-auto my-12 text-center">
      <div
        className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border mb-4"
        style={{
          backgroundColor: "var(--danger-soft)",
          color: "var(--danger-fg)",
          borderColor: "var(--status-unpaid-bd)",
        }}
      >
        <AlertCircle className="h-5 w-5" />
      </div>
      <h1 className="text-lg font-bold">Something interrupted this screen</h1>
      <p className="mt-2 text-sm" style={{ color: "var(--fg-secondary)" }}>
        {error.message || "An unexpected error occurred while reading workshop data."}
      </p>
      <button type="button" onClick={reset} className="kac-btn kac-btn-primary mt-5">
        <RotateCcw className="h-4 w-4" />
        Try Again
      </button>
    </div>
  );
}
