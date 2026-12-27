import React from "react";
import Link from "next/link";
import { Plus, Search } from "@/components/ui/icons";
import { requirePageSession } from "@/lib/auth";
import {
  currentMonthToDateRange,
  formatDateDisplay,
  formatMonthName,
  parseIsoParts,
  resolveDateRangeParams,
  todayInDhaka,
} from "@/lib/dates";
import { getDb } from "@/lib/db";
import { addMoney, formatTaka, toDecimal } from "@/lib/money";
import { listDueCollectionsForDate, type TodayDueCollectionsSummary } from "@/server/dues";
import { getReportRangePref } from "@/server/prefs";
import {
  listSalesAll,
  listSalesByService,
  listSalesRange,
  listSalesToday,
} from "@/server/sales";
import { PageHeader } from "@/components/ui/page-header";
import { DueCollectionsTable } from "@/components/ui/due-collections-table";
import { DateRangeBar } from "@/components/ui/date-range-bar";
import { Pagination } from "@/components/ui/pagination";
import { PrintLetterhead } from "@/components/ui/print-letterhead";
import { SalesLedgerTable } from "./sales-table-client";

export const metadata = { title: "Sales Ledger" };

type SalesTab = "today" | "range" | "by-service" | "all";

const TABS: Array<{ id: SalesTab; label: string }> = [
  { id: "today", label: "Today" },
  { id: "range", label: "Date Range" },
  { id: "by-service", label: "By Service" },
  { id: "all", label: "All Sales" },
];

function formatServicePeriodTitle(startDate: string, endDate: string): string {
  const s = parseIsoParts(startDate);
  const e = parseIsoParts(endDate);
  const startMonth = formatMonthName(startDate);
  const endMonth = formatMonthName(endDate);
  if (s.year === e.year && s.month === e.month) {
    return startMonth;
  }
  if (s.year === e.year) {
    return `${startMonth} – ${endMonth}`;
  }
  return `${startMonth} ${s.year} – ${endMonth} ${e.year}`;
}

/** Sales, and with them the money received on older bills, so the total is what came in. */
function LedgerTotals({
  salesLabel,
  sales,
  dues,
}: {
  salesLabel: string;
  sales: string;
  dues: TodayDueCollectionsSummary;
}) {
  const hasDues = dues.items.length > 0;
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 num">
      <span className={hasDues ? "text-sm font-semibold" : "text-base font-bold"} style={{ color: "var(--gold-text)" }}>
        {salesLabel}: {formatTaka(sales)}
      </span>
      {hasDues ? (
        <>
          <span className="text-sm font-semibold" style={{ color: "var(--success-fg)" }}>
            + Dues Collected: {formatTaka(dues.totalAmount)}
          </span>
          <span className="text-base font-bold">
            Total Received: {formatTaka(addMoney(toDecimal(sales), toDecimal(dues.totalAmount)))}
          </span>
        </>
      ) : null}
    </div>
  );
}

function DuesCollectedSection({ dues, showDate = false }: { dues: TodayDueCollectionsSummary; showDate?: boolean }) {
  if (dues.items.length === 0) return null;
  return (
    <section className="kac-sheet overflow-hidden">
      <div
        className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2"
        style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--success-soft)", color: "var(--success-fg)" }}
      >
        <h2 className="text-sm font-bold">Dues Collected ({dues.items.length})</h2>
        <span className="num text-sm font-bold">+{formatTaka(dues.totalAmount)}</span>
      </div>
      <DueCollectionsTable items={dues.items} showDate={showDate} />
    </section>
  );
}

export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<{
    all?: string;
    tab?: string;
    page?: string;
    start?: string;
    end?: string;
    mobile?: string;
    registration?: string;
    memo?: string;
  }>;
}) {
  const session = await requirePageSession();
  const params = await searchParams;
  const tab: SalesTab =
    params.tab === "range" || params.tab === "by-service" || params.tab === "all"
      ? params.tab
      : "today";
  const page = Number(params.page) || 1;
  const db = await getDb();
  const today = todayInDhaka();
  const defaultRange = currentMonthToDateRange(today);

  const resolveRange = async (prefKey: string) => {
    const saved = await getReportRangePref(db, prefKey, defaultRange);
    return resolveDateRangeParams(params, saved);
  };

  const mobile = params.mobile?.trim() ?? "";
  const registration = params.registration?.trim() ?? "";
  const memoId = /^\d+$/.test(params.memo?.trim() ?? "") ? Number(params.memo) : 0;

  const todayData = tab === "today" ? await listSalesToday(db, today, page) : null;
  const rangeWindow = tab === "range" ? await resolveRange("sales_range") : null;
  const rangeData =
    tab === "range" && rangeWindow
      ? await listSalesRange(db, {
          startDate: rangeWindow.startDate,
          endDate: rangeWindow.endDate,
          page,
          allRows: params.all === "1",
        })
      : null;
  const dues =
    tab === "today"
      ? await listDueCollectionsForDate(db, today)
      : rangeWindow
        ? await listDueCollectionsForDate(db, rangeWindow.startDate, rangeWindow.endDate)
        : null;
  const byServiceWindow = tab === "by-service" ? await resolveRange("sales_by_service") : null;
  const byServiceData =
    tab === "by-service" && byServiceWindow
      ? await listSalesByService(db, byServiceWindow)
      : null;
  const allData =
    tab === "all" ? await listSalesAll(db, { mobile, registration, memoId, page }) : null;

  return (
    <div>
      <PageHeader
        title="Sales Ledger"
        subtitle="Daily counter collections, date-range print statements, service breakdown, and searchable history."
        actions={
          !session.readOnly ? (
            <Link href="/sales/new" className="kac-btn kac-btn-primary kac-btn-sm">
              <Plus className="h-4 w-4" />
              New Sale Memo
            </Link>
          ) : undefined
        }
      />

      {/* Mode tabs */}
      <div className="no-print mb-5">
        <nav aria-label="Sales views" className="kac-tablist">
          {TABS.map((t) => {
            const active = t.id === tab;
            return (
              <Link
                key={t.id}
                href={`/sales?tab=${t.id}`}
                aria-current={active ? "page" : undefined}
                className="kac-tab"
              >
                {t.label}
              </Link>
            );
          })}
        </nav>
      </div>

      {todayData && dues ? (
          <div className="space-y-4">
            <div className="kac-sheet px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold">
                Counter Sales · {formatDateDisplay(today)}
              </div>
              <LedgerTotals salesLabel="Today Total" sales={todayData.totalAmount} dues={dues} />
            </div>
            <div className="kac-sheet overflow-hidden">
              <SalesLedgerTable items={todayData.items} mode="full" />
              <Pagination page={todayData.page} totalPages={todayData.totalPages} totalCount={todayData.totalCount} />
            </div>
            <DuesCollectedSection dues={dues} />
          </div>
      ) : null}

      {rangeWindow && rangeData && dues ? (
          <div className="space-y-4 print-sheet">
            <DateRangeBar
              startDate={rangeWindow.startDate}
              endDate={rangeWindow.endDate}
              today={today}
              prefKey="sales_range"
              showPrint
              extraParams={{ tab: "range" }}
            />
            <div className="hidden print:block">
              <PrintLetterhead
                documentTitle="Sales Report"
                subtitle={`${formatDateDisplay(rangeWindow.startDate)} — ${formatDateDisplay(rangeWindow.endDate)}`}
              />
            </div>
            <div className="kac-sheet overflow-hidden">
              <div
                className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <div className="text-sm font-semibold">
                  Sales · {formatDateDisplay(rangeWindow.startDate)} — {formatDateDisplay(rangeWindow.endDate)}
                </div>
                <LedgerTotals salesLabel="Range Total" sales={rangeData.totalAmount} dues={dues} />
              </div>
              <SalesLedgerTable items={rangeData.items} mode="range" />
              {params.all === "1" ? null : (
                <Pagination page={rangeData.page} totalPages={rangeData.totalPages} totalCount={rangeData.totalCount} />
              )}
            </div>
            <DuesCollectedSection dues={dues} showDate />
          </div>
      ) : null}

      {byServiceWindow && byServiceData ? (() => {
        const periodTitle = formatServicePeriodTitle(byServiceWindow.startDate, byServiceWindow.endDate);
        const categoryCount = byServiceData.groups.length;
        return (
          <div className="space-y-4 print-sheet">
            <DateRangeBar
              startDate={byServiceWindow.startDate}
              endDate={byServiceWindow.endDate}
              today={today}
              prefKey="sales_by_service"
              showPrint
              extraParams={{ tab: "by-service" }}
            />
            <div className="hidden print:block">
              <PrintLetterhead
                documentTitle={`Sales by Service (${periodTitle})`}
                subtitle={`${formatDateDisplay(byServiceWindow.startDate)} — ${formatDateDisplay(byServiceWindow.endDate)}`}
              />
            </div>

            <div
              className="kac-service-banner rounded-lg border px-5 py-4 flex flex-wrap items-center justify-between gap-3"
              style={{
                backgroundColor: "var(--rail-bg)",
                color: "var(--rail-fg)",
                borderColor: "var(--rail-border)",
              }}
            >
              <div>
                <div className="text-sm font-bold">
                  {periodTitle} Service Breakdown
                </div>
                <div className="kac-service-banner-sub text-xs" style={{ color: "var(--rail-muted)" }}>
                  {formatDateDisplay(byServiceWindow.startDate)} — {formatDateDisplay(byServiceWindow.endDate)} ·{" "}
                  {categoryCount} active service {categoryCount === 1 ? "category" : "categories"}
                </div>
              </div>
              <div className="text-right">
                <div
                  className="kac-service-banner-label text-[10px] uppercase tracking-wider font-bold"
                  style={{ color: "var(--gold-fill)" }}
                >
                  Grand Total
                </div>
                <div className="num text-2xl font-bold">{formatTaka(byServiceData.grandTotal)}</div>
              </div>
            </div>

            {categoryCount === 0 ? (
              <div className="kac-sheet p-10 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
                No sales recorded in this date range.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start print:grid-cols-1">
                {byServiceData.groups.map((grp) => {
                  const displayName = grp.serviceName.trim() || "Unassigned Service";
                  return (
                    <section
                      key={grp.serviceName}
                      className="kac-sheet overflow-hidden"
                    >
                      <div
                        className="px-4 py-3 border-b flex items-center justify-between gap-3 print:break-after-avoid"
                        style={{
                          borderColor: "var(--border-subtle)",
                          backgroundColor: "var(--bg-subtle)",
                        }}
                      >
                        <div className="min-w-0 flex items-baseline gap-2">
                          <h2 className="text-sm font-bold truncate" title={displayName}>
                            {displayName}
                          </h2>
                          <span
                            className="text-[11px] font-medium shrink-0"
                            style={{ color: "var(--fg-muted)" }}
                          >
                            {grp.days.length} {grp.days.length === 1 ? "day" : "days"}
                          </span>
                        </div>
                        <span
                          className="num text-sm font-bold shrink-0 whitespace-nowrap"
                          style={{ color: "var(--gold-text)" }}
                        >
                          {formatTaka(grp.serviceTotal)}
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="kac-table">
                          <thead>
                            <tr>
                              <th>Date</th>
                              <th className="text-right">Daily Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {grp.days.map((d) => (
                              <tr key={d.saleDate}>
                                <td className="num text-xs whitespace-nowrap">
                                  <Link
                                    href={`/sales?tab=range&start=${d.saleDate}&end=${d.saleDate}`}
                                    className="hover:underline"
                                  >
                                    {formatDateDisplay(d.saleDate)}
                                  </Link>
                                </td>
                                <td className="text-right num font-medium whitespace-nowrap">
                                  {formatTaka(d.total)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr>
                              <td>Service Total</td>
                              <td className="text-right num whitespace-nowrap">
                                {formatTaka(grp.serviceTotal)}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
          </div>
        );
      })() : null}

      {allData ? (
          <div className="space-y-4">
            <form method="GET" action="/sales" className="no-print kac-sheet p-3.5 flex flex-wrap items-end gap-3">
              <input type="hidden" name="tab" value="all" />
              <div className="w-36">
                <label htmlFor="sales-memo-search" className="block text-xs font-semibold mb-1" style={{ color: "var(--fg-secondary)" }}>
                  Memo Number
                </label>
                <input
                  id="sales-memo-search"
                  name="memo"
                  type="search"
                  inputMode="numeric"
                  defaultValue={memoId || ""}
                  placeholder="e.g. 7650"
                  className="kac-input kac-input-compact font-mono"
                />
              </div>
              <div className="flex-1 min-w-[180px]">
                <label htmlFor="sales-mobile-search" className="block text-xs font-semibold mb-1" style={{ color: "var(--fg-secondary)" }}>
                  Search by Mobile Number
                </label>
                <input
                  id="sales-mobile-search"
                  name="mobile"
                  type="search"
                  defaultValue={mobile}
                  placeholder="e.g. 017..."
                  className="kac-input kac-input-compact font-mono"
                />
              </div>
              <div className="flex-1 min-w-[180px]">
                <label htmlFor="sales-reg-search" className="block text-xs font-semibold mb-1" style={{ color: "var(--fg-secondary)" }}>
                  Search by Registration Number
                </label>
                <input
                  id="sales-reg-search"
                  name="registration"
                  type="search"
                  defaultValue={registration}
                  placeholder="e.g. Chattogram-Ga..."
                  className="kac-input kac-input-compact font-mono"
                />
              </div>
              <button type="submit" className="kac-btn kac-btn-primary kac-btn-sm h-9">
                <Search className="h-3.5 w-3.5" />
                Search
              </button>
              {mobile || registration || memoId ? (
                <Link href="/sales?tab=all" className="kac-btn kac-btn-secondary kac-btn-sm h-9">
                  Clear
                </Link>
              ) : null}
            </form>

            <div className="kac-sheet overflow-hidden">
              <SalesLedgerTable items={allData.items} mode="full" />
              <Pagination page={allData.page} totalPages={allData.totalPages} totalCount={allData.totalCount} />
            </div>
          </div>
      ) : null}
    </div>
  );
}
