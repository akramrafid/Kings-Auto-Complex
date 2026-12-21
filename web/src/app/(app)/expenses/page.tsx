import React from "react";
import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { requirePageSession } from "@/lib/auth";
import {
  currentMonthToDateRange,
  formatDateDisplay,
  isValidIsoDate,
  todayInDhaka,
} from "@/lib/dates";
import { getDb } from "@/lib/db";
import { formatTaka } from "@/lib/money";
import { listExpensesAll, listExpensesRange, listExpensesToday } from "@/server/expenses";
import { getReportRangePref } from "@/server/prefs";
import { PageHeader } from "@/components/ui/page-header";
import { DateRangeBar } from "@/components/ui/date-range-bar";
import { Pagination } from "@/components/ui/pagination";
import { PrintLetterhead } from "@/components/ui/print-letterhead";
import { ExpensesTableClient } from "./expenses-table-client";

export const metadata = { title: "Expenses" };

type ExpenseTab = "today" | "range" | "all";

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    all?: string;
    page?: string;
    start?: string;
    end?: string;
    search?: string;
  }>;
}) {
  await requirePageSession();
  const params = await searchParams;
  const tab: ExpenseTab =
    params.tab === "range" || params.tab === "all" ? params.tab : "today";
  const page = Number(params.page) || 1;
  const db = await getDb();
  const today = todayInDhaka();
  const search = params.search?.trim() ?? "";

  const todayData = tab === "today" ? await listExpensesToday(db, today, page) : null;

  let rangeStart = "";
  let rangeEnd = "";
  let rangeData = null;
  if (tab === "range") {
    const fallback = currentMonthToDateRange(today);
    const saved = await getReportRangePref(db, "expenses_range", fallback);
    rangeStart =
      isValidIsoDate(params.start) && (!params.end || params.start <= params.end)
        ? params.start
        : saved.startDate;
    rangeEnd =
      isValidIsoDate(params.end) && params.end >= rangeStart ? params.end : saved.endDate;
    rangeData = await listExpensesRange(db, {
      startDate: rangeStart,
      endDate: rangeEnd,
      page,
      allRows: params.all === "1",
    });
  }

  const allData = tab === "all" ? await listExpensesAll(db, { search, page }) : null;

  return (
    <div>
      <PageHeader
        title="Shop Expenses"
        subtitle="Daily petty cash, workshop overhead, parts purchases, and overtime logs."
        actions={
          <Link href="/expenses/new" className="kac-btn kac-btn-primary kac-btn-sm">
            <Plus className="h-4 w-4" />
            Add Expenses
          </Link>
        }
      />

      <div
        className="no-print flex flex-wrap gap-1 border-b mb-5"
        style={{ borderColor: "var(--border-subtle)" }}
        role="tablist"
      >
        {(
          [
            { id: "today", label: "Today" },
            { id: "range", label: "Date Range" },
            { id: "all", label: "All Expenses" },
          ] as const
        ).map((t) => {
          const active = t.id === tab;
          return (
            <Link
              key={t.id}
              href={`/expenses?tab=${t.id}`}
              role="tab"
              aria-selected={active}
              className="px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors -mb-px"
              style={{
                borderColor: active ? "var(--gold-fill)" : "transparent",
                color: active ? "var(--fg-primary)" : "var(--fg-muted)",
              }}
            >
              {t.label}
            </Link>
          );
        })}
      </div>

      {todayData ? (
          <div className="space-y-4">
            <div className="kac-sheet px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold">Expenses · {formatDateDisplay(today)}</div>
              <div className="num text-base font-bold" style={{ color: "var(--status-unpaid-fg)" }}>
                Today Total: {formatTaka(todayData.totalAmount)}
              </div>
            </div>
            <div className="kac-sheet overflow-hidden">
              <ExpensesTableClient items={todayData.items} />
              <Pagination page={todayData.page} totalPages={todayData.totalPages} totalCount={todayData.totalCount} />
            </div>
          </div>
      ) : null}

      {rangeData ? (
          <div className="space-y-4 print-sheet">
            <DateRangeBar
              startDate={rangeStart}
              endDate={rangeEnd}
              today={today}
              prefKey="expenses_range"
              showPrint
              extraParams={{ tab: "range" }}
            />
            <div className="hidden print:block">
              <PrintLetterhead
                documentTitle="Expenses Report"
                subtitle={`${formatDateDisplay(rangeStart)} — ${formatDateDisplay(rangeEnd)}`}
              />
            </div>
            <div className="kac-sheet overflow-hidden">
              <div
                className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <div className="text-sm font-semibold">
                  Expenses · {formatDateDisplay(rangeStart)} — {formatDateDisplay(rangeEnd)}
                </div>
                <div className="num text-base font-bold" style={{ color: "var(--status-unpaid-fg)" }}>
                  Range Total: {formatTaka(rangeData.totalAmount)}
                </div>
              </div>
              <ExpensesTableClient items={rangeData.items} />
              {params.all === "1" ? null : (
                <Pagination page={rangeData.page} totalPages={rangeData.totalPages} totalCount={rangeData.totalCount} />
              )}
            </div>
          </div>
      ) : null}

      {allData ? (
          <div className="space-y-4">
            <form method="GET" action="/expenses" className="kac-sheet p-3.5 flex flex-wrap items-center gap-2">
              <input type="hidden" name="tab" value="all" />
              <label htmlFor="exp-search" className="sr-only">
                Search expenses by name
              </label>
              <input
                id="exp-search"
                name="search"
                type="search"
                defaultValue={search}
                placeholder="Search by expense name..."
                className="kac-input kac-input-compact max-w-sm"
              />
              <button type="submit" className="kac-btn kac-btn-primary kac-btn-sm h-9">
                <Search className="h-3.5 w-3.5" />
                Search
              </button>
              {search ? (
                <Link href="/expenses?tab=all" className="kac-btn kac-btn-secondary kac-btn-sm h-9">
                  Clear
                </Link>
              ) : null}
              <div className="ml-auto text-right">
                <span className="text-xs mr-2" style={{ color: "var(--fg-muted)" }}>
                  Matching Total:
                </span>
                <span className="num font-bold text-sm">{formatTaka(allData.totalAmount)}</span>
              </div>
            </form>
            <div className="kac-sheet overflow-hidden">
              <ExpensesTableClient items={allData.items} />
              <Pagination page={allData.page} totalPages={allData.totalPages} totalCount={allData.totalCount} />
            </div>
          </div>
      ) : null}
    </div>
  );
}
