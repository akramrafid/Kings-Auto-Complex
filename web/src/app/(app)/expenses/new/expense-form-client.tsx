"use client";

import React, { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Decimal from "decimal.js";
import { Plus, Trash2, Check } from "lucide-react";
import { formatTaka, toDecimal } from "@/lib/money";
import { createExpensesAction } from "@/app/actions/expenses";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";

interface ExpenseRow {
  uid: number;
  costName: string;
  costAmount: string;
}

export function NewExpenseClient({ today }: { today: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const uidRef = useRef(2);
  const [costDate, setCostDate] = useState(today);
  const [rows, setRows] = useState<ExpenseRow[]>([{ uid: 1, costName: "", costAmount: "" }]);
  const [dirty, setDirty] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = "You have unsaved expense entries.";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const grandTotal = useMemo(
    () => rows.reduce((acc, r) => acc.plus(toDecimal(r.costAmount)), new Decimal(0)),
    [rows]
  );

  const addRow = () => {
    const uid = uidRef.current++;
    setRows((prev) => [...prev, { uid, costName: "", costAmount: "" }]);
    setDirty(true);
    window.setTimeout(() => document.getElementById(`exp-name-${uid}`)?.focus(), 10);
  };

  const validateAndConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!costDate) {
      toast("Select an expense date.", "error");
      return;
    }
    const invalid = rows.some((r) => toDecimal(r.costAmount).lte(0));
    if (invalid) {
      toast("Every expense row requires an amount greater than ৳ 0.00.", "error");
      return;
    }
    setConfirmOpen(true);
  };

  const handleSave = () => {
    startTransition(async () => {
      const res = await createExpensesAction({
        costDate,
        rows: rows.map((r) => ({
          costName: r.costName,
          costAmount: Number(toDecimal(r.costAmount).toFixed(2)),
        })),
      });
      setConfirmOpen(false);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      setDirty(false);
      toast(`Saved ${res.count} expense entry(s) totaling ${formatTaka(grandTotal)}.`, "success");
      router.push("/expenses?tab=today");
    });
  };

  return (
    <form onSubmit={validateAndConfirm} className="space-y-4 max-w-3xl">
      <div className="kac-sheet p-4 flex flex-wrap items-end gap-4">
        <div>
          <label
            htmlFor="exp-date"
            className="block text-xs font-semibold uppercase tracking-wider mb-1"
            style={{ color: "var(--fg-secondary)" }}
          >
            Expense Date *
          </label>
          <input
            id="exp-date"
            type="date"
            value={costDate}
            onChange={(e) => {
              setCostDate(e.target.value);
              setDirty(true);
            }}
            required
            className="kac-input kac-input-compact num w-44"
          />
        </div>
      </div>

      <div className="kac-sheet overflow-hidden">
        <table className="kac-table">
          <thead>
            <tr>
              <th className="w-12 text-center">SL</th>
              <th>Expense Description (Optional)</th>
              <th className="w-40 text-right">Amount (৳) *</th>
              <th className="w-14 text-center" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, idx) => (
              <tr key={row.uid}>
                <td className="text-center font-mono text-xs" style={{ color: "var(--fg-muted)" }}>
                  {idx + 1}
                </td>
                <td>
                  <label htmlFor={`exp-name-${row.uid}`} className="sr-only">
                    Row {idx + 1} Expense Name
                  </label>
                  <input
                    id={`exp-name-${row.uid}`}
                    type="text"
                    value={row.costName}
                    onChange={(e) => {
                      setRows((prev) =>
                        prev.map((r) => (r.uid === row.uid ? { ...r, costName: e.target.value } : r))
                      );
                      setDirty(true);
                    }}
                    placeholder="e.g. Staff overtime, parts purchase, tea & snacks..."
                    className="kac-input kac-input-compact"
                  />
                </td>
                <td>
                  <label htmlFor={`exp-amt-${row.uid}`} className="sr-only">
                    Row {idx + 1} Amount
                  </label>
                  <input
                    id={`exp-amt-${row.uid}`}
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={row.costAmount}
                    onChange={(e) => {
                      setRows((prev) =>
                        prev.map((r) =>
                          r.uid === row.uid ? { ...r, costAmount: e.target.value } : r
                        )
                      );
                      setDirty(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && idx === rows.length - 1) {
                        e.preventDefault();
                        addRow();
                      }
                    }}
                    placeholder="0.00"
                    className="kac-input kac-input-compact num text-right font-semibold"
                  />
                </td>
                <td className="text-center">
                  <button
                    type="button"
                    disabled={rows.length <= 1}
                    onClick={() => {
                      setRows((prev) => prev.filter((r) => r.uid !== row.uid));
                      setDirty(true);
                    }}
                    aria-label={`Remove expense row ${idx + 1}`}
                    className="kac-btn kac-btn-danger kac-btn-sm p-1.5"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div
          className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 border-t"
          style={{
            backgroundColor: "var(--rail-bg)",
            color: "var(--rail-fg)",
            borderColor: "var(--rail-border)",
          }}
        >
          <button
            type="button"
            onClick={addRow}
            className="kac-btn kac-btn-sm"
            style={{
              backgroundColor: "var(--rail-hover)",
              color: "var(--rail-fg)",
              borderColor: "var(--rail-border)",
            }}
          >
            <Plus className="h-4 w-4" />
            Add Row
          </button>

          <div className="flex items-center gap-5 ml-auto">
            <div aria-live="polite" className="text-right">
              <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--gold-fill)" }}>
                Grand Total
              </div>
              <div className="num text-xl font-bold">{formatTaka(grandTotal)}</div>
            </div>
            <button type="submit" disabled={isPending} className="kac-btn kac-btn-primary">
              <Check className="h-4 w-4" />
              Confirm &amp; Save
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        variant="primary"
        title="Confirm Expense Entry?"
        description={`Save ${rows.length} expense row(s) dated ${costDate} totaling ${formatTaka(
          grandTotal
        )}?`}
        confirmLabel="Save Expenses"
        pending={isPending}
        onConfirm={handleSave}
        onCancel={() => setConfirmOpen(false)}
      />
    </form>
  );
}
