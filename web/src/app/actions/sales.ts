"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionSession } from "@/lib/auth";
import { userMessage } from "@/lib/errors";
import { getDb } from "@/lib/db";
import { isValidIsoDate } from "@/lib/dates";
import { ACCOUNT_PAY_HOLDERS, DUE_REFERENCES } from "@/lib/constants";
import { createSaleMemo, deleteSale, updateSaleFromBill } from "@/server/sales";

const BILL_IMAGE_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

const saleRowSchema = z
  .object({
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
    serviceIds: z.array(z.coerce.number().int().positive("Select a valid service.")).min(1).max(30).optional(),
    serviceRates: z.record(z.string().regex(/^\d+$/), z.coerce.number().min(0)).optional(),
    grossTotal: z.coerce.number().min(0, "Total cannot be negative."),
    discountAmount: z.coerce.number({ error: "Reload this page, then save again: discounts are now in taka." }).min(0, "Discount cannot be negative."),
    amountPaid: z.coerce.number().min(0, "Paid amount cannot be negative."),
    paymentStatus: z.enum(["unpaid", "due", "cash", "bkash", "nagad", "card", "account"]),
    accountHolder: z.enum(ACCOUNT_PAY_HOLDERS).nullable().optional(),
    dueReference: z.enum(DUE_REFERENCES).nullable().optional(),
    dueBillImage: z.string().max(1_600_000).nullable().optional(),
    existingSaleId: z.coerce.number().int().positive().nullable().optional(),
    sheetKey: z.string().max(60).nullable().optional(),
    sheetRev: z.number().int().positive().nullable().optional(),
  })
  .superRefine((row, ctx) => {
    if (row.paymentStatus === "account" && !row.accountHolder) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["accountHolder"],
        message: "Select whose account received payment (Rafsun, Ikti, Karim, or Hamid).",
      });
    }
    if (row.paymentStatus === "due") {
      if (!row.dueReference) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["dueReference"],
          message: "Select an authorized Reference (Rafsun, Hamid, Ikti, or Karim) for every Due row.",
        });
      }
      if (!row.dueBillImage || !BILL_IMAGE_RE.test(row.dueBillImage.trim())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["dueBillImage"],
          message: "Upload the signed Due bill photo from phone or device before closing.",
        });
      }
    }
  });

const createMemoSchema = z.object({
  saleDate: z.string().refine(isValidIsoDate, "Select a valid sale date."),
  existingMemoId: z.coerce.number().int().positive().nullable().optional(),
  openMemoIds: z.array(z.coerce.number().int().positive()).max(100).optional(),
  emptyRows: z
    .array(z.object({ sheetKey: z.string().max(60), sheetRev: z.number().int().positive().nullable() }))
    .max(200)
    .optional(),
  rows: z.array(saleRowSchema).min(1, "Add at least one row to the sale memo.").max(100, "Maximum 100 rows per memo."),
});

export type CreateMemoActionResult =
  | { ok: true; memoId: number; memoIds: number[]; grandPaid: string; grandDue: string }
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
      memoIds: res.memoIds,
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

const billSchema = z.object({
  saleDate: z.string().refine(isValidIsoDate, "Select a valid sale date.").nullable(),
  customerMobile: z
    .string()
    .trim()
    .refine((v) => v === "01" || /^01\d{9}$/.test(v), "Enter the full 11-digit mobile number, or leave it empty."),
  carName: z.string().trim().min(1, "Enter car name.").max(100),
  color: z.string().trim().max(50),
  carReg: z.string().trim().max(20),
  lines: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Every line on the invoice needs a service name.").max(100),
        amount: z.coerce.number().min(0, "A line's amount cannot be negative."),
      })
    )
    .min(1)
    .max(30)
    .nullable(),
  discountAmount: z.coerce.number().min(0, "Discount cannot be negative."),
  amountPaid: z.coerce.number().min(0, "Paid amount cannot be negative."),
  paymentStatus: z.enum(["unpaid", "due", "cash", "bkash", "nagad", "card", "account"]),
  accountHolder: z.enum(ACCOUNT_PAY_HOLDERS).nullable(),
  dueReference: z.enum(DUE_REFERENCES).nullable(),
});

const BILL_PAGES = ["/", "/sales", "/sales/new", "/services", "/cars", "/dues", "/reports/monthly", "/reports/month-to-month"];

export async function updateSaleFromBillAction(
  saleId: number,
  payload: z.input<typeof billSchema>
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireActionSession();
  const parsed = billSchema.safeParse(payload);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the invoice." };
  if (!Number.isInteger(saleId) || saleId <= 0) return { ok: false, error: "Invalid sale ID." };
  try {
    await updateSaleFromBill(await getDb(), saleId, parsed.data);
    BILL_PAGES.forEach((path) => revalidatePath(path));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: userMessage(err) };
  }
}

export async function deleteSaleAction(
  saleId: number,
  reason: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await requireActionSession();
  if (!Number.isInteger(saleId) || saleId <= 0) {
    return { ok: false, error: "Invalid sale ID." };
  }
  const cleanReason = typeof reason === "string" ? reason.trim() : "";
  if (cleanReason.length < 2 || cleanReason.length > 500) {
    return { ok: false, error: "Enter a reason for removing this sale (2 to 500 characters)." };
  }
  try {
    const db = await getDb();
    const removedBy = session.displayName
      ? `${session.displayName} (@${session.username})`
      : `@${session.username}`;
    await deleteSale(db, saleId, {
      reason: cleanReason,
      removedBy,
      source: "ledger",
    });
    revalidatePath("/");
    revalidatePath("/sales");
    revalidatePath("/dues");
    revalidatePath("/reports/removed");
    revalidatePath("/reports/monthly");
    revalidatePath("/reports/month-to-month");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: userMessage(err) };
  }
}
