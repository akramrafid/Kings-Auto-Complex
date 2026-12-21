import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { globalSearch } from "@/server/reports";

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const q = (request.nextUrl.searchParams.get("q") ?? "").slice(0, 100);
  try {
    const db = await getDb();
    const results = await globalSearch(db, q);
    return NextResponse.json(results, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Search temporarily unavailable." }, { status: 500 });
  }
}
