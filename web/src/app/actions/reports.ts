"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionSession } from "@/lib/auth";
import { isValidIsoDate } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { saveReportRangePref } from "@/server/prefs";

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
  await requireActionSession();
  const parsed = rangeSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid date range." };
  }
  const db = await getDb();
  await saveReportRangePref(db, parsed.data.prefKey, parsed.data.startDate, parsed.data.endDate);
  revalidatePath("/reports/month-to-month");
  revalidatePath("/reports/monthly");
  revalidatePath("/sales");
  revalidatePath("/expenses");
  return { ok: true };
}
