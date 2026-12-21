"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionSession } from "@/lib/auth";
import { isValidIsoDate } from "@/lib/dates";
import { getDb } from "@/lib/db";
import {
  createSalaryPayment,
  deleteSalaryPayment,
  updateSalaryPayment,
} from "@/server/salary";

const salaryPayloadSchema = z
  .object({
    staffId: z.coerce.number().int().positive("Select a staff member."),
    salaryDate: z.string().refine(isValidIsoDate, "Select a valid payment date."),
    startDate: z.string().refine(isValidIsoDate, "Select a valid period start date."),
    endDate: z.string().refine(isValidIsoDate, "Select a valid period end date."),
    amount: z.coerce.number().positive("Payment amount must be greater than 0."),
  })
  .refine((d) => d.startDate <= d.endDate, {
    message: "Period end date cannot be before start date.",
    path: ["endDate"],
  });

export async function createSalaryAction(
  payload: z.input<typeof salaryPayloadSchema>
): Promise<{ ok: true; salaryId: number; paidStatus: boolean } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = salaryPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check salary payment fields." };
  }
  try {
    const db = getDb();
    const res = createSalaryPayment(db, parsed.data);
    revalidatePath("/");
    revalidatePath("/salary");
    revalidatePath("/salary/staff");
    revalidatePath(`/salary/staff/${parsed.data.staffId}`);
    revalidatePath("/reports/monthly");
    revalidatePath("/reports/month-to-month");
    return { ok: true, ...res };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed to save salary." };
  }
}

export async function updateSalaryAction(
  salaryId: number,
  payload: z.input<typeof salaryPayloadSchema>
): Promise<{ ok: true; paidStatus: boolean } | { ok: false; error: string }> {
  await requireActionSession();
  if (!Number.isInteger(salaryId) || salaryId <= 0) {
    return { ok: false, error: "Invalid salary payment ID." };
  }
  const parsed = salaryPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check salary payment fields." };
  }
  try {
    const db = getDb();
    const res = updateSalaryPayment(db, { salaryId, ...parsed.data });
    revalidatePath("/");
    revalidatePath("/salary");
    revalidatePath("/salary/staff");
    revalidatePath(`/salary/staff/${parsed.data.staffId}`);
    revalidatePath("/reports/monthly");
    revalidatePath("/reports/month-to-month");
    return { ok: true, ...res };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed to update salary." };
  }
}

export async function deleteSalaryAction(
  salaryId: number
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireActionSession();
  if (!Number.isInteger(salaryId) || salaryId <= 0) {
    return { ok: false, error: "Invalid salary ID." };
  }
  try {
    const db = getDb();
    deleteSalaryPayment(db, salaryId);
    revalidatePath("/");
    revalidatePath("/salary");
    revalidatePath("/salary/staff");
    revalidatePath("/reports/monthly");
    revalidatePath("/reports/month-to-month");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed to delete salary." };
  }
}
