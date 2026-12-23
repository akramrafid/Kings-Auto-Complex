"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "@/components/ui/icons";
import type { ItemRecord } from "@/server/catalog";
import { deleteItemAction } from "@/app/actions/catalog";
import { formatTaka } from "@/lib/money";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useReadOnly } from "@/components/layout/read-only-context";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

export function ItemsTableClient({ items }: { items: ItemRecord[] }) {
  const router = useRouter();
  const readOnly = useReadOnly();
  const { toast } = useToast();
  const [target, setTarget] = useState<ItemRecord | null>(null);
  const [isPending, save] = useSave();

  const handleDelete = () => {
    if (!target) return;
    const id = target.itemId;
    save(async () => {
      setTarget(null);
      await deleteItemAction(id);
      toast(`Deleted part "${target.itemName}".`, "success");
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
                <th className="w-24">Item ID</th>
                <th>Item Name</th>
                <th className="text-right">Cost Price</th>
                <th className="text-right">Sale Charge</th>
                <th className="text-right">In Stock</th>
                {!readOnly ? <th className="w-36 text-right">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr>
                  <td colSpan={readOnly ? 5 : 6} className="py-12 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
                    No parts/items added yet. Creating an item automatically initializes its stock row at 0.
                  </td>
                </tr>
              ) : (
                items.map((it) => (
                  <tr key={it.itemId}>
                    <td className="font-mono text-xs" style={{ color: "var(--fg-muted)" }}>
                      #{it.itemId}
                    </td>
                    <td className="font-medium">{it.itemName}</td>
                    <td className="text-right num">{formatTaka(it.itemCost)}</td>
                    <td className="text-right num font-semibold">{formatTaka(it.itemCharge)}</td>
                    <td className="text-right num font-mono font-semibold">{it.stockQty}</td>
                    {!readOnly ? (
                      <td className="text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            href={`/items/${it.itemId}/edit`}
                            className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2"
                            aria-label={`Edit ${it.itemName}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => setTarget(it)}
                            className="kac-btn kac-btn-danger kac-btn-sm py-1 px-2"
                            aria-label={`Delete ${it.itemName}`}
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
        title={target ? `Delete Part "${target.itemName}"?` : ""}
        description="This permanently deletes the item and its linked stock register entry."
        confirmLabel="Delete Item"
        pending={isPending}
        onConfirm={handleDelete}
        onCancel={() => setTarget(null)}
      />
    </>
  );
}
