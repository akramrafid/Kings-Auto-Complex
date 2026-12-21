import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getItemStockInfo } from "@/server/stock";

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rawId = request.nextUrl.searchParams.get("item_id");
  const itemId = Number(rawId);
  if (!Number.isInteger(itemId) || itemId <= 0) {
    return NextResponse.json({ error: "Item ID is required" }, { status: 400 });
  }

  const db = await getDb();
  const info = await getItemStockInfo(db, itemId);
  if (!info) {
    return NextResponse.json({ error: "Item not found" }, { status: 404 });
  }

  return NextResponse.json(info);
}
