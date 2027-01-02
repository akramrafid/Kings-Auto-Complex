"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession, UnauthorizedError } from "@/lib/auth";
import { isValidIsoDate } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { saveReportRangePref } from "@/server/prefs";
import { getPaymentBreakdownInRange, type PaymentsReceived } from "@/server/reports";

const rangeSchema = z
  .object({
    prefKey: z.string().trim().min(1).max(60),
    startDate: z.string().refine(isValidIsoDate, "Invalid start date."),
    endDate: z.string().refine(isValidIsoDate, "Invalid end date."),
  })
  .refine((d) => d.startDate <= d.endDate, {
    message: "End date must be on or after start date.",
    path: ["endDate"],
  });

export async function saveReportRangeAction(
  payload: z.input<typeof rangeSchema>
): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await getSession();
  if (!session) {
    throw new UnauthorizedError();
  }
  // In mobile/tablet view-only mode, allow URL date-range filtering without mutating saved DB prefs.
  if (session.readOnly) {
    return { ok: true };
  }
  const parsed = rangeSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid date range." };
  }
  const db = await getDb();
  await saveReportRangePref(db, parsed.data.prefKey, parsed.data.startDate, parsed.data.endDate);
  revalidatePath("/reports/month-to-month");
  revalidatePath("/reports/monthly");
  revalidatePath("/reports/staff");
  revalidatePath("/sales");
  revalidatePath("/expenses");
  return { ok: true };
}

const paymentsRangeSchema = z
  .object({
    startDate: z.string().refine(isValidIsoDate, "Select a valid start date."),
    endDate: z.string().refine(isValidIsoDate, "Select a valid end date."),
  })
  .refine((d) => d.startDate <= d.endDate, {
    message: "End date must be on or after start date.",
    path: ["endDate"],
  });

export async function getPaymentsReceivedRangeAction(
  payload: z.input<typeof paymentsRangeSchema>
): Promise<{ ok: true; data: PaymentsReceived } | { ok: false; error: string }> {
  const session = await getSession();
  if (!session) {
    throw new UnauthorizedError();
  }
  const parsed = paymentsRangeSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid date range." };
  }
  const db = await getDb();
  const data = await getPaymentBreakdownInRange(db, parsed.data.startDate, parsed.data.endDate);
  return { ok: true, data };
}
