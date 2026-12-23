"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, Trash2 } from "@/components/ui/icons";
import type { JobcardSummary } from "@/server/jobcards";
import { deleteJobcardAction } from "@/app/actions/jobcards";
import { formatDateDisplay } from "@/lib/dates";
import { formatTaka } from "@/lib/money";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useReadOnly } from "@/components/layout/read-only-context";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

export function JobcardListClient({ items }: { items: JobcardSummary[] }) {
  const router = useRouter();
  const readOnly = useReadOnly();
  const { toast } = useToast();
  const [target, setTarget] = useState<JobcardSummary | null>(null);
  const [isPending, save] = useSave();

  const handleDelete = () => {
    if (!target) return;
    const orderId = target.orderId;
    save(async () => {
      setTarget(null);
      const res = await deleteJobcardAction(orderId);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(`Deleted Job Card #${orderId}.`, "success");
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
                <th>Order ID</th>
                <th>Date</th>
                <th>Customer Name</th>
                <th>Phone</th>
                <th>Vehicle / Reg</th>
                <th className="text-right">Labor Total</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
                    No job cards recorded yet. Create a new job card when a vehicle enters the workshop bay.
                  </td>
                </tr>
              ) : (
                items.map((jc) => (
                  <tr key={jc.orderId}>
                    <td className="font-mono font-bold">#{jc.orderId}</td>
                    <td className="num text-xs">{formatDateDisplay(jc.orderDate)}</td>
                    <td className="font-medium">{jc.customerName || "—"}</td>
                    <td className="font-mono text-xs">{jc.customerPhone || "—"}</td>
                    <td className="text-xs">
                      <span>{jc.vehicle || "—"}</span>
                      {jc.reg ? (
                        <span className="ml-1.5 font-mono" style={{ color: "var(--fg-muted)" }}>
                          ({jc.reg})
                        </span>
                      ) : null}
                    </td>
                    <td className="text-right num font-semibold">{formatTaka(jc.laborTotal)}</td>
                    <td className="text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          href={`/job-cards/${jc.orderId}`}
                          className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2.5"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View / Print
                        </Link>
                        {!readOnly ? (
                          <button
                            type="button"
                            onClick={() => setTarget(jc)}
                            className="kac-btn kac-btn-danger kac-btn-sm py-1 px-2"
                            aria-label={`Delete job card ${jc.orderId}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(target)}
        title={target ? `Delete Job Card #${target.orderId}?` : ""}
        description={
          target
            ? `This permanently removes Job Card #${target.orderId} (${
                target.customerName || "Unnamed Customer"
              }) along with all requests, diagnoses, and material rows.`
            : ""
        }
        confirmLabel="Delete Job Card"
        pending={isPending}
        onConfirm={handleDelete}
        onCancel={() => setTarget(null)}
      />
    </>
  );
}
