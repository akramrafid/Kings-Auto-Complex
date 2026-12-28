import React from "react";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateDisplay } from "@/lib/dates";
import { formatTaka, toDecimal } from "@/lib/money";
import type { TodayDueCollectionItem } from "@/server/dues";

/** Payments received on dues, one row each. */
export function DueCollectionsTable({
  items,
  showDate = false,
}: {
  items: TodayDueCollectionItem[];
  showDate?: boolean;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="kac-table">
        <thead>
          <tr>
            <th>Memo</th>
            {showDate ? <th>Date</th> : null}
            <th>Vehicle &amp; Mobile</th>
            <th>Reference</th>
            <th>Added Via</th>
            <th>Installment</th>
            <th className="text-right">Amount Added</th>
            <th className="text-right">Still Due</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <td className="font-mono font-bold text-xs">#{item.memoId}</td>
              {showDate ? <td className="num text-xs whitespace-nowrap">{formatDateDisplay(item.paidDate)}</td> : null}
              <td>
                <div className="font-semibold text-sm leading-snug">
                  {item.carName || "—"}
                  {item.carReg ? (
                    <span className="font-mono text-xs font-normal ml-1.5" style={{ color: "var(--fg-muted)" }}>
                      · {item.carReg}
                    </span>
                  ) : null}
                </div>
                <div className="font-mono text-[11px]" style={{ color: "var(--fg-muted)" }}>
                  {item.customerMobile || "—"}
                </div>
              </td>
              <td>
                {item.referenceName ? (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold"
                    style={{
                      backgroundColor: "var(--gold-soft)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--gold-text)",
                    }}
                  >
                    Ref: {item.referenceName}
                  </span>
                ) : (
                  <span className="text-xs" style={{ color: "var(--fg-muted)" }}>
                    Legacy
                  </span>
                )}
              </td>
              <td>
                <StatusBadge
                  status={item.paymentMethod}
                  label={item.accountHolder ? `Accounts Pay · ${item.accountHolder}` : undefined}
                />
              </td>
              <td className="text-xs num whitespace-nowrap">
                No. {item.installmentNo} of {formatTaka(item.dueTotal)} due
              </td>
              <td
                className="text-right num font-bold whitespace-nowrap"
                style={{ color: "var(--success-fg)" }}
              >
                <div>+{formatTaka(item.amount)}</div>
                {toDecimal(item.discountAmount).gt(0) ? (
                  <div className="text-[10.5px] font-semibold" style={{ color: "var(--gold-text)" }}>
                    Disc −{formatTaka(item.discountAmount)}
                  </div>
                ) : null}
              </td>
              <td className="text-right num text-xs whitespace-nowrap">
                {toDecimal(item.remainingAfter).gt(0) ? formatTaka(item.remainingAfter) : "Fully paid"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
