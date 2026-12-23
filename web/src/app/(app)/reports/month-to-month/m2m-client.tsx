"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Printer } from "@/components/ui/icons";
import { DateRangePicker } from "@/components/ui/calendar-range-select";
import type { MonthToMonthRow } from "@/server/reports";
import { saveReportRangeAction } from "@/app/actions/reports";
import { formatTaka, toDecimal } from "@/lib/money";
import { useReadOnly } from "@/components/layout/read-only-context";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

export function MonthToMonthClient({
  rows,
  grandProfit,
}: {
  rows: MonthToMonthRow[];
  grandProfit: string;
}) {
  const router = useRouter();
  const readOnly = useReadOnly();
  const { toast } = useToast();
  const [ranges, setRanges] = useState<Record<string, { startDate: string; endDate: string }>>(() =>
    Object.fromEntries(
      rows.map((r) => [r.key, { startDate: r.startDate, endDate: r.endDate }])
    )
  );
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [, save] = useSave();

  const handleSave = (row: MonthToMonthRow) => {
    const r = ranges[row.key];
    if (!r) return;
    if (r.startDate > r.endDate) {
      toast(`${row.name}: End date must be on or after start date.`, "error");
      return;
    }
    setBusyKey(row.key);
    save(async () => {
      setBusyKey(null);
      const res = await saveReportRangeAction({
        prefKey: `m2m_${row.key}`,
        startDate: r.startDate,
        endDate: r.endDate,
      });
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(`Saved date range for ${row.name}.`, "success");
      router.refresh();
    });
  };

  const grandDec = toDecimal(grandProfit);

  return (
    <div className="space-y-4">
      <div className="no-print flex justify-end">
        <button
          type="button"
          onClick={() => window.print()}
          className="kac-btn kac-btn-dark kac-btn-sm"
        >
          <Printer className="h-4 w-4" />
          Print A4 Statement
        </button>
      </div>

      <div className="kac-sheet overflow-hidden">
        <div className="overflow-x-auto">
          <table className="kac-table">
            <thead>
              <tr>
                <th className="w-24">Period</th>
                <th className="w-[18.75rem]">Date Range</th>
                {!readOnly ? <th className="no-print w-32">Action</th> : null}
                <th className="text-right">Sales</th>
                <th className="text-right">Dues Collected</th>
                <th className="text-right">Costs + Salary</th>
                <th className="text-right">Net Profit</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const r = ranges[row.key] ?? { startDate: row.startDate, endDate: row.endDate };
                const profitDec = toDecimal(row.profit);
                const outflow = toDecimal(row.costs).plus(toDecimal(row.salaries));
                return (
                  <tr key={row.key}>
                    <td className="font-bold">{row.name}</td>
                    <td>
                      {readOnly ? (
                        <span className="num text-xs">
                          {r.startDate} → {r.endDate}
                        </span>
                      ) : (
                        <DateRangePicker
                          startId={`m2m-s-${row.key}`}
                          endId={`m2m-e-${row.key}`}
                          startLabel={`${row.name} start date`}
                          endLabel={`${row.name} end date`}
                          srOnlyLabels
                          startValue={r.startDate}
                          endValue={r.endDate}
                          onStartChange={(nextStart) =>
                            setRanges((prev) => ({
                              ...prev,
                              [row.key]: {
                                ...(prev[row.key] ?? r),
                                startDate: nextStart,
                              },
                            }))
                          }
                          onEndChange={(nextEnd) =>
                            setRanges((prev) => ({
                              ...prev,
                              [row.key]: {
                                ...(prev[row.key] ?? r),
                                endDate: nextEnd,
                              },
                            }))
                          }
                          onRangeChange={(nextStart, nextEnd) =>
                            setRanges((prev) => ({
                              ...prev,
                              [row.key]: { startDate: nextStart, endDate: nextEnd },
                            }))
                          }
                          compact
                          className="flex-nowrap gap-1.5"
                        />
                      )}
                    </td>
                    {!readOnly ? (
                      <td className="no-print whitespace-nowrap">
                        <button
                          type="button"
                          disabled={busyKey === row.key}
                          onClick={() => handleSave(row)}
                          className="kac-btn kac-btn-secondary kac-btn-sm"
                        >
                          <Check className="h-3.5 w-3.5" />
                          {busyKey === row.key ? "Saving..." : "Set Range"}
                        </button>
                      </td>
                    ) : null}
                    <td className="text-right num text-xs whitespace-nowrap">{formatTaka(row.sales)}</td>
                    <td className="text-right num text-xs whitespace-nowrap" style={{ color: "var(--status-cash-fg)" }}>
                      {formatTaka(row.duesReceived)}
                    </td>
                    <td className="text-right num text-xs whitespace-nowrap" style={{ color: "var(--fg-secondary)" }}>
                      {formatTaka(outflow)}
                    </td>
                    <td
                      className="text-right num font-bold whitespace-nowrap"
                      style={{
                        color: profitDec.lt(0)
                          ? "var(--status-unpaid-fg)"
                          : "var(--status-cash-fg)",
                      }}
                    >
                      {formatTaka(row.profit)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2} />
                {!readOnly ? <td className="no-print" /> : null}
                <td colSpan={3} className="text-right text-base">
                  Grand Profit
                </td>
                <td
                  className="text-right num text-base"
                  style={{
                    color: grandDec.lt(0)
                      ? "var(--status-unpaid-fg)"
                      : "var(--status-cash-fg)",
                  }}
                >
                  {formatTaka(grandProfit)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
