"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Save } from "@/components/ui/icons";
import { createItemAction, updateItemAction } from "@/app/actions/catalog";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

export function ItemFormClient({
  mode,
  itemId,
  initialName = "",
  initialCost = "",
  initialCharge = "",
}: {
  mode: "create" | "edit";
  itemId?: number;
  initialName?: string;
  initialCost?: string;
  initialCharge?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [itemName, setItemName] = useState(initialName);
  const [itemCost, setItemCost] = useState(initialCost);
  const [itemCharge, setItemCharge] = useState(initialCharge);
  const [isPending, save] = useSave();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    save(async () => {
      const payload = {
        itemName,
        itemCost: Number(itemCost),
        itemCharge: Number(itemCharge),
      };
      const res =
        mode === "edit" && itemId
          ? await updateItemAction(itemId, payload)
          : await createItemAction(payload);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(
        mode === "edit"
          ? `Updated item "${itemName}".`
          : `Created item "${itemName}" with initial stock 0.`,
        "success"
      );
      return "/items";
    });
  };

  return (
    <form onSubmit={handleSubmit} className="kac-sheet p-6 max-w-lg space-y-4">
      <div>
        <label htmlFor="item-name" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
          Item Name *
        </label>
        <input
          id="item-name"
          type="text"
          required
          value={itemName}
          onChange={(e) => setItemName(e.target.value)}
          placeholder="e.g. Mobil 1 5W-30 4L"
          className="kac-input"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="item-cost" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
            Unit Buy Cost (৳) *
          </label>
          <input
            id="item-cost"
            type="number"
            min="0"
            step="0.01"
            required
            value={itemCost}
            onChange={(e) => setItemCost(e.target.value)}
            className="kac-input num"
          />
        </div>
        <div>
          <label htmlFor="item-charge" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
            Unit Sale Charge (৳) *
          </label>
          <input
            id="item-charge"
            type="number"
            min="0"
            step="0.01"
            required
            value={itemCharge}
            onChange={(e) => setItemCharge(e.target.value)}
            className="kac-input num"
          />
        </div>
      </div>

      <div className="flex items-center gap-2 pt-2">
        <button type="submit" disabled={isPending} className="kac-btn kac-btn-primary">
          <Save className="h-4 w-4" />
          {isPending ? "Saving..." : mode === "edit" ? "Save Changes" : "Create Item"}
        </button>
        <button type="button" onClick={() => router.back()} className="kac-btn kac-btn-secondary">
          Cancel
        </button>
      </div>
    </form>
  );
}
