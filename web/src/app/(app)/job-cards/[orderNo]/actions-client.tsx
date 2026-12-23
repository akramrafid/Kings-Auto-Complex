"use client";

import React, { useState } from "react";
import { Printer, Trash2 } from "@/components/ui/icons";
import { deleteJobcardAction } from "@/app/actions/jobcards";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useReadOnly } from "@/components/layout/read-only-context";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

export function JobcardDetailActions({ orderId }: { orderId: number }) {
  const readOnly = useReadOnly();
  const { toast } = useToast();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPending, save] = useSave();

  const handleDelete = () => {
    save(async () => {
      setConfirmOpen(false);
      const res = await deleteJobcardAction(orderId);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(`Deleted Job Card #${orderId}.`, "success");
      return "/job-cards";
    });
  };

  return (
    <>
      <div className="no-print flex items-center gap-2">
        <button
          type="button"
          onClick={() => window.print()}
          className="kac-btn kac-btn-primary kac-btn-sm"
        >
          <Printer className="h-4 w-4" />
          Print A4
        </button>
        {!readOnly ? (
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            className="kac-btn kac-btn-danger kac-btn-sm"
          >
            <Trash2 className="h-4 w-4" />
            Delete
          </button>
        ) : null}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title={`Delete Job Card #${orderId}?`}
        description="This permanently removes the job card and all of its requests, diagnoses, and material entries."
        confirmLabel="Delete Job Card"
        pending={isPending}
        onConfirm={handleDelete}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
}
