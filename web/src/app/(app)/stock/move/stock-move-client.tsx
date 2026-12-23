"use client";

import { useSave } from "@/lib/form-guards";
import React, { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Package } from "@/components/ui/icons";
import type { ItemRecord } from "@/server/catalog";
import type { ItemStockInfo } from "@/server/stock";
import { buyStockAction, sellStockAction } from "@/app/actions/stock";
import { formatTaka, mulMoney } from "@/lib/money";
import { PremiumSelect } from "@/components/ui/premium-select";
import { useToast } from "@/components/ui/toast";

export function StockMoveClient({ items }: { items: ItemRecord[] }) {
  const { toast } = useToast();
  const [txType, setTxType] = useState<"buy" | "sell">("buy");
  const [itemId, setItemId] = useState(items[0] ? String(items[0].itemId) : "");
  const [quantity, setQuantity] = useState("1");
  const [stockInfo, setStockInfo] = useState<ItemStockInfo | null>(null);
  const [isPending, save] = useSave();

  useEffect(() => {
    if (!itemId) return;
    const controller = new AbortController();
    fetch(`/api/stock/qty?item_id=${encodeURIComponent(itemId)}`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ItemStockInfo | null) => setStockInfo(data))
      .catch(() => {
        // aborted
      });
    return () => controller.abort();
  }, [itemId]);

  const qtyInt = Math.max(0, Math.floor(Number(quantity) || 0));
  const rate = txType === "buy" ? stockInfo?.itemCost ?? "0" : stockInfo?.itemCharge ?? "0";
  const grandTotal = mulMoney(rate, qtyInt);
  const projectedQty =
    stockInfo !== null ? (txType === "buy" ? stockInfo.qty + qtyInt : stockInfo.qty - qtyInt) : 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemId || qtyInt <= 0) {
      toast("Select an item and enter a quantity of at least 1.", "error");
      return;
    }

    save(async () => {
      const payload = { itemId: Number(itemId), quantity: qtyInt };
      const res =
        txType === "buy" ? await buyStockAction(payload) : await sellStockAction(payload);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(
        txType === "buy"
          ? `Added ${qtyInt} unit(s) to stock. New quantity: ${res.newQty}.`
          : `Deducted ${qtyInt} unit(s) from stock. Remaining quantity: ${res.newQty}.`,
        "success"
      );
      return "/stock";
    });
  };

  if (items.length === 0) {
    return (
      <div className="kac-sheet p-8 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
        No parts/items exist in the catalog yet. Create an item first under Parts &amp; Items.
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="kac-sheet p-6 max-w-2xl space-y-5">
      <div className="grid grid-cols-2 gap-2 p-1 rounded-lg border" style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)" }}>
        <button
          type="button"
          onClick={() => setTxType("buy")}
          className={`kac-btn kac-btn-sm ${txType === "buy" ? "kac-btn-primary" : "kac-btn-ghost"}`}
        >
          <ArrowDownLeft className="h-4 w-4" />
          Buy (Add Stock)
        </button>
        <button
          type="button"
          onClick={() => setTxType("sell")}
          className={`kac-btn kac-btn-sm ${txType === "sell" ? "kac-btn-dark" : "kac-btn-ghost"}`}
        >
          <ArrowUpRight className="h-4 w-4" />
          Sell (Deduct Stock)
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="move-item" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
            Part / Item *
          </label>
          <PremiumSelect
            id="move-item"
            value={itemId}
            searchable
            searchPlaceholder="Search parts & items..."
            placeholder="Select part or item"
            minMenuWidth={280}
            options={items.map((it) => ({
              value: String(it.itemId),
              label: it.itemName,
              meta: `Qty: ${it.stockQty}`,
              leading: (
                <span className="kac-icon-plate kac-icon-plate-sm" aria-hidden="true">
                  <Package className="h-3.5 w-3.5" />
                </span>
              ),
            }))}
            onChange={setItemId}
          />
        </div>

        <div>
          <label htmlFor="move-qty" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
            Quantity *
          </label>
          <input
            id="move-qty"
            type="number"
            min={1}
            step={1}
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className="kac-input num text-right font-bold"
          />
        </div>
      </div>

      {/* Live summary table */}
      <div className="border rounded-md overflow-hidden" style={{ borderColor: "var(--border-subtle)" }}>
        <table className="kac-table" aria-live="polite">
          <thead>
            <tr>
              <th>{txType === "buy" ? "Buy Rate" : "Sell Rate"}</th>
              <th className="text-right">Current Qty</th>
              <th className="text-right">After Movement</th>
              <th className="text-right">Grand Total</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="num font-medium">{formatTaka(rate)}</td>
              <td className="text-right num font-semibold">{stockInfo?.qty ?? 0}</td>
              <td
                className="text-right num font-bold"
                style={{
                  color: projectedQty < 0 ? "var(--status-unpaid-fg)" : "var(--fg-primary)",
                }}
              >
                {projectedQty}
              </td>
              <td className="text-right num font-bold text-base" style={{ color: "var(--gold-text)" }}>
                {formatTaka(grandTotal)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <p className="text-xs" style={{ color: "var(--fg-muted)" }}>
        Note: Stock purchases update inventory quantity only and are not automatically logged as shop expenses.
      </p>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={isPending || (txType === "sell" && projectedQty < 0)}
          className="kac-btn kac-btn-primary"
        >
          {isPending
            ? "Saving..."
            : txType === "buy"
              ? `Confirm Purchase (+${qtyInt})`
              : `Confirm Stock Deduction (−${qtyInt})`}
        </button>
      </div>
    </form>
  );
}
