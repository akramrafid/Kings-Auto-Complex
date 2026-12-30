"use server";

import { DUE_BILL_IMAGE_RE as BILL_IMAGE_RE } from "@/lib/counter-sheet";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession, requireActionSession } from "@/lib/auth";
import { ACCOUNT_PAY_HOLDERS } from "@/lib/constants";
import { todayInDhaka } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { collectDuePayment, getDueBillImage, updateDueBillImage } from "@/server/dues";


const collectSchema = z
  .object({
    dueId: z.coerce.number().int().positive(),
    amount: z.coerce.number().min(0, "Payment amount cannot be negative.").default(0),
    discount: z.coerce.number().min(0, "Discount cannot be negative.").default(0),
    paymentMethod: z.enum(["cash", "bkash", "nagad", "card", "account"]).default("cash"),
    accountHolder: z.enum(ACCOUNT_PAY_HOLDERS).nullable().optional(),
    note: z.string().trim().max(120).optional(),
  })
  .refine((d) => d.amount > 0 || d.discount > 0, {
    message: "Enter a payment amount or a discount greater than 0.",
  });

const updateBillImageSchema = z.object({
  dueId: z.coerce.number().int().positive(),
  billImage: z
    .string()
    .trim()
    .max(1_600_000, "This bill file is too large.")
    .refine((v) => BILL_IMAGE_RE.test(v), "Upload a bill photo (JPG, PNG or WebP) or a PDF."),
});

export async function collectDueAction(
  payload: z.input<typeof collectSchema>
): Promise<
  | {
      ok: true;
      newReceived: string;
      newRemaining: string;
      newDueTotal: string;
      discountApplied: string;
    }
  | { ok: false; error: string }
> {
  await requireActionSession();
  const parsed = collectSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Enter a valid payment or discount amount." };
  }

  const db = await getDb();
  const result = await collectDuePayment(db, {
    dueId: parsed.data.dueId,
    amount: parsed.data.amount,
    discount: parsed.data.discount,
    today: todayInDhaka(),
    paymentMethod: parsed.data.paymentMethod,
    accountHolder: parsed.data.accountHolder,
    note: parsed.data.note,
  });

  if (result.ok) {
    revalidatePath("/");
    revalidatePath("/dues");
    revalidatePath("/sales");
    revalidatePath("/sales/new");
    revalidatePath("/reports/monthly");
    revalidatePath("/reports/month-to-month");
  }
  return result;
}

/** Allowed in view-only mode, because it only reads. */
export async function getDueBillImageAction(dueId: number): Promise<string | null> {
  if (!(await getSession()) || !Number.isInteger(dueId)) return null;
  return getDueBillImage(await getDb(), dueId);
}

export async function updateDueBillImageAction(
  payload: z.input<typeof updateBillImageSchema>
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = updateBillImageSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Upload a valid bill photo.",
    };
  }

  const db = await getDb();
  const result = await updateDueBillImage(db, parsed.data);
  if (result.ok) {
    revalidatePath("/dues");
  }
  return result;
}
