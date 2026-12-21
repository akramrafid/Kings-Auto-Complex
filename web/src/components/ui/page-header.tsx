import React from "react";

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

export function PageHeader({ title, subtitle, actions }: PageHeaderProps) {
  return (
    <div
      className="no-print flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between pb-4 mb-5 border-b"
      style={{ borderColor: "var(--border-subtle)" }}
    >
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-balance leading-tight">{title}</h1>
        {subtitle ? (
          <p className="mt-1 text-sm" style={{ color: "var(--fg-secondary)" }}>
            {subtitle}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div> : null}
    </div>
  );
}
