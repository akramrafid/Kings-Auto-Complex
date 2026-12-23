"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Pencil, Trash2 } from "@/components/ui/icons";
import type { ServiceRecord } from "@/server/catalog";
import { deleteServiceAction, toggleServiceArchiveAction } from "@/app/actions/catalog";
import { formatTaka } from "@/lib/money";
import { StatusBadge } from "@/components/ui/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useReadOnly } from "@/components/layout/read-only-context";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

export function ServicesTableClient({ items }: { items: ServiceRecord[] }) {
  const router = useRouter();
  const readOnly = useReadOnly();
  const { toast } = useToast();
  const [target, setTarget] = useState<ServiceRecord | null>(null);
  const [isPending, save] = useSave();

  const handleDelete = () => {
    if (!target) return;
    const svc = target;
    save(async () => {
      setTarget(null);
      const res = await deleteServiceAction(svc.serviceId);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(`Deleted service "${svc.serviceName}".`, "success");
      router.refresh();
    });
  };

  const handleToggleArchive = (svc: ServiceRecord) => {
    save(async () => {
      await toggleServiceArchiveAction(svc.serviceId, !svc.isArchived);
      toast(
        svc.isArchived
          ? `Restored service "${svc.serviceName}" to active counter menu.`
          : `Deactivated "${svc.serviceName}". Historical sales remain intact.`,
        "success"
      );
      router.refresh();
    });
  };

  return (
    <>
      <div className="kac-sheet overflow-hidden">
        <div className="overflow-x-auto">
          <table className="kac-table">
            <thead>
              <tr>
                <th className="w-24">ID</th>
                <th>Service Name</th>
                <th className="text-right">Standard Charge</th>
                <th className="text-right">Historical Sales</th>
                <th>Status</th>
                {!readOnly ? <th className="w-48 text-right">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr>
                  <td colSpan={readOnly ? 5 : 6} className="py-12 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
                    No services found.
                  </td>
                </tr>
              ) : (
                items.map((svc) => (
                  <tr key={svc.serviceId} className={svc.isArchived ? "opacity-60" : undefined}>
                    <td className="font-mono text-xs" style={{ color: "var(--fg-muted)" }}>
                      #{svc.serviceId}
                    </td>
                    <td className="font-medium">{svc.serviceName}</td>
                    <td className="text-right num font-semibold">
                      {formatTaka(svc.serviceCharge)}
                    </td>
                    <td className="text-right num text-xs" style={{ color: "var(--fg-secondary)" }}>
                      {svc.saleCount.toLocaleString("en-IN")}
                    </td>
                    <td>
                      <StatusBadge
                        status={svc.isArchived ? "archived" : "cash"}
                        label={svc.isArchived ? "Inactive" : "Active"}
                      />
                    </td>
                    {!readOnly ? (
                      <td className="text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            href={`/services/${svc.serviceId}/edit`}
                            className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2"
                            aria-label={`Edit ${svc.serviceName}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Link>
                          {svc.isArchived || svc.saleCount > 0 ? (
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => handleToggleArchive(svc)}
                              className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2 text-xs"
                              title={svc.isArchived ? "Restore to active list" : "Deactivate without deleting history"}
                            >
                              {svc.isArchived ? (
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
                          {svc.saleCount === 0 ? (
                            <button
                              type="button"
                              onClick={() => setTarget(svc)}
                              className="kac-btn kac-btn-danger kac-btn-sm py-1 px-2"
                              aria-label={`Delete ${svc.serviceName}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(target)}
        title={target ? `Delete Service "${target.serviceName}"?` : ""}
        description="This service has no historical sales and can be permanently deleted."
        confirmLabel="Delete Service"
        pending={isPending}
        onConfirm={handleDelete}
        onCancel={() => setTarget(null)}
      />
    </>
  );
}
