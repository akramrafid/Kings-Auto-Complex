"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Pencil, Trash2 } from "@/components/ui/icons";
import type { StaffRecord } from "@/server/catalog";
import { deleteStaffAction, toggleStaffArchiveAction } from "@/app/actions/catalog";
import { formatDateDisplay } from "@/lib/dates";
import { formatTaka } from "@/lib/money";
import { StatusBadge } from "@/components/ui/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useReadOnly } from "@/components/layout/read-only-context";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

export function StaffTableClient({ items }: { items: StaffRecord[] }) {
  const router = useRouter();
  const readOnly = useReadOnly();
  const { toast } = useToast();
  const [target, setTarget] = useState<StaffRecord | null>(null);
  const [isPending, save] = useSave();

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

  return (
    <>
      <div className="kac-sheet overflow-hidden">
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
              {items.length === 0 ? (
                <tr>
                  <td colSpan={readOnly ? 10 : 11} className="py-12 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
                    No staff records match this search.
                  </td>
                </tr>
              ) : (
                items.map((st) => {
                  const hasHistory = st.saleCount > 0 || st.salaryCount > 0;
                  return (
                    <tr key={st.staffId} className={st.isArchived ? "opacity-60" : undefined}>
                      <td className="font-mono text-xs" style={{ color: "var(--fg-muted)" }}>
                        #{st.staffId}
                      </td>
                      <td className="font-medium">
                        <Link href={`/salary/staff/${st.staffId}`} className="hover:underline">
                          {st.staffName}
                        </Link>
                      </td>
                      <td className="num text-xs whitespace-nowrap">
                        {formatDateDisplay(st.joinDate)}
                      </td>
                      <td className="text-xs">{st.fatherName || "—"}</td>
                      <td className="font-mono text-xs">{st.nid || "—"}</td>
                      <td className="text-right num font-semibold whitespace-nowrap">
                        {formatTaka(st.monthlySalary)}
                      </td>
                      <td className="text-center num text-xs">{st.dutyDays}d</td>
                      <td className="font-mono text-xs whitespace-nowrap">{st.mobile || "—"}</td>
                      <td className="text-xs max-w-[180px] truncate" title={st.address}>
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
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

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
