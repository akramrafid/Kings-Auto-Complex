import React from "react";
import { requirePageSession } from "@/lib/auth";
import {
  currentMonthToDateRange,
  resolveDateRangeParams,
  todayInDhaka,
} from "@/lib/dates";
import { getDb } from "@/lib/db";
import { getReportRangePref } from "@/server/prefs";
import { getStaffWiseReport } from "@/server/reports";
import { StaffReportClient } from "./staff-report-client";

export const metadata = { title: "Staff-Wise Report" };

export default async function StaffWiseReportPage({
  searchParams,
}: {
  searchParams: Promise<{
    start?: string;
    end?: string;
    staffId?: string;
    all?: string;
  }>;
}) {
  await requirePageSession();
  const params = await searchParams;
  const db = await getDb();
  const today = todayInDhaka();
  const defaultRange = currentMonthToDateRange(today);
  const saved = await getReportRangePref(db, "staff_report", defaultRange);
  const { startDate, endDate } = resolveDateRangeParams(params, saved);

  const report = await getStaffWiseReport(db, { startDate, endDate });
  const initialStaffId =
    params.staffId && /^\d+$/.test(params.staffId.trim()) ? Number(params.staffId) : null;

  return (
    <StaffReportClient
      report={report}
      today={today}
      initialStaffId={initialStaffId}
      showAllRows={params.all === "1"}
    />
  );
}
