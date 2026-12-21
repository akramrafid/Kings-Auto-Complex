import React from "react";

export default function AppLoading() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading workspace">
      <div className="h-10 w-64 rounded bg-[var(--bg-subtle)]" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="h-28 rounded-lg bg-[var(--bg-subtle)]" />
        <div className="h-28 rounded-lg bg-[var(--bg-subtle)]" />
        <div className="h-28 rounded-lg bg-[var(--bg-subtle)]" />
      </div>
      <div className="h-72 rounded-lg bg-[var(--bg-subtle)]" />
    </div>
  );
}
