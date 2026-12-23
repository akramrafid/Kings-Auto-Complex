"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "@/components/ui/icons";
import type { ExpenseRecord } from "@/server/expenses";
import { deleteExpenseAction } from "@/app/actions/expenses";
import { pruneDeletedExpenseFromSheet } from "@/lib/expense-sheet";
import { formatDateDisplay } from "@/lib/dates";
import { formatTaka } from "@/lib/money";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useReadOnly } from "@/components/layout/read-only-context";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

export function ExpensesTableClient({ items }: { items: ExpenseRecord[] }) {
  const router = useRouter();
  const readOnly = useReadOnly();
  const { toast } = useToast();
  const [target, setTarget] = useState<ExpenseRecord | null>(null);
  const [isPending, save] = useSave();

  const handleDelete = () => {
    if (!target) return;
    const id = target.costId;
    save(async () => {
      setTarget(null);
      const res = await deleteExpenseAction(id);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      pruneDeletedExpenseFromSheet(id);
      toast(`Deleted expense #${id}.`, "success");
      router.refresh();
    });
  };

  return (
    <>
      <div className="overflow-x-auto">
        <table className="kac-table">
          <thead>
            <tr>
              <th className="w-24">Cost ID</th>
              <th className="w-36">Date</th>
              <th>Description</th>
              <th className="w-36 text-right">Amount</th>
              {!readOnly ? <th className="no-print w-36 text-right">Actions</th> : null}
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={readOnly ? 4 : 5} className="py-10 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
                  No expenses recorded for this selection.
                </td>
              </tr>
            ) : (
              items.map((cost) => (
                <tr key={cost.costId}>
                  <td className="font-mono text-xs" style={{ color: "var(--fg-muted)" }}>
                    #{cost.costId}
                  </td>
                  <td className="num text-xs whitespace-nowrap">
                    {formatDateDisplay(cost.costDate)}
                  </td>
                  <td className="font-medium">
                    {cost.costName || (
                      <span className="italic text-xs" style={{ color: "var(--fg-muted)" }}>
                        Unnamed expense
                      </span>
                    )}
                  </td>
                  <td className="text-right num font-semibold whitespace-nowrap">
                    {formatTaka(cost.costAmount)}
                  </td>
                  {!readOnly ? (
                    <td className="no-print text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          href={`/expenses/${cost.costId}/edit`}
                          className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2"
                          aria-label={`Edit expense ${cost.costId}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => setTarget(cost)}
                          className="kac-btn kac-btn-danger kac-btn-sm py-1 px-2"
                          aria-label={`Delete expense ${cost.costId}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={Boolean(target)}
        title={target ? `Delete Expense #${target.costId}?` : ""}
        description={
          target
            ? `Permanently delete "${target.costName || "Unnamed expense"}" (${formatTaka(
                target.costAmount
              )}) dated ${formatDateDisplay(target.costDate)}?`
            : ""
        }
        confirmLabel="Delete Expense"
        pending={isPending}
        onConfirm={handleDelete}
        onCancel={() => setTarget(null)}
      />
    </>
  );
}
