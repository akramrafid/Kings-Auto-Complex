"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionSession } from "@/lib/auth";
import { todayInDhaka } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { collectDuePayment } from "@/server/dues";

const collectSchema = z.object({
  dueId: z.coerce.number().int().positive(),
  amount: z.coerce.number().positive("Enter a payment amount greater than 0."),
  paymentMethod: z.enum(["cash", "bkash", "nagad", "card"]).default("cash"),
  note: z.string().trim().max(120).optional(),
});

export async function collectDueAction(
  payload: z.input<typeof collectSchema>
): Promise<{ ok: true; newReceived: string; newRemaining: string } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = collectSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Enter a valid payment amount." };
  }

  const db = await getDb();
  const result = await collectDuePayment(db, {
    dueId: parsed.data.dueId,
    amount: parsed.data.amount,
    today: todayInDhaka(),
    paymentMethod: parsed.data.paymentMethod,
    note: parsed.data.note,
  });

  if (result.ok) {
    revalidatePath("/");
    revalidatePath("/dues");
    revalidatePath("/sales/new");
    revalidatePath("/reports/monthly");
    revalidatePath("/reports/month-to-month");
  }
  return result;
}
