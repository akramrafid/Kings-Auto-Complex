"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import Decimal from "decimal.js";
import {
  ArrowLeft,
  ArrowUpRight,
  Banknote,
  Calendar,
  Car,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
  UserCheck,
  Users,
  Wrench,
  X,
} from "@/components/ui/icons";
import type { StaffWiseReportResult, StaffWorkSummary } from "@/server/reports";
import { formatDateDisplay, parseIsoParts } from "@/lib/dates";
import { formatTaka, toDecimal, toMoneyString } from "@/lib/money";
import { DateRangeBar } from "@/components/ui/date-range-bar";
import { PremiumSelect, type PremiumSelectOption } from "@/components/ui/premium-select";
import { PrintLetterhead } from "@/components/ui/print-letterhead";
import { StatusBadge } from "@/components/ui/status-badge";

const TABLE_PAGE_SIZE = 25;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function getWeekdayShort(iso: string): string {
  const { year, month, day } = parseIsoParts(iso);
  if (!year || !month || !day) return "";
  const idx = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return WEEKDAYS[idx] ?? "";
}

function staffInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[1]![0]!).toUpperCase();
}

export function StaffReportClient({
  report,
  today,
  initialStaffId,
  showAllRows = false,
}: {
  report: StaffWiseReportResult;
  today: string;
  initialStaffId: number | null;
  showAllRows?: boolean;
}) {
  const breakdownRef = useRef<HTMLElement | null>(null);

  const defaultSelectedId = useMemo(() => {
    if (
      initialStaffId !== null &&
      report.staffSummaries.some((s) => s.staffId === initialStaffId)
    ) {
      return initialStaffId;
    }
    return report.staffSummaries[0]?.staffId ?? null;
  }, [initialStaffId, report.staffSummaries]);

  const [tableStaffFilter, setTableStaffFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [tablePage, setTablePage] = useState(1);
  const [showAllInTable, setShowAllInTable] = useState(showAllRows);

  const [selectedStaffId, setSelectedStaffId] = useState<number | null>(defaultSelectedId);
  const [expandedDates, setExpandedDates] = useState<Set<string>>(() => new Set());

  // Sync selectedStaffId if the date range changes and current staff is missing
  const activeStaff: StaffWorkSummary | null = useMemo(() => {
    if (report.staffSummaries.length === 0) return null;
    return (
      report.staffSummaries.find((s) => s.staffId === selectedStaffId) ??
      report.staffSummaries[0] ??
      null
    );
  }, [report.staffSummaries, selectedStaffId]);

  const workingStaff = useMemo(
    () => report.staffSummaries.filter((s) => s.carCount > 0),
    [report.staffSummaries]
  );

  const selectSingleStaff = (staffId: number, scrollToBreakdown = false) => {
    setSelectedStaffId(staffId);
    setExpandedDates(new Set());
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("staffId", String(staffId));
      window.history.replaceState(null, "", `${url.pathname}${url.search}`);
    }
    if (scrollToBreakdown) {
      window.requestAnimationFrame(() => {
        breakdownRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  };

  // Top table filtering
  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const staffIdNum = tableStaffFilter === "all" ? null : Number(tableStaffFilter);
    return report.entries.filter((entry) => {
      if (staffIdNum !== null && !entry.staffIds.includes(staffIdNum)) return false;
      if (!q) return true;
      return (
        entry.carName.toLowerCase().includes(q) ||
        entry.carReg.toLowerCase().includes(q) ||
        entry.color.toLowerCase().includes(q) ||
        String(entry.memoId).includes(q) ||
        entry.staffNames.some((n) => n.toLowerCase().includes(q)) ||
        entry.serviceNames.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [report.entries, searchQuery, tableStaffFilter]);

  const filteredStats = useMemo(() => {
    let totalVal = new Decimal(0);
    let svcCount = 0;
    const dates = new Set<string>();
    for (const e of filteredEntries) {
      totalVal = totalVal.plus(toDecimal(e.serviceValue));
      svcCount += e.serviceNames.length;
      dates.add(e.saleDate);
    }
    return {
      totalValue: toMoneyString(totalVal),
      serviceCount: svcCount,
      dayCount: dates.size,
    };
  }, [filteredEntries]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / TABLE_PAGE_SIZE));
  const clampedPage = Math.min(tablePage, totalPages);
  const visibleEntries = useMemo(() => {
    if (showAllInTable || showAllRows) return filteredEntries;
    const start = (clampedPage - 1) * TABLE_PAGE_SIZE;
    return filteredEntries.slice(start, start + TABLE_PAGE_SIZE);
  }, [clampedPage, filteredEntries, showAllInTable, showAllRows]);

  const tableFilterOptions = useMemo<PremiumSelectOption[]>(
    () => [
      {
        value: "all",
        label: "All Staff",
        meta: `${report.totalCars} cars`,
        leading: (
          <span
            className="inline-flex h-5 w-5 items-center justify-center rounded-full"
            style={{ backgroundColor: "var(--gold-soft)", color: "var(--gold-text)" }}
            aria-hidden="true"
          >
            <Users className="h-3 w-3" />
          </span>
        ),
      },
      ...report.staffSummaries.map((st) => ({
        value: String(st.staffId),
        label: st.isArchived ? `${st.staffName} (Inactive)` : st.staffName,
        meta: `${st.carCount} car${st.carCount === 1 ? "" : "s"}`,
        leading: (
          <span
            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold"
            style={{
              backgroundColor: st.carCount > 0 ? "var(--gold-soft)" : "var(--bg-subtle)",
              color: st.carCount > 0 ? "var(--gold-text)" : "var(--fg-muted)",
            }}
            aria-hidden="true"
          >
            {staffInitials(st.staffName)}
          </span>
        ),
      })),
    ],
    [report.staffSummaries, report.totalCars]
  );

  const singleStaffOptions = useMemo<PremiumSelectOption[]>(
    () =>
      report.staffSummaries.map((st) => ({
        value: String(st.staffId),
        label: st.isArchived ? `${st.staffName} (Inactive)` : st.staffName,
        meta: `${st.carCount} cars · ${formatTaka(st.totalValue)}`,
        leading: (
          <span
            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold"
            style={{
              backgroundColor: st.carCount > 0 ? "var(--gold-soft)" : "var(--bg-subtle)",
              color: st.carCount > 0 ? "var(--gold-text)" : "var(--fg-muted)",
            }}
            aria-hidden="true"
          >
            {staffInitials(st.staffName)}
          </span>
        ),
      })),
    [report.staffSummaries]
  );

  const toggleDayExpand = (date: string) => {
    setExpandedDates((prev) => {
      const next = new Set(prev);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
  };

  const allDaysExpanded =
    Boolean(activeStaff && activeStaff.days.length > 0) &&
    activeStaff!.days.every((d) => expandedDates.has(d.date));

  const toggleAllDays = () => {
    if (!activeStaff) return;
    if (allDaysExpanded) {
      setExpandedDates(new Set());
    } else {
      setExpandedDates(new Set(activeStaff.days.map((d) => d.date)));
    }
  };

  const periodLabel = `${formatDateDisplay(report.startDate)} — ${formatDateDisplay(report.endDate)}`;
  const hasUnpaidDiff = toDecimal(report.grandServiceValue).gt(toDecimal(report.grandPaidTotal));
  const extraRangeParams = useMemo(
    () => (activeStaff ? { staffId: String(activeStaff.staffId) } : undefined),
    [activeStaff]
  );

  return (
    <div className="space-y-5 print-sheet">
      {/* Flagship Obsidian Telemetry Header Deck */}
      <section className="kac-exec-deck no-print">
        <div className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl sm:text-[24px] font-bold tracking-[-0.025em] text-white">
                Staff-Wise Report
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-[11px] font-semibold text-[#F5CA4C] num">
                <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
                {periodLabel}
              </span>
            </div>
            <p className="mt-1 text-xs sm:text-[13px] text-[#B5B2A8] max-w-[70ch]">
              Daily vehicle log, services performed, and exact Taka output — plus a per-technician breakdown by date below.
            </p>
          </div>

          <Link
            href="/reports"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-semibold text-[#F7F6F2] hover:bg-white/[0.12] transition-colors shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Reports Hub
          </Link>
        </div>

        {/* 4-Column Telemetry Strip */}
        <div
          aria-label="Staff report summary"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-white/[0.08]"
        >
          <div className="px-5 py-4 flex items-center justify-between gap-3 sm:border-r lg:border-r-0 border-white/[0.08]">
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#B5B2A8]">
                Staff Worked
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-bold tracking-tight text-white num">
                  {report.activeStaffWorked}
                </span>
                <span className="text-xs font-medium text-[#34d399]">
                  of {report.staffSummaries.length}
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-[#A8A59C]">
                Technicians with jobs
              </div>
            </div>
            <span
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-400/20 bg-emerald-400/10 text-emerald-300"
              aria-hidden="true"
            >
              <UserCheck className="h-5 w-5" />
            </span>
          </div>

          <div className="px-5 py-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#B5B2A8]">
                Cars Serviced
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-bold tracking-tight text-white num">
                  {report.totalCars}
                </span>
                <span className="text-xs font-medium text-[#38bdf8] num">
                  {report.workingDays} {report.workingDays === 1 ? "day" : "days"}
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-[#A8A59C]">
                Unique vehicle entries
              </div>
            </div>
            <span
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-400/20 bg-sky-400/10 text-sky-300"
              aria-hidden="true"
            >
              <Car className="h-5 w-5" />
            </span>
          </div>

          <div className="px-5 py-4 flex items-center justify-between gap-3 sm:border-t lg:border-t-0 sm:border-r lg:border-r-0 border-white/[0.08]">
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#B5B2A8]">
                Services Delivered
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-bold tracking-tight text-white num">
                  {report.totalServices}
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-[#A8A59C]">
                Primary &amp; additional work
              </div>
            </div>
            <span
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet-400/20 bg-violet-400/10 text-violet-300"
              aria-hidden="true"
            >
              <Wrench className="h-5 w-5" />
            </span>
          </div>

          <div className="px-5 py-4 flex items-center justify-between gap-3 sm:border-t lg:border-t-0 border-white/[0.08]">
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#B5B2A8]">
                Total Value (Taka)
              </div>
              <div className="mt-1 text-2xl font-bold tracking-tight text-[#F5CA4C] num truncate">
                {formatTaka(report.grandServiceValue)}
              </div>
              <div className="mt-0.5 text-[11px] text-[#A8A59C] num truncate">
                {hasUnpaidDiff
                  ? `Paid at counter: ${formatTaka(report.grandPaidTotal)}`
                  : "Net billed service value"}
              </div>
            </div>
            <span
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#F5CA4C]/25 bg-[#F5CA4C]/12 text-[#F5CA4C]"
              aria-hidden="true"
            >
              <Banknote className="h-5 w-5" />
            </span>
          </div>
        </div>
      </section>

      {/* Print-only letterhead */}
      <div className="hidden print:block">
        <PrintLetterhead
          documentTitle="Staff-Wise Work & Service Report"
          subtitle={`Period: ${periodLabel}${activeStaff ? ` · Focused Staff: ${activeStaff.staffName}` : ""}`}
        />
      </div>

      {/* Custom Date Selection Bar (Range Select Calendar + Presets + Print) */}
      <DateRangeBar
        startDate={report.startDate}
        endDate={report.endDate}
        today={today}
        prefKey="staff_report"
        showPrint
        extraParams={extraRangeParams}
      />

      {/* TOP SECTION: Staff-Wise Work Log Table (Date, Staff, Cars, Service, Taka) */}
      <section className="kac-sheet overflow-hidden">
        <div
          className="px-4 sm:px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-3"
          style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold tracking-[-0.01em]">
                Staff-Wise Work Table
              </h2>
              <span
                className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold num"
                style={{ backgroundColor: "var(--gold-soft)", color: "var(--gold-text)" }}
              >
                {filteredEntries.length} {filteredEntries.length === 1 ? "car" : "cars"} ·{" "}
                {filteredStats.dayCount} {filteredStats.dayCount === 1 ? "date" : "dates"}
              </span>
            </div>
            <p className="text-xs mt-0.5" style={{ color: "var(--fg-muted)" }}>
              Click any staff name to inspect their day-by-day summary below.
            </p>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:flex-initial sm:w-56 min-w-[160px]">
              <label htmlFor="staff-report-search" className="sr-only">
                Search cars, services, or staff
              </label>
              <Search
                className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: "var(--fg-muted)" }}
                aria-hidden="true"
              />
              <input
                id="staff-report-search"
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setTablePage(1);
                }}
                placeholder="Search car, service, staff..."
                className="kac-input kac-input-compact w-full pl-8 pr-7"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setTablePage(1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-[var(--bg-hover)]"
                  style={{ color: "var(--fg-muted)" }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>

            <div className="w-full sm:w-52">
              <label htmlFor="staff-table-filter" className="sr-only">
                Filter work table by staff
              </label>
              <PremiumSelect
                id="staff-table-filter"
                value={tableStaffFilter}
                options={tableFilterOptions}
                searchable
                searchPlaceholder="Filter by staff..."
                minMenuWidth={240}
                onChange={(val) => {
                  setTableStaffFilter(val);
                  setTablePage(1);
                  if (val !== "all") {
                    const id = Number(val);
                    if (Number.isInteger(id) && id > 0) {
                      selectSingleStaff(id, false);
                    }
                  }
                }}
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="kac-table">
            <thead>
              <tr>
                <th className="whitespace-nowrap">Date</th>
                <th>Staff</th>
                <th>Cars</th>
                <th>Service</th>
                <th className="text-right whitespace-nowrap">Taka</th>
              </tr>
            </thead>
            <tbody>
              {visibleEntries.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-10 text-center text-sm"
                    style={{ color: "var(--fg-muted)" }}
                  >
                    {report.entries.length === 0
                      ? "No car sales recorded in this date range."
                      : "No records match the current staff or search filter."}
                  </td>
                </tr>
              ) : (
                visibleEntries.map((entry) => {
                  const isDueOrUnpaid =
                    entry.paymentStatus === "due" || entry.paymentStatus === "unpaid";
                  return (
                    <tr key={entry.saleId}>
                      <td className="whitespace-nowrap align-top">
                        <div className="num font-semibold text-xs">
                          {formatDateDisplay(entry.saleDate)}
                        </div>
                        {entry.memoId > 0 ? (
                          <div
                            className="font-mono text-[11px] mt-0.5"
                            style={{ color: "var(--fg-muted)" }}
                          >
                            #{entry.memoId}
                          </div>
                        ) : null}
                      </td>

                      <td className="align-top">
                        <div className="flex flex-wrap gap-1.5">
                          {entry.staffIds.map((stId, idx) => {
                            const stName = entry.staffNames[idx] ?? `Staff #${stId}`;
                            const isFocused = activeStaff?.staffId === stId;
                            return (
                              <button
                                key={`${entry.saleId}-st-${stId}`}
                                type="button"
                                onClick={() => selectSingleStaff(stId, true)}
                                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium border transition-colors cursor-pointer"
                                style={{
                                  borderColor: isFocused
                                    ? "var(--gold-text)"
                                    : "var(--border-subtle)",
                                  backgroundColor: isFocused
                                    ? "var(--gold-soft)"
                                    : "var(--bg-subtle)",
                                  color: isFocused ? "var(--gold-text)" : "var(--fg-primary)",
                                }}
                                title={`Inspect ${stName}'s daily breakdown`}
                              >
                                <span
                                  className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold shrink-0"
                                  style={{
                                    backgroundColor: "var(--gold-soft)",
                                    color: "var(--gold-text)",
                                  }}
                                  aria-hidden="true"
                                >
                                  {staffInitials(stName)}
                                </span>
                                <span className="truncate max-w-[160px]">{stName}</span>
                              </button>
                            );
                          })}
                        </div>
                      </td>

                      <td className="align-top">
                        <div className="font-semibold text-sm leading-snug">{entry.carName}</div>
                        {entry.color || entry.carReg ? (
                          <div
                            className="text-xs mt-0.5 flex flex-wrap items-center gap-x-1.5"
                            style={{ color: "var(--fg-muted)" }}
                          >
                            {entry.color ? <span>{entry.color}</span> : null}
                            {entry.color && entry.carReg ? <span aria-hidden="true">·</span> : null}
                            {entry.carReg ? <span className="font-mono">{entry.carReg}</span> : null}
                          </div>
                        ) : null}
                      </td>

                      <td className="align-top">
                        <div className="flex flex-wrap gap-1.5">
                          {entry.serviceNames.map((svc, idx) => (
                            <span
                              key={`${entry.saleId}-svc-${idx}`}
                              className="inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium"
                              style={{
                                borderColor: "var(--border-subtle)",
                                backgroundColor: "var(--bg-surface)",
                                color: "var(--fg-primary)",
                              }}
                            >
                              {svc}
                            </span>
                          ))}
                        </div>
                      </td>

                      <td className="text-right align-top whitespace-nowrap">
                        <div className="num font-bold text-sm">
                          {formatTaka(entry.serviceValue)}
                        </div>
                        {isDueOrUnpaid ? (
                          <div className="mt-0.5">
                            <StatusBadge
                              status={entry.paymentStatus === "due" ? "due" : "unpaid"}
                              label={entry.paymentStatus === "due" ? "Due" : "Unpaid"}
                            />
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {filteredEntries.length > 0 ? (
              <tfoot>
                <tr>
                  <td colSpan={2}>
                    Grand Total ({filteredEntries.length}{" "}
                    {filteredEntries.length === 1 ? "car" : "cars"})
                  </td>
                  <td className="num text-xs font-semibold" style={{ color: "var(--fg-secondary)" }}>
                    {filteredStats.dayCount} {filteredStats.dayCount === 1 ? "date" : "dates"}
                  </td>
                  <td className="num text-xs font-semibold" style={{ color: "var(--fg-secondary)" }}>
                    {filteredStats.serviceCount}{" "}
                    {filteredStats.serviceCount === 1 ? "service" : "services"}
                  </td>
                  <td className="text-right num font-bold" style={{ color: "var(--gold-text)" }}>
                    {formatTaka(filteredStats.totalValue)}
                  </td>
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>

        {/* Client pagination for large ranges */}
        {filteredEntries.length > TABLE_PAGE_SIZE ? (
          <div
            className="no-print px-4 py-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
          >
            <div style={{ color: "var(--fg-muted)" }} className="num">
              {showAllInTable
                ? `Showing all ${filteredEntries.length} rows`
                : `Showing ${(clampedPage - 1) * TABLE_PAGE_SIZE + 1}–${Math.min(
                    clampedPage * TABLE_PAGE_SIZE,
                    filteredEntries.length
                  )} of ${filteredEntries.length} rows`}
            </div>
            <div className="flex items-center gap-1.5">
              {!showAllInTable ? (
                <>
                  <button
                    type="button"
                    disabled={clampedPage <= 1}
                    onClick={() => setTablePage((p) => Math.max(1, p - 1))}
                    className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2"
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="px-2 font-semibold num">
                    {clampedPage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={clampedPage >= totalPages}
                    onClick={() => setTablePage((p) => Math.min(totalPages, p + 1))}
                    className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2"
                    aria-label="Next page"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </>
              ) : null}
              <button
                type="button"
                onClick={() => setShowAllInTable((v) => !v)}
                className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2.5"
              >
                {showAllInTable ? `Paginate (${TABLE_PAGE_SIZE}/page)` : `Show All (${filteredEntries.length})`}
              </button>
            </div>
          </div>
        ) : null}
      </section>

      {/* BELOW THE TABLE: Single Staff Daily Breakdown */}
      <section
        id="single-staff-breakdown"
        ref={breakdownRef}
        className="kac-sheet overflow-hidden scroll-mt-4"
      >
        {/* Header & Staff Picker */}
        <div
          className="px-4 sm:px-5 py-4 border-b flex flex-wrap items-center justify-between gap-3"
          style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="kac-icon-plate" aria-hidden="true">
                <UserCheck className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h2 className="text-base font-bold tracking-[-0.015em]">
                  Single Staff Daily Breakdown
                </h2>
                <p className="text-xs mt-0.5" style={{ color: "var(--fg-muted)" }}>
                  Pick any technician to see which dates they worked, how many cars they handled, services provided, and total value.
                </p>
              </div>
            </div>
          </div>

          {report.staffSummaries.length > 0 ? (
            <div className="no-print w-full sm:w-72 shrink-0">
              <label
                htmlFor="single-staff-select"
                className="block text-[11px] font-bold uppercase tracking-wider mb-1"
                style={{ color: "var(--fg-secondary)" }}
              >
                Select Staff Member
              </label>
              <PremiumSelect
                id="single-staff-select"
                value={activeStaff ? String(activeStaff.staffId) : ""}
                options={singleStaffOptions}
                searchable
                searchPlaceholder="Search technician..."
                minMenuWidth={280}
                onChange={(val) => {
                  const id = Number(val);
                  if (Number.isInteger(id) && id > 0) {
                    selectSingleStaff(id, false);
                  }
                }}
              />
            </div>
          ) : null}
        </div>

        {/* 1-Click Technician Selector Pills (for everyone who worked in this date range) */}
        {workingStaff.length > 0 ? (
          <div
            className="no-print px-4 sm:px-5 py-3 border-b"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <div
              className="text-[11px] font-bold uppercase tracking-wider mb-2"
              style={{ color: "var(--fg-muted)" }}
            >
              Active in Period ({workingStaff.length}) — Click to switch
            </div>
            <div className="flex flex-wrap gap-2">
              {workingStaff.map((st) => {
                const selected = activeStaff?.staffId === st.staffId;
                return (
                  <button
                    key={st.staffId}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => selectSingleStaff(st.staffId, false)}
                    className="group inline-flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all cursor-pointer"
                    style={{
                      borderColor: selected ? "var(--gold-text)" : "var(--border-subtle)",
                      backgroundColor: selected ? "var(--gold-soft)" : "var(--bg-surface)",
                      boxShadow: selected ? "0 0 0 1px var(--gold-text)" : undefined,
                    }}
                  >
                    <span
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
                      style={{
                        backgroundColor: selected ? "var(--gold-fill)" : "var(--bg-subtle)",
                        color: selected ? "#141210" : "var(--fg-secondary)",
                      }}
                      aria-hidden="true"
                    >
                      {staffInitials(st.staffName)}
                    </span>
                    <div className="min-w-0">
                      <div
                        className="text-xs font-bold leading-tight truncate max-w-[160px]"
                        style={{ color: "var(--fg-primary)" }}
                      >
                        {st.staffName}
                      </div>
                      <div
                        className="text-[11px] num mt-0.5 flex items-center gap-1.5"
                        style={{ color: selected ? "var(--gold-text)" : "var(--fg-muted)" }}
                      >
                        <span>
                          {st.carCount} {st.carCount === 1 ? "car" : "cars"}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold">{formatTaka(st.totalValue)}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Selected Staff Summary Card + Day-by-Day Table */}
        {activeStaff ? (
          <div>
            {/* Selected Staff KPI Scorecard */}
            <div
              className="px-4 sm:px-5 py-4 border-b space-y-4"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "color-mix(in srgb, var(--bg-subtle) 55%, transparent)",
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-bold"
                    style={{
                      backgroundColor: "var(--gold-soft)",
                      color: "var(--gold-text)",
                      border: "1px solid color-mix(in srgb, var(--gold-text) 25%, transparent)",
                    }}
                    aria-hidden="true"
                  >
                    {staffInitials(activeStaff.staffName)}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base sm:text-lg font-bold tracking-[-0.015em] truncate">
                        {activeStaff.staffName}
                      </h3>
                      <span
                        className="font-mono text-xs"
                        style={{ color: "var(--fg-muted)" }}
                      >
                        #{activeStaff.staffId}
                      </span>
                      <StatusBadge
                        status={activeStaff.isArchived ? "archived" : "cash"}
                        label={activeStaff.isArchived ? "Inactive" : "Active"}
                      />
                    </div>
                    <p className="text-xs mt-0.5" style={{ color: "var(--fg-muted)" }}>
                      {periodLabel}
                      {activeStaff.sharedCarCount > 0
                        ? ` · Includes ${activeStaff.sharedCarCount} co-staffed ${
                            activeStaff.sharedCarCount === 1 ? "car" : "cars"
                          } (shown at full service value)`
                        : ""}
                    </p>
                  </div>
                </div>

                <Link
                  href={`/salary/staff/${activeStaff.staffId}?start=${report.startDate}&end=${report.endDate}`}
                  className="no-print kac-btn kac-btn-secondary kac-btn-sm shrink-0"
                >
                  Salary Report
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>

              {/* 4 Staff KPI Tiles */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div
                  className="rounded-xl border px-3.5 py-2.5"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--bg-surface)",
                  }}
                >
                  <div
                    className="text-[11px] font-bold uppercase tracking-wider"
                    style={{ color: "var(--fg-muted)" }}
                  >
                    Dates Worked
                  </div>
                  <div className="mt-1 text-xl font-bold num">
                    {activeStaff.daysWorked}
                    <span
                      className="text-xs font-medium ml-1"
                      style={{ color: "var(--fg-muted)" }}
                    >
                      {activeStaff.daysWorked === 1 ? "day" : "days"}
                    </span>
                  </div>
                </div>

                <div
                  className="rounded-xl border px-3.5 py-2.5"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--bg-surface)",
                  }}
                >
                  <div
                    className="text-[11px] font-bold uppercase tracking-wider"
                    style={{ color: "var(--fg-muted)" }}
                  >
                    Cars Handled
                  </div>
                  <div className="mt-1 text-xl font-bold num">
                    {activeStaff.carCount}
                    <span
                      className="text-xs font-medium ml-1"
                      style={{ color: "var(--fg-muted)" }}
                    >
                      {activeStaff.carCount === 1 ? "car" : "cars"}
                    </span>
                  </div>
                </div>

                <div
                  className="rounded-xl border px-3.5 py-2.5"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--bg-surface)",
                  }}
                >
                  <div
                    className="text-[11px] font-bold uppercase tracking-wider"
                    style={{ color: "var(--fg-muted)" }}
                  >
                    Services Provided
                  </div>
                  <div className="mt-1 text-xl font-bold num">
                    {activeStaff.serviceCount}
                    <span
                      className="text-xs font-medium ml-1"
                      style={{ color: "var(--fg-muted)" }}
                    >
                      {activeStaff.serviceCount === 1 ? "service" : "services"}
                    </span>
                  </div>
                </div>

                <div
                  className="rounded-xl border px-3.5 py-2.5"
                  style={{
                    borderColor: "color-mix(in srgb, var(--gold-text) 30%, var(--border-subtle))",
                    backgroundColor: "var(--gold-soft)",
                  }}
                >
                  <div
                    className="text-[11px] font-bold uppercase tracking-wider"
                    style={{ color: "var(--gold-text)" }}
                  >
                    Total Service Value
                  </div>
                  <div
                    className="mt-1 text-xl font-bold num"
                    style={{ color: "var(--gold-text)" }}
                  >
                    {formatTaka(activeStaff.totalValue)}
                  </div>
                </div>
              </div>

              {/* Service Mix Breakdown Strip */}
              {activeStaff.serviceBreakdown.length > 0 ? (
                <div>
                  <div
                    className="text-[11px] font-bold uppercase tracking-wider mb-1.5"
                    style={{ color: "var(--fg-muted)" }}
                  >
                    Services Provided in Period
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeStaff.serviceBreakdown.map((svc) => (
                      <span
                        key={svc.serviceName}
                        className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs"
                        style={{
                          borderColor: "var(--border-subtle)",
                          backgroundColor: "var(--bg-surface)",
                        }}
                      >
                        <span className="font-semibold">{svc.serviceName}</span>
                        <span
                          className="rounded px-1.5 py-0.25 text-[11px] font-bold num"
                          style={{ backgroundColor: "var(--bg-subtle)", color: "var(--fg-secondary)" }}
                        >
                          ×{svc.count}
                        </span>
                        <span className="num font-bold" style={{ color: "var(--gold-text)" }}>
                          {formatTaka(svc.value)}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            {/* Day-by-Day Breakdown Table for Selected Staff */}
            {activeStaff.days.length > 0 ? (
              <div>
                <div
                  className="px-4 sm:px-5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <span
                    className="text-xs font-bold uppercase tracking-wider"
                    style={{ color: "var(--fg-secondary)" }}
                  >
                    Date-by-Date Work Record ({activeStaff.daysWorked}{" "}
                    {activeStaff.daysWorked === 1 ? "date" : "dates"})
                  </span>
                  <button
                    type="button"
                    onClick={toggleAllDays}
                    className="no-print kac-btn kac-btn-secondary kac-btn-sm py-1 px-2.5 text-xs"
                  >
                    {allDaysExpanded ? "Collapse All Car Details" : "Expand All Car Details"}
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="kac-table">
                    <thead>
                      <tr>
                        <th className="whitespace-nowrap">Date</th>
                        <th className="whitespace-nowrap">Cars Worked</th>
                        <th>Services Provided</th>
                        <th className="text-right whitespace-nowrap">Value of Service</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeStaff.days.map((day) => {
                        const isExpanded = expandedDates.has(day.date);
                        const weekday = getWeekdayShort(day.date);
                        return (
                          <tr key={day.date}>
                            <td className="align-top whitespace-nowrap">
                              <div className="num font-bold text-sm">
                                {formatDateDisplay(day.date)}
                              </div>
                              {weekday ? (
                                <div
                                  className="text-[11px] font-medium mt-0.5"
                                  style={{ color: "var(--fg-muted)" }}
                                >
                                  {weekday}
                                </div>
                              ) : null}
                            </td>

                            <td className="align-top whitespace-nowrap">
                              <span
                                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold num"
                                style={{
                                  backgroundColor: "var(--gold-soft)",
                                  color: "var(--gold-text)",
                                }}
                              >
                                <Car className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                {day.carCount} {day.carCount === 1 ? "car" : "cars"}
                              </span>
                              <div
                                className="text-[11px] num mt-1"
                                style={{ color: "var(--fg-muted)" }}
                              >
                                {day.serviceCount}{" "}
                                {day.serviceCount === 1 ? "service" : "services"}
                              </div>
                            </td>

                            <td className="align-top">
                              {/* Service pills for this date */}
                              <div className="flex flex-wrap gap-1.5">
                                {day.services.map((svc) => (
                                  <span
                                    key={`${day.date}-${svc.serviceName}`}
                                    className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs"
                                    style={{
                                      borderColor: "var(--border-subtle)",
                                      backgroundColor: "var(--bg-subtle)",
                                    }}
                                  >
                                    <span className="font-medium">{svc.serviceName}</span>
                                    {svc.count > 1 ? (
                                      <span
                                        className="font-bold num text-[11px]"
                                        style={{ color: "var(--gold-text)" }}
                                      >
                                        ×{svc.count}
                                      </span>
                                    ) : null}
                                    <span
                                      className="num text-[11px]"
                                      style={{ color: "var(--fg-muted)" }}
                                    >
                                      ({formatTaka(svc.value)})
                                    </span>
                                  </span>
                                ))}
                              </div>

                              {/* Toggle button for car-by-car breakdown on this date */}
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() => toggleDayExpand(day.date)}
                                className="no-print mt-2 inline-flex items-center gap-1 text-xs font-semibold hover:underline cursor-pointer"
                                style={{ color: "var(--gold-text)" }}
                              >
                                <ChevronDown
                                  className={`h-3.5 w-3.5 transition-transform duration-150 ${
                                    isExpanded ? "rotate-180" : ""
                                  }`}
                                  aria-hidden="true"
                                />
                                {isExpanded
                                  ? "Hide car details"
                                  : `View ${day.carCount} ${day.carCount === 1 ? "car" : "cars"}`}
                              </button>

                              {/* Expanded car-by-car rows */}
                              {isExpanded ? (
                                <ul
                                  className="mt-2 rounded-lg border divide-y text-xs"
                                  style={{
                                    borderColor: "var(--border-subtle)",
                                    backgroundColor: "var(--bg-surface)",
                                  }}
                                >
                                  {day.cars.map((car) => (
                                    <li
                                      key={car.saleId}
                                      className="px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                                    >
                                      <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          {car.memoId > 0 ? (
                                            <span
                                              className="font-mono text-[11px] font-semibold"
                                              style={{ color: "var(--fg-muted)" }}
                                            >
                                              #{car.memoId}
                                            </span>
                                          ) : null}
                                          <span className="font-semibold">{car.carName}</span>
                                          {car.color ? (
                                            <span style={{ color: "var(--fg-muted)" }}>
                                              · {car.color}
                                            </span>
                                          ) : null}
                                          {car.carReg ? (
                                            <span
                                              className="font-mono"
                                              style={{ color: "var(--fg-muted)" }}
                                            >
                                              ({car.carReg})
                                            </span>
                                          ) : null}
                                          {car.coStaffNames.length > 0 ? (
                                            <span
                                              className="inline-flex items-center rounded-full px-2 py-0.25 text-[10px] font-semibold"
                                              style={{
                                                backgroundColor: "var(--bg-subtle)",
                                                color: "var(--fg-secondary)",
                                              }}
                                            >
                                              with {car.coStaffNames.join(", ")}
                                            </span>
                                          ) : null}
                                        </div>
                                        <div
                                          className="mt-0.5"
                                          style={{ color: "var(--fg-secondary)" }}
                                        >
                                          {car.serviceNames.join(" + ")}
                                        </div>
                                      </div>
                                      <div className="num font-bold whitespace-nowrap">
                                        {formatTaka(car.serviceValue)}
                                      </div>
                                    </li>
                                  ))}
                                </ul>
                              ) : null}
                            </td>

                            <td className="text-right align-top whitespace-nowrap">
                              <div className="num font-bold text-sm">
                                {formatTaka(day.totalValue)}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>
                          Total ({activeStaff.daysWorked}{" "}
                          {activeStaff.daysWorked === 1 ? "date" : "dates"})
                        </td>
                        <td className="num font-bold">
                          {activeStaff.carCount} {activeStaff.carCount === 1 ? "car" : "cars"}
                        </td>
                        <td className="num font-semibold" style={{ color: "var(--fg-secondary)" }}>
                          {activeStaff.serviceCount}{" "}
                          {activeStaff.serviceCount === 1 ? "service" : "services"}
                        </td>
                        <td
                          className="text-right num font-bold"
                          style={{ color: "var(--gold-text)" }}
                        >
                          {formatTaka(activeStaff.totalValue)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            ) : (
              <div
                className="px-5 py-10 text-center text-sm"
                style={{ color: "var(--fg-muted)" }}
              >
                No cars recorded for <strong>{activeStaff.staffName}</strong> between{" "}
                {formatDateDisplay(report.startDate)} and {formatDateDisplay(report.endDate)}.
              </div>
            )}
          </div>
        ) : (
          <div className="px-5 py-10 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
            No staff records found in the workshop directory.
          </div>
        )}
      </section>
    </div>
  );
}
