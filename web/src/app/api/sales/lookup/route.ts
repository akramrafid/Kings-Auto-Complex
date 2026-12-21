import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { lookupVehicleByMobile } from "@/server/sales";

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const mobile = (request.nextUrl.searchParams.get("mobile") ?? "").slice(0, 20);
  try {
    const db = await getDb();
    const match = await lookupVehicleByMobile(db, mobile);
    return NextResponse.json({ match }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Lookup temporarily unavailable." }, { status: 500 });
  }
}
