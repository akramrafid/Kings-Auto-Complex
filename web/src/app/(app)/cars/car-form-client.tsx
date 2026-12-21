"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Save } from "@/components/ui/icons";
import { createCarAction, updateCarAction } from "@/app/actions/catalog";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

export function CarFormClient({
  mode,
  carId,
  initialName = "",
  initialColor = "",
}: {
  mode: "create" | "edit";
  carId?: number;
  initialName?: string;
  initialColor?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [carName, setCarName] = useState(initialName);
  const [carColor, setCarColor] = useState(initialColor);
  const [isPending, save] = useSave();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    save(async () => {
      const payload = { carName, carColor };
      const res =
        mode === "edit" && carId
          ? await updateCarAction(carId, payload)
          : await createCarAction(payload);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(mode === "edit" ? `Updated "${carName}".` : `Added "${carName}".`, "success");
      return "/cars";
    });
  };

  return (
    <form onSubmit={handleSubmit} className="kac-sheet p-6 max-w-lg space-y-4">
      <div>
        <label htmlFor="car-name" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
          Car Name *
        </label>
        <input
          id="car-name"
          type="text"
          required
          value={carName}
          onChange={(e) => setCarName(e.target.value)}
          placeholder="e.g. Toyota Premio"
          className="kac-input"
        />
      </div>
      <div>
        <label htmlFor="car-color" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
          Car Color *
        </label>
        <input
          id="car-color"
          type="text"
          required
          value={carColor}
          onChange={(e) => setCarColor(e.target.value)}
          placeholder="e.g. Pearl White"
          className="kac-input"
        />
      </div>
      <div className="flex items-center gap-2 pt-2">
        <button type="submit" disabled={isPending} className="kac-btn kac-btn-primary">
          <Save className="h-4 w-4" />
          {isPending ? "Saving..." : mode === "edit" ? "Save Changes" : "Add Car"}
        </button>
        <button type="button" onClick={() => router.back()} className="kac-btn kac-btn-secondary">
          Cancel
        </button>
      </div>
    </form>
  );
}
