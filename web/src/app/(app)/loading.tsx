import React from "react";

export default function AppLoading() {
  return (
    <div className="space-y-5 animate-pulse" aria-busy="true" aria-label="Loading workspace">
      {/* Executive Obsidian Header Skeleton */}
      <div
        className="rounded-xl border overflow-hidden"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div
          className="px-6 py-4 flex items-center justify-between border-b"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-3">
            <div className="h-6 w-52 rounded-md bg-[var(--bg-subtle)]" />
            <div className="h-5 w-32 rounded-full bg-[var(--bg-subtle)]" />
          </div>
          <div className="h-8 w-36 rounded-lg bg-[var(--bg-subtle)]" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 divide-x divide-[var(--border-subtle)]">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="p-5 space-y-2">
              <div className="h-3 w-20 rounded bg-[var(--bg-subtle)]" />
              <div className="h-7 w-28 rounded bg-[var(--bg-subtle)]" />
            </div>
          ))}
        </div>
      </div>

      {/* Main Content Grid Skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div
          className="lg:col-span-2 h-72 rounded-xl border p-5 space-y-4"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="h-5 w-48 rounded bg-[var(--bg-subtle)]" />
          <div className="h-52 rounded-lg bg-[var(--bg-subtle)]" />
        </div>
        <div
          className="h-72 rounded-xl border p-5 space-y-3"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="h-5 w-36 rounded bg-[var(--bg-subtle)]" />
          <div className="h-14 rounded-lg bg-[var(--bg-subtle)]" />
          <div className="h-14 rounded-lg bg-[var(--bg-subtle)]" />
          <div className="h-14 rounded-lg bg-[var(--bg-subtle)]" />
        </div>
      </div>
    </div>
  );
}
