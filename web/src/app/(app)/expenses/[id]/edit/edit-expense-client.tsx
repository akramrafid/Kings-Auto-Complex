"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Save } from "@/components/ui/icons";
import { updateExpenseAction } from "@/app/actions/expenses";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

export function EditExpenseClient({
  costId,
  costDate,
  initialName,
  initialAmount,
}: {
  costId: number;
  costDate: string;
  initialName: string;
  initialAmount: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [costName, setCostName] = useState(initialName);
  const [costAmount, setCostAmount] = useState(initialAmount);
  const [isPending, save] = useSave();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    save(async () => {
      const res = await updateExpenseAction({
        costId,
        costName,
        costAmount: Number(costAmount),
      });
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(`Updated expense #${costId}.`, "success");
      return "/expenses?tab=today";
    });
  };

  return (
    <form onSubmit={handleSubmit} className="kac-sheet p-6 max-w-lg space-y-4">
      <div>
        <span className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-muted)" }}>
          Date (read-only)
        </span>
        <div className="font-mono text-sm font-semibold">{costDate}</div>
      </div>

      <div>
        <label htmlFor="edit-cost-name" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
          Expense Description
        </label>
        <input
          id="edit-cost-name"
          type="text"
          value={costName}
          onChange={(e) => setCostName(e.target.value)}
          className="kac-input"
        />
      </div>

      <div>
        <label htmlFor="edit-cost-amt" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
          Amount (৳) *
        </label>
        <input
          id="edit-cost-amt"
          type="number"
          min="0.01"
          step="0.01"
          required
          value={costAmount}
          onChange={(e) => setCostAmount(e.target.value)}
          className="kac-input num"
        />
      </div>

      <div className="flex items-center gap-2 pt-2">
        <button type="submit" disabled={isPending} className="kac-btn kac-btn-primary">
          <Save className="h-4 w-4" />
          {isPending ? "Saving..." : "Save Changes"}
        </button>
        <button
          type="button"
          onClick={() => router.back()}
          className="kac-btn kac-btn-secondary"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
