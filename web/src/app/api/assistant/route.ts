import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { todayInDhaka } from "@/lib/dates";
import { answerWorkshopQuestion } from "@/server/assistant";

const BodySchema = z.object({
  query: z.string().max(400).trim().max(300),
});

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Query is too long or invalid." }, { status: 400 });
  }

  try {
    const db = await getDb();
    const reply = await answerWorkshopQuestion(db, parsed.data.query, todayInDhaka());
    return NextResponse.json(reply, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Temporary database error. Please try again." }, { status: 500 });
  }
}
