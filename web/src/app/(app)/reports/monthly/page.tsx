import React from "react";
import { ACCOUNT_PAY_HOLDERS } from "@/lib/constants";
import { requirePageSession } from "@/lib/auth";
import {
  formatDateDisplay,
  lastFullMonthRange,
  resolveDateRangeParams,
  todayInDhaka,
} from "@/lib/dates";
import { getDb } from "@/lib/db";
import { formatTaka, toDecimal } from "@/lib/money";
import { getReportRangePref } from "@/server/prefs";
import { getMonthlyStatement } from "@/server/reports";
import { PageHeader } from "@/components/ui/page-header";
import { DateRangeBar } from "@/components/ui/date-range-bar";
import { PrintLetterhead } from "@/components/ui/print-letterhead";
import { StatusBadge } from "@/components/ui/status-badge";

export const metadata = { title: "Monthly Statement" };

export default async function MonthlyStatementPage({
  searchParams,
}: {
  searchParams: Promise<{ start?: string; end?: string }>;
}) {
  await requirePageSession();
  const params = await searchParams;
  const db = await getDb();
  const today = todayInDhaka();
  const defaultRange = lastFullMonthRange(today);
  const saved = await getReportRangePref(db, "monthly_statement", defaultRange);

  const { startDate, endDate } = resolveDateRangeParams(params, saved);

  const stmt = await getMonthlyStatement(db, { startDate, endDate, today });
  const monthlyProfitDec = toDecimal(stmt.monthlyProfit);
  const todayProfitDec = toDecimal(stmt.todayProfit);

  return (
    <div className="print-sheet">
      <PageHeader
        title="Monthly Cash Sale & Profit Statement"
        subtitle={`Reconciliation for ${formatDateDisplay(startDate)} — ${formatDateDisplay(
          endDate
        )}. Profit = Sales + Dues Received − Expenses − Salaries.`}
      />

      <DateRangeBar
        startDate={startDate}
        endDate={endDate}
        today={today}
        prefKey="monthly_statement"
        showPrint
      />

      <div className="kac-sheet p-5 sm:p-7 space-y-6">
        <PrintLetterhead
          documentTitle="Monthly Cash Sale & Profit Statement"
          subtitle={`Period: ${formatDateDisplay(startDate)} — ${formatDateDisplay(endDate)}`}
        />

        {/* Daily Reconciliation Table */}
        <div className="overflow-x-auto border rounded-md" style={{ borderColor: "var(--border-subtle)" }}>
          <table className="kac-table">
            <thead>
              <tr>
                <th>Date</th>
                <th className="text-right">Sale Total</th>
                <th className="text-right">Expense Total</th>
                <th className="text-right">Salary Total</th>
                <th className="text-right">Due Received Total</th>
                <th className="text-right">Daily Net</th>
              </tr>
            </thead>
            <tbody>
              {stmt.rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
                    No transactions recorded in this date range.
                  </td>
                </tr>
              ) : (
                stmt.rows.map((row) => {
                  const netDec = toDecimal(row.netProfit);
                  return (
                    <tr key={row.date}>
                      <td className="num font-medium whitespace-nowrap">
                        {formatDateDisplay(row.date)}
                      </td>
                      <td className="text-right num">{formatTaka(row.saleTotal)}</td>
                      <td className="text-right num">{formatTaka(row.costTotal)}</td>
                      <td className="text-right num">{formatTaka(row.salaryTotal)}</td>
                      <td className="text-right num">{formatTaka(row.dueReceivedTotal)}</td>
                      <td
                        className="text-right num font-semibold"
                        style={{
                          color: netDec.lt(0) ? "var(--status-unpaid-fg)" : "var(--status-cash-fg)",
                        }}
                      >
                        {formatTaka(row.netProfit)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot>
              <tr>
                <td>Grand Total</td>
                <td className="text-right num">{formatTaka(stmt.grandSaleTotal)}</td>
                <td className="text-right num">{formatTaka(stmt.grandCostTotal)}</td>
                <td className="text-right num">{formatTaka(stmt.grandSalaryTotal)}</td>
                <td className="text-right num">{formatTaka(stmt.grandDueReceivedTotal)}</td>
                <td
                  className="text-right num"
                  style={{
                    color: monthlyProfitDec.lt(0)
                      ? "var(--status-unpaid-fg)"
                      : "var(--status-cash-fg)",
                  }}
                >
                  {formatTaka(stmt.monthlyProfit)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Balanced 5-row Reconciliation & Payment Breakdown */}
        <div className="grid grid-cols-1 md:grid-cols-2 border break-inside-avoid" style={{ borderColor: "var(--border-subtle)" }}>
          <div className="border-b md:border-b-0 md:border-r" style={{ borderColor: "var(--border-subtle)" }}>
            <table className="kac-table">
              <thead>
                <tr>
                  <th colSpan={2}>Period Profit Reconciliation</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ color: "var(--fg-secondary)" }}>Gross Counter Sales</td>
                  <td className="text-right num font-medium">{formatTaka(stmt.grandSaleTotal)}</td>
                </tr>
                <tr>
                  <td style={{ color: "var(--fg-secondary)" }}>+ Dues Collected</td>
                  <td className="text-right num font-medium">{formatTaka(stmt.grandDueReceivedTotal)}</td>
                </tr>
                <tr>
                  <td style={{ color: "var(--fg-secondary)" }}>− Expenses &amp; Salaries</td>
                  <td className="text-right num font-medium">
                    −{formatTaka(toDecimal(stmt.grandCostTotal).plus(toDecimal(stmt.grandSalaryTotal)))}
                  </td>
                </tr>
                <tr>
                  <td className="font-bold">Period Net Profit</td>
                  <td
                    className="text-right num text-base font-bold"
                    style={{
                      color: monthlyProfitDec.lt(0)
                        ? "var(--status-unpaid-fg)"
                        : "var(--status-cash-fg)",
                    }}
                  >
                    {formatTaka(stmt.monthlyProfit)}
                  </td>
                </tr>
                <tr>
                  <td className="font-semibold">Today&apos;s Profit ({formatDateDisplay(today)})</td>
                  <td
                    className="text-right num font-bold"
                    style={{
                      color: todayProfitDec.lt(0)
                        ? "var(--status-unpaid-fg)"
                        : "var(--status-cash-fg)",
                    }}
                  >
                    {formatTaka(stmt.todayProfit)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div>
            <table className="kac-table">
              <thead>
                <tr>
                  <th colSpan={2}>Today&apos;s Sales by Payment Status ({formatDateDisplay(today)})</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <StatusBadge status="unpaid" label="Unpaid (Without Due)" />
                  </td>
                  <td className="text-right num font-semibold">
                    {formatTaka(stmt.todayByStatus.unpaid)}
                  </td>
                </tr>
                <tr>
                  <td>
                    <StatusBadge status="cash" label="Cash" />
                  </td>
                  <td className="text-right num font-semibold">
                    {formatTaka(stmt.todayByStatus.cash)}
                  </td>
                </tr>
                <tr>
                  <td>
                    <StatusBadge status="bkash" label="bKash" />
                  </td>
                  <td className="text-right num font-semibold">
                    {formatTaka(stmt.todayByStatus.bkash)}
                  </td>
                </tr>
                <tr>
                  <td>
                    <StatusBadge status="card" label="Card" />
                  </td>
                  <td className="text-right num font-semibold">
                    {formatTaka(stmt.todayByStatus.card)}
                  </td>
                </tr>
                <tr>
                  <td>
                    <StatusBadge status="nagad" label="Nagad" />
                  </td>
                  <td className="text-right num font-semibold">
                    {formatTaka(stmt.todayByStatus.nagad)}
                  </td>
                </tr>
                <tr>
                  <td>
                    <StatusBadge status="account" label="Accounts Pay" />
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {ACCOUNT_PAY_HOLDERS.map((holder) => {
                        const holderAmt = toDecimal(stmt.todayByStatus.accountByHolder[holder]);
                        if (holderAmt.isZero()) return null;
                        return (
                          <span
                            key={holder}
                            className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold num"
                            style={{
                              backgroundColor: "var(--bg-subtle)",
                              borderColor: "var(--border-subtle)",
                              color: "var(--fg-secondary)",
                            }}
                          >
                            {holder}: <strong style={{ color: "var(--fg-primary)" }}>{formatTaka(holderAmt)}</strong>
                          </span>
                        );
                      })}
                    </div>
                  </td>
                  <td className="text-right num font-semibold align-top">
                    {formatTaka(stmt.todayByStatus.account)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
