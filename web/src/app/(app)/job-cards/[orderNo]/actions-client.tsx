"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Printer, Trash2 } from "lucide-react";
import { deleteJobcardAction } from "@/app/actions/jobcards";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";

export function JobcardDetailActions({ orderId }: { orderId: number }) {
  const router = useRouter();
  const { toast } = useToast();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  const handleDelete = () => {
    startTransition(async () => {
      const res = await deleteJobcardAction(orderId);
      setConfirmOpen(false);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(`Deleted Job Card #${orderId}.`, "success");
      router.push("/job-cards");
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
        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          className="kac-btn kac-btn-danger kac-btn-sm"
        >
          <Trash2 className="h-4 w-4" />
          Delete
        </button>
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
