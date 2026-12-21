import React from "react";
import Link from "next/link";
import { FileBarChart2, Plus } from "@/components/ui/icons";
import { requirePageSession } from "@/lib/auth";
import {
  defaultSalaryPeriod,
  formatDateDisplay,
  isValidIsoDate,
  todayInDhaka,
} from "@/lib/dates";
import { getDb } from "@/lib/db";
import { formatTaka } from "@/lib/money";
import { listStaffSalaryOverview } from "@/server/salary";
import { PageHeader } from "@/components/ui/page-header";
import { DateRangeBar } from "@/components/ui/date-range-bar";
import { StatusBadge } from "@/components/ui/status-badge";

export const metadata = { title: "Staff Salary Overview" };

export default async function SalaryStaffOverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ start?: string; end?: string }>;
}) {
  await requirePageSession();
  const params = await searchParams;
  const db = await getDb();
  const today = todayInDhaka();
  const fallback = defaultSalaryPeriod(today);
  const startDate =
    isValidIsoDate(params.start) && (!params.end || params.start <= params.end)
      ? params.start
      : fallback.startDate;
  const endDate =
    isValidIsoDate(params.end) && params.end >= startDate ? params.end : fallback.endDate;

  const rows = await listStaffSalaryOverview(db, { startDate, endDate });

  return (
    <div>
      <PageHeader
        title="Staff Salary Overview"
        subtitle={`Payroll progress for ${formatDateDisplay(startDate)} — ${formatDateDisplay(endDate)}. Select any staff member for a detailed statement.`}
        actions={
          <Link href="/salary/pay" className="kac-btn kac-btn-primary kac-btn-sm">
            <Plus className="h-4 w-4" />
            Pay Salary
          </Link>
        }
      />

      <DateRangeBar startDate={startDate} endDate={endDate} today={today} />

      <div className="kac-sheet overflow-hidden">
        <div className="overflow-x-auto">
          <table className="kac-table">
            <thead>
              <tr>
                <th className="w-16">ID</th>
                <th>Staff Name</th>
                <th className="text-right">Monthly Salary</th>
                <th className="text-right">Received in Period</th>
                <th className="text-right">Remaining</th>
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.staffId} className={r.isArchived ? "opacity-60" : undefined}>
                  <td className="font-mono text-xs" style={{ color: "var(--fg-muted)" }}>
                    #{r.staffId}
                  </td>
                  <td className="font-medium">
                    {r.staffName}
                    {r.isArchived ? (
                      <span className="ml-2">
                        <StatusBadge status="archived" />
                      </span>
                    ) : null}
                  </td>
                  <td className="text-right num">{formatTaka(r.monthlySalary)}</td>
                  <td className="text-right num font-medium" style={{ color: "var(--success-fg)" }}>
                    {formatTaka(r.received)}
                  </td>
                  <td className="text-right num font-semibold">{formatTaka(r.remaining)}</td>
                  <td>
                    <StatusBadge
                      status={r.paidStatus ? "paid" : "remaining"}
                      label={r.paidStatus ? "Paid" : "Remaining"}
                    />
                  </td>
                  <td className="text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Link
                        href={`/salary/staff/${r.staffId}?start=${startDate}&end=${endDate}`}
                        className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2.5"
                      >
                        <FileBarChart2 className="h-3.5 w-3.5" />
                        Report
                      </Link>
                      <Link
                        href={`/salary/pay?staffId=${r.staffId}`}
                        className="kac-btn kac-btn-primary kac-btn-sm py-1 px-2.5"
                      >
                        Pay
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
