import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { userMessage } from "@/lib/errors";
import { createVerifiedBackupBuffer } from "@/server/backup";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "private, no-store" } }
    );
  }
  if (session.readOnly) {
    return NextResponse.json(
      { ok: false, error: "Database backup downloads are disabled in mobile View-Only mode." },
      { status: 403, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  try {
    const db = await getDb();
    const { buffer, filename } = await createVerifiedBackupBuffer(db);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.sqlite3",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(buffer.byteLength),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: userMessage(err) },
      { status: 500, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}
