"use client";

import React, { useEffect, useRef } from "react";
import { AlertTriangle, X } from "@/components/ui/icons";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "primary";
  pending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "danger",
  pending = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // Saving takes one Enter; a delete keeps the browser's default focus, the close button.
      if (variant === "primary") confirmRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, variant]);

  return (
    <dialog
      ref={ref}
      className="kac-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!pending) onCancel();
      }}
      aria-labelledby="kac-confirm-title"
      aria-describedby="kac-confirm-desc"
    >
      <div className="p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3.5">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
              style={{
                backgroundColor: variant === "danger" ? "var(--danger-soft)" : "var(--gold-soft)",
                color: variant === "danger" ? "var(--danger-fg)" : "var(--gold-text)",
                borderColor:
                  variant === "danger" ? "var(--status-unpaid-bd)" : "var(--border-strong)",
              }}
            >
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="kac-confirm-title" className="text-base font-semibold tracking-tight">
                {title}
              </h2>
              <p
                id="kac-confirm-desc"
                className="mt-1 text-sm leading-relaxed"
                style={{ color: "var(--fg-secondary)" }}
              >
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={pending}
            aria-label="Close dialog"
            className="kac-btn-ghost p-1 rounded cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          className="mt-5 flex items-center justify-end gap-2 pt-4 border-t"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <button
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="kac-btn kac-btn-secondary kac-btn-sm"
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className={
              variant === "danger"
                ? "kac-btn kac-btn-sm text-white"
                : "kac-btn kac-btn-primary kac-btn-sm"
            }
            style={
              variant === "danger"
                ? { backgroundColor: "var(--danger-bg)", borderColor: "var(--danger-bg)" }
                : undefined
            }
          >
            {pending ? "Processing..." : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
