"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Save } from "@/components/ui/icons";
import { createServiceAction, updateServiceAction } from "@/app/actions/catalog";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

export function ServiceFormClient({
  mode,
  serviceId,
  initialName = "",
  initialCharge = "",
}: {
  mode: "create" | "edit";
  serviceId?: number;
  initialName?: string;
  initialCharge?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [serviceName, setServiceName] = useState(initialName);
  const [serviceCharge, setServiceCharge] = useState(initialCharge);
  const [isPending, save] = useSave();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    save(async () => {
      const payload = { serviceName, serviceCharge: Number(serviceCharge) };
      const res =
        mode === "edit" && serviceId
          ? await updateServiceAction(serviceId, payload)
          : await createServiceAction(payload);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(
        mode === "edit"
          ? `Updated service "${serviceName}".`
          : `Added service "${serviceName}".`,
        "success"
      );
      return "/services";
    });
  };

  return (
    <form onSubmit={handleSubmit} className="kac-sheet p-6 max-w-lg space-y-4">
      <div>
        <label htmlFor="svc-name" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
          Service Name *
        </label>
        <input
          id="svc-name"
          type="text"
          required
          value={serviceName}
          onChange={(e) => setServiceName(e.target.value)}
          placeholder="e.g. Full Body Wash, Polish, Engine Tune-up"
          className="kac-input"
        />
      </div>

      <div>
        <label htmlFor="svc-charge" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
          Standard Charge (৳) *
        </label>
        <input
          id="svc-charge"
          type="number"
          min="0"
          step="0.01"
          required
          value={serviceCharge}
          onChange={(e) => setServiceCharge(e.target.value)}
          className="kac-input num"
        />
      </div>

      <div className="flex items-center gap-2 pt-2">
        <button type="submit" disabled={isPending} className="kac-btn kac-btn-primary">
          <Save className="h-4 w-4" />
          {isPending ? "Saving..." : mode === "edit" ? "Save Changes" : "Create Service"}
        </button>
        <button type="button" onClick={() => router.back()} className="kac-btn kac-btn-secondary">
          Cancel
        </button>
      </div>
    </form>
  );
}
