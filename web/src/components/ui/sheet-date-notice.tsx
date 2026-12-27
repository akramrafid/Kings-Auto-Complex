import React from "react";
import { AlertTriangle } from "@/components/ui/icons";
import { formatDateDisplay } from "@/lib/dates";

/** Shown on an open counter sheet that isn't dated today, for example one left open overnight. */
export function SheetDateNotice({
  date,
  today,
  hasCounted,
  onUseToday,
}: {
  date: string;
  today: string;
  /** Rows already counted on the sheet's date: they belong to that day, so they aren't moved from here. */
  hasCounted: boolean;
  onUseToday: () => void;
}) {
  if (!date || date === today) return null;
  return (
    <div
      role="status"
      className="rounded-lg border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm font-semibold"
      style={{
        backgroundColor: "var(--danger-soft)",
        borderColor: "var(--status-unpaid-bd)",
        color: "var(--danger-fg)",
      }}
    >
      <span className="flex items-start gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          This sheet is dated {formatDateDisplay(date)}, but today is {formatDateDisplay(today)}.{" "}
          {hasCounted
            ? `Confirm & Save it first. New rows added here count on ${formatDateDisplay(date)}.`
            : `Rows added here will count on ${formatDateDisplay(date)}.`}
        </span>
      </span>
      {hasCounted ? null : (
        <button type="button" onClick={onUseToday} className="kac-btn kac-btn-secondary kac-btn-sm">
          Change to today
        </button>
      )}
    </div>
  );
}
