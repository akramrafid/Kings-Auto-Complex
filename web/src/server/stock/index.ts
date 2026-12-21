import type { DatabaseSync } from "node:sqlite";
import { runTransaction } from "@/lib/db";
import { toMoneyString } from "@/lib/money";

export interface StockRecord {
  stockId: number;
  itemId: number | null;
  itemName: string;
  itemCost: string;
  itemCharge: string;
  qty: number;
  isOrphan: boolean;
}

export interface ItemStockInfo {
  itemId: number;
  itemName: string;
  itemCost: string;
  itemCharge: string;
  qty: number;
}

/**
 * Lists stock entries joined with main_item (fixes legacy crash searching removed `service` field).
 */
export function listStocks(
  db: DatabaseSync,
  options?: { search?: string; showOrphans?: boolean }
): { items: StockRecord[]; orphanCount: number } {
  const search = options?.search?.trim() ?? "";
  const showOrphans = options?.showOrphans ?? false; // rows left over from before items existed

  const orphanRow = db
    .prepare("SELECT COUNT(*) AS c FROM main_stock WHERE item_id IS NULL")
    .get() as { c: number };

  const rows = db
    .prepare(
      `SELECT
         st.stock_id,
         st.item_id,
         i.item_name,
         CAST(COALESCE(i.item_cost, 0) AS TEXT) AS item_cost,
         CAST(COALESCE(i.item_charge, 0) AS TEXT) AS item_charge,
         st.qty
       FROM main_stock st
       LEFT JOIN main_item i ON i.item_id = st.item_id
       WHERE (? = 1 OR st.item_id IS NOT NULL)
         AND (
           ? = ''
           OR COALESCE(i.item_name, 'Legacy Stock #' || st.stock_id) LIKE '%' || ? || '%'
           OR CAST(st.qty AS TEXT) LIKE '%' || ? || '%'
           OR CAST(st.stock_id AS TEXT) = ?
         )
       ORDER BY CASE WHEN st.item_id IS NULL THEN 1 ELSE 0 END ASC, st.stock_id DESC`
    )
    .all(showOrphans ? 1 : 0, search, search, search, search) as Array<{
    stock_id: number;
    item_id: number | null;
    item_name: string | null;
    item_cost: string;
    item_charge: string;
    qty: number;
  }>;

  return {
    orphanCount: orphanRow.c,
    items: rows.map((r) => ({
      stockId: r.stock_id,
      itemId: r.item_id,
      itemName: r.item_name ?? `Legacy Stock #${r.stock_id} (Unlinked)`,
      itemCost: toMoneyString(r.item_cost),
      itemCharge: toMoneyString(r.item_charge),
      qty: r.qty,
      isOrphan: r.item_id === null,
    })),
  };
}

export function getItemStockInfo(db: DatabaseSync, itemId: number): ItemStockInfo | null {
  const item = db
    .prepare(
      `SELECT item_id, item_name, CAST(item_cost AS TEXT) AS item_cost, CAST(item_charge AS TEXT) AS item_charge
       FROM main_item WHERE item_id = ?`
    )
    .get(itemId) as
    | { item_id: number; item_name: string; item_cost: string; item_charge: string }
    | undefined;

  if (!item) return null;

  const stock = db
    .prepare("SELECT qty FROM main_stock WHERE item_id = ? ORDER BY stock_id ASC LIMIT 1")
    .get(itemId) as { qty: number } | undefined;

  return {
    itemId: item.item_id,
    itemName: item.item_name,
    itemCost: toMoneyString(item.item_cost),
    itemCharge: toMoneyString(item.item_charge),
    qty: stock?.qty ?? 0,
  };
}

/**
 * Adds purchased quantity to item stock (does not auto-create an expense, matching §3).
 */
export function buyStock(
  db: DatabaseSync,
  input: { itemId: number; quantity: number }
): { ok: true; newQty: number } | { ok: false; error: string } {
  const qty = Math.floor(input.quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    return { ok: false, error: "Quantity to buy must be at least 1." };
  }

  return runTransaction(db, () => {
    const item = db.prepare("SELECT item_id FROM main_item WHERE item_id = ?").get(input.itemId);
    if (!item) {
      return { ok: false as const, error: "Selected part/item does not exist." };
    }
    const existing = db
      .prepare("SELECT stock_id, qty FROM main_stock WHERE item_id = ? ORDER BY stock_id ASC LIMIT 1")
      .get(input.itemId) as { stock_id: number; qty: number } | undefined;

    if (existing) {
      const newQty = existing.qty + qty;
      db.prepare("UPDATE main_stock SET qty = ? WHERE stock_id = ?").run(newQty, existing.stock_id);
      return { ok: true as const, newQty };
    }

    db.prepare("INSERT INTO main_stock (item_id, qty) VALUES (?, ?)").run(input.itemId, qty);
    return { ok: true as const, newQty: qty };
  });
}

/**
 * Deducts sold quantity from item stock (Approved Fix #7: now actually persists & prevents negative stock).
 */
export function sellStock(
  db: DatabaseSync,
  input: { itemId: number; quantity: number }
): { ok: true; newQty: number } | { ok: false; error: string } {
  const qty = Math.floor(input.quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    return { ok: false, error: "Quantity to sell must be at least 1." };
  }

  return runTransaction(db, () => {
    const existing = db
      .prepare("SELECT stock_id, qty FROM main_stock WHERE item_id = ? ORDER BY stock_id ASC LIMIT 1")
      .get(input.itemId) as { stock_id: number; qty: number } | undefined;

    if (!existing) {
      return { ok: false as const, error: "No stock record exists for this item." };
    }

    if (qty > existing.qty) {
      return {
        ok: false as const,
        error: `Insufficient stock. Available quantity is ${existing.qty}.`,
      };
    }

    const newQty = existing.qty - qty;
    db.prepare("UPDATE main_stock SET qty = ? WHERE stock_id = ?").run(newQty, existing.stock_id);
    return { ok: true as const, newQty };
  });
}

export function updateStockQty(
  db: DatabaseSync,
  input: { stockId: number; qty: number }
): { ok: true } | { ok: false; error: string } {
  const qty = Math.floor(input.qty);
  if (!Number.isFinite(qty) || qty < 0) {
    return { ok: false, error: "Quantity cannot be negative." };
  }
  db.prepare("UPDATE main_stock SET qty = ? WHERE stock_id = ?").run(qty, input.stockId);
  return { ok: true };
}

export function deleteStock(db: DatabaseSync, stockId: number): void {
  db.prepare("DELETE FROM main_stock WHERE stock_id = ?").run(stockId);
}
