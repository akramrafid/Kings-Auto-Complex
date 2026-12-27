import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Plus } from "@/components/ui/icons";
import { requirePageSession } from "@/lib/auth";
import {
  defaultSalaryPeriod,
  formatDateDisplay,
  resolveDateRangeParams,
  todayInDhaka,
} from "@/lib/dates";
import { getDb } from "@/lib/db";
import { formatTaka } from "@/lib/money";
import { getSalaryPeriodSummary } from "@/server/salary";
import { PageHeader } from "@/components/ui/page-header";
import { DateRangeBar } from "@/components/ui/date-range-bar";
import { StatusBadge } from "@/components/ui/status-badge";

export const metadata = { title: "Staff Salary Report" };

export default async function StaffSalaryReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ start?: string; end?: string }>;
}) {
  const session = await requirePageSession();
  const { id } = await params;
  const sp = await searchParams;
  const staffId = Number(id);
  if (!Number.isInteger(staffId) || staffId <= 0) notFound();

  const db = await getDb();
  const today = todayInDhaka();
  const fallback = defaultSalaryPeriod(today);
  const { startDate, endDate } = resolveDateRangeParams(sp, fallback);

  const summary = await getSalaryPeriodSummary(db, { staffId, startDate, endDate });
  if (!summary) notFound();

  return (
    <div className="space-y-4">
      <PageHeader
        title={`Salary Report — ${summary.staffName}`}
        subtitle={`Period: ${formatDateDisplay(startDate)} to ${formatDateDisplay(endDate)}`}
        actions={
          <>
            <Link href="/salary/staff" className="kac-btn kac-btn-secondary kac-btn-sm">
              <ArrowLeft className="h-4 w-4" />
              All Staff
            </Link>
            {!session.readOnly ? (
              <Link href={`/salary/pay?staffId=${staffId}`} className="kac-btn kac-btn-primary kac-btn-sm">
                <Plus className="h-4 w-4" />
                Record Payment
              </Link>
            ) : null}
          </>
        }
      />

      <DateRangeBar startDate={startDate} endDate={endDate} today={today} showPrint />

      {/* Period Summary Ledger */}
      <div className="kac-sheet overflow-hidden">
        <table className="kac-table">
          <thead>
            <tr>
              <th>Monthly Salary</th>
              <th className="text-right">Total Received</th>
              <th className="text-right">Remaining</th>
              <th className="text-right">Paid Status</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="num text-lg font-bold">{formatTaka(summary.monthlySalary)}</td>
              <td className="text-right num text-lg font-bold" style={{ color: "var(--success-fg)" }}>
                {formatTaka(summary.received)}
              </td>
              <td className="text-right num text-lg font-bold">{formatTaka(summary.remaining)}</td>
              <td className="text-right">
                <StatusBadge
                  status={summary.paidStatus ? "paid" : "remaining"}
                  label={summary.paidStatus ? "Paid" : "Remaining"}
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Individual disbursements in period */}
      <div className="kac-sheet overflow-hidden">
        <div
          className="px-4 py-3 border-b text-xs font-bold uppercase tracking-wider"
          style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)", color: "var(--fg-secondary)" }}
        >
          Payments in Selected Period ({summary.payments.length})
        </div>
        <table className="kac-table">
          <thead>
            <tr>
              <th>Payment ID</th>
              <th>Date</th>
              <th className="text-right">Amount</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {summary.payments.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-8 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
                  No salary payments recorded in this period.
                </td>
              </tr>
            ) : (
              summary.payments.map((p) => (
                <tr key={p.salaryId}>
                  <td className="font-mono text-xs">#{p.salaryId}</td>
                  <td className="num text-xs">
                    {formatDateDisplay(p.salaryDate)}
                    {p.period ? (
                      <div className="text-[11px] mt-0.5" style={{ color: "var(--fg-muted)" }}>
                        For {formatDateDisplay(p.period.startDate)} – {formatDateDisplay(p.period.endDate)}
                      </div>
                    ) : null}
                  </td>
                  <td className="text-right num font-semibold">{formatTaka(p.amount)}</td>
                  <td>
                    <StatusBadge
                      status={p.paidStatus ? "paid" : "remaining"}
                      label={p.paidStatus ? "Paid" : "Advance"}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
