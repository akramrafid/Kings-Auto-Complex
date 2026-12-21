"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { buyStock, deleteStock, sellStock, updateStockQty } from "@/server/stock";

const moveStockSchema = z.object({
  itemId: z.coerce.number().int().positive("Select an item."),
  quantity: z.coerce.number().int().positive("Quantity must be at least 1."),
});

const updateQtySchema = z.object({
  stockId: z.coerce.number().int().positive(),
  qty: z.coerce.number().int().min(0, "Quantity cannot be negative."),
});

export async function buyStockAction(
  payload: z.input<typeof moveStockSchema>
): Promise<{ ok: true; newQty: number } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = moveStockSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid stock purchase." };
  }
  const db = await getDb();
  const res = await buyStock(db, parsed.data);
  if (res.ok) {
    revalidatePath("/");
    revalidatePath("/stock");
    revalidatePath("/stock/move");
    revalidatePath("/items");
  }
  return res;
}

export async function sellStockAction(
  payload: z.input<typeof moveStockSchema>
): Promise<{ ok: true; newQty: number } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = moveStockSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid stock sale." };
  }
  const db = await getDb();
  const res = await sellStock(db, parsed.data);
  if (res.ok) {
    revalidatePath("/");
    revalidatePath("/stock");
    revalidatePath("/stock/move");
    revalidatePath("/items");
  }
  return res;
}

export async function updateStockQtyAction(
  payload: z.input<typeof updateQtySchema>
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = updateQtySchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid quantity." };
  }
  const db = await getDb();
  const res = await updateStockQty(db, parsed.data);
  if (res.ok) {
    revalidatePath("/");
    revalidatePath("/stock");
    revalidatePath("/items");
  }
  return res;
}

export async function deleteStockAction(
  stockId: number
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireActionSession();
  if (!Number.isInteger(stockId) || stockId <= 0) {
    return { ok: false, error: "Invalid stock ID." };
  }
  const db = await getDb();
  await deleteStock(db, stockId);
  revalidatePath("/");
  revalidatePath("/stock");
  revalidatePath("/items");
  return { ok: true };
}
