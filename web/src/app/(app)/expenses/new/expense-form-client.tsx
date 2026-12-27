"use client";

import {
  clearExpenseSheetDraft,
  readExpenseSheetDraft,
  writeExpenseSheetDraft,
} from "@/lib/expense-sheet";
import { useSave, useUnsavedWarning } from "@/lib/form-guards";
import { newRowKey, SharedSheet, type SheetChange, type SheetSnapshot } from "@/lib/shared-sheet";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Decimal from "decimal.js";
import { Plus, Trash2, Check } from "@/components/ui/icons";
import { formatTaka, toDecimal } from "@/lib/money";
import { createExpensesAction } from "@/app/actions/expenses";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DatePickerField } from "@/components/ui/calendar-range-select";
import { SheetDateNotice } from "@/components/ui/sheet-date-notice";
import { useToast } from "@/components/ui/toast";

type LiveResult = { ok: true; costId: number; sheetRev: number } | { ok: false; error: string };

type SyncState = "idle" | "syncing" | "synced" | "error";

interface ExpenseRow {
  uid: number;
  /** The row's name on every device. */
  key: string;
  costId: number | null;
  syncState: SyncState;
  costName: string;
  costAmount: string;
}

const makeBlankRow = (uid: number, key: string = newRowKey()): ExpenseRow => ({
  uid,
  key,
  costId: null,
  syncState: "idle",
  costName: "",
  costAmount: "",
});

const isCompletelyBlank = (r: ExpenseRow) =>
  r.costId === null && r.costName.trim() === "" && r.costAmount.trim() === "";

/** What devices share of a row. */
const sharedData = (r: ExpenseRow) => ({ costName: r.costName, costAmount: r.costAmount });

const toExpenseRow = (uid: number, stored: SheetSnapshot["rows"][number]): ExpenseRow => ({
  uid,
  key: stored.key,
  costId: stored.liveId,
  syncState: stored.liveId === null ? "idle" : "synced",
  costName: typeof stored.data.costName === "string" ? stored.data.costName : "",
  costAmount: typeof stored.data.costAmount === "string" ? stored.data.costAmount : "",
});

const byKey = (a: { key: string }, b: { key: string }) => (a.key < b.key ? -1 : 1);

const rowSignature = (date: string, r: ExpenseRow) =>
  `${date}|${r.costName.trim()}|${toDecimal(r.costAmount).toFixed(2)}`;

/** How long after a failed save a row is sent again. */
const RETRY_MS = 10_000;

export function NewExpenseClient({
  today,
  recentExpenseIds = [],
  initialSheet,
}: {
  today: string;
  recentExpenseIds?: number[];
  initialSheet: SheetSnapshot;
}) {
  const { toast } = useToast();
  const uidRef = useRef(2);
  const [sheet] = useState(() => new SharedSheet("expenses", initialSheet));
  const [costDate, setCostDate] = useState(today);
  const [todayDate, setTodayDate] = useState(today);
  const [rows, setRows] = useState<ExpenseRow[]>(() => [makeBlankRow(1)]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPending, save] = useSave();

  // Refs for race-free live syncing on Add Row & end-of-day Confirm & Save
  const rowsRef = useRef<ExpenseRow[]>(rows);
  const costDateRef = useRef(costDate);
  const lastSyncedSigRef = useRef<Map<number, string>>(new Map());
  const dirtyUidsRef = useRef<Set<number>>(new Set());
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

  /** Gives the sheet what is on screen, before a request that depends on it. */
  const shareRows = useCallback(() => {
    sheet.update(
      rowsRef.current.map((r) => ({
        key: r.key,
        liveId: r.costId,
        hasContent: !isCompletelyBlank(r),
        data: sharedData(r),
      })),
      costDateRef.current
    );
  }, [sheet]);

  const requestLive = useCallback(
    async (row: ExpenseRow): Promise<LiveResult> => {
      shareRows();
      try {
        const res = await sheet.act(async () => {
          const resp = await fetch("/api/expenses/live", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              sheetKey: row.key,
              sheetRev: sheet.rev(row.key),
              costDate: costDateRef.current,
              costName: row.costName.trim(),
              costAmount: Number(toDecimal(row.costAmount).toFixed(2)),
            }),
          });
          const result = (await resp.json()) as LiveResult;
          if (result.ok) sheet.setRev(row.key, result.sheetRev);
          return result;
        });
        return res ?? { ok: false, error: "Could not save this row. Check the connection." };
      } catch {
        return { ok: false, error: "Could not reach server to save expense live." };
      }
    },
    [sheet, shareRows]
  );

  const drainSyncQueue = useCallback(() => {
    if (drainingPromiseRef.current || finalizingRef.current) return;

    const patchRow = (uid: number, patch: Partial<ExpenseRow>) =>
      commitRows((prev) => prev.map((r) => (r.uid === uid ? { ...r, ...patch } : r)));

    const syncRow = async (uid: number) => {
      const latest = rowsRef.current.find((r) => r.uid === uid);
      if (!latest || !/^\d{4}-\d{2}-\d{2}$/.test(costDateRef.current) || toDecimal(latest.costAmount).lte(0)) return;
      const signature = rowSignature(costDateRef.current, latest);
      if (latest.costId !== null && lastSyncedSigRef.current.get(uid) === signature) {
        patchRow(uid, { syncState: "synced" });
        return;
      }
      patchRow(uid, { syncState: "syncing" });
      const res = await requestLive(latest);
      if (!res.ok) {
        patchRow(uid, { syncState: "error" });
        if (latest.syncState !== "error") toast(res.error, "error"); // said once, then retried quietly
        void sheet.poll();
        return;
      }
      lastSyncedSigRef.current.set(uid, signature);
      patchRow(uid, { costId: res.costId, syncState: "synced" });
    };

    const run = async () => {
      // Coalesced: each row is read when its turn comes, so only its latest state is sent
      while (!finalizingRef.current) {
        const uid = dirtyUidsRef.current.values().next().value;
        if (uid === undefined) break;
        dirtyUidsRef.current.delete(uid);
        await syncRow(uid);
      }
      drainingPromiseRef.current = null;
    };
    drainingPromiseRef.current = Promise.resolve().then(run);
  }, [commitRows, requestLive, sheet, toast]);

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

  useEffect(() => {
    const failed = rows.filter((r) => r.syncState === "error");
    if (failed.length === 0) return;
    const timer = window.setTimeout(() => failed.forEach((r) => queueRowSync(r.uid, true)), RETRY_MS);
    return () => window.clearTimeout(timer);
  }, [rows, queueRowSync]);

  const persistDraft = useCallback(() => {
    if (!hydratedRef.current || finalizingRef.current) return;
    if (rowsRef.current.length <= 1 && rowsRef.current.every(isCompletelyBlank)) {
      clearExpenseSheetDraft();
      return;
    }
    writeExpenseSheetDraft({
      version: 1,
      costDate: costDateRef.current,
      rows: rowsRef.current.map((r) => ({
        uid: r.uid,
        key: r.key,
        rev: sheet.rev(r.key),
        costId: r.costId,
        ...sharedData(r),
      })),
    });
  }, [sheet]);

  const showSheet = useCallback((nextRows: ExpenseRow[], date: string | null) => {
    rowsRef.current = nextRows;
    setRows(nextRows);
    if (date) {
      costDateRef.current = date;
      setCostDate(date);
    }
  }, []);

  /** Opens the sheet as the other devices have it, with what this browser kept and never sent. */
  const restoreSheet = useCallback(() => {
    const draft = readExpenseSheetDraft();
    const recent = new Set(recentExpenseIds);
    const counted = new Set(initialSheet.rows.map((r) => r.liveId));
    const kept = (draft?.rows ?? [])
      // Rows from before sheets were shared: not those deleted since, or already brought in by another device
      .filter((item) => item.key || !item.costId || (recent.has(item.costId) && !counted.has(item.costId)))
      .map((item) => {
        const row = toExpenseRow(0, {
          key: item.key || newRowKey(),
          rev: 0,
          liveId: item.costId || null,
          memoId: null,
          data: { costName: item.costName, costAmount: item.costAmount },
        });
        return { key: row.key, rev: item.rev ?? null, json: JSON.stringify(sharedData(row)), row };
      });
    const mine = new Map(sheet.adopt(kept, initialSheet).map((item) => [item.key, item.row]));
    const merged = [
      ...initialSheet.rows.map((stored) => {
        const local = mine.get(stored.key);
        return local ? { ...local, costId: stored.liveId } : toExpenseRow(0, stored);
      }),
      ...[...mine.values()].filter((row) => !initialSheet.keys.includes(row.key)),
    ]
      .sort(byKey)
      // An unused row stays only at the end, where it was just added
      .filter((row, i, all) => i === all.length - 1 || initialSheet.keys.includes(row.key) || !isCompletelyBlank(row));
    if (merged.length === 0) {
      clearExpenseSheetDraft();
      return;
    }
    uidRef.current = merged.length + 1;
    showSheet(
      merged.map((row, i) => ({ ...row, uid: i + 1, syncState: row.costId === null ? "idle" : "synced" })),
      // A sheet with nothing on it starts on today's date
      merged.every(isCompletelyBlank) ? null : (initialSheet.date ?? draft?.costDate ?? null)
    );
  }, [initialSheet, recentExpenseIds, sheet, showSheet]);

  const clearRowTimer = useCallback((uid: number) => {
    window.clearTimeout(debounceTimersRef.current.get(uid));
    debounceTimersRef.current.delete(uid);
  }, []);

  /** Another device changed the sheet. */
  const takeRemote = useCallback(
    ({ rows: changed, gone, date, lostEdits }: SheetChange) => {
      const incoming = new Map(changed.map((r) => [r.key, r]));
      const removed = new Set(gone);
      for (const r of rowsRef.current) {
        if (!incoming.has(r.key) && !removed.has(r.key)) continue;
        clearRowTimer(r.uid);
        dirtyUidsRef.current.delete(r.uid);
        lastSyncedSigRef.current.delete(r.uid);
      }
      const here = rowsRef.current.filter((r) => !removed.has(r.key));
      const known = new Set(here.map((r) => r.key));
      const added = changed.filter((r) => !known.has(r.key)).map((r) => toExpenseRow(uidRef.current++, r));
      const stay = here
        .filter((r) => added.length === 0 || here.length > 1 || !isCompletelyBlank(r)) // not the one blank row
        .map((r) => {
          const stored = incoming.get(r.key);
          return stored ? toExpenseRow(r.uid, stored) : r;
        });
      const next = [...stay, ...added].sort(byKey);
      showSheet(next.length > 0 ? next : [makeBlankRow(uidRef.current++)], date);
      shareRows();
      if (lostEdits) {
        toast("A row you were editing was changed or closed on another device. Showing the latest version.", "error");
      }
    },
    [clearRowTimer, shareRows, showSheet, toast]
  );

  // The latest handlers, so a refreshed page doesn't restart the sheet
  const handlersRef = useRef({ takeRemote, persistDraft, restoreSheet });
  useEffect(() => {
    handlersRef.current = { takeRemote, persistDraft, restoreSheet };
  }, [takeRemote, persistDraft, restoreSheet]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    // A microtask later, so the first render matches the server's
    void Promise.resolve().then(() => {
      if (cancelled) return;
      if (!hydratedRef.current) {
        hydratedRef.current = true;
        handlersRef.current.restoreSheet();
      }
      stop = sheet.start({
        onRemote: (change) => handlersRef.current.takeRemote(change),
        onTodayDate: setTodayDate,
        onSaved: () => handlersRef.current.persistDraft(),
      });
    });
    const timers = debounceTimersRef.current;
    return () => {
      cancelled = true;
      stop?.();
      for (const t of timers.values()) window.clearTimeout(t);
      timers.clear();
    };
  }, [sheet]);

  // Keep the sheet on the server and in this browser, so no row is lost by leaving the page
  useEffect(() => {
    if (!hydratedRef.current || finalizingRef.current) return;
    shareRows();
    persistDraft();
  }, [costDate, rows, shareRows, persistDraft]);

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
    clearRowTimer(uid);
    dirtyUidsRef.current.delete(uid);
    lastSyncedSigRef.current.delete(uid);
    const target = rowsRef.current.find((r) => r.uid === uid);
    if (target) sheet.remove(target.key); // with its expense, if it was counted

    if (rowsRef.current.length <= 1) {
      const fresh = makeBlankRow(uidRef.current++);
      commitRows(() => [fresh]);
      return;
    }

    commitRows((prev) => prev.filter((r) => r.uid !== uid));
  };

  const updateRowField = (
    uid: number,
    patch: Partial<Pick<ExpenseRow, "costName" | "costAmount">>
  ) => {
    const nextRows = commitRows((prev) =>
      prev.map((r) => {
        if (r.uid !== uid) return r;
        const merged = { ...r, ...patch };
        if (merged.costId !== null && toDecimal(merged.costAmount).gt(0)) {
          return { ...merged, syncState: "syncing" as const };
        }
        return merged;
      })
    );

    // If this row is already live-counted, keep its DB entry updated automatically
    const updated = nextRows.find((r) => r.uid === uid);
    if (updated && updated.costId !== null && toDecimal(updated.costAmount).gt(0)) {
      queueRowSync(uid, false);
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
      const latestDate = costDateRef.current;
      const shown = JSON.stringify([latestDate, rowsRef.current.map(sharedData)]);
      const emptyRows = rowsRef.current.filter((r) => isCompletelyBlank(r) && sheet.rev(r.key) !== null);
      const payload = () => ({
          costDate: latestDate,
          emptyRows: emptyRows.map((r) => ({ sheetKey: r.key, sheetRev: sheet.rev(r.key) })),
          rows: rowsRef.current.filter((r) => !isCompletelyBlank(r)).map((r) => ({
            costName: r.costName,
            costAmount: Number(toDecimal(r.costAmount).toFixed(2)),
            sheetKey: sheet.rev(r.key) === null ? null : r.key,
            sheetRev: sheet.rev(r.key),
          })),
        });

      shareRows();
      let res: Awaited<ReturnType<typeof createExpensesAction>> | null;
      try {
        res = await sheet.act(async () =>
          JSON.stringify([costDateRef.current, rowsRef.current.map(sharedData)]) === shown
            ? createExpensesAction(payload())
            : { ok: false, error: "The sheet was just changed on another device. Check the rows, then save again." }
        );
      } catch (err) {
        finalizingRef.current = false;
        throw err;
      }
      if (!res?.ok) {
        finalizingRef.current = false;
        if (!res) throw new Error("The sheet could not be sent.");
        toast(res.error, "error");
        void sheet.poll();
        return;
      }

      sheet.close();
      clearExpenseSheetDraft();
      lastSyncedSigRef.current.clear();
      toast(`Saved ${res.count} expense entry(s) totaling ${formatTaka(grandTotal)}.`, "success");
      return latestDate === todayDate
        ? "/expenses?tab=today"
        : `/expenses?tab=range&start=${latestDate}&end=${latestDate}`;
    });
  };

  const changeDate = (nextDate: string) => {
    costDateRef.current = nextDate;
    setCostDate(nextDate);
    if (/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
      for (const r of rowsRef.current) {
        if (r.costId !== null && toDecimal(r.costAmount).gt(0)) {
          queueRowSync(r.uid, false);
        }
      }
    }
  };

  return (
    <form onSubmit={validateAndConfirm} noValidate className="space-y-4 max-w-3xl">
      <SheetDateNotice
        date={costDate}
        today={todayDate}
        hasCounted={liveCount > 0}
        onUseToday={() => changeDate(todayDate)}
      />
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
            onChange={changeDate}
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
