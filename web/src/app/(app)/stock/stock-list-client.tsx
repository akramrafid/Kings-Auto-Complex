"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Save, Trash2 } from "@/components/ui/icons";
import type { StockRecord } from "@/server/stock";
import { deleteStockAction, updateStockQtyAction } from "@/app/actions/stock";
import { formatTaka } from "@/lib/money";
import { StatusBadge } from "@/components/ui/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useReadOnly } from "@/components/layout/read-only-context";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

export function StockListClient({ items }: { items: StockRecord[] }) {
  const router = useRouter();
  const readOnly = useReadOnly();
  const { toast } = useToast();
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StockRecord | null>(null);
  const [isPending, save] = useSave();

  const handleSaveQty = (stock: StockRecord) => {
    const raw = edits[stock.stockId] !== undefined ? edits[stock.stockId]! : String(stock.qty);
    if (raw.trim() === "") {
      toast("Enter a non-negative whole number before saving.", "error");
      return;
    }
    const val = Number(raw);
    if (!Number.isInteger(val) || val < 0) {
      toast("Quantity must be a non-negative whole number.", "error");
      return;
    }
    setBusyId(stock.stockId);
    save(async () => {
      setBusyId(null);
      const res = await updateStockQtyAction({ stockId: stock.stockId, qty: val });
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      setEdits((prev) => {
        const next = { ...prev };
        delete next[stock.stockId];
        return next;
      });
      toast(`Updated stock #${stock.stockId} quantity to ${val}.`, "success");
      router.refresh();
    });
  };

  const handleDelete = () => {
    if (!deleteTarget) return;
    const id = deleteTarget.stockId;
    save(async () => {
      setDeleteTarget(null);
      await deleteStockAction(id);
      toast(`Deleted stock row #${id}.`, "success");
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
                <th className="w-24">Stock ID</th>
                <th>Item Name</th>
                <th className="text-right">Unit Cost</th>
                <th className="text-right">Unit Sale</th>
                <th className="w-40">Quantity</th>
                {!readOnly ? <th className="w-44 text-right">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr>
                  <td colSpan={readOnly ? 5 : 6} className="py-12 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
                    No stock rows match this filter.
                  </td>
                </tr>
              ) : (
                items.map((st) => (
                  <tr key={st.stockId} className={st.isOrphan ? "opacity-75" : undefined}>
                    <td className="font-mono text-xs" style={{ color: "var(--fg-muted)" }}>
                      #{st.stockId}
                    </td>
                    <td>
                      <div className="font-medium flex items-center gap-2">
                        <span>{st.itemName}</span>
                        {st.isOrphan ? <StatusBadge status="archived" label="Legacy Unlinked" /> : null}
                        {!st.isOrphan && st.qty === 0 ? (
                          <StatusBadge status="unpaid" label="Out of Stock" />
                        ) : null}
                      </div>
                    </td>
                    <td className="text-right num text-xs">
                      {st.isOrphan ? "—" : formatTaka(st.itemCost)}
                    </td>
                    <td className="text-right num text-xs">
                      {st.isOrphan ? "—" : formatTaka(st.itemCharge)}
                    </td>
                    <td>
                      {readOnly ? (
                        <span className="num font-semibold">{st.qty}</span>
                      ) : (
                        <>
                          <label htmlFor={`stock-qty-${st.stockId}`} className="sr-only">
                            Quantity for {st.itemName}
                          </label>
                          <input
                            id={`stock-qty-${st.stockId}`}
                            type="number"
                            min={0}
                            step={1}
                            value={edits[st.stockId] ?? String(st.qty)}
                            onChange={(e) =>
                              setEdits((prev) => ({ ...prev, [st.stockId]: e.target.value }))
                            }
                            className="kac-input kac-input-compact num w-28 text-right font-semibold"
                          />
                        </>
                      )}
                    </td>
                    {!readOnly ? (
                      <td className="text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === st.stockId}
                            onClick={() => handleSaveQty(st)}
                            className="kac-btn kac-btn-primary kac-btn-sm py-1 px-2.5"
                          >
                            <Save className="h-3.5 w-3.5" />
                            {busyId === st.stockId ? "..." : "Save"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(st)}
                            aria-label={`Delete stock ${st.stockId}`}
                            className="kac-btn kac-btn-danger kac-btn-sm py-1 px-2"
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
        open={Boolean(deleteTarget)}
        title={deleteTarget ? `Delete Stock Row #${deleteTarget.stockId}?` : ""}
        description={
          deleteTarget
            ? `Permanently remove "${deleteTarget.itemName}" (Qty: ${deleteTarget.qty}) from the stock register?`
            : ""
        }
        confirmLabel="Delete Stock Row"
        pending={isPending}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
}
