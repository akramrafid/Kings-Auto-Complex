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
        className="kac-icon-plate kac-icon-plate-lg mx-auto mb-4"
        data-tone="danger"
        aria-hidden="true"
      >
        <AlertCircle className="h-5 w-5" />
      </div>
      <h1 className="text-lg font-bold">Something interrupted this screen</h1>
      <p className="mt-2 text-sm" style={{ color: "var(--fg-secondary)" }}>
        {error.message && !/sqlite|database|turso|libsql|enoent|DATABASE_PATH|TURSO_DATABASE_URL/i.test(error.message)
          ? error.message
          : "An unexpected error occurred while reading workshop data. Please try again."}
      </p>
      <button type="button" onClick={reset} className="kac-btn kac-btn-primary mt-5">
        <RotateCcw className="h-4 w-4" />
        Try Again
      </button>
    </div>
  );
}
