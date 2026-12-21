import React from "react";

type BadgeVariant =
  | "cash"
  | "bkash"
  | "nagad"
  | "card"
  | "unpaid"
  | "paid"
  | "remaining"
  | "archived"
  | "neutral";

const STYLES: Record<BadgeVariant, { bg: string; fg: string; bd: string; label: string }> = {
  cash: {
    bg: "var(--status-cash-bg)",
    fg: "var(--status-cash-fg)",
    bd: "var(--status-cash-bd)",
    label: "Cash",
  },
  bkash: {
    bg: "var(--status-bkash-bg)",
    fg: "var(--status-bkash-fg)",
    bd: "var(--status-bkash-bd)",
    label: "bKash",
  },
  nagad: {
    bg: "var(--status-nagad-bg)",
    fg: "var(--status-nagad-fg)",
    bd: "var(--status-nagad-bd)",
    label: "Nagad",
  },
  card: {
    bg: "var(--status-card-bg)",
    fg: "var(--status-card-fg)",
    bd: "var(--status-card-bd)",
    label: "Card",
  },
  unpaid: {
    bg: "var(--status-unpaid-bg)",
    fg: "var(--status-unpaid-fg)",
    bd: "var(--status-unpaid-bd)",
    label: "Unpaid",
  },
  paid: {
    bg: "var(--status-cash-bg)",
    fg: "var(--status-cash-fg)",
    bd: "var(--status-cash-bd)",
    label: "Paid",
  },
  remaining: {
    bg: "var(--status-nagad-bg)",
    fg: "var(--status-nagad-fg)",
    bd: "var(--status-nagad-bd)",
    label: "Remaining",
  },
  archived: {
    bg: "var(--bg-subtle)",
    fg: "var(--fg-muted)",
    bd: "var(--border-strong)",
    label: "Inactive",
  },
  neutral: {
    bg: "var(--bg-subtle)",
    fg: "var(--fg-secondary)",
    bd: "var(--border-subtle)",
    label: "Info",
  },
};

export function StatusBadge({
  status,
  label,
}: {
  status: string;
  label?: string;
}) {
  const key = (status.toLowerCase() in STYLES ? status.toLowerCase() : "neutral") as BadgeVariant;
  const token = STYLES[key];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-semibold border whitespace-nowrap"
      style={{
        backgroundColor: token.bg,
        color: token.fg,
        borderColor: token.bd,
      }}
    >
      <span
        className="h-1.5 w-1.5 rounded-full shrink-0"
        style={{ backgroundColor: token.fg }}
        aria-hidden="true"
      />
      {label ?? token.label}
    </span>
  );
}
