import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { defaultSalaryPeriod, isValidIsoDate, todayInDhaka } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { getSalaryPeriodSummary } from "@/server/salary";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ staffId: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { staffId: rawId } = await context.params;
  const staffId = Number(rawId);
  if (!Number.isInteger(staffId) || staffId <= 0) {
    return NextResponse.json({ error: "Invalid staff ID" }, { status: 400 });
  }

  const fallback = defaultSalaryPeriod(todayInDhaka());
  const startDate = request.nextUrl.searchParams.get("start_date") || fallback.startDate;
  const endDate = request.nextUrl.searchParams.get("end_date") || fallback.endDate;
  const excludeRaw = request.nextUrl.searchParams.get("exclude_salary_id");
  const excludeSalaryId = excludeRaw ? Number(excludeRaw) : undefined;

  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
    return NextResponse.json({ error: "Invalid date format (YYYY-MM-DD required)" }, { status: 400 });
  }

  const db = await getDb();
  const summary = await getSalaryPeriodSummary(db, {
    staffId,
    startDate,
    endDate,
    excludeSalaryId: Number.isInteger(excludeSalaryId) ? excludeSalaryId : undefined,
  });

  if (!summary) {
    return NextResponse.json({ error: "Staff member not found" }, { status: 404 });
  }

  return NextResponse.json(summary);
}
