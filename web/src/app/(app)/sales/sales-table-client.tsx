"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "@/components/ui/icons";
import type { SaleListItem } from "@/server/sales";
import { deleteSaleAction } from "@/app/actions/sales";
import { formatDateDisplay } from "@/lib/dates";
import { formatTaka } from "@/lib/money";
import { StatusBadge } from "@/components/ui/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

export function SalesLedgerTable({
  items,
  mode,
}: {
  items: SaleListItem[];
  mode: "full" | "range";
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [targetSale, setTargetSale] = useState<SaleListItem | null>(null);
  const [isPending, save] = useSave();

  const handleDelete = () => {
    if (!targetSale) return;
    const id = targetSale.saleId;
    save(async () => {
      setTargetSale(null);
      const res = await deleteSaleAction(id);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(`Deleted sale #${id} (Memo #${targetSale.memoId}).`, "success");
      router.refresh();
    });
  };

  // Precompute memo grouping spans for full mode
  const memoRowSpans = new Map<number, number>();
  if (mode === "full") {
    let i = 0;
    while (i < items.length) {
      let j = i + 1;
      while (j < items.length && items[j]?.memoId === items[i]?.memoId) {
        j++;
      }
      memoRowSpans.set(i, j - i);
      i = j;
    }
  }

  return (
    <>
      <div className="overflow-x-auto">
        <table className="kac-table">
          <thead>
            {mode === "full" ? (
              <tr>
                <th>Memo</th>
                <th>Sale ID</th>
                <th>Date</th>
                <th>Mobile</th>
                <th>Car</th>
                <th>Color</th>
                <th>Registration</th>
                <th>Service &amp; Staff</th>
                <th className="text-right">Paid</th>
                <th>Status</th>
                <th className="no-print text-right">Actions</th>
              </tr>
            ) : (
              <tr>
                <th>Memo</th>
                <th>Sale ID</th>
                <th>Date</th>
                <th>Service</th>
                <th>Staff</th>
                <th className="text-right">Amount Paid</th>
                <th className="no-print text-right">Actions</th>
              </tr>
            )}
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td
                  colSpan={mode === "full" ? 11 : 7}
                  className="py-10 text-center text-sm"
                  style={{ color: "var(--fg-muted)" }}
                >
                  No sales recorded for this selection.
                </td>
              </tr>
            ) : (
              items.map((sale, idx) => {
                const span = memoRowSpans.get(idx);
                return mode === "full" ? (
                  <tr key={sale.saleId}>
                    {span !== undefined ? (
                      <td
                        rowSpan={span}
                        className={`font-mono font-bold align-top border-r${idx + span === items.length ? " !border-b-0" : ""}`}
                        style={{ borderColor: "var(--border-subtle)" }}
                      >
                        #{sale.memoId}
                      </td>
                    ) : null}
                    <td className="font-mono text-xs" style={{ color: "var(--fg-muted)" }}>
                      {sale.saleId}
                    </td>
                    <td className="whitespace-nowrap text-xs num">
                      {formatDateDisplay(sale.saleDate)}
                    </td>
                    <td className="font-mono text-xs">{sale.customerMobile || "—"}</td>
                    <td className="font-medium">{sale.carName || "—"}</td>
                    <td className="capitalize text-xs" style={{ color: "var(--fg-secondary)" }}>
                      {sale.color || "—"}
                    </td>
                    <td className="font-mono text-xs">{sale.carReg || "—"}</td>
                    <td>
                      <div className="font-medium">{sale.serviceName}</div>
                      {sale.staffName && sale.staffName !== "—" ? (
                        <div className="text-[11px] mt-0.5" style={{ color: "var(--fg-muted)" }}>
                          {sale.staffName}
                        </div>
                      ) : null}
                    </td>
                    <td className="text-right num font-semibold whitespace-nowrap">
                      {formatTaka(sale.amountPaid)}
                    </td>
                    <td>
                      <StatusBadge status={sale.paymentStatus} />
                    </td>
                    <td className="no-print text-right">
                      <button
                        type="button"
                        onClick={() => setTargetSale(sale)}
                        className="kac-btn kac-btn-danger kac-btn-sm min-h-8 min-w-8 p-1.5"
                        aria-label={`Delete sale ${sale.saleId}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ) : (
                  <tr key={sale.saleId}>
                    <td className="font-mono font-bold">#{sale.memoId}</td>
                    <td className="font-mono text-xs" style={{ color: "var(--fg-muted)" }}>
                      {sale.saleId}
                    </td>
                    <td className="whitespace-nowrap text-xs num">
                      {formatDateDisplay(sale.saleDate)}
                    </td>
                    <td className="font-medium">{sale.serviceName}</td>
                    <td>{sale.staffName}</td>
                    <td className="text-right num font-semibold whitespace-nowrap">
                      {formatTaka(sale.amountPaid)}
                    </td>
                    <td className="no-print text-right">
                      <button
                        type="button"
                        onClick={() => setTargetSale(sale)}
                        className="kac-btn kac-btn-danger kac-btn-sm min-h-8 min-w-8 p-1.5"
                        aria-label={`Delete sale ${sale.saleId}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={Boolean(targetSale)}
        title={targetSale ? `Delete Sale #${targetSale.saleId} (Memo #${targetSale.memoId})?` : ""}
        description={
          targetSale
            ? `This permanently deletes "${targetSale.serviceName}" (${formatTaka(
                targetSale.amountPaid
              )}) dated ${formatDateDisplay(
                targetSale.saleDate
              )} along with any attached unpaid due record.`
            : ""
        }
        confirmLabel="Delete Sale"
        pending={isPending}
        onConfirm={handleDelete}
        onCancel={() => setTargetSale(null)}
      />
    </>
  );
}
