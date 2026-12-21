import { runTransaction, type Db } from "@/lib/db";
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
export async function listStocks(
  db: Db,
  options?: { search?: string; showOrphans?: boolean }
): Promise<{ items: StockRecord[]; orphanCount: number }> {
  const search = options?.search?.trim() ?? "";
  const showOrphans = options?.showOrphans ?? false; // rows left over from before items existed

  const [orphanRow, rows] = await Promise.all([
    db.get<{ c: number }>("SELECT COUNT(*) AS c FROM main_stock WHERE item_id IS NULL"),
    db.all<{
      stock_id: number;
      item_id: number | null;
      item_name: string | null;
      item_cost: string;
      item_charge: string;
      qty: number;
    }>(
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
       ORDER BY CASE WHEN st.item_id IS NULL THEN 1 ELSE 0 END ASC, st.stock_id DESC`,
      showOrphans ? 1 : 0,
      search,
      search,
      search,
      search
    ),
  ]);

  return {
    orphanCount: orphanRow?.c ?? 0,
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

export async function getItemStockInfo(db: Db, itemId: number): Promise<ItemStockInfo | null> {
  const [item, stock] = await Promise.all([
    db.get<{ item_id: number; item_name: string; item_cost: string; item_charge: string }>(
      `SELECT item_id, item_name, CAST(item_cost AS TEXT) AS item_cost, CAST(item_charge AS TEXT) AS item_charge
       FROM main_item WHERE item_id = ?`,
      itemId
    ),
    db.get<{ qty: number }>(
      "SELECT qty FROM main_stock WHERE item_id = ? ORDER BY stock_id ASC LIMIT 1",
      itemId
    ),
  ]);

  if (!item) return null;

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
export async function buyStock(
  db: Db,
  input: { itemId: number; quantity: number }
): Promise<{ ok: true; newQty: number } | { ok: false; error: string }> {
  const qty = Math.floor(input.quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    return { ok: false, error: "Quantity to buy must be at least 1." };
  }

  return runTransaction(db, async (tx) => {
    const item = await tx.get("SELECT item_id FROM main_item WHERE item_id = ?", input.itemId);
    if (!item) {
      return { ok: false as const, error: "Selected part/item does not exist." };
    }
    const existing = await tx.get<{ stock_id: number; qty: number }>(
      "SELECT stock_id, qty FROM main_stock WHERE item_id = ? ORDER BY stock_id ASC LIMIT 1",
      input.itemId
    );

    if (existing) {
      const newQty = existing.qty + qty;
      await tx.run("UPDATE main_stock SET qty = ? WHERE stock_id = ?", newQty, existing.stock_id);
      return { ok: true as const, newQty };
    }

    await tx.run("INSERT INTO main_stock (item_id, qty) VALUES (?, ?)", input.itemId, qty);
    return { ok: true as const, newQty: qty };
  });
}

/**
 * Deducts sold quantity from item stock (Approved Fix #7: now actually persists & prevents negative stock).
 */
export async function sellStock(
  db: Db,
  input: { itemId: number; quantity: number }
): Promise<{ ok: true; newQty: number } | { ok: false; error: string }> {
  const qty = Math.floor(input.quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    return { ok: false, error: "Quantity to sell must be at least 1." };
  }

  return runTransaction(db, async (tx) => {
    const existing = await tx.get<{ stock_id: number; qty: number }>(
      "SELECT stock_id, qty FROM main_stock WHERE item_id = ? ORDER BY stock_id ASC LIMIT 1",
      input.itemId
    );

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
    await tx.run("UPDATE main_stock SET qty = ? WHERE stock_id = ?", newQty, existing.stock_id);
    return { ok: true as const, newQty };
  });
}

export async function updateStockQty(
  db: Db,
  input: { stockId: number; qty: number }
): Promise<{ ok: true } | { ok: false; error: string }> {
  const qty = Math.floor(input.qty);
  if (!Number.isFinite(qty) || qty < 0) {
    return { ok: false, error: "Quantity cannot be negative." };
  }
  await db.run("UPDATE main_stock SET qty = ? WHERE stock_id = ?", qty, input.stockId);
  return { ok: true };
}

export async function deleteStock(db: Db, stockId: number): Promise<void> {
  await db.run("DELETE FROM main_stock WHERE stock_id = ?", stockId);
}
