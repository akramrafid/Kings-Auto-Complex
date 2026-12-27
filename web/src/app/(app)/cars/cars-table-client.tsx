"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "@/components/ui/icons";
import type { CarRecord } from "@/server/catalog";
import { deleteCarAction } from "@/app/actions/catalog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useReadOnly } from "@/components/layout/read-only-context";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

export function CarsTableClient({ items }: { items: CarRecord[] }) {
  const router = useRouter();
  const readOnly = useReadOnly();
  const { toast } = useToast();
  const [target, setTarget] = useState<CarRecord | null>(null);
  const [isPending, save] = useSave();

  const handleDelete = () => {
    if (!target) return;
    const car = target;
    save(async () => {
      setTarget(null);
      await deleteCarAction(car.carId);
      toast(`Deleted vehicle "${car.carName}".`, "success");
      router.refresh();
    });
  };

  return (
    <>
      <div className="kac-sheet overflow-hidden">
        <table className="kac-table">
          <thead>
            <tr>
              <th className="w-24">Car ID</th>
              <th>Car Name</th>
              <th>Color</th>
              {!readOnly ? <th className="w-36 text-right">Actions</th> : null}
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={readOnly ? 3 : 4} className="py-12 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
                  No saved cars in the directory yet.
                </td>
              </tr>
            ) : (
              items.map((car) => (
                <tr key={car.carId}>
                  <td className="font-mono text-xs" style={{ color: "var(--fg-muted)" }}>
                    #{car.carId}
                  </td>
                  <td className="font-medium">{car.carName}</td>
                  <td className="capitalize">{car.carColor || "—"}</td>
                  {!readOnly ? (
                    <td className="text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          href={`/cars/${car.carId}/edit`}
                          className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2"
                          aria-label={`Edit ${car.carName}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => setTarget(car)}
                          className="kac-btn kac-btn-danger kac-btn-sm py-1 px-2"
                          aria-label={`Delete ${car.carName}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={Boolean(target)}
        title={target ? `Delete Car "${target.carName}"?` : ""}
        description="This permanently deletes this vehicle entry from the Cars directory."
        confirmLabel="Delete Car"
        pending={isPending}
        onConfirm={handleDelete}
        onCancel={() => setTarget(null)}
      />
    </>
  );
}
