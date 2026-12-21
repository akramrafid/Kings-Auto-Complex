"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionSession } from "@/lib/auth";
import { isValidIsoDate } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { createExpenses, deleteExpense, updateExpense } from "@/server/expenses";

const createExpensesSchema = z.object({
  costDate: z.string().refine(isValidIsoDate, "Select a valid expense date."),
  rows: z
    .array(
      z.object({
        costName: z.string().trim().max(100).default(""),
        costAmount: z.coerce.number().positive("Expense amount must be greater than 0."),
      })
    )
    .min(1, "Add at least one expense row."),
});

const updateExpenseSchema = z.object({
  costId: z.coerce.number().int().positive(),
  costName: z.string().trim().max(100).default(""),
  costAmount: z.coerce.number().positive("Expense amount must be greater than 0."),
});

export async function createExpensesAction(
  payload: z.input<typeof createExpensesSchema>
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = createExpensesSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check expense entries." };
  }
  try {
    const db = getDb();
    const ids = createExpenses(db, parsed.data);
    revalidatePath("/");
    revalidatePath("/expenses");
    revalidatePath("/reports/monthly");
    revalidatePath("/reports/month-to-month");
    return { ok: true, count: ids.length };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not save expenses." };
  }
}

export async function updateExpenseAction(
  payload: z.input<typeof updateExpenseSchema>
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = updateExpenseSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid expense values." };
  }
  try {
    const db = getDb();
    updateExpense(db, parsed.data.costId, {
      costName: parsed.data.costName,
      costAmount: parsed.data.costAmount,
    });
    revalidatePath("/");
    revalidatePath("/expenses");
    revalidatePath("/reports/monthly");
    revalidatePath("/reports/month-to-month");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not update expense." };
  }
}

export async function deleteExpenseAction(
  costId: number
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireActionSession();
  if (!Number.isInteger(costId) || costId <= 0) {
    return { ok: false, error: "Invalid expense ID." };
  }
  try {
    const db = getDb();
    deleteExpense(db, costId);
    revalidatePath("/");
    revalidatePath("/expenses");
    revalidatePath("/reports/monthly");
    revalidatePath("/reports/month-to-month");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not delete expense." };
  }
}
