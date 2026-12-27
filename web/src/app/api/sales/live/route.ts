import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { ACCOUNT_PAY_HOLDERS } from "@/lib/constants";
import { isValidIsoDate } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { userMessage } from "@/lib/errors";
import { uncountSheetRow, upsertLiveSaleRow } from "@/server/sales";

const sheetRowSchema = z.object({
  sheetKey: z.string({ error: "Reload this page, then save again." }).min(1).max(60),
  sheetRev: z.number({ error: "Reload this page, then save again." }).int().positive(),
});

const liveRowSchema = sheetRowSchema.extend({
  saleDate: z.string().refine(isValidIsoDate, "Select a valid sale date."),
  memoId: z.coerce.number().int().positive().nullable().optional(),
  row: z.object({
    staffId: z.coerce.number().int().positive("Select a staff member."),
    staffIds: z.array(z.coerce.number().int().positive()).min(1).max(30).optional(),
    customerMobile: z
      .string()
      .trim()
      .refine((v) => v === "01" || /^01\d{9}$/.test(v), "Invalid mobile number."),
    carName: z.string().trim().min(1).max(100),
    color: z.string().trim().min(1).max(50),
    carReg: z.string().trim().max(20).default(""),
    serviceId: z.coerce.number().int().positive("Select a service."),
    serviceIds: z.array(z.coerce.number().int().positive()).min(1).max(30).optional(),
    serviceRates: z.record(z.string().regex(/^\d+$/), z.coerce.number().min(0)).optional(),
    grossTotal: z.coerce.number().min(0),
    discountAmount: z.coerce.number({ error: "Reload this page, then save again: discounts are now in taka." }).min(0, "Discount cannot be negative."),
    amountPaid: z.coerce.number().min(0),
    paymentStatus: z.enum(["cash", "bkash", "nagad", "card", "account"]),
    accountHolder: z.enum(ACCOUNT_PAY_HOLDERS).nullable().optional(),
  }).superRefine((row, ctx) => {
    if (row.paymentStatus === "account" && !row.accountHolder) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["accountHolder"],
        message: "Select whose account received payment (Rafsun, Ikti, Karim, or Hamid).",
      });
    }
  }),
});

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } } as const;

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host = request.headers.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

function revalidateLedgerViews() {
  revalidatePath("/");
  revalidatePath("/sales");
  revalidatePath("/dues");
  revalidatePath("/reports/monthly");
  revalidatePath("/reports/month-to-month");
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403, ...NO_STORE });
  }
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, ...NO_STORE });
  }
  if (session.readOnly) {
    return NextResponse.json(
      { ok: false, error: "View-only mode on mobile devices. Use the shop PC to make changes." },
      { status: 403, ...NO_STORE }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request payload." }, { status: 400, ...NO_STORE });
  }

  const parsed = liveRowSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Complete required fields to count this sale." },
      { status: 400, ...NO_STORE }
    );
  }

  try {
    const db = await getDb();
    const res = await upsertLiveSaleRow(db, parsed.data);
    revalidateLedgerViews();
    return NextResponse.json({ ok: true, ...res }, NO_STORE);
  } catch (err) {
    return NextResponse.json({ ok: false, error: userMessage(err) }, { status: 500, ...NO_STORE });
  }
}

export async function DELETE(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403, ...NO_STORE });
  }
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, ...NO_STORE });
  }
  if (session.readOnly) {
    return NextResponse.json(
      { ok: false, error: "View-only mode on mobile devices. Use the shop PC to make changes." },
      { status: 403, ...NO_STORE }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request payload." }, { status: 400, ...NO_STORE });
  }

  const parsed = sheetRowSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Reload this page, then save again." }, { status: 400, ...NO_STORE });
  }

  try {
    const res = await uncountSheetRow(await getDb(), parsed.data);
    revalidateLedgerViews();
    return NextResponse.json({ ok: true, ...res }, NO_STORE);
  } catch (err) {
    return NextResponse.json({ ok: false, error: userMessage(err) }, { status: 500, ...NO_STORE });
  }
}
