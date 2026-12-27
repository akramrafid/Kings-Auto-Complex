"use client";

import React, { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Printer, Trash2 } from "@/components/ui/icons";
import type { SaleListItem } from "@/server/sales";
import { deleteSaleAction, updateSaleFromBillAction } from "@/app/actions/sales";
import { pruneDeletedSaleFromCounterSheet } from "@/lib/counter-sheet";
import { formatDateDisplay } from "@/lib/dates";
import { formatTaka, toDecimal } from "@/lib/money";
import type { BillChanges, BillSourceRow } from "@/lib/sale-bill";
import { StatusBadge } from "@/components/ui/status-badge";
import { RemoveReasonDialog } from "@/components/ui/remove-reason-dialog";
import { SaleBillPrintModal } from "@/components/ui/sale-bill-print-modal";
import { useReadOnly } from "@/components/layout/read-only-context";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

function saleToBillSourceRow(sale: SaleListItem, rowNum: number): BillSourceRow {
  const paidDec = toDecimal(sale.amountPaid);
  const dueDec = sale.dueTotal ? toDecimal(sale.dueTotal) : toDecimal(0);
  const resolvedGross =
    sale.grossTotal ?? (dueDec.gt(0) ? paidDec.plus(dueDec).toFixed(2) : sale.amountPaid);
  return {
    uid: sale.saleId,
    rowNum,
    memoId: sale.memoId,
    carName: sale.carName,
    color: sale.color,
    carReg: sale.carReg,
    customerMobile: sale.customerMobile,
    services: sale.serviceNames.map((name, idx) => ({
      name,
      rate: sale.serviceCharges?.[idx] ?? "0",
    })),
    grossTotal: resolvedGross,
    discountAmount: sale.discountAmount ?? "0",
    amountPaid: sale.amountPaid,
    paymentStatus: sale.paymentStatus,
    accountHolder: sale.accountHolder ?? "",
    dueReference: sale.dueReference ?? "",
    duesCollected: sale.dueReceived ?? undefined,
  };
}

/** How the bill was settled; once its due is paid off on the Dues page it no longer reads Due or Unpaid. */
function SaleStatus({ sale }: { sale: SaleListItem }) {
  const collected = toDecimal(sale.dueReceived);
  const left = toDecimal(sale.dueTotal).minus(collected);
  const isSettledLater = collected.gt(0) && left.lte(0);
  const isOpenBill = sale.paymentStatus === "due" || sale.paymentStatus === "unpaid";
  return (
    <>
      {isSettledLater && isOpenBill ? (
        <StatusBadge status="paid" label="Due Paid" />
      ) : (
        <StatusBadge
          status={sale.paymentStatus}
          label={
            sale.paymentStatus === "account" && sale.accountHolder ? `Accounts · ${sale.accountHolder}` : undefined
          }
        />
      )}
      {collected.gt(0) ? (
        <div className="text-[11px] mt-0.5 num whitespace-nowrap" style={{ color: "var(--fg-muted)" }}>
          {formatTaka(collected)} due collected{left.gt(0) ? ` · ${formatTaka(left)} left` : ""}
        </div>
      ) : null}
    </>
  );
}

export function SalesLedgerTable({
  items,
  mode,
}: {
  items: SaleListItem[];
  mode: "full" | "range";
}) {
  const router = useRouter();
  const readOnly = useReadOnly();
  const { toast } = useToast();
  const [targetSale, setTargetSale] = useState<SaleListItem | null>(null);
  const [printSale, setPrintSale] = useState<SaleListItem | null>(null);
  const closePrintModal = useCallback(() => setPrintSale(null), []);
  const [isPending, save] = useSave();

  const printRows = useMemo<BillSourceRow[]>(() => {
    if (!printSale) return [];
    const siblings = items.filter((s) => s.memoId === printSale.memoId);
    const list = siblings.length > 0 ? siblings : [printSale];
    return list.map((s, idx) => saleToBillSourceRow(s, idx + 1));
  }, [items, printSale]);

  const saveBill = async (saleId: number, changes: BillChanges): Promise<string | null> => {
    const res = await updateSaleFromBillAction(saleId, changes);
    if (!res.ok) return res.error;
    toast(`Updated sale #${saleId}.`, "success");
    router.refresh();
    return null;
  };

  const handleDelete = (reason: string) => {
    if (!targetSale) return;
    const id = targetSale.saleId;
    const memoId = targetSale.memoId;
    save(async () => {
      setTargetSale(null);
      const res = await deleteSaleAction(id, reason);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      pruneDeletedSaleFromCounterSheet(id);
      toast(`Removed sale #${id} (Memo #${memoId}) and logged to Reports → Removed Data.`, "success");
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
                      <div className="font-medium leading-snug">{sale.serviceName}</div>
                      {sale.staffName && sale.staffName !== "—" ? (
                        <div className="text-[11px] mt-0.5 leading-snug" style={{ color: "var(--fg-muted)" }}>
                          {sale.staffName}
                        </div>
                      ) : null}
                    </td>
                    <td className="text-right num font-semibold whitespace-nowrap">
                      {formatTaka(sale.amountPaid)}
                    </td>
                    <td>
                      <SaleStatus sale={sale} />
                    </td>
                    <td className="no-print text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPrintSale(sale)}
                          className="kac-btn kac-btn-secondary kac-btn-sm min-h-8 min-w-8 p-1.5"
                          aria-label={`Print invoice for memo ${sale.memoId} sale ${sale.saleId}`}
                          title={`Print invoice #${sale.memoId}`}
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </button>
                        {!readOnly ? (
                          <button
                            type="button"
                            onClick={() => setTargetSale(sale)}
                            className="kac-btn kac-btn-danger kac-btn-sm min-h-8 min-w-8 p-1.5"
                            aria-label={`Delete sale ${sale.saleId}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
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
                    <td className="font-medium leading-snug">{sale.serviceName}</td>
                    <td className="leading-snug">{sale.staffName}</td>
                    <td className="text-right num font-semibold whitespace-nowrap">
                      {formatTaka(sale.amountPaid)}
                    </td>
                    <td className="no-print text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPrintSale(sale)}
                          className="kac-btn kac-btn-secondary kac-btn-sm min-h-8 min-w-8 p-1.5"
                          aria-label={`Print invoice for memo ${sale.memoId} sale ${sale.saleId}`}
                          title={`Print invoice #${sale.memoId}`}
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </button>
                        {!readOnly ? (
                          <button
                            type="button"
                            onClick={() => setTargetSale(sale)}
                            className="kac-btn kac-btn-danger kac-btn-sm min-h-8 min-w-8 p-1.5"
                            aria-label={`Delete sale ${sale.saleId}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <RemoveReasonDialog
        open={Boolean(targetSale)}
        title={targetSale ? `Delete Sale #${targetSale.saleId} (Memo #${targetSale.memoId})?` : ""}
        summary={
          targetSale
            ? [
                targetSale.carName || "Vehicle",
                targetSale.color,
                targetSale.carReg,
                targetSale.serviceName,
                formatTaka(targetSale.amountPaid),
                formatDateDisplay(targetSale.saleDate),
              ]
                .filter(Boolean)
                .join(" · ")
            : undefined
        }
        warning={
          targetSale && toDecimal(targetSale.dueReceived).gt(0)
            ? `${formatTaka(targetSale.dueReceived ?? 0)} of this bill's due was already collected. Deleting the sale also takes that money out of the totals of the days it was paid.`
            : undefined
        }
        confirmLabel="Delete Sale"
        pending={isPending}
        onConfirm={handleDelete}
        onCancel={() => setTargetSale(null)}
      />

      {printSale ? (
        <SaleBillPrintModal
          initialMode="customer"
          initialRowUid={printSale.saleId}
          memoId={printSale.memoId}
          saleDate={printSale.saleDate}
          rows={printRows}
          onSave={readOnly ? undefined : saveBill}
          canEditDate
          onClose={closePrintModal}
        />
      ) : null}
    </>
  );
}
