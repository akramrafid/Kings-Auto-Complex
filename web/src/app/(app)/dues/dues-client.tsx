"use client";

import { useSubmitOnce } from "@/lib/form-guards";
import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { HandCoins, History } from "lucide-react";
import type { DueRecord } from "@/server/dues";
import { collectDueAction } from "@/app/actions/dues";
import { formatDateDisplay } from "@/lib/dates";
import { formatTaka, toDecimal } from "@/lib/money";
import { useToast } from "@/components/ui/toast";

export function DuesTableClient({ items }: { items: DueRecord[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [, startTransition] = useTransition();
  const once = useSubmitOnce();

  const handleCollect = (due: DueRecord) => {
    const raw = amounts[due.dueId]?.trim() ?? "";
    const parsed = toDecimal(raw);
    if (!raw || parsed.lte(0)) {
      toast("Enter a payment amount greater than ৳ 0.00.", "error");
      return;
    }
    if (parsed.gt(toDecimal(due.remaining))) {
      toast(`Amount cannot exceed remaining balance (${formatTaka(due.remaining)}).`, "error");
      return;
    }

    setPendingId(due.dueId);
    startTransition(() => once(async () => {
      const res = await collectDueAction({
        dueId: due.dueId,
        amount: Number(parsed.toFixed(2)),
      });
      setPendingId(null);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      setAmounts((prev) => ({ ...prev, [due.dueId]: "" }));
      toast(
        `Collected ${formatTaka(parsed)} on Memo #${due.memoId}. Remaining: ${formatTaka(
          res.newRemaining
        )}.`,
        "success"
      );
      router.refresh();
    }));
  };

  return (
    <div className="kac-sheet overflow-hidden">
      <div className="overflow-x-auto">
        <table className="kac-table">
          <thead>
            <tr>
              <th>Memo</th>
              <th>Due ID</th>
              <th>Date</th>
              <th>Mobile</th>
              <th>Car &amp; Service</th>
              <th className="text-right">Due Total</th>
              <th className="text-right">Received</th>
              <th className="text-right">Remaining</th>
              <th className="w-72">Collect Payment</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-12 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
                  No outstanding customer dues match this filter.
                </td>
              </tr>
            ) : (
              items.map((due) => {
                const isBusy = pendingId === due.dueId;
                const val = amounts[due.dueId] ?? "";
                const showHistory = expandedId === due.dueId;

                return (
                  <React.Fragment key={due.dueId}>
                    <tr>
                      <td className="font-mono font-bold">#{due.memoId}</td>
                      <td className="font-mono text-xs" style={{ color: "var(--fg-muted)" }}>
                        {due.dueId}
                      </td>
                      <td className="num text-xs whitespace-nowrap">
                        {formatDateDisplay(due.dueDate)}
                      </td>
                      <td className="font-mono text-xs">{due.customerMobile || "—"}</td>
                      <td>
                        <div className="font-medium leading-snug">{due.carName || "—"}</div>
                        <div className="text-xs" style={{ color: "var(--fg-muted)" }}>
                          {due.serviceName}
                          {due.carReg ? ` · ${due.carReg}` : ""}
                        </div>
                      </td>
                      <td className="text-right num font-medium">{formatTaka(due.dueTotal)}</td>
                      <td className="text-right num text-xs" style={{ color: "var(--success-fg)" }}>
                        <div>{formatTaka(due.dueReceived)}</div>
                        {due.payments.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => setExpandedId(showHistory ? null : due.dueId)}
                            className="inline-flex items-center gap-1 underline text-[11px] mt-0.5 cursor-pointer"
                            style={{ color: "var(--fg-muted)" }}
                          >
                            <History className="h-3 w-3" />
                            {due.payments.length} log{due.payments.length === 1 ? "" : "s"}
                          </button>
                        ) : null}
                      </td>
                      <td
                        className="text-right num font-bold"
                        style={{ color: "var(--status-unpaid-fg)" }}
                      >
                        {formatTaka(due.remaining)}
                      </td>
                      <td>
                        <form
                          className="flex items-center gap-1.5"
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleCollect(due);
                          }}
                        >
                          <label htmlFor={`due-pay-${due.dueId}`} className="sr-only">
                            Amount received for due #{due.dueId}
                          </label>
                          <input
                            id={`due-pay-${due.dueId}`}
                            type="number"
                            min="0.01"
                            max={due.remaining}
                            step="0.01"
                            value={val}
                            onChange={(e) =>
                              setAmounts((prev) => ({ ...prev, [due.dueId]: e.target.value }))
                            }
                            placeholder={due.remaining}
                            className="kac-input kac-input-compact num w-28 text-right"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setAmounts((prev) => ({ ...prev, [due.dueId]: due.remaining }))
                            }
                            className="kac-btn kac-btn-secondary kac-btn-sm px-2 text-xs"
                            title="Fill full remaining balance"
                          >
                            Full
                          </button>
                          <button
                            type="submit"
                            disabled={isBusy}
                            className="kac-btn kac-btn-primary kac-btn-sm"
                          >
                            <HandCoins className="h-3.5 w-3.5" />
                            {isBusy ? "..." : "Receive"}
                          </button>
                        </form>
                      </td>
                    </tr>
                    {showHistory && due.payments.length > 0 ? (
                      <tr>
                        <td colSpan={9} className="px-6 py-2.5" style={{ backgroundColor: "var(--bg-subtle)" }}>
                          <div className="text-xs font-semibold mb-1.5">Collection History</div>
                          <ul className="space-y-1 text-xs">
                            {due.payments.map((p) => (
                              <li key={p.id} className="flex items-center gap-4 num">
                                <span style={{ color: "var(--fg-muted)" }}>
                                  {formatDateDisplay(p.paidDate)}
                                </span>
                                <span className="font-semibold" style={{ color: "var(--success-fg)" }}>
                                  +{formatTaka(p.amount)}
                                </span>
                                {p.note ? <span style={{ color: "var(--fg-secondary)" }}>{p.note}</span> : null}
                              </li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    ) : null}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
