"use client";

import { useSave } from "@/lib/form-guards";
import React, { useEffect, useState } from "react";
import Decimal from "decimal.js";
import { Banknote } from "@/components/ui/icons";
import { formatTaka, toDecimal } from "@/lib/money";
import { createSalaryAction, updateSalaryAction } from "@/app/actions/salary";
import type { SalaryPeriodSummary } from "@/server/salary";
import { StatusBadge } from "@/components/ui/status-badge";
import { DatePickerField, DateRangePicker } from "@/components/ui/calendar-range-select";
import { PremiumSelect } from "@/components/ui/premium-select";
import { useToast } from "@/components/ui/toast";

interface StaffOption {
  staffId: number;
  staffName: string;
  monthlySalary: string;
}

export function SalaryPayFormClient({
  mode,
  salaryId,
  staff,
  initialStaffId,
  initialStartDate,
  initialEndDate,
  initialSalaryDate,
  initialAmount,
}: {
  mode: "create" | "edit";
  salaryId?: number;
  staff: StaffOption[];
  initialStaffId: number;
  initialStartDate: string;
  initialEndDate: string;
  initialSalaryDate: string;
  initialAmount?: string;
}) {
  const { toast } = useToast();
  const [staffId, setStaffId] = useState(String(initialStaffId));
  const [startDate, setStartDate] = useState(initialStartDate);
  const [endDate, setEndDate] = useState(initialEndDate);
  const [salaryDate, setSalaryDate] = useState(initialSalaryDate);
  const [amount, setAmount] = useState(initialAmount ?? "");
  const [summary, setSummary] = useState<SalaryPeriodSummary | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const [isPending, save] = useSave();
  const requestKey =
    staffId && startDate && endDate && startDate <= endDate
      ? `${staffId}|${startDate}|${endDate}|${mode === "edit" ? salaryId ?? "" : ""}`
      : "";
  const loadingInfo = Boolean(requestKey) && loadedKey !== requestKey;

  useEffect(() => {
    if (!requestKey) return;
    const controller = new AbortController();
    const excludeQuery = mode === "edit" && salaryId ? `&exclude_salary_id=${salaryId}` : "";
    fetch(
      `/api/salary/${encodeURIComponent(staffId)}?start_date=${encodeURIComponent(
        startDate
      )}&end_date=${encodeURIComponent(endDate)}${excludeQuery}`,
      { signal: controller.signal }
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: SalaryPeriodSummary | null) => {
        setSummary(data);
        setLoadedKey(requestKey);
      })
      .catch(() => {
        // aborted
      });
    return () => controller.abort();
  }, [requestKey, staffId, startDate, endDate, mode, salaryId]);

  const payDec = Decimal.max(0, toDecimal(amount));
  const baseTotal = summary ? toDecimal(summary.monthlySalary) : new Decimal(0);
  const baseReceived = summary ? toDecimal(summary.received) : new Decimal(0);
  const projectedAdvance = baseReceived.plus(payDec);
  const projectedRemaining = baseTotal.minus(projectedAdvance);
  const projectedPaid = summary ? projectedAdvance.gte(baseTotal) : false;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (payDec.lte(0)) {
      toast("Enter a salary amount greater than ৳ 0.00.", "error");
      return;
    }
    save(async () => {
      const payload = {
        staffId: Number(staffId),
        salaryDate,
        startDate,
        endDate,
        amount: Number(payDec.toFixed(2)),
      };
      const res =
        mode === "edit" && salaryId
          ? await updateSalaryAction(salaryId, payload)
          : await createSalaryAction(payload);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(
        mode === "edit"
          ? `Salary payment #${salaryId} updated (${res.paidStatus ? "Paid" : "Partial/Advance"}).`
          : `Salary payment of ${formatTaka(payDec)} recorded.`,
        "success"
      );
      return "/salary";
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5 max-w-3xl">
      <div className="kac-sheet p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="sm:col-span-2">
          <label
            htmlFor="sal-staff"
            className="block text-xs font-semibold uppercase tracking-wider mb-1"
            style={{ color: "var(--fg-secondary)" }}
          >
            Staff Member *
          </label>
          <PremiumSelect
            id="sal-staff"
            value={staffId}
            disabled={mode === "edit"}
            searchable
            searchPlaceholder="Search staff member..."
            placeholder="Select staff member"
            minMenuWidth={280}
            options={staff.map((s) => ({
              value: String(s.staffId),
              label: s.staffName,
              meta: formatTaka(s.monthlySalary),
              leading: (
                <span
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold shrink-0"
                  style={{
                    backgroundColor: "var(--gold-soft)",
                    color: "var(--gold-text)",
                    border: "1px solid var(--border-subtle)",
                  }}
                  aria-hidden="true"
                >
                  {(s.staffName.trim()[0] ?? "S").toUpperCase()}
                </span>
              ),
            }))}
            onChange={setStaffId}
          />
        </div>

        <div>
          <label
            htmlFor="sal-date"
            className="block text-xs font-semibold uppercase tracking-wider mb-1"
            style={{ color: "var(--fg-secondary)" }}
          >
            Payment Date *
          </label>
          <DatePickerField
            id="sal-date"
            value={salaryDate}
            onChange={setSalaryDate}
            required
          />
        </div>

        <div>
          <label
            htmlFor="sal-amount"
            className="block text-xs font-semibold uppercase tracking-wider mb-1"
            style={{ color: "var(--fg-secondary)" }}
          >
            Amount to Pay (৳) *
          </label>
          <input
            id="sal-amount"
            type="number"
            min="0.01"
            step="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            className="kac-input num text-right font-bold"
          />
        </div>

        <div className="sm:col-span-4">
          <DateRangePicker
            layout="grid"
            startId="sal-start"
            endId="sal-end"
            startLabel="Payroll Period Start (Default 15th) *"
            endLabel="Payroll Period End (Default 14th) *"
            startValue={startDate}
            endValue={endDate}
            onStartChange={setStartDate}
            onEndChange={setEndDate}
            onRangeChange={(nextStart, nextEnd) => {
              setStartDate(nextStart);
              setEndDate(nextEnd);
            }}
            labelClassName="text-xs font-semibold uppercase tracking-wider"
            required
          />
        </div>
      </div>

      {/* Live Payroll Calculation Ledger */}
      <div className="kac-sheet overflow-hidden">
        <div
          className="px-4 py-3 border-b flex items-center justify-between"
          style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
        >
          <span className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--fg-secondary)" }}>
            Live Period Balance {loadingInfo ? "(Updating...)" : ""}
          </span>
          {summary ? (
            <StatusBadge
              status={projectedPaid ? "paid" : "remaining"}
              label={projectedPaid ? "Will Mark Paid" : "Advance / Partial"}
            />
          ) : null}
        </div>
        <table className="kac-table" aria-live="polite">
          <thead>
            <tr>
              <th>Monthly Salary</th>
              <th className="text-right">Already Paid in Period</th>
              <th className="text-right">After This Payment</th>
              <th className="text-right">Remaining Balance</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="num font-semibold text-base">
                {summary ? formatTaka(summary.monthlySalary) : "—"}
              </td>
              <td className="text-right num">
                {summary ? formatTaka(summary.received) : "—"}
              </td>
              <td className="text-right num font-bold" style={{ color: "var(--gold-text)" }}>
                {summary ? formatTaka(projectedAdvance) : "—"}
              </td>
              <td
                className="text-right num font-bold"
                style={{
                  color: projectedRemaining.gt(0)
                    ? "var(--status-unpaid-fg)"
                    : "var(--status-cash-fg)",
                }}
              >
                {summary ? formatTaka(projectedRemaining) : "—"}
              </td>
            </tr>
          </tbody>
        </table>

        <div
          className="px-5 py-3.5 border-t flex items-center justify-between gap-3"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <button
            type="button"
            onClick={() => {
              if (summary && toDecimal(summary.remaining).gt(0)) {
                setAmount(toDecimal(summary.remaining).toFixed(2));
              }
            }}
            disabled={!summary || toDecimal(summary.remaining).lte(0)}
            className="kac-btn kac-btn-secondary kac-btn-sm"
          >
            Fill Remaining ({summary ? formatTaka(Decimal.max(0, toDecimal(summary.remaining))) : "৳ 0.00"})
          </button>

          <button type="submit" disabled={isPending} className="kac-btn kac-btn-primary">
            <Banknote className="h-4 w-4" />
            {isPending
              ? "Recording..."
              : mode === "edit"
                ? "Update Salary Payment"
                : "Record Salary Payment"}
          </button>
        </div>
      </div>
    </form>
  );
}
