"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "@/components/ui/icons";
import type { SalaryRecord } from "@/server/salary";
import { deleteSalaryAction } from "@/app/actions/salary";
import { formatDateDisplay } from "@/lib/dates";
import { formatTaka } from "@/lib/money";
import { StatusBadge } from "@/components/ui/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useReadOnly } from "@/components/layout/read-only-context";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

export function SalaryListClient({ items }: { items: SalaryRecord[] }) {
  const router = useRouter();
  const readOnly = useReadOnly();
  const { toast } = useToast();
  const [target, setTarget] = useState<SalaryRecord | null>(null);
  const [isPending, save] = useSave();

  const handleDelete = () => {
    if (!target) return;
    const id = target.salaryId;
    save(async () => {
      setTarget(null);
      const res = await deleteSalaryAction(id);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(`Deleted salary payment #${id}.`, "success");
      router.refresh();
    });
  };

  return (
    <>
      <div className="kac-sheet overflow-hidden">
        <div className="overflow-x-auto">
          <table className="kac-table">
            <thead>
              <tr>
                <th className="w-24">Salary ID</th>
                <th className="w-36">Date</th>
                <th>Staff Member</th>
                <th className="w-36 text-right">Amount</th>
                <th className="w-32">Status</th>
                {!readOnly ? <th className="w-36 text-right">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr>
                  <td colSpan={readOnly ? 5 : 6} className="py-12 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
                    No salary payments match this search.
                  </td>
                </tr>
              ) : (
                items.map((sal) => (
                  <tr key={sal.salaryId}>
                    <td className="font-mono text-xs" style={{ color: "var(--fg-muted)" }}>
                      #{sal.salaryId}
                    </td>
                    <td className="num text-xs whitespace-nowrap">
                      {formatDateDisplay(sal.salaryDate)}
                      {sal.period ? (
                        <div className="text-[11px] mt-0.5" style={{ color: "var(--fg-muted)" }}>
                          For {formatDateDisplay(sal.period.startDate)} – {formatDateDisplay(sal.period.endDate)}
                        </div>
                      ) : null}
                    </td>
                    <td className="font-medium">
                      <Link
                        href={`/salary/staff/${sal.staffId}`}
                        className="hover:underline"
                      >
                        {sal.staffName}
                      </Link>
                    </td>
                    <td className="text-right num font-semibold whitespace-nowrap">
                      {formatTaka(sal.amount)}
                    </td>
                    <td>
                      <StatusBadge
                        status={sal.paidStatus ? "paid" : "remaining"}
                        label={sal.paidStatus ? "Paid" : "Advance"}
                      />
                    </td>
                    {!readOnly ? (
                      <td className="text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            href={`/salary/${sal.salaryId}/edit`}
                            className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2"
                            aria-label={`Edit salary ${sal.salaryId}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => setTarget(sal)}
                            className="kac-btn kac-btn-danger kac-btn-sm py-1 px-2"
                            aria-label={`Delete salary ${sal.salaryId}`}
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
      </div>

      <ConfirmDialog
        open={Boolean(target)}
        title={target ? `Delete Salary Payment #${target.salaryId}?` : ""}
        description={
          target
            ? `Permanently delete ${formatTaka(target.amount)} paid to ${
                target.staffName
              } on ${formatDateDisplay(target.salaryDate)}?`
            : ""
        }
        confirmLabel="Delete Payment"
        pending={isPending}
        onConfirm={handleDelete}
        onCancel={() => setTarget(null)}
      />
    </>
  );
}
