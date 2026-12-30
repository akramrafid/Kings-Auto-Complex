"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  Banknote,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCheck,
  Users,
} from "@/components/ui/icons";
import type { StaffRecord } from "@/server/catalog";
import { deleteStaffAction, toggleStaffArchiveAction } from "@/app/actions/catalog";
import { formatDateDisplay } from "@/lib/dates";
import { addMoney, formatTaka, toMoneyString } from "@/lib/money";
import { StatusBadge } from "@/components/ui/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useReadOnly } from "@/components/layout/read-only-context";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

type RosterFilter = "all" | "active" | "inactive";

export interface StaffDirectorySummary {
  totalCount: number;
  activeCount: number;
  inactiveCount: number;
  activeTotalSalary: string;
}

export function StaffTableClient({
  items,
  search = "",
  summary,
}: {
  items: StaffRecord[];
  search?: string;
  summary: StaffDirectorySummary;
}) {
  const router = useRouter();
  const readOnly = useReadOnly();
  const { toast } = useToast();
  const [statusFilter, setStatusFilter] = useState<RosterFilter>("all");
  const [target, setTarget] = useState<StaffRecord | null>(null);
  const [isPending, save] = useSave();

  const activeItems = useMemo(() => items.filter((st) => !st.isArchived), [items]);
  const inactiveItems = useMemo(() => items.filter((st) => st.isArchived), [items]);
  const visibleActiveSalary = useMemo(
    () => toMoneyString(addMoney(...activeItems.map((st) => st.monthlySalary))),
    [activeItems]
  );

  const showActiveSection = statusFilter !== "inactive" && activeItems.length > 0;
  const showInactiveSection = statusFilter !== "active" && inactiveItems.length > 0;
  const hasVisibleRows = showActiveSection || showInactiveSection;
  const colCount = readOnly ? 10 : 11;

  const toggleFilter = (next: RosterFilter) => {
    setStatusFilter((prev) => (prev === next ? "all" : next));
  };

  const handleDelete = () => {
    if (!target) return;
    const st = target;
    save(async () => {
      setTarget(null);
      const res = await deleteStaffAction(st.staffId);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(`Deleted staff record "${st.staffName}".`, "success");
      router.refresh();
    });
  };

  const handleToggleArchive = (st: StaffRecord) => {
    save(async () => {
      await toggleStaffArchiveAction(st.staffId, !st.isArchived);
      toast(
        st.isArchived
          ? `Restored "${st.staffName}" to active roster.`
          : `Deactivated "${st.staffName}". Historical sales and salary records remain intact.`,
        "success"
      );
      router.refresh();
    });
  };

  const renderStaffRow = (st: StaffRecord) => {
    const hasHistory = st.saleCount > 0 || st.salaryCount > 0;
    return (
      <tr
        key={st.staffId}
        style={
          st.isArchived
            ? { backgroundColor: "color-mix(in srgb, var(--bg-subtle) 58%, transparent)" }
            : undefined
        }
      >
        <td className="font-mono text-xs" style={{ color: "var(--fg-muted)" }}>
          #{st.staffId}
        </td>
        <td className="font-medium" style={st.isArchived ? { color: "var(--fg-secondary)" } : undefined}>
          <Link href={`/salary/staff/${st.staffId}`} className="hover:underline">
            {st.staffName}
          </Link>
        </td>
        <td
          className="num text-xs whitespace-nowrap"
          style={st.isArchived ? { color: "var(--fg-secondary)" } : undefined}
        >
          {formatDateDisplay(st.joinDate)}
        </td>
        <td className="text-xs" style={st.isArchived ? { color: "var(--fg-secondary)" } : undefined}>
          {st.fatherName || "—"}
        </td>
        <td className="font-mono text-xs" style={st.isArchived ? { color: "var(--fg-secondary)" } : undefined}>
          {st.nid || "—"}
        </td>
        <td
          className="text-right num font-semibold whitespace-nowrap"
          style={st.isArchived ? { color: "var(--fg-secondary)" } : undefined}
        >
          {formatTaka(st.monthlySalary)}
        </td>
        <td
          className="text-center num text-xs"
          style={st.isArchived ? { color: "var(--fg-secondary)" } : undefined}
        >
          {st.dutyDays}d
        </td>
        <td
          className="font-mono text-xs whitespace-nowrap"
          style={st.isArchived ? { color: "var(--fg-secondary)" } : undefined}
        >
          {st.mobile || "—"}
        </td>
        <td
          className="text-xs max-w-[180px] truncate"
          title={st.address}
          style={st.isArchived ? { color: "var(--fg-secondary)" } : undefined}
        >
          {st.address || "—"}
        </td>
        <td>
          <StatusBadge
            status={st.isArchived ? "archived" : "cash"}
            label={st.isArchived ? "Inactive" : "Active"}
          />
        </td>
        {!readOnly ? (
          <td className="text-right">
            <div className="inline-flex items-center gap-1.5">
              <Link
                href={`/staff/${st.staffId}/edit`}
                className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2"
                aria-label={`Edit ${st.staffName}`}
              >
                <Pencil className="h-3.5 w-3.5" />
              </Link>
              {st.isArchived || hasHistory ? (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleToggleArchive(st)}
                  className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2 text-xs"
                  title={
                    st.isArchived
                      ? "Restore staff member"
                      : `Deactivate (${st.saleCount} sales, ${st.salaryCount} salaries)`
                  }
                >
                  {st.isArchived ? (
                    <>
                      <ArchiveRestore className="h-3.5 w-3.5" /> Restore
                    </>
                  ) : (
                    <>
                      <Archive className="h-3.5 w-3.5" /> Deactivate
                    </>
                  )}
                </button>
              ) : null}
              {!hasHistory ? (
                <button
                  type="button"
                  onClick={() => setTarget(st)}
                  className="kac-btn kac-btn-danger kac-btn-sm py-1 px-2"
                  aria-label={`Delete ${st.staffName}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </td>
        ) : null}
      </tr>
    );
  };

  return (
    <>
      {/* Flagship Obsidian Staff Telemetry Deck */}
      <section className="kac-exec-deck">
        <div className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl sm:text-[24px] font-bold tracking-[-0.025em] text-white">
                Staff Directory
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-[11px] font-semibold text-[#F5CA4C] num">
                <Users className="h-3 w-3 shrink-0" aria-hidden="true" />
                {summary.totalCount} total staff
              </span>
            </div>
            <p className="mt-1 text-xs sm:text-[13px] text-[#B5B2A8] max-w-[68ch]">
              Technicians, workshop sections, salaries, and contact records. Records with history are safely deactivated rather than deleted.
            </p>
          </div>

          {!readOnly ? (
            <Link href="/staff/new" className="kac-btn kac-btn-primary kac-btn-sm shrink-0">
              <Plus className="h-4 w-4" />
              Add Staff
            </Link>
          ) : null}
        </div>

        {/* 3-Column Roster & Active Payroll Telemetry Strip */}
        <div
          aria-label="Staff roster summary"
          className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08]"
        >
          <button
            type="button"
            onClick={() => toggleFilter("active")}
            aria-pressed={statusFilter === "active"}
            className="text-left px-5 py-4 flex items-center justify-between gap-3 transition-colors hover:bg-white/[0.05] cursor-pointer focus-visible:outline-offset-[-2px]"
            style={
              statusFilter === "active"
                ? {
                    backgroundColor: "rgba(52, 211, 153, 0.10)",
                    boxShadow: "inset 0 2px 0 #34d399",
                  }
                : undefined
            }
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-[0.11em] text-[#6EE7B7]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#34d399] shrink-0" aria-hidden="true" />
                <span>Active Staff</span>
              </div>
              <div className="mt-1.5 num text-2xl sm:text-[26px] font-bold tracking-tight text-white leading-none">
                {summary.activeCount}
              </div>
              <div className="mt-1 text-[11px] text-[#B5B2A8]">
                {statusFilter === "active" ? "Showing active only · click to reset" : "Currently on workshop roster"}
              </div>
            </div>
            <span
              className="inline-flex items-center justify-center h-9 w-9 rounded-full shrink-0"
              style={{
                backgroundColor: "rgba(52, 211, 153, 0.14)",
                color: "#6EE7B7",
                border: "1px solid rgba(52, 211, 153, 0.28)",
              }}
              aria-hidden="true"
            >
              <UserCheck className="h-4.5 w-4.5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleFilter("inactive")}
            aria-pressed={statusFilter === "inactive"}
            className="text-left px-5 py-4 flex items-center justify-between gap-3 transition-colors hover:bg-white/[0.05] cursor-pointer focus-visible:outline-offset-[-2px]"
            style={
              statusFilter === "inactive"
                ? {
                    backgroundColor: "rgba(240, 190, 40, 0.10)",
                    boxShadow: "inset 0 2px 0 #F0BE28",
                  }
                : undefined
            }
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-[0.11em] text-[#C9C7C0]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#9C9990] shrink-0" aria-hidden="true" />
                <span>Inactive Staff</span>
              </div>
              <div className="mt-1.5 num text-2xl sm:text-[26px] font-bold tracking-tight text-[#E5E3DC] leading-none">
                {summary.inactiveCount}
              </div>
              <div className="mt-1 text-[11px] text-[#B5B2A8]">
                {statusFilter === "inactive" ? "Showing inactive only · click to reset" : "Deactivated · excluded from payroll"}
              </div>
            </div>
            <span
              className="inline-flex items-center justify-center h-9 w-9 rounded-full shrink-0"
              style={{
                backgroundColor: "rgba(255, 255, 255, 0.06)",
                color: "#C9C7C0",
                border: "1px solid rgba(255, 255, 255, 0.12)",
              }}
              aria-hidden="true"
            >
              <Archive className="h-4.5 w-4.5" />
            </span>
          </button>

          <div className="px-5 py-4 bg-white/[0.03] flex flex-row sm:flex-col items-baseline sm:items-end justify-between gap-1.5">
            <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.11em] text-[#F5CA4C]">
              <Banknote className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Active Monthly Salary</span>
            </div>
            <div className="text-right">
              <div className="num text-2xl sm:text-[26px] font-bold tracking-tight text-[#F5CA4C] leading-none">
                {formatTaka(summary.activeTotalSalary)}
              </div>
              <div className="mt-1 text-[11px] text-[#B5B2A8] num">
                Total for {summary.activeCount} active {summary.activeCount === 1 ? "person" : "people"}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Unified Staff Ledger Sheet with Filter Tabs, Search, and Active/Inactive Section Dividers */}
      <section className="kac-sheet overflow-hidden">
        <div
          className="px-4 sm:px-5 py-3 border-b flex flex-wrap items-center justify-between gap-3"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--bg-subtle)",
          }}
        >
          <div role="group" aria-label="Filter staff by status" className="kac-tablist">
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              aria-pressed={statusFilter === "all"}
              className="kac-tab py-1.5 px-3 text-xs cursor-pointer"
            >
              All ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("active")}
              aria-pressed={statusFilter === "active"}
              className="kac-tab py-1.5 px-3 text-xs cursor-pointer"
            >
              Active ({activeItems.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("inactive")}
              aria-pressed={statusFilter === "inactive"}
              className="kac-tab py-1.5 px-3 text-xs cursor-pointer"
            >
              Inactive ({inactiveItems.length})
            </button>
          </div>

          <form
            method="GET"
            action="/staff"
            className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:ml-auto"
          >
            <div className="relative flex-1 sm:flex-initial sm:w-64">
              <Search
                className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: "var(--fg-muted)" }}
                aria-hidden="true"
              />
              <label htmlFor="staff-search" className="sr-only">
                Search staff by name or mobile
              </label>
              <input
                id="staff-search"
                name="search"
                type="search"
                defaultValue={search}
                placeholder="Search staff by name or mobile..."
                className="kac-input kac-input-compact pl-8 w-full"
              />
            </div>
            <button type="submit" className="kac-btn kac-btn-secondary kac-btn-sm h-9 px-3">
              Search
            </button>
            {search ? (
              <Link href="/staff" className="kac-btn kac-btn-ghost kac-btn-sm h-9 px-2.5">
                Clear
              </Link>
            ) : null}
          </form>
        </div>

        <div className="overflow-x-auto">
          <table className="kac-table min-w-[1000px]">
            <thead>
              <tr>
                <th className="w-16">ID</th>
                <th>Name</th>
                <th>Joining</th>
                <th>Father&apos;s Name</th>
                <th>NID</th>
                <th className="text-right">Monthly Salary</th>
                <th className="text-center">Duty</th>
                <th>Mobile</th>
                <th>Address</th>
                <th>Status</th>
                {!readOnly ? <th className="w-44 text-right">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {!hasVisibleRows ? (
                <tr>
                  <td
                    colSpan={colCount}
                    className="py-12 text-center text-sm"
                    style={{ color: "var(--fg-muted)" }}
                  >
                    {search
                      ? "No staff records match this search."
                      : statusFilter === "inactive"
                        ? "No inactive staff members."
                        : statusFilter === "active"
                          ? "No active staff members."
                          : "No staff records found."}
                  </td>
                </tr>
              ) : (
                <>
                  {showActiveSection ? (
                    <>
                      <tr data-staff-section="active">
                        <td
                          colSpan={colCount}
                          className="!py-2 !px-4"
                          style={{
                            backgroundColor: "var(--status-cash-bg)",
                            borderBottom: "1px solid var(--border-subtle)",
                          }}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="inline-flex items-center gap-2 font-bold" style={{ color: "var(--status-cash-fg)" }}>
                              <span
                                className="h-2 w-2 rounded-full bg-current shrink-0"
                                aria-hidden="true"
                              />
                              <span>Active Staff</span>
                              <span
                                className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold num"
                                style={{
                                  backgroundColor: "var(--bg-surface)",
                                  border: "1px solid var(--status-cash-bd)",
                                  color: "var(--status-cash-fg)",
                                }}
                              >
                                {activeItems.length}
                              </span>
                            </div>
                            <span
                              className="num font-semibold"
                              style={{ color: "var(--status-cash-fg)" }}
                            >
                              Active Total Salary: {formatTaka(visibleActiveSalary)}
                            </span>
                          </div>
                        </td>
                      </tr>
                      {activeItems.map(renderStaffRow)}
                    </>
                  ) : null}

                  {showInactiveSection ? (
                    <>
                      <tr data-staff-section="inactive">
                        <td
                          colSpan={colCount}
                          className="!py-2.5 !px-4"
                          style={{
                            backgroundColor: "var(--bg-subtle)",
                            borderTop: showActiveSection ? "2px solid var(--border-strong)" : undefined,
                            borderBottom: "1px solid var(--border-subtle)",
                          }}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="inline-flex items-center gap-2 font-bold" style={{ color: "var(--fg-secondary)" }}>
                              <Archive className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>Inactive Staff</span>
                              <span
                                className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold num"
                                style={{
                                  backgroundColor: "var(--bg-surface)",
                                  border: "1px solid var(--border-strong)",
                                  color: "var(--fg-secondary)",
                                }}
                              >
                                {inactiveItems.length}
                              </span>
                            </div>
                            <span className="text-[11px] font-medium" style={{ color: "var(--fg-muted)" }}>
                              Deactivated · Excluded from active monthly salary
                            </span>
                          </div>
                        </td>
                      </tr>
                      {inactiveItems.map(renderStaffRow)}
                    </>
                  ) : null}
                </>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(target)}
        title={target ? `Delete Staff "${target.staffName}"?` : ""}
        description="This staff record has no sales or salary history and can be permanently deleted."
        confirmLabel="Delete Staff"
        pending={isPending}
        onConfirm={handleDelete}
        onCancel={() => setTarget(null)}
      />
    </>
  );
}
