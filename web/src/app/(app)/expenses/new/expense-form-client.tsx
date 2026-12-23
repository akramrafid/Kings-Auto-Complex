"use client";

import {
  clearExpenseSheetDraft,
  readExpenseSheetDraft,
  writeExpenseSheetDraft,
} from "@/lib/expense-sheet";
import { useSave, useUnsavedWarning } from "@/lib/form-guards";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Decimal from "decimal.js";
import { Plus, Trash2, Check } from "@/components/ui/icons";
import { formatTaka, toDecimal } from "@/lib/money";
import { createExpensesAction } from "@/app/actions/expenses";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DatePickerField } from "@/components/ui/calendar-range-select";
import { useToast } from "@/components/ui/toast";

type SyncState = "idle" | "syncing" | "synced" | "error";

interface ExpenseRow {
  uid: number;
  costId: number | null;
  syncState: SyncState;
  costName: string;
  costAmount: string;
}

const makeBlankRow = (uid: number): ExpenseRow => ({
  uid,
  costId: null,
  syncState: "idle",
  costName: "",
  costAmount: "",
});

const isCompletelyBlank = (r: ExpenseRow) =>
  r.costId === null && r.costName.trim() === "" && r.costAmount.trim() === "";

const rowSignature = (date: string, r: ExpenseRow) =>
  `${date}|${r.costName.trim()}|${toDecimal(r.costAmount).toFixed(2)}`;

export function NewExpenseClient({
  today,
  recentExpenseIds = [],
}: {
  today: string;
  recentExpenseIds?: number[];
}) {
  const { toast } = useToast();
  const uidRef = useRef(2);
  const [costDate, setCostDate] = useState(today);
  const [rows, setRows] = useState<ExpenseRow[]>(() => [makeBlankRow(1)]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPending, save] = useSave();

  // Refs for race-free live syncing on Add Row & end-of-day Confirm & Save
  const rowsRef = useRef<ExpenseRow[]>(rows);
  const costDateRef = useRef(costDate);
  const liveCostIdsRef = useRef<Map<number, number>>(new Map());
  const lastSyncedSigRef = useRef<Map<number, string>>(new Map());
  const dirtyUidsRef = useRef<Set<number>>(new Set());
  const pendingDeletesRef = useRef<number[]>([]);
  const drainingPromiseRef = useRef<Promise<void> | null>(null);
  const debounceTimersRef = useRef<Map<number, number>>(new Map());
  const finalizingRef = useRef(false);
  const hydratedRef = useRef(false);

  const hasUnsavedDraft = useMemo(
    () =>
      rows.some(
        (r) =>
          r.syncState === "syncing" ||
          r.syncState === "error" ||
          (!isCompletelyBlank(r) && r.costId === null)
      ),
    [rows]
  );

  useUnsavedWarning(hasUnsavedDraft);

  const commitRows = useCallback((updater: (prev: ExpenseRow[]) => ExpenseRow[]) => {
    const next = updater(rowsRef.current);
    rowsRef.current = next;
    setRows(next);
    return next;
  }, []);

  const deleteLiveExpenseById = useCallback(async (costId: number): Promise<boolean> => {
    try {
      const resp = await fetch("/api/expenses/live", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ costId }),
      });
      if (!resp.ok) return false;
      const data = (await resp.json()) as { ok?: boolean };
      return Boolean(data.ok);
    } catch {
      return false;
    }
  }, []);

  const drainSyncQueue = useCallback(() => {
    if (drainingPromiseRef.current) return drainingPromiseRef.current;

    let finished = false;
    const task = (async () => {
      try {
        while (
          !finalizingRef.current &&
          (pendingDeletesRef.current.length > 0 || dirtyUidsRef.current.size > 0)
        ) {
          if (pendingDeletesRef.current.length > 0) {
            const deleteId = pendingDeletesRef.current.shift()!;
            await deleteLiveExpenseById(deleteId);
            continue;
          }

          const nextUid = dirtyUidsRef.current.values().next().value as number | undefined;
          if (nextUid === undefined) break;
          dirtyUidsRef.current.delete(nextUid);

          const latest = rowsRef.current.find((r) => r.uid === nextUid);
          if (!latest) continue;

          const activeDate = costDateRef.current;
          const amountDec = toDecimal(latest.costAmount);
          const existingCostId = liveCostIdsRef.current.get(nextUid) ?? latest.costId ?? null;

          if (!/^\d{4}-\d{2}-\d{2}$/.test(activeDate) || amountDec.lte(0)) {
            continue;
          }

          const sig = rowSignature(activeDate, latest);
          if (existingCostId !== null && lastSyncedSigRef.current.get(nextUid) === sig) {
            if (latest.syncState !== "synced") {
              commitRows((prev) =>
                prev.map((r) =>
                  r.uid === nextUid ? { ...r, costId: existingCostId, syncState: "synced" as const } : r
                )
              );
            }
            continue;
          }

          commitRows((prev) =>
            prev.map((r) =>
              r.uid === nextUid ? { ...r, syncState: "syncing" as const } : r
            )
          );

          let res: { ok: true; costId: number } | { ok: false; error: string };
          try {
            const resp = await fetch("/api/expenses/live", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                costId: existingCostId,
                costDate: activeDate,
                costName: latest.costName.trim(),
                costAmount: Number(amountDec.toFixed(2)),
              }),
            });
            res = (await resp.json()) as typeof res;
          } catch {
            res = { ok: false, error: "Could not reach server to save expense live." };
          }

          if (!res.ok) {
            commitRows((prev) =>
              prev.map((r) =>
                r.uid === nextUid ? { ...r, syncState: "error" as const } : r
              )
            );
            toast(res.error, "error");
            continue;
          }

          // If row was deleted while in-flight, clean up immediately
          const after = rowsRef.current.find((r) => r.uid === nextUid);
          if (!after) {
            await deleteLiveExpenseById(res.costId);
            liveCostIdsRef.current.delete(nextUid);
            continue;
          }

          liveCostIdsRef.current.set(nextUid, res.costId);
          lastSyncedSigRef.current.set(nextUid, sig);
          commitRows((prev) =>
            prev.map((r) =>
              r.uid === nextUid
                ? { ...r, costId: res.costId, syncState: "synced" as const }
                : r
            )
          );
        }
      } finally {
        finished = true;
        drainingPromiseRef.current = null;
        if (
          !finalizingRef.current &&
          (pendingDeletesRef.current.length > 0 || dirtyUidsRef.current.size > 0)
        ) {
          drainSyncQueue();
        }
      }
    })();

    if (!finished) {
      drainingPromiseRef.current = task;
    }
    return task;
  }, [commitRows, deleteLiveExpenseById, toast]);

  const queueRowSync = useCallback(
    (uid: number, immediate: boolean) => {
      const existing = debounceTimersRef.current.get(uid);
      if (existing !== undefined) {
        window.clearTimeout(existing);
        debounceTimersRef.current.delete(uid);
      }
      if (immediate) {
        dirtyUidsRef.current.add(uid);
        drainSyncQueue();
        return;
      }
      const timer = window.setTimeout(() => {
        debounceTimersRef.current.delete(uid);
        dirtyUidsRef.current.add(uid);
        drainSyncQueue();
      }, 450);
      debounceTimersRef.current.set(uid, timer);
    },
    [drainSyncQueue]
  );

  // Restore open daily expense sheet across visits (client-only after hydration)
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const draft = readExpenseSheetDraft();
        if (draft && draft.rows.length > 0) {
          const recentSet = new Set(recentExpenseIds);
          const restored: ExpenseRow[] = [];
          const liveMap = new Map<number, number>();
          let maxUid = 1;

          for (const item of draft.rows) {
            const uid = Number(item.uid) || ++maxUid;
            if (uid > maxUid) maxUid = uid;
            const liveId =
              typeof item.costId === "number" && item.costId > 0 ? item.costId : null;
            if (liveId !== null && !recentSet.has(liveId)) {
              continue;
            }
            if (liveId !== null) {
              liveMap.set(uid, liveId);
            }
            const restoredRow: ExpenseRow = {
              uid,
              costId: liveId,
              syncState: liveId !== null ? "synced" : "idle",
              costName: typeof item.costName === "string" ? item.costName : "",
              costAmount: typeof item.costAmount === "string" ? item.costAmount : "",
            };
            if (liveId !== null) {
              lastSyncedSigRef.current.set(uid, rowSignature(draft.costDate || today, restoredRow));
            }
            restored.push(restoredRow);
          }

          const hasContent =
            restored.length > 1 ||
            restored.some(
              (r) =>
                r.costId !== null || Boolean(r.costName.trim()) || Boolean(r.costAmount.trim())
            );

          if (restored.length > 0 && hasContent) {
            uidRef.current = maxUid + 1;
            liveCostIdsRef.current = liveMap;
            const restoredDate = draft.costDate || today;
            costDateRef.current = restoredDate;
            rowsRef.current = restored;
            setCostDate(restoredDate);
            setRows(restored);
          } else {
            clearExpenseSheetDraft();
          }
        }
      } finally {
        hydratedRef.current = true;
      }
    });

    const timers = debounceTimersRef.current;
    return () => {
      cancelled = true;
      for (const t of timers.values()) window.clearTimeout(t);
      timers.clear();
    };
  }, [recentExpenseIds, today]);

  // Persist open daily sheet locally so navigating to Dashboard & back keeps all rows
  useEffect(() => {
    if (!hydratedRef.current || finalizingRef.current) return;
    const hasContent =
      rows.length > 1 ||
      rows.some(
        (r) => r.costId !== null || Boolean(r.costName.trim()) || Boolean(r.costAmount.trim())
      );
    if (!hasContent) {
      clearExpenseSheetDraft();
      return;
    }
    writeExpenseSheetDraft({
      version: 1,
      costDate,
      rows: rows.map((r) => ({
        uid: r.uid,
        costId: r.costId,
        costName: r.costName,
        costAmount: r.costAmount,
      })),
    });
  }, [costDate, rows]);

  const activeRowsForSave = useMemo(() => {
    const nonBlank = rows.filter((r) => !isCompletelyBlank(r));
    return nonBlank.length > 0 ? nonBlank : rows;
  }, [rows]);

  const grandTotal = useMemo(
    () => rows.reduce((acc, r) => acc.plus(toDecimal(r.costAmount)), new Decimal(0)),
    [rows]
  );

  const liveCount = useMemo(
    () => rows.filter((r) => r.costId !== null).length,
    [rows]
  );

  const addRow = () => {
    const uid = uidRef.current++;
    const nextRow = makeBlankRow(uid);
    commitRows((prev) => [...prev, nextRow]);

    // Automatically save/sync every valid entered row live as soon as Add Row is clicked
    let hasQueued = false;
    for (const r of rowsRef.current) {
      if (toDecimal(r.costAmount).gt(0)) {
        const existingTimer = debounceTimersRef.current.get(r.uid);
        if (existingTimer !== undefined) {
          window.clearTimeout(existingTimer);
          debounceTimersRef.current.delete(r.uid);
        }
        dirtyUidsRef.current.add(r.uid);
        hasQueued = true;
      }
    }
    if (hasQueued) {
      drainSyncQueue();
    }

    window.setTimeout(() => document.getElementById(`exp-name-${uid}`)?.focus(), 10);
  };

  const removeRow = (uid: number) => {
    const timer = debounceTimersRef.current.get(uid);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      debounceTimersRef.current.delete(uid);
    }
    dirtyUidsRef.current.delete(uid);

    const target = rowsRef.current.find((r) => r.uid === uid);
    const liveId = liveCostIdsRef.current.get(uid) ?? target?.costId ?? null;
    if (liveId !== null) {
      liveCostIdsRef.current.delete(uid);
      lastSyncedSigRef.current.delete(uid);
      pendingDeletesRef.current.push(liveId);
      drainSyncQueue();
    }

    if (rowsRef.current.length <= 1) {
      const fresh = makeBlankRow(uidRef.current++);
      commitRows(() => [fresh]);
      clearExpenseSheetDraft();
      return;
    }

    commitRows((prev) => prev.filter((r) => r.uid !== uid));
  };

  const updateRowField = (
    uid: number,
    patch: Partial<Pick<ExpenseRow, "costName" | "costAmount">>
  ) => {
    const isLive = liveCostIdsRef.current.has(uid);
    const nextRows = commitRows((prev) =>
      prev.map((r) => {
        if (r.uid !== uid) return r;
        const merged = { ...r, ...patch };
        if ((isLive || merged.costId !== null) && toDecimal(merged.costAmount).gt(0)) {
          return { ...merged, syncState: "syncing" as const };
        }
        return merged;
      })
    );

    // If this row is already live-counted, keep its DB entry updated automatically
    const updated = nextRows.find((r) => r.uid === uid);
    if (updated && (isLive || updated.costId !== null)) {
      if (toDecimal(updated.costAmount).gt(0)) {
        queueRowSync(uid, false);
      }
    }
  };

  const validateAndConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!costDate) {
      toast("Select an expense date.", "error");
      return;
    }
    const candidates = rowsRef.current.filter((r) => !isCompletelyBlank(r));
    if (candidates.length === 0) {
      toast("Enter at least one expense amount greater than ৳ 0.00.", "error");
      return;
    }
    const invalid = candidates.some((r) => toDecimal(r.costAmount).lte(0));
    if (invalid) {
      toast("Every entered expense row requires an amount greater than ৳ 0.00.", "error");
      return;
    }
    setConfirmOpen(true);
  };

  const handleSave = () => {
    save(async () => {
      setConfirmOpen(false);
      finalizingRef.current = true;
      for (const t of debounceTimersRef.current.values()) window.clearTimeout(t);
      debounceTimersRef.current.clear();
      dirtyUidsRef.current.clear();

      if (drainingPromiseRef.current) {
        await drainingPromiseRef.current;
      }
      while (pendingDeletesRef.current.length > 0) {
        const deleteId = pendingDeletesRef.current.shift()!;
        await deleteLiveExpenseById(deleteId);
      }

      const latestDate = costDateRef.current;
      const toFinalize = rowsRef.current.filter((r) => !isCompletelyBlank(r));
      let res: Awaited<ReturnType<typeof createExpensesAction>>;
      try {
        res = await createExpensesAction({
          costDate: latestDate,
          rows: toFinalize.map((r) => ({
            costName: r.costName,
            costAmount: Number(toDecimal(r.costAmount).toFixed(2)),
            existingCostId: liveCostIdsRef.current.get(r.uid) ?? r.costId ?? null,
          })),
        });
      } catch (err) {
        finalizingRef.current = false;
        throw err;
      }
      if (!res.ok) {
        finalizingRef.current = false;
        toast(res.error, "error");
        return;
      }

      clearExpenseSheetDraft();
      liveCostIdsRef.current.clear();
      lastSyncedSigRef.current.clear();
      toast(`Saved ${res.count} expense entry(s) totaling ${formatTaka(grandTotal)}.`, "success");
      return latestDate === today
        ? "/expenses?tab=today"
        : `/expenses?tab=range&start=${latestDate}&end=${latestDate}`;
    });
  };

  return (
    <form onSubmit={validateAndConfirm} noValidate className="space-y-4 max-w-3xl">
      <div className="kac-sheet p-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <label
            htmlFor="exp-date"
            className="block text-xs font-semibold uppercase tracking-wider mb-1"
            style={{ color: "var(--fg-secondary)" }}
          >
            Expense Date *
          </label>
          <DatePickerField
            id="exp-date"
            value={costDate}
            onChange={(nextDate) => {
              costDateRef.current = nextDate;
              setCostDate(nextDate);
              if (/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
                for (const r of rowsRef.current) {
                  if (
                    (liveCostIdsRef.current.has(r.uid) || r.costId !== null) &&
                    toDecimal(r.costAmount).gt(0)
                  ) {
                    queueRowSync(r.uid, false);
                  }
                }
              }
            }}
            required
            compact
            className="w-44"
          />
        </div>

        {liveCount > 0 ? (
          <div
            className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold"
            style={{
              backgroundColor: "var(--status-cash-bg)",
              borderColor: "var(--status-cash-bd)",
              color: "var(--status-cash-fg)",
            }}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: "var(--status-cash-fg)" }}
              aria-hidden="true"
            />
            {liveCount} row{liveCount === 1 ? "" : "s"} already live on Dashboard &amp; Expenses
          </div>
        ) : null}
      </div>

      <div className="kac-sheet overflow-hidden">
        <table className="kac-table">
          <thead>
            <tr>
              <th className="w-12 text-center">SL</th>
              <th>Expense Description (Optional)</th>
              <th className="w-40 text-right">Amount (৳) *</th>
              <th className="w-24 text-center">Status</th>
              <th className="w-14 text-center" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, idx) => (
              <tr key={row.uid}>
                <td className="text-center font-mono text-xs" style={{ color: "var(--fg-muted)" }}>
                  {idx + 1}
                </td>
                <td>
                  <label htmlFor={`exp-name-${row.uid}`} className="sr-only">
                    Row {idx + 1} Expense Name
                  </label>
                  <input
                    id={`exp-name-${row.uid}`}
                    type="text"
                    value={row.costName}
                    onChange={(e) => updateRowField(row.uid, { costName: e.target.value })}
                    placeholder="e.g. Staff overtime, parts purchase, tea & snacks..."
                    className="kac-input kac-input-compact"
                  />
                </td>
                <td>
                  <label htmlFor={`exp-amt-${row.uid}`} className="sr-only">
                    Row {idx + 1} Amount
                  </label>
                  <input
                    id={`exp-amt-${row.uid}`}
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={row.costAmount}
                    onChange={(e) => updateRowField(row.uid, { costAmount: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && idx === rows.length - 1) {
                        e.preventDefault();
                        addRow();
                      }
                    }}
                    placeholder="0.00"
                    className="kac-input kac-input-compact num text-right font-semibold"
                  />
                </td>
                <td className="text-center whitespace-nowrap">
                  {row.syncState === "syncing" ? (
                    <span className="text-[11px] font-semibold" style={{ color: "var(--gold-text)" }}>
                      Saving…
                    </span>
                  ) : row.costId !== null ? (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
                      style={{
                        backgroundColor: "var(--status-cash-bg)",
                        color: "var(--status-cash-fg)",
                      }}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: "var(--status-cash-fg)" }}
                        aria-hidden="true"
                      />
                      Live
                    </span>
                  ) : row.syncState === "error" ? (
                    <span className="text-[11px] font-semibold" style={{ color: "var(--danger-fg)" }}>
                      Retry
                    </span>
                  ) : (
                    <span className="text-[11px]" style={{ color: "var(--fg-muted)" }}>
                      Draft
                    </span>
                  )}
                </td>
                <td className="text-center">
                  <button
                    type="button"
                    disabled={rows.length <= 1 && isCompletelyBlank(row)}
                    onClick={() => removeRow(row.uid)}
                    aria-label={`Remove expense row ${idx + 1}`}
                    className="kac-btn kac-btn-danger kac-btn-sm p-1.5"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div
          className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 border-t"
          style={{
            backgroundColor: "var(--rail-bg)",
            color: "var(--rail-fg)",
            borderColor: "var(--rail-border)",
          }}
        >
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={addRow}
              className="kac-btn kac-btn-sm"
              style={{
                backgroundColor: "var(--rail-hover)",
                color: "var(--rail-fg)",
                borderColor: "var(--rail-border)",
              }}
            >
              <Plus className="h-4 w-4" />
              Add Row
            </button>
            <span className="text-xs font-mono" style={{ color: "var(--rail-muted)" }}>
              {liveCount > 0 ? `${liveCount} live` : `${activeRowsForSave.length} row${activeRowsForSave.length === 1 ? "" : "s"}`}
            </span>
          </div>

          <div className="flex items-center gap-5 ml-auto">
            <div aria-live="polite" className="text-right">
              <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--gold-fill)" }}>
                Grand Total
              </div>
              <div className="num text-xl font-bold">{formatTaka(grandTotal)}</div>
            </div>
            <button type="submit" disabled={isPending} className="kac-btn kac-btn-primary">
              <Check className="h-4 w-4" />
              Confirm &amp; Save
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        variant="primary"
        title="Confirm Expense Entry?"
        description={`Finalize ${activeRowsForSave.length} expense row${activeRowsForSave.length === 1 ? "" : "s"
          }${liveCount > 0 ? ` (${liveCount} already counted live)` : ""} dated ${costDate} totaling ${formatTaka(
            grandTotal
          )}?`}
        confirmLabel="Save Expenses"
        pending={isPending}
        onConfirm={handleSave}
        onCancel={() => setConfirmOpen(false)}
      />
    </form>
  );
}
