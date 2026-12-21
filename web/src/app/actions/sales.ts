"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionSession } from "@/lib/auth";
import { userMessage } from "@/lib/errors";
import { getDb } from "@/lib/db";
import { isValidIsoDate } from "@/lib/dates";
import { createSaleMemo, deleteSale } from "@/server/sales";

const saleRowSchema = z.object({
  staffId: z.coerce.number().int().positive("Select a staff member."),
  staffIds: z.array(z.coerce.number().int().positive("Select a valid staff member.")).min(1).max(30).optional(),
  customerMobile: z
    .string()
    .trim()
    .refine((v) => v === "01" || /^01\d{9}$/.test(v), "Enter the full 11-digit mobile number, or leave it as 01."),
  carName: z.string().trim().min(1, "Enter car name.").max(100),
  color: z.string().trim().min(1, "Select or enter vehicle color.").max(50),
  carReg: z.string().trim().max(20).default(""),
  serviceId: z.coerce.number().int().positive("Select a service."),
  grossTotal: z.coerce.number().min(0, "Total cannot be negative."),
  discountPercent: z.coerce.number().min(0, "Min 0%").max(100, "Max 100%").default(0),
  amountPaid: z.coerce.number().min(0, "Paid amount cannot be negative."),
  paymentStatus: z.enum(["unpaid", "cash", "bkash", "nagad", "card"]),
});

const createMemoSchema = z.object({
  saleDate: z.string().refine(isValidIsoDate, "Select a valid sale date."),
  rows: z.array(saleRowSchema).min(1, "Add at least one row to the sale memo.").max(100, "Maximum 100 rows per memo."),
});

export type CreateMemoActionResult =
  | { ok: true; memoId: number; grandPaid: string; grandDue: string }
  | { ok: false; error: string };

export async function createSaleMemoAction(
  payload: z.input<typeof createMemoSchema>
): Promise<CreateMemoActionResult> {
  await requireActionSession();
  const parsed = createMemoSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Check all required fields before saving.",
    };
  }

  try {
    const db = await getDb();
    const res = await createSaleMemo(db, parsed.data);
    revalidatePath("/");
    revalidatePath("/sales");
    revalidatePath("/sales/new");
    revalidatePath("/dues");
    revalidatePath("/reports/monthly");
    revalidatePath("/reports/month-to-month");
    return {
      ok: true,
      memoId: res.memoId,
      grandPaid: res.grandPaid,
      grandDue: res.grandDue,
    };
  } catch (err) {
    return {
      ok: false,
      error: userMessage(err),
    };
  }
}

export async function deleteSaleAction(
  saleId: number
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireActionSession();
  if (!Number.isInteger(saleId) || saleId <= 0) {
    return { ok: false, error: "Invalid sale ID." };
  }
  try {
    const db = await getDb();
    await deleteSale(db, saleId);
    revalidatePath("/");
    revalidatePath("/sales");
    revalidatePath("/dues");
    revalidatePath("/reports/monthly");
    revalidatePath("/reports/month-to-month");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: userMessage(err) };
  }
}
