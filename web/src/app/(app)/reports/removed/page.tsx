import React from "react";
import Link from "next/link";
import { requirePageSession } from "@/lib/auth";
import {
  currentMonthToDateRange,
  formatDateDisplay,
  isValidIsoDate,
  todayInDhaka,
} from "@/lib/dates";
import { getDb } from "@/lib/db";
import { formatTaka } from "@/lib/money";
import { listRemovedSales, type RemovedSaleSource } from "@/server/sales";
import { PageHeader } from "@/components/ui/page-header";
import { PrintLetterhead } from "@/components/ui/print-letterhead";
import { StatusBadge } from "@/components/ui/status-badge";
import { DateRangePicker } from "@/components/ui/calendar-range-select";
import { PremiumSelect } from "@/components/ui/premium-select";
import {
  AlertTriangle,
  Calendar,
  Car,
  History,
  ListOrdered,
  Receipt,
  Search,
  Trash2,
} from "@/components/ui/icons";

export const metadata = { title: "Removed Data" };

export default async function RemovedDataPage({
  searchParams,
}: {
  searchParams: Promise<{
    start?: string;
    end?: string;
    source?: string;
    q?: string;
  }>;
}) {
  const session = await requirePageSession();
  const params = await searchParams;
  const db = await getDb();
  const today = todayInDhaka();
  const monthRange = currentMonthToDateRange(today);

  const startDate = isValidIsoDate(params.start) ? params.start : "";
  const endDate = isValidIsoDate(params.end) ? params.end : "";
  const source: "all" | RemovedSaleSource =
    params.source === "counter" || params.source === "ledger" ? params.source : "all";
  const query = (params.q ?? "").trim();

  const data = await listRemovedSales(db, {
    startDate: startDate || undefined,
    endDate: endDate || undefined,
    source,
    query: query || undefined,
  });

  const hasFilters = Boolean(startDate || endDate || source !== "all" || query);
  const periodLabel =
    startDate && endDate
      ? `${formatDateDisplay(startDate)} — ${formatDateDisplay(endDate)}`
      : startDate
        ? `From ${formatDateDisplay(startDate)}`
        : endDate
          ? `Up to ${formatDateDisplay(endDate)}`
          : "All recorded removals";

  return (
    <div className="space-y-5 print-sheet">
      <PageHeader
        title="Removed Data"
        subtitle="Permanent audit trail of every car entry removed from New Sale Memo or deleted from Sales Ledger — removed entries are logged for audit only and never count toward memo numbers."
        actions={
          !session.readOnly ? (
            <Link href="/sales/new" className="kac-btn kac-btn-secondary kac-btn-sm no-print">
              Back to New Sale Memo
            </Link>
          ) : undefined
        }
      />

      <div className="hidden print:block mb-4">
        <PrintLetterhead documentTitle="Removed Data Audit Log" subtitle={periodLabel} />
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="kac-sheet p-4">
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-[11px] font-bold uppercase tracking-wider"
              style={{ color: "var(--fg-muted)" }}
            >
              Removed Entries
            </span>
            <span className="kac-icon-plate" data-tone="danger" aria-hidden="true">
              <Trash2 className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight num">{data.totalCount}</div>
          <div className="mt-0.5 text-xs" style={{ color: "var(--fg-muted)" }}>
            {periodLabel}
          </div>
        </div>

        <div className="kac-sheet p-4">
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-[11px] font-bold uppercase tracking-wider"
              style={{ color: "var(--fg-muted)" }}
            >
              By Origin
            </span>
            <span className="kac-icon-plate" aria-hidden="true">
              <Car className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-2 text-lg font-bold tracking-tight num">
            {data.counterCount} Counter · {data.ledgerCount} Ledger
          </div>
          <div className="mt-0.5 text-xs" style={{ color: "var(--fg-muted)" }}>
            New Sale Memo vs Sales Ledger
          </div>
        </div>

        <div className="kac-sheet p-4">
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-[11px] font-bold uppercase tracking-wider"
              style={{ color: "var(--fg-muted)" }}
            >
              Gross Bill Removed
            </span>
            <span className="kac-icon-plate" aria-hidden="true">
              <AlertTriangle className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight num">
            {formatTaka(data.totalGrossRemoved)}
          </div>
          <div className="mt-0.5 text-xs" style={{ color: "var(--fg-muted)" }}>
            Total quoted value removed
          </div>
        </div>

        <div className="kac-sheet p-4">
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-[11px] font-bold uppercase tracking-wider"
              style={{ color: "var(--fg-muted)" }}
            >
              Paid Value Removed
            </span>
            <span className="kac-icon-plate" aria-hidden="true">
              <Calendar className="h-3.5 w-3.5" />
            </span>
          </div>
          <div
            className="mt-2 text-2xl font-bold tracking-tight num"
            style={{ color: "var(--danger-fg)" }}
          >
            {formatTaka(data.totalPaidRemoved)}
          </div>
          <div className="mt-0.5 text-xs" style={{ color: "var(--fg-muted)" }}>
            Amount paid on removed entries
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <section className="kac-sheet p-4 no-print">
        <form method="GET" action="/reports/removed" className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
            <div className="lg:col-span-4">
              <label
                htmlFor="removed-search"
                className="block text-[11px] font-bold uppercase tracking-wider mb-1"
                style={{ color: "var(--fg-secondary)" }}
              >
                Search Car, Reason, Mobile, Staff
              </label>
              <div className="relative">
                <Search
                  className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: "var(--fg-muted)" }}
                  aria-hidden="true"
                />
                <input
                  id="removed-search"
                  name="q"
                  type="search"
                  defaultValue={query}
                  placeholder="e.g. Noah, cancelled, 017..."
                  className="kac-input w-full pl-8"
                />
              </div>
            </div>

            <div className="lg:col-span-4">
              <DateRangePicker
                key={`${startDate}|${endDate}`}
                layout="grid"
                startId="removed-start"
                endId="removed-end"
                startLabel="Removed From"
                endLabel="Removed To"
                startName="start"
                endName="end"
                defaultStartValue={startDate}
                defaultEndValue={endDate}
                labelClassName="text-[11px] font-bold uppercase tracking-wider"
                clearable
              />
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="removed-source"
                className="block text-[11px] font-bold uppercase tracking-wider mb-1"
                style={{ color: "var(--fg-secondary)" }}
              >
                Origin
              </label>
              <PremiumSelect
                key={source}
                id="removed-source"
                name="source"
                defaultValue={source}
                minMenuWidth={196}
                options={[
                  {
                    value: "all",
                    label: "All Origins",
                    leading: (
                      <span className="kac-icon-plate kac-icon-plate-sm" aria-hidden="true">
                        <History className="h-3.5 w-3.5" />
                      </span>
                    ),
                  },
                  {
                    value: "counter",
                    label: "New Sale Memo",
                    leading: (
                      <span className="kac-icon-plate kac-icon-plate-sm" aria-hidden="true">
                        <Receipt className="h-3.5 w-3.5" />
                      </span>
                    ),
                  },
                  {
                    value: "ledger",
                    label: "Sales Ledger",
                    leading: (
                      <span className="kac-icon-plate kac-icon-plate-sm" aria-hidden="true">
                        <ListOrdered className="h-3.5 w-3.5" />
                      </span>
                    ),
                  },
                ]}
              />
            </div>

            <div className="lg:col-span-2 flex items-center gap-2">
              <button type="submit" className="kac-btn kac-btn-primary kac-btn-sm flex-1">
                Filter
              </button>
              {hasFilters ? (
                <Link href="/reports/removed" className="kac-btn kac-btn-secondary kac-btn-sm">
                  Reset
                </Link>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
            <span className="font-semibold mr-1" style={{ color: "var(--fg-muted)" }}>
              Quick Range:
            </span>
            <Link
              href={`/reports/removed?start=${today}&end=${today}`}
              className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2.5 text-xs"
            >
              Today
            </Link>
            <Link
              href={`/reports/removed?start=${monthRange.startDate}&end=${monthRange.endDate}`}
              className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2.5 text-xs"
            >
              This Month
            </Link>
            <Link
              href="/reports/removed"
              className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2.5 text-xs"
            >
              All Time
            </Link>
          </div>
        </form>
      </section>

      {/* Removed Data Audit Table */}
      <section className="kac-sheet overflow-hidden">
        <div
          className="px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-2"
          style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
        >
          <div className="flex items-center gap-2">
            <Trash2 className="h-4 w-4" style={{ color: "var(--danger-fg)" }} aria-hidden="true" />
            <h2 className="text-sm font-bold tracking-tight">Removed Vehicle &amp; Bill Log</h2>
          </div>
          <span className="text-xs font-medium num" style={{ color: "var(--fg-muted)" }}>
            {data.totalCount} record{data.totalCount === 1 ? "" : "s"}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="kac-table">
            <thead>
              <tr>
                <th>Removed Date &amp; Time</th>
                <th>Origin &amp; Bill Date</th>
                <th>Car Info</th>
                <th>Service &amp; Staff</th>
                <th className="text-right">Bill / Paid</th>
                <th>Status</th>
                <th className="min-w-[240px]">Removal Reason</th>
              </tr>
            </thead>
            <tbody>
              {data.items.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-12 text-center text-sm"
                    style={{ color: "var(--fg-muted)" }}
                  >
                    {hasFilters
                      ? "No removed entries match these filters."
                      : "No entries have been removed yet. Any car row removed from New Sale Memo or deleted from Sales Ledger will appear here with its reason, date, time, and car info."}
                  </td>
                </tr>
              ) : (
                data.items.map((item) => (
                  <tr key={item.id}>
                    <td className="whitespace-nowrap align-top">
                      <div className="font-semibold text-xs num">
                        {formatDateDisplay(item.removedDate)}
                      </div>
                      <div
                        className="text-xs font-mono font-semibold mt-0.5 num"
                        style={{ color: "var(--fg-secondary)" }}
                      >
                        {item.removedTime}
                      </div>
                      <div className="text-[11px] mt-0.5" style={{ color: "var(--fg-muted)" }}>
                        By {item.removedBy}
                      </div>
                    </td>

                    <td className="whitespace-nowrap align-top">
                      <span
                        className="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold"
                        style={
                          item.source === "ledger"
                            ? {
                                backgroundColor: "var(--danger-soft)",
                                borderColor: "var(--border-subtle)",
                                color: "var(--danger-fg)",
                              }
                            : {
                                backgroundColor: "var(--gold-soft)",
                                borderColor: "var(--border-subtle)",
                                color: "var(--gold-text)",
                              }
                        }
                      >
                        {item.source === "ledger" ? "Sales Ledger" : "Counter Row"}
                      </span>
                      <div className="text-[11px] mt-1 num" style={{ color: "var(--fg-muted)" }}>
                        Sale: {formatDateDisplay(item.saleDate)}
                      </div>
                      <div className="text-[10.5px] font-medium mt-0.5" style={{ color: "var(--fg-muted)" }}>
                        Memo not counted
                      </div>
                    </td>

                    <td className="align-top">
                      <div className="font-semibold text-sm leading-snug">
                        {item.carName || "Unnamed vehicle"}
                      </div>
                      <div
                        className="text-xs mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5"
                        style={{ color: "var(--fg-secondary)" }}
                      >
                        {item.color ? <span className="capitalize">{item.color}</span> : null}
                        {item.carReg ? (
                          <span className="font-mono text-[11px]">{item.carReg}</span>
                        ) : null}
                      </div>
                      {item.customerMobile ? (
                        <div
                          className="text-[11px] font-mono mt-0.5"
                          style={{ color: "var(--fg-muted)" }}
                        >
                          {item.customerMobile}
                        </div>
                      ) : null}
                    </td>

                    <td className="align-top">
                      <div className="text-xs font-medium leading-snug">
                        {item.serviceNames || "No service selected"}
                      </div>
                      {item.staffNames ? (
                        <div className="text-[11px] mt-0.5" style={{ color: "var(--fg-muted)" }}>
                          Staff: {item.staffNames}
                        </div>
                      ) : null}
                    </td>

                    <td className="text-right align-top whitespace-nowrap num">
                      <div className="text-xs font-semibold">{formatTaka(item.grossTotal)}</div>
                      <div className="text-[11px] mt-0.5" style={{ color: "var(--fg-muted)" }}>
                        Paid: {formatTaka(item.amountPaid)}
                      </div>
                      {Number(item.dueCollected) > 0 ? (
                        <div className="text-[11px] mt-0.5 font-semibold" style={{ color: "var(--danger-fg)" }}>
                          Due collected: {formatTaka(item.dueCollected)}
                        </div>
                      ) : null}
                    </td>

                    <td className="align-top whitespace-nowrap">
                      <StatusBadge
                        status={item.paymentStatus}
                        label={
                          item.paymentStatus === "account" && item.accountHolder
                            ? `Accounts · ${item.accountHolder}`
                            : undefined
                        }
                      />
                      {item.dueReference ? (
                        <div className="mt-1">
                          <span
                            className="inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-bold"
                            style={{
                              backgroundColor: "var(--gold-soft)",
                              borderColor: "var(--border-subtle)",
                              color: "var(--gold-text)",
                            }}
                          >
                            Ref: {item.dueReference}
                          </span>
                        </div>
                      ) : null}
                    </td>

                    <td className="align-top">
                      <div
                        className="rounded-md border px-2.5 py-2 text-xs font-medium leading-relaxed break-words"
                        style={{
                          backgroundColor: "var(--bg-subtle)",
                          borderColor: "var(--border-subtle)",
                          color: "var(--fg-primary)",
                        }}
                      >
                        {item.reason}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
