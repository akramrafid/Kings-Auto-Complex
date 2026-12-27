import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { isValidIsoDate } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { userMessage } from "@/lib/errors";
import { upsertLiveExpenseRow } from "@/server/expenses";

const liveExpenseSchema = z.object({
  sheetKey: z.string({ error: "Reload this page, then save again." }).min(1).max(60),
  sheetRev: z.number({ error: "Reload this page, then save again." }).int().positive(),
  costDate: z.string().refine(isValidIsoDate, "Select a valid expense date."),
  costName: z.string().trim().max(100).default(""),
  costAmount: z.coerce.number().positive("Expense amount must be greater than 0."),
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

function revalidateExpenseViews() {
  revalidatePath("/");
  revalidatePath("/expenses");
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

  const parsed = liveExpenseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid expense row." },
      { status: 400, ...NO_STORE }
    );
  }

  try {
    const db = await getDb();
    const res = await upsertLiveExpenseRow(db, parsed.data);
    revalidateExpenseViews();
    return NextResponse.json({ ok: true, ...res }, NO_STORE);
  } catch (err) {
    return NextResponse.json({ ok: false, error: userMessage(err) }, { status: 400, ...NO_STORE });
  }
}
