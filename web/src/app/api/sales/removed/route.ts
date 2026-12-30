import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { ACCOUNT_PAY_HOLDERS, DUE_REFERENCES } from "@/lib/constants";
import { isValidIsoDate } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { userMessage } from "@/lib/errors";
import { requiresCounterRemovalOtp, verifyAndConsumeRemovalOtp } from "@/server/removal-otp";
import { removeCounterRowAndLog } from "@/server/sales";

const removeCounterSchema = z.object({
  saleDate: z.string().refine(isValidIsoDate, "Select a valid sale date."),
  memoId: z.coerce.number().int().positive().nullable().optional(),
  saleId: z.coerce.number().int().positive().nullable().optional(),
  sheetKey: z.string().max(60).nullable().optional(),
  sheetRev: z.number().int().positive().nullable().optional(),
  reason: z
    .string()
    .trim()
    .min(2, "Please write why you are removing this entry (at least 2 characters).")
    .max(500, "Reason must be 500 characters or fewer."),
  customerMobile: z.string().trim().max(30).default(""),
  carName: z.string().trim().max(120).default(""),
  color: z.string().trim().max(60).default(""),
  carReg: z.string().trim().max(30).default(""),
  serviceNames: z.string().trim().max(500).default(""),
  staffNames: z.string().trim().max(300).default(""),
  grossTotal: z.coerce.number().min(0).default(0),
  discountAmount: z.coerce.number().min(0).default(0),
  amountPaid: z.coerce.number().min(0).default(0),
  paymentStatus: z.enum(["unpaid", "due", "cash", "bkash", "nagad", "card", "account"]).default("unpaid"),
  dueReference: z.enum(DUE_REFERENCES).nullable().optional(),
  accountHolder: z.enum(ACCOUNT_PAY_HOLDERS).nullable().optional(),
  otpId: z.coerce.number().int().positive().nullable().optional(),
  otpCode: z.string().trim().max(12).nullable().optional(),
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

  const parsed = removeCounterSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Please provide a reason for removing this entry." },
      { status: 400, ...NO_STORE }
    );
  }

  try {
    const db = await getDb();
    const needsOtp = requiresCounterRemovalOtp(session.username, parsed.data);
    if (needsOtp) {
      const check = await verifyAndConsumeRemovalOtp(db, {
        username: session.username,
        otpId: parsed.data.otpId,
        otpCode: parsed.data.otpCode,
        target: parsed.data,
      });
      if (!check.ok) {
        return NextResponse.json({ ok: false, error: check.error }, { status: check.status, ...NO_STORE });
      }
    }

    const baseRemovedBy = session.displayName
      ? `${session.displayName} (@${session.username})`
      : `@${session.username}`;
    const removedBy = needsOtp ? `${baseRemovedBy} · Email Verified` : baseRemovedBy;
    const res = await removeCounterRowAndLog(db, {
      ...parsed.data,
      removedBy,
    });
    revalidatePath("/");
    revalidatePath("/sales");
    revalidatePath("/dues");
    revalidatePath("/reports/removed");
    revalidatePath("/reports/monthly");
    revalidatePath("/reports/month-to-month");
    revalidatePath("/reports/staff");
    return NextResponse.json({ ok: true, removedId: res.removedId, nextMemoId: res.nextMemoId }, NO_STORE);
  } catch (err) {
    return NextResponse.json({ ok: false, error: userMessage(err) }, { status: 500, ...NO_STORE });
  }
}
