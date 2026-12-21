"use client";

import React, { useEffect, useRef, useState, useTransition } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { Calendar, Printer } from "@/components/ui/icons";
import { resolveDatePreset, type DatePreset } from "@/lib/dates";
import { saveReportRangeAction } from "@/app/actions/reports";

interface DateRangeBarProps {
  startDate: string;
  endDate: string;
  today: string;
  prefKey?: string;
  showPrint?: boolean;
  extraParams?: Record<string, string>;
}

const PRESETS: Array<{ id: DatePreset; label: string }> = [
  { id: "today", label: "Today" },
  { id: "this-month", label: "This Month" },
  { id: "last-month", label: "Last Month" },
  { id: "salary-period", label: "15th–14th" },
];

export function DateRangeBar({
  startDate,
  endDate,
  today,
  prefKey,
  showPrint = false,
  extraParams,
}: DateRangeBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // Print needs every row, not one page: load them all (?all=1), then open the print dialog.
  const showingAll = searchParams.get("all") === "1";
  const printWhenLoaded = useRef(false); // so Back or a reload doesn't reopen the dialog
  useEffect(() => {
    if (showingAll && printWhenLoaded.current) window.print();
    printWhenLoaded.current = false;
  }, [showingAll]);
  const print = () => {
    if (showingAll) return window.print();
    printWhenLoaded.current = true;
    const params = new URLSearchParams(searchParams.toString());
    params.set("all", "1");
    params.delete("page");
    if (extraParams) {
      for (const [k, v] of Object.entries(extraParams)) {
        params.set(k, v);
      }
    }
    router.push(`${pathname}?${params.toString()}`);
  };
  const rangeKey = `${startDate}|${endDate}`;
  const [syncedKey, setSyncedKey] = useState(rangeKey);
  const [start, setStart] = useState(startDate);
  const [end, setEnd] = useState(endDate);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (syncedKey !== rangeKey) {
    setSyncedKey(rangeKey);
    setStart(startDate);
    setEnd(endDate);
    setError(null);
  }

  const applyRange = (nextStart: string, nextEnd: string) => {
    if (!nextStart || !nextEnd) {
      setError("Select both start and end dates.");
      return;
    }
    if (nextStart > nextEnd) {
      setError("End date must be on or after start date.");
      return;
    }
    setError(null);
    setStart(nextStart);
    setEnd(nextEnd);

    startTransition(async () => {
      if (prefKey) {
        await saveReportRangeAction({ prefKey, startDate: nextStart, endDate: nextEnd });
      }
      const params = new URLSearchParams(searchParams.toString());
      params.set("start", nextStart);
      params.set("end", nextEnd);
      params.delete("all");
      params.delete("page");
      if (extraParams) {
        for (const [k, v] of Object.entries(extraParams)) {
          params.set(k, v);
        }
      }
      router.push(`${pathname}?${params.toString()}`);
    });
  };

  return (
    <div className="no-print kac-sheet p-3.5 mb-4">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          applyRange(start, end);
        }}
      >
        <div>
          <label
            htmlFor="range-start"
            className="block text-xs font-semibold mb-1"
            style={{ color: "var(--fg-secondary)" }}
          >
            Start Date
          </label>
          <input
            id="range-start"
            type="date"
            value={start}
            onChange={(e) => setStart(e.target.value)}
            required
            className="kac-input kac-input-compact num"
          />
        </div>

        <div>
          <label
            htmlFor="range-end"
            className="block text-xs font-semibold mb-1"
            style={{ color: "var(--fg-secondary)" }}
          >
            End Date
          </label>
          <input
            id="range-end"
            type="date"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            required
            className="kac-input kac-input-compact num"
          />
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="kac-btn kac-btn-primary kac-btn-sm h-9"
        >
          <Calendar className="h-3.5 w-3.5" />
          {isPending ? "Applying..." : "Apply Range"}
        </button>

        <div className="flex flex-wrap items-center gap-1.5 ml-auto">
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={isPending}
              onClick={() => {
                const resolved = resolveDatePreset(preset.id, today);
                applyRange(resolved.startDate, resolved.endDate);
              }}
              className="kac-btn kac-btn-secondary kac-btn-sm h-8 text-xs"
            >
              {preset.label}
            </button>
          ))}
          {showPrint ? (
            <button
              type="button"
              onClick={print}
              className="kac-btn kac-btn-dark kac-btn-sm h-8 text-xs"
            >
              <Printer className="h-3.5 w-3.5" />
              Print A4
            </button>
          ) : null}
        </div>
      </form>
      {error ? (
        <p role="alert" className="mt-2 text-xs font-medium" style={{ color: "var(--danger-fg)" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
