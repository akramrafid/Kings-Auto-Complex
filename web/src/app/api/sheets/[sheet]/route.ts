import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { isValidIsoDate } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { userMessage } from "@/lib/errors";
import { loadSheet, saveSheetRows } from "@/server/sheets";

const sheetSchema = z.enum(["sales", "expenses"]);
const keySchema = z.string().regex(/^[0-9a-z-]{10,60}$/);

const MAX_ROW_LENGTH = 1_700_000; // a Due row carries its bill photo

const saveSchema = z.object({
  date: z.string().refine(isValidIsoDate, "Select a valid date."),
  setDate: z.boolean(),
  rows: z
    .array(
      z.object({
        key: keySchema,
        rev: z.number().int().positive().nullable(),
        liveId: z.number().int().positive().nullable().optional(),
        data: z
          .record(z.string(), z.unknown())
          .refine((d) => JSON.stringify(d).length <= MAX_ROW_LENGTH, "This row is too large to share."),
      })
    )
    .max(200),
  removed: z.array(keySchema).max(200),
});

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } } as const;

type Context = { params: Promise<{ sheet: string }> };

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host.toLowerCase() === request.headers.get("host")?.toLowerCase();
  } catch {
    return false;
  }
}

const refuse = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status, ...NO_STORE });

export async function GET(request: NextRequest, context: Context) {
  if (!(await getSession())) return refuse("Unauthorized", 401);
  const sheet = sheetSchema.safeParse((await context.params).sheet);
  const since = Number(request.nextUrl.searchParams.get("since") ?? 0);
  if (!sheet.success || !Number.isSafeInteger(since) || since < 0) return refuse("Not found", 404);
  try {
    return NextResponse.json({ ok: true, ...(await loadSheet(await getDb(), sheet.data, since)) }, NO_STORE);
  } catch (err) {
    return refuse(userMessage(err), 500);
  }
}

export async function POST(request: NextRequest, context: Context) {
  if (!isSameOrigin(request)) return refuse("Forbidden", 403);
  const session = await getSession();
  if (!session) return refuse("Unauthorized", 401);
  if (session.readOnly) {
    return refuse("View-only mode on mobile devices. Use the shop PC to make changes.", 403);
  }
  const sheet = sheetSchema.safeParse((await context.params).sheet);
  if (!sheet.success) return refuse("Not found", 404);
  const parsed = saveSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? "Invalid request payload.", 400);
  // A sale row is only removed with a reason, through /api/sales/removed
  if (sheet.data === "sales" && parsed.data.removed.length > 0) return refuse("Give a reason to remove a sale.", 400);
  try {
    return NextResponse.json({ ok: true, ...(await saveSheetRows(await getDb(), sheet.data, parsed.data)) }, NO_STORE);
  } catch (err) {
    return refuse(userMessage(err), 500);
  }
}
