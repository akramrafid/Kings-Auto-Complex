"use client";

import React, { useState } from "react";
import { StatusBadge } from "@/components/ui/status-badge";
import { ACCOUNT_PAY_HOLDERS } from "@/lib/constants";
import { formatDateDisplay, formatMonthName } from "@/lib/dates";
import { formatTaka, toDecimal } from "@/lib/money";
import type { PaymentsReceived, ReceivedPeriod } from "@/server/reports";

const PERIODS: Array<{ value: ReceivedPeriod; label: string }> = [
  { value: "daily", label: "Daily" },
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Yearly" },
];

const METHODS = [
  { value: "cash", label: "Cash" },
  { value: "bkash", label: "bKash" },
  { value: "card", label: "Card" },
  { value: "nagad", label: "Nagad" },
  { value: "account", label: "Accounts Pay" },
] as const;

export function PaymentsReceivedTable({
  today,
  received,
}: {
  today: string;
  received: Record<ReceivedPeriod, PaymentsReceived>;
}) {
  const [period, setPeriod] = useState<ReceivedPeriod>("daily");
  const totals = received[period];
  const year = today.slice(0, 4);
  const heading = {
    daily: `Payments Received Today (${formatDateDisplay(today)})`,
    monthly: `Payments Received This Month (${formatMonthName(today)} ${year})`,
    yearly: `Payments Received This Year (${year})`,
  }[period];

  return (
    <table className="kac-table">
      <thead>
        <tr>
          <th colSpan={2}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span aria-live="polite">{heading}</span>
              <span className="kac-tablist no-print" role="group" aria-label="Payments received period">
                {PERIODS.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    aria-pressed={period === p.value}
                    onClick={() => setPeriod(p.value)}
                    className="kac-tab py-1 px-2.5 text-xs normal-case tracking-normal cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </span>
            </div>
          </th>
        </tr>
      </thead>
      <tbody>
        {METHODS.map((method) => (
          <tr key={method.value}>
            <td>
              <StatusBadge status={method.value} label={method.label} />
              {method.value === "account" ? (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {ACCOUNT_PAY_HOLDERS.filter((h) => !toDecimal(totals.accountByHolder[h]).isZero()).map((holder) => (
                    <span
                      key={holder}
                      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold num"
                      style={{
                        backgroundColor: "var(--bg-subtle)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--fg-secondary)",
                      }}
                    >
                      {holder}:{" "}
                      <strong style={{ color: "var(--fg-primary)" }}>
                        {formatTaka(totals.accountByHolder[holder])}
                      </strong>
                    </span>
                  ))}
                </div>
              ) : null}
            </td>
            <td className="text-right num font-semibold align-top">{formatTaka(totals[method.value])}</td>
          </tr>
        ))}
        {toDecimal(totals.methodNotRecorded).gt(0) ? (
          <tr>
            <td>
              <StatusBadge status="due" label="Part paid on Due bills" />
            </td>
            <td className="text-right num font-semibold">{formatTaka(totals.methodNotRecorded)}</td>
          </tr>
        ) : null}
        <tr>
          <td className="font-bold">Total Received (Sales + Dues Collected)</td>
          <td className="text-right num text-base font-bold">{formatTaka(totals.totalReceived)}</td>
        </tr>
        <tr>
          <td>
            <StatusBadge status="unpaid" label="Unpaid (Without Due)" />
          </td>
          <td className="text-right num font-semibold">{formatTaka(totals.unpaid)}</td>
        </tr>
      </tbody>
    </table>
  );
}
