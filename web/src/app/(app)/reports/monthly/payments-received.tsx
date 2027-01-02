"use client";

import React, { useState, useTransition } from "react";
import { getPaymentsReceivedRangeAction } from "@/app/actions/reports";
import { DateRangePicker } from "@/components/ui/calendar-range-select";
import { Calendar } from "@/components/ui/icons";
import { StatusBadge } from "@/components/ui/status-badge";
import { ACCOUNT_PAY_HOLDERS } from "@/lib/constants";
import { formatDateDisplay, formatMonthName, isValidIsoDate } from "@/lib/dates";
import { formatTaka, toDecimal } from "@/lib/money";
import type { PaymentsReceived, ReceivedPeriod } from "@/server/reports";

type ActiveTab = ReceivedPeriod | "custom";

const PERIODS: Array<{ value: ActiveTab; label: string }> = [
  { value: "daily", label: "Daily" },
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Yearly" },
  { value: "custom", label: "Custom" },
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
  initialCustomStart,
  initialCustomEnd,
  initialCustomReceived,
}: {
  today: string;
  received: Record<ReceivedPeriod, PaymentsReceived>;
  initialCustomStart: string;
  initialCustomEnd: string;
  initialCustomReceived: PaymentsReceived;
}) {
  const [period, setPeriod] = useState<ActiveTab>("daily");
  const baseKey = `${initialCustomStart}|${initialCustomEnd}`;
  const [syncedKey, setSyncedKey] = useState(baseKey);
  const [customStart, setCustomStart] = useState(initialCustomStart);
  const [customEnd, setCustomEnd] = useState(initialCustomEnd);
  const [appliedRange, setAppliedRange] = useState({
    start: initialCustomStart,
    end: initialCustomEnd,
  });
  const [customReceived, setCustomReceived] = useState<PaymentsReceived>(initialCustomReceived);
  const [customError, setCustomError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (syncedKey !== baseKey) {
    setSyncedKey(baseKey);
    setCustomStart(initialCustomStart);
    setCustomEnd(initialCustomEnd);
    setAppliedRange({ start: initialCustomStart, end: initialCustomEnd });
    setCustomReceived(initialCustomReceived);
    setCustomError(null);
  }

  const applyCustomRange = (nextStart: string, nextEnd: string) => {
    if (!isValidIsoDate(nextStart) || !isValidIsoDate(nextEnd)) {
      setCustomError("Select valid start and end dates.");
      return;
    }
    if (nextStart > nextEnd) {
      setCustomError("End date must be on or after start date.");
      return;
    }
    setCustomError(null);
    setCustomStart(nextStart);
    setCustomEnd(nextEnd);
    startTransition(async () => {
      try {
        const res = await getPaymentsReceivedRangeAction({
          startDate: nextStart,
          endDate: nextEnd,
        });
        if (!res.ok) {
          setCustomError(res.error);
          return;
        }
        setAppliedRange({ start: nextStart, end: nextEnd });
        setCustomReceived(res.data);
      } catch {
        setCustomError("Could not load payments for this date range. Try again.");
      }
    });
  };

  const totals = period === "custom" ? customReceived : received[period];
  const year = today.slice(0, 4);
  const customRangeLabel =
    appliedRange.start === appliedRange.end
      ? formatDateDisplay(appliedRange.start)
      : `${formatDateDisplay(appliedRange.start)} – ${formatDateDisplay(appliedRange.end)}`;

  const heading = {
    daily: `Payments Received Today (${formatDateDisplay(today)})`,
    monthly: `Payments Received This Month (${formatMonthName(today)} ${year})`,
    yearly: `Payments Received This Year (${year})`,
    custom: `Payments Received (${customRangeLabel})`,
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
                    className="kac-tab py-1 px-2.5 text-xs normal-case tracking-normal cursor-pointer inline-flex items-center gap-1"
                  >
                    {p.value === "custom" ? (
                      <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
                    ) : null}
                    {p.label}
                  </button>
                ))}
              </span>
            </div>
          </th>
        </tr>
      </thead>
      <tbody className={isPending ? "opacity-60 transition-opacity" : "transition-opacity"}>
        {period === "custom" ? (
          <tr className="no-print" style={{ backgroundColor: "var(--bg-subtle)" }}>
            <td colSpan={2} className="py-3">
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  applyCustomRange(customStart, customEnd);
                }}
              >
                <DateRangePicker
                  startId="payments-custom-start"
                  endId="payments-custom-end"
                  startLabel="From Date"
                  endLabel="To Date"
                  startValue={customStart}
                  endValue={customEnd}
                  onStartChange={(val) => {
                    setCustomStart(val);
                    if (customError) setCustomError(null);
                  }}
                  onEndChange={(val) => {
                    setCustomEnd(val);
                    if (customError) setCustomError(null);
                  }}
                  onRangeChange={(nextStart, nextEnd) => {
                    setCustomStart(nextStart);
                    setCustomEnd(nextEnd);
                    if (customError) setCustomError(null);
                  }}
                  onApply={(nextStart, nextEnd) => applyCustomRange(nextStart, nextEnd)}
                  applyLabel="Show Totals"
                  required
                  compact
                />
                <button
                  type="submit"
                  disabled={isPending}
                  className="kac-btn kac-btn-primary kac-btn-sm h-9 px-3 text-xs shrink-0"
                >
                  {isPending ? "Loading..." : "Apply"}
                </button>
              </form>
              {customError ? (
                <p
                  role="alert"
                  className="mt-1.5 text-xs font-medium"
                  style={{ color: "var(--danger-fg)" }}
                >
                  {customError}
                </p>
              ) : null}
            </td>
          </tr>
        ) : null}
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
              <StatusBadge status="due" label="Part paid on Due / Unpaid bills" />
            </td>
            <td className="text-right num font-semibold">{formatTaka(totals.methodNotRecorded)}</td>
          </tr>
        ) : null}
        <tr>
          <td className="font-bold">Total Received (Sales + Dues Collected)</td>
          <td className="text-right num text-base font-bold">{formatTaka(totals.totalReceived)}</td>
        </tr>
      </tbody>
    </table>
  );
}
