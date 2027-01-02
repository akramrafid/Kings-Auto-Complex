import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { userMessage } from "@/lib/errors";
import { getDatabaseSummary } from "@/server/backup";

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
      { ok: false, error: "Manual sync is available from the shop PC or full-access accounts." },
      { status: 403, ...NO_STORE }
    );
  }

  try {
    const db = await getDb();
    if (!db.sync || db.mode !== "turso-replica") {
      const summary = await getDatabaseSummary(db);
      return NextResponse.json(
        { ok: true, syncedAt: new Date().toISOString(), summary },
        NO_STORE
      );
    }

    const synced = await db.sync();
    if (!synced.ok) {
      return NextResponse.json({ ok: false, error: synced.error }, { status: 502, ...NO_STORE });
    }

    revalidatePath("/");
    revalidatePath("/sales");
    revalidatePath("/dues");
    revalidatePath("/account");
    const summary = await getDatabaseSummary(db);
    return NextResponse.json(
      { ok: true, syncedAt: synced.syncedAt, summary },
      NO_STORE
    );
  } catch (err) {
    return NextResponse.json({ ok: false, error: userMessage(err) }, { status: 500, ...NO_STORE });
  }
}
