"use client";

import React, { useEffect, useRef, useState } from "react";
import { createServiceAction, updateServiceAction } from "@/app/actions/catalog";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";
import { toMoneyString } from "@/lib/money";

export interface ServiceOption {
  serviceId: number;
  serviceName: string;
  serviceCharge: string;
}

/** Adds a service, or changes the name and price of one, without leaving the memo. Mount it to open it. */
export function ServiceDialog({
  service,
  initialName = "",
  onSaved,
  onClose,
}: {
  service: ServiceOption | null;
  initialName?: string;
  onSaved: (saved: ServiceOption) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { toast } = useToast();
  const [name, setName] = useState(service?.serviceName.trim() ?? initialName);
  const [charge, setCharge] = useState(service?.serviceCharge ?? "");
  const [isPending, save] = useSave();

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    save(async () => {
      const payload = { serviceName: name.trim(), serviceCharge: Number(charge) };
      let serviceId = service?.serviceId;
      if (serviceId !== undefined) {
        const res = await updateServiceAction(serviceId, payload);
        if (!res.ok) return toast(res.error, "error");
      } else {
        const res = await createServiceAction(payload);
        if (!res.ok) return toast(res.error, "error");
        serviceId = res.serviceId;
      }
      toast(`${service ? "Updated" : "Added"} service "${payload.serviceName}".`, "success");
      onSaved({ serviceId, serviceName: payload.serviceName, serviceCharge: toMoneyString(charge) });
    });
  };

  return (
    <dialog
      ref={ref}
      className="kac-dialog"
      aria-labelledby="svc-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!isPending) onClose();
      }}
    >
      <form onSubmit={handleSubmit} className="p-6 space-y-4">
        <div>
          <h2 id="svc-dialog-title" className="text-base font-semibold tracking-tight">
            {service ? "Edit Service" : "Add New Service"}
          </h2>
          <p className="mt-1 text-xs" style={{ color: "var(--fg-secondary)" }}>
            Saved in Setup → Services. Bills already saved keep their price.
          </p>
        </div>
        <div>
          <label htmlFor="svc-dialog-name" className="block text-xs font-semibold mb-1">
            Service Name *
          </label>
          <input
            id="svc-dialog-name"
            type="text"
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="kac-input"
          />
        </div>
        <div>
          <label htmlFor="svc-dialog-charge" className="block text-xs font-semibold mb-1">
            Price (৳) *
          </label>
          <input
            id="svc-dialog-charge"
            type="number"
            min="0"
            step="0.01"
            required
            value={charge}
            onChange={(e) => setCharge(e.target.value)}
            className="kac-input num"
          />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} disabled={isPending} className="kac-btn kac-btn-secondary kac-btn-sm">
            Cancel
          </button>
          <button type="submit" disabled={isPending} className="kac-btn kac-btn-primary kac-btn-sm">
            {isPending ? "Saving..." : service ? "Save Service" : "Add Service"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
