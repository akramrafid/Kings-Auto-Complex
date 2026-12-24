"use client";

import {
  COUNTER_SHEET_STORAGE_KEY,
  clearCounterSheetDraft,
  isValidDueBillImage,
  writeCounterSheetDraft,
} from "@/lib/counter-sheet";
import { useSave, useUnsavedWarning } from "@/lib/form-guards";
import { compressBillImage } from "@/lib/image-compress";
import { normalizeMobile } from "@/lib/mobile";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Decimal from "decimal.js";
import {
  Plus,
  Trash2,
  Check,
  UserCheck,
  Keyboard,
  Users,
  X,
  Banknote,
  CreditCard,
  Wrench,
  HandCoins,
  Camera,
  AlertTriangle,
  Eye,
  Lock,
  Printer,
} from "@/components/ui/icons";
import {
  ACCOUNT_PAY_HOLDERS,
  CAR_COLORS,
  DUE_REFERENCES,
  isAccountPayHolder,
  isDueReference,
  type AccountPayHolder,
  type DueReference,
  type PaymentStatus,
} from "@/lib/constants";
import { formatTaka, percentOf, toDecimal } from "@/lib/money";
import type { TodayDueCollectionsSummary } from "@/server/dues";
import { createSaleMemoAction } from "@/app/actions/sales";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DatePickerField } from "@/components/ui/calendar-range-select";
import { PaymentStatusSelect } from "@/components/ui/payment-status-select";
import { PremiumSelect, type PremiumSelectOption } from "@/components/ui/premium-select";
import { RemoveReasonDialog } from "@/components/ui/remove-reason-dialog";
import {
  SaleBillPrintModal,
  type BillPrintMode,
  type BillSourceRow,
} from "@/components/ui/sale-bill-print-modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { useToast } from "@/components/ui/toast";

function isPaidStatus(
  status: PaymentStatus
): status is "cash" | "bkash" | "nagad" | "card" | "account" {
  return status !== "unpaid" && status !== "due";
}

const COLOR_SWATCHES: Record<string, { bg: string; ring?: string }> = {
  black: { bg: "#17181c" },
  white: { bg: "#ffffff", ring: "rgba(0,0,0,0.22)" },
  "red wine": { bg: "#6b1627" },
  "mica blue": { bg: "#1f3b73" },
  blue: { bg: "#2563eb" },
  "sky blue": { bg: "#38bdf8" },
  gray: { bg: "#6b7280" },
  golden: { bg: "#d4a017" },
  silver: { bg: "#c0c6cf", ring: "rgba(0,0,0,0.18)" },
  bronze: { bg: "#8c5a32" },
  "pearl white": { bg: "linear-gradient(135deg, #ffffff 0%, #eae5d7 100%)", ring: "rgba(0,0,0,0.22)" },
  cheery: { bg: "#a8182e" },
  red: { bg: "#dc2626" },
  green: { bg: "#15803d" },
  yellow: { bg: "#eab308" },
  orange: { bg: "#ea580c" },
  pink: { bg: "#ec4899" },
};

function ColorSwatch({ colorKey }: { colorKey: string }) {
  if (colorKey === "__custom__") {
    return (
      <span
        className="h-3.5 w-3.5 rounded-full shrink-0 border border-black/15"
        style={{
          background:
            "conic-gradient(#dc2626, #eab308, #16a34a, #2563eb, #ec4899, #dc2626)",
        }}
        aria-hidden="true"
      />
    );
  }
  const spec = COLOR_SWATCHES[colorKey];
  return (
    <span
      className="h-3.5 w-3.5 rounded-full shrink-0"
      style={{
        background: spec?.bg ?? "#9ca3af",
        boxShadow: `inset 0 1px 1px rgba(255,255,255,0.35), 0 0 0 1px ${spec?.ring ?? "rgba(0,0,0,0.15)"}`,
      }}
      aria-hidden="true"
    />
  );
}

function StaffAvatar({ name }: { name: string }) {
  const initial = (name.trim()[0] ?? "?").toUpperCase();
  return (
    <span
      className="inline-flex items-center justify-center h-4.5 w-4.5 rounded-full text-[10px] font-bold shrink-0"
      style={{
        backgroundColor: "var(--gold-soft)",
        color: "var(--gold-text)",
        border: "1px solid var(--border-subtle)",
      }}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}

const DRAFT_STORAGE_KEY = COUNTER_SHEET_STORAGE_KEY;

interface StaffOption {
  staffId: number;
  staffName: string;
}

interface ServiceOption {
  serviceId: number;
  serviceName: string;
  serviceCharge: string;
}

type RowSyncState = "idle" | "syncing" | "synced" | "error";

interface MemoRowState {
  uid: number;
  saleId: number | null;
  memoId: number | null;
  syncState: RowSyncState;
  staffId: string;
  extraStaffIds: string[];
  customerMobile: string;
  carName: string;
  color: string;
  customColor: string;
  isCustomColor: boolean;
  carReg: string;
  serviceId: string;
  extraServiceIds: string[];
  grossTotal: string;
  discountPercent: string;
  amountPaid: string;
  paymentStatus: PaymentStatus;
  accountHolder: AccountPayHolder | "";
  dueReference: DueReference | "";
  dueBillImage: string;
  returningHint: { carName: string; color: string; carReg: string; lastVisitDate: string } | null;
}

interface PersistedDraft {
  version: 1;
  saleDate: string;
  activeMemoId: number | null;
  rows: Array<Omit<MemoRowState, "returningHint" | "syncState">>;
}

function buildValidatedRowPayload(r: MemoRowState) {
  const staffIds = Array.from(
    new Set(
      [r.staffId, ...r.extraStaffIds]
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0)
    )
  );
  const serviceIds = Array.from(
    new Set(
      [r.serviceId, ...r.extraServiceIds]
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0)
    )
  );
  const mobile = r.customerMobile.trim();
  const carName = r.carName.trim();
  const color = (r.isCustomColor ? r.customColor : r.color).trim();
  if (staffIds.length === 0 || serviceIds.length === 0) return null;
  if (mobile !== "01" && !/^01\d{9}$/.test(mobile)) return null;
  if (!carName || !color) return null;

  const rawGross = toDecimal(r.grossTotal);
  if (rawGross.lt(0) || r.grossTotal.trim() === "") return null;
  const rawDisc = toDecimal(r.discountPercent);
  if (rawDisc.lt(0) || rawDisc.gt(100)) return null;
  const calc = computeRow(r);
  const rawPaid = toDecimal(r.amountPaid);
  if (rawPaid.lt(0) || rawPaid.gt(calc.netPayable)) return null;
  if (r.paymentStatus === "account" && !isAccountPayHolder(r.accountHolder)) return null;

  return {
    staffId: staffIds[0]!,
    staffIds,
    customerMobile: mobile,
    carName,
    color,
    carReg: r.carReg.trim(),
    serviceId: serviceIds[0]!,
    serviceIds,
    grossTotal: Number(rawGross.toFixed(2)),
    discountPercent: Number(rawDisc.toFixed(2)),
    amountPaid: Number(rawPaid.toFixed(2)),
    paymentStatus: r.paymentStatus,
    accountHolder: r.paymentStatus === "account" && isAccountPayHolder(r.accountHolder) ? r.accountHolder : null,
  };
}

function computeRow(row: MemoRowState) {
  const gross = Decimal.max(0, toDecimal(row.grossTotal));
  const discPct = Decimal.min(100, Decimal.max(0, toDecimal(row.discountPercent)));
  const discAmt = percentOf(gross, discPct);
  const netPayable = Decimal.max(0, gross.minus(discAmt).toDecimalPlaces(2));
  const paid = Decimal.max(0, toDecimal(row.amountPaid).toDecimalPlaces(2));
  const due = Decimal.max(0, netPayable.minus(paid).toDecimalPlaces(2));
  return { gross, discPct, discAmt, netPayable, paid, due };
}

export function SaleMemoClient({
  initialDate,
  nextMemoId,
  recentSaleIds = [],
  todayDueCollections,
  staff,
  services,
}: {
  initialDate: string;
  nextMemoId: number;
  recentSaleIds?: number[];
  todayDueCollections?: TodayDueCollectionsSummary;
  staff: StaffOption[];
  services: ServiceOption[];
}) {
  const { toast } = useToast();
  const nextUidRef = useRef(2);
  const [saleDate, setSaleDate] = useState(initialDate);
  const [baseNextMemoId, setBaseNextMemoId] = useState(nextMemoId);
  const [dirty, setDirty] = useState(false);
  const [invalidKeys, setInvalidKeys] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [removeTargetUid, setRemoveTargetUid] = useState<number | null>(null);
  const [removingRow, setRemovingRow] = useState(false);
  const [previewBillImage, setPreviewBillImage] = useState<string | null>(null);
  const [billPrint, setBillPrint] = useState<{ mode: BillPrintMode; rowUid: number | null } | null>(null);
  const closeBillPrint = useCallback(() => setBillPrint(null), []);
  const [isPending, save] = useSave();

  const makeBlankRow = useCallback(
    (uid: number): MemoRowState => ({
      uid,
      saleId: null,
      memoId: null,
      syncState: "idle",
      staffId: staff[0] ? String(staff[0].staffId) : "",
      extraStaffIds: [],
      customerMobile: "01",
      carName: "",
      color: "",
      customColor: "",
      isCustomColor: false,
      carReg: "",
      serviceId: "",
      extraServiceIds: [],
      grossTotal: "0",
      discountPercent: "0",
      amountPaid: "0",
      paymentStatus: "unpaid",
      accountHolder: "",
      dueReference: "",
      dueBillImage: "",
      returningHint: null,
    }),
    [staff]
  );

  const [rows, setRows] = useState<MemoRowState[]>(() => [makeBlankRow(1)]);

  // Mutable refs for race-free coalescing live-counting via lightweight JSON API
  const rowsRef = useRef<MemoRowState[]>(rows);
  const saleDateRef = useRef(saleDate);
  const liveSaleIdsRef = useRef<Map<number, number>>(new Map());
  const liveMemoIdsRef = useRef<Map<number, number>>(new Map());
  const lastSyncedSignatureRef = useRef<Map<number, string>>(new Map());
  const dirtyUidsRef = useRef<Set<number>>(new Set());
  const pendingDeletesRef = useRef<number[]>([]);
  const drainingPromiseRef = useRef<Promise<void> | null>(null);
  const finalizingRef = useRef(false);
  const debounceTimersRef = useRef<Map<number, number>>(new Map());
  const hydratedRef = useRef(false);

  const commitRows = useCallback((updater: (prev: MemoRowState[]) => MemoRowState[]) => {
    const next = updater(rowsRef.current);
    rowsRef.current = next;
    setRows(next);
    return next;
  }, []);

  // 1 specific sequential memo number per individual car sale row:
  // live-counted rows keep their own locked memoId; draft rows preview the next unused numbers.
  const rowMemoNumbers = useMemo(() => {
    const map = new Map<number, number>();
    const used = new Set<number>();
    for (const r of rows) {
      if (r.memoId !== null && r.memoId > 0) {
        map.set(r.uid, r.memoId);
        used.add(r.memoId);
      }
    }
    let cursor = baseNextMemoId;
    for (const r of rows) {
      if (map.has(r.uid)) continue;
      while (used.has(cursor)) cursor += 1;
      map.set(r.uid, cursor);
      used.add(cursor);
      cursor += 1;
    }
    return map;
  }, [rows, baseNextMemoId]);

  const memoNumbersOrdered = useMemo(
    () => rows.map((r) => rowMemoNumbers.get(r.uid) ?? baseNextMemoId),
    [rows, rowMemoNumbers, baseNextMemoId]
  );
  const displayMemoId = memoNumbersOrdered[0] ?? baseNextMemoId;
  const memoRangeLabel = useMemo(() => {
    if (memoNumbersOrdered.length <= 1) return `#${displayMemoId}`;
    const minId = Math.min(...memoNumbersOrdered);
    const maxId = Math.max(...memoNumbersOrdered);
    return minId === maxId ? `#${minId}` : `#${minId} – #${maxId}`;
  }, [memoNumbersOrdered, displayMemoId]);

  const billSourceRows = useMemo<BillSourceRow[]>(
    () =>
      rows.map((row, idx) => {
        const staffIds = Array.from(new Set([row.staffId, ...row.extraStaffIds].filter(Boolean)));
        const staffNames = staffIds
          .map((id) => staff.find((st) => String(st.staffId) === id)?.staffName)
          .filter((name): name is string => Boolean(name));
        const svcIds = Array.from(new Set([row.serviceId, ...row.extraServiceIds].filter(Boolean)));
        const rowServices = svcIds
          .map((id) => services.find((s) => String(s.serviceId) === id))
          .filter((s): s is ServiceOption => Boolean(s))
          .map((s) => ({ name: s.serviceName.trim(), rate: s.serviceCharge }));
        const colorVal = (row.isCustomColor ? row.customColor : row.color).trim();
        return {
          uid: row.uid,
          rowNum: idx + 1,
          memoId: rowMemoNumbers.get(row.uid) ?? displayMemoId,
          carName: row.carName.trim(),
          color: colorVal,
          carReg: row.carReg.trim(),
          customerMobile: row.customerMobile.trim(),
          staffNames,
          services: rowServices,
          grossTotal: row.grossTotal,
          discountPercent: row.discountPercent,
          amountPaid: row.amountPaid,
          paymentStatus: row.paymentStatus,
          accountHolder: row.paymentStatus === "account" ? row.accountHolder : "",
          dueReference: row.dueReference,
        };
      }),
    [rows, services, staff, rowMemoNumbers, displayMemoId]
  );

  const staffOptions = useMemo<PremiumSelectOption[]>(
    () =>
      staff.map((st) => ({
        value: String(st.staffId),
        label: st.staffName,
        leading: <StaffAvatar name={st.staffName} />,
      })),
    [staff]
  );

  const colorOptions = useMemo<PremiumSelectOption[]>(
    () => [
      ...CAR_COLORS.map((c) => ({
        value: c.value,
        label: c.label,
        leading: <ColorSwatch colorKey={c.value} />,
      })),
      {
        value: "__custom__",
        label: "+ Custom...",
        keywords: "custom other shade",
        leading: <ColorSwatch colorKey="__custom__" />,
      },
    ],
    []
  );

  const serviceOptions = useMemo<PremiumSelectOption[]>(
    () =>
      services.map((svc) => ({
        value: String(svc.serviceId),
        label: svc.serviceName.trim(),
        meta: formatTaka(svc.serviceCharge),
      })),
    [services]
  );

  const referenceOptions = useMemo<PremiumSelectOption[]>(
    () =>
      DUE_REFERENCES.map((refName) => ({
        value: refName,
        label: refName,
        leading: <StaffAvatar name={refName} />,
      })),
    []
  );

  const clearRowTimer = useCallback((uid: number) => {
    const existing = debounceTimersRef.current.get(uid);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      debounceTimersRef.current.delete(uid);
    }
  }, []);

  const deleteLiveSaleById = useCallback(async (saleId: number): Promise<boolean> => {
    try {
      const resp = await fetch("/api/sales/live", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ saleId }),
      });
      if (!resp.ok) return false;
      const data = (await resp.json()) as { ok?: boolean; nextMemoId?: number };
      if (data.ok && typeof data.nextMemoId === "number" && data.nextMemoId > 0) {
        setBaseNextMemoId(data.nextMemoId);
      }
      return Boolean(data.ok);
    } catch {
      return false;
    }
  }, []);

  const drainLiveSync = useCallback(() => {
    if (drainingPromiseRef.current || finalizingRef.current) return;

    let finished = false;
    const run = async () => {
      try {
        while (!finalizingRef.current) {
          // 1. Flush any explicitly removed rows first
          const deleteId = pendingDeletesRef.current.shift();
          if (deleteId !== undefined) {
            const ok = await deleteLiveSaleById(deleteId);
            if (!ok) {
              toast("Could not un-count removed row — check connection.", "error");
            }
            continue;
          }

          // 2. Pick next dirty row uid (coalesced — always reads freshest state)
          const nextUid = dirtyUidsRef.current.values().next().value;
          if (nextUid === undefined) break;
          dirtyUidsRef.current.delete(nextUid);

          const latest = rowsRef.current.find((r) => r.uid === nextUid);
          const existingSaleId = liveSaleIdsRef.current.get(nextUid) ?? latest?.saleId ?? null;
          const existingMemoId = liveMemoIdsRef.current.get(nextUid) ?? latest?.memoId ?? null;

          // Unpaid, Due, or removed row: un-count immediately if previously live-saved
          if (!latest || !isPaidStatus(latest.paymentStatus)) {
            if (existingSaleId !== null) {
              liveSaleIdsRef.current.delete(nextUid);
              liveMemoIdsRef.current.delete(nextUid);
              lastSyncedSignatureRef.current.delete(nextUid);
              const ok = await deleteLiveSaleById(existingSaleId);
              if (!ok) {
                liveSaleIdsRef.current.set(nextUid, existingSaleId);
                if (existingMemoId !== null) liveMemoIdsRef.current.set(nextUid, existingMemoId);
                toast("Could not un-count row — check connection.", "error");
                continue;
              }
              if (latest) {
                commitRows((prev) =>
                  prev.map((r) =>
                    r.uid === nextUid
                      ? { ...r, saleId: null, memoId: null, syncState: "idle" as const }
                      : r
                  )
                );
              }
            }
            continue;
          }

          // Paid row: live-upsert via fast JSON endpoint (each row locks its own unique memoId)
          const payload = buildValidatedRowPayload(latest);
          if (!payload || !isPaidStatus(payload.paymentStatus)) {
            continue;
          }

          const signature = JSON.stringify({ saleDate: saleDateRef.current, ...payload });
          if (existingSaleId !== null && lastSyncedSignatureRef.current.get(nextUid) === signature) {
            continue;
          }

          commitRows((prev) =>
            prev.map((r) =>
              r.uid === nextUid ? { ...r, syncState: "syncing" as const } : r
            )
          );

          let res:
            | {
                ok: true;
                memoId: number;
                saleId: number;
                amountPaid: string;
                dueAmount: string;
                nextMemoId?: number;
              }
            | { ok: false; error: string };
          try {
            const resp = await fetch("/api/sales/live", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                saleDate: saleDateRef.current,
                memoId: existingMemoId,
                saleId: existingSaleId,
                row: { ...payload, paymentStatus: payload.paymentStatus },
              }),
            });
            res = (await resp.json()) as typeof res;
          } catch {
            res = { ok: false, error: "Could not reach server to count live sale." };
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

          // If row was deleted or flipped to unpaid/due while in-flight, clean up immediately
          const after = rowsRef.current.find((r) => r.uid === nextUid);
          if (!after || !isPaidStatus(after.paymentStatus)) {
            await deleteLiveSaleById(res.saleId);
            liveSaleIdsRef.current.delete(nextUid);
            liveMemoIdsRef.current.delete(nextUid);
            if (after) {
              commitRows((prev) =>
                prev.map((r) =>
                  r.uid === nextUid
                    ? { ...r, saleId: null, memoId: null, syncState: "idle" as const }
                    : r
                )
              );
            }
            continue;
          }

          liveSaleIdsRef.current.set(nextUid, res.saleId);
          liveMemoIdsRef.current.set(nextUid, res.memoId);
          lastSyncedSignatureRef.current.set(nextUid, signature);
          if (typeof res.nextMemoId === "number" && res.nextMemoId > 0) {
            setBaseNextMemoId(res.nextMemoId);
          }
          commitRows((prev) =>
            prev.map((r) =>
              r.uid === nextUid
                ? { ...r, saleId: res.saleId, memoId: res.memoId, syncState: "synced" as const }
                : r
            )
          );
        }
      } finally {
        finished = true;
        drainingPromiseRef.current = null;
        if (
          !finalizingRef.current &&
          (dirtyUidsRef.current.size > 0 || pendingDeletesRef.current.length > 0)
        ) {
          drainLiveSync();
        }
      }
    };

    const task = run();
    if (!finished) {
      drainingPromiseRef.current = task;
    }
  }, [commitRows, deleteLiveSaleById, toast]);

  const syncRowNow = useCallback(
    (uid: number) => {
      if (finalizingRef.current) return;
      dirtyUidsRef.current.add(uid);
      drainLiveSync();
    },
    [drainLiveSync]
  );

  const scheduleRowSync = useCallback(
    (row: MemoRowState, immediate: boolean) => {
      clearRowTimer(row.uid);
      if (!isPaidStatus(row.paymentStatus)) {
        if (liveSaleIdsRef.current.has(row.uid) || row.saleId !== null) {
          syncRowNow(row.uid);
        }
        return;
      }
      if (!buildValidatedRowPayload(row)) return;
      const delay = immediate ? 120 : 350;
      const timer = window.setTimeout(() => {
        debounceTimersRef.current.delete(row.uid);
        syncRowNow(row.uid);
      }, delay);
      debounceTimersRef.current.set(row.uid, timer);
    },
    [clearRowTimer, syncRowNow]
  );

  // Restore persisted daily counter sheet on mount (microtask avoids SSR hydration mismatch)
  useEffect(() => {
    let cancelled = false;
    const recentSet = new Set(recentSaleIds);

    Promise.resolve().then(() => {
      if (cancelled) return;
      try {
        const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as PersistedDraft;
          if (parsed?.version === 1 && Array.isArray(parsed.rows) && parsed.rows.length > 0) {
            const restored: MemoRowState[] = [];
            const liveMap = new Map<number, number>();
            const liveMemoMap = new Map<number, number>();
            let maxUid = 1;

            for (const item of parsed.rows) {
              const uid = Number(item.uid) || ++maxUid;
              if (uid > maxUid) maxUid = uid;
              const liveId =
                typeof item.saleId === "number" && item.saleId > 0 ? item.saleId : null;
              // Drop rows that were already counted live and later deleted from Sales Ledger
              if (liveId !== null && !recentSet.has(liveId)) {
                continue;
              }
              const rowMemoId =
                liveId !== null && typeof item.memoId === "number" && item.memoId > 0
                  ? item.memoId
                  : liveId !== null && typeof parsed.activeMemoId === "number" && parsed.activeMemoId > 0
                    ? parsed.activeMemoId
                    : null;
              if (liveId !== null) liveMap.set(uid, liveId);
              if (rowMemoId !== null) liveMemoMap.set(uid, rowMemoId);
              restored.push({
                ...makeBlankRow(uid),
                ...item,
                uid,
                saleId: liveId,
                memoId: rowMemoId,
                syncState: liveId !== null ? "synced" : "idle",
                extraStaffIds: Array.isArray(item.extraStaffIds) ? item.extraStaffIds : [],
                extraServiceIds: Array.isArray(item.extraServiceIds) ? item.extraServiceIds : [],
                accountHolder: isAccountPayHolder(item.accountHolder) ? item.accountHolder : "",
                dueReference: isDueReference(item.dueReference) ? item.dueReference : "",
                dueBillImage: typeof item.dueBillImage === "string" ? item.dueBillImage : "",
                returningHint: null,
              });
            }

            const hasMeaningfulContent =
              restored.length > 1 ||
              restored.some(
                (r) =>
                  r.saleId !== null ||
                  Boolean(r.carName.trim()) ||
                  Boolean(r.serviceId) ||
                  (r.customerMobile && r.customerMobile !== "01")
              );

            if (restored.length > 0 && hasMeaningfulContent) {
              nextUidRef.current = maxUid + 1;
              liveSaleIdsRef.current = liveMap;
              liveMemoIdsRef.current = liveMemoMap;
              saleDateRef.current = parsed.saleDate || initialDate;
              rowsRef.current = restored;
              setSaleDate(parsed.saleDate || initialDate);
              setRows(restored);
              setDirty(true);
            } else {
              clearCounterSheetDraft();
            }
          }
        }
      } catch {
        // ignore corrupt localStorage draft
      } finally {
        hydratedRef.current = true;
      }
    });

    // Start typing at once. The autofocus attribute is ignored here, because the page streams in.
    document.getElementById("staff-1")?.focus();

    const timers = debounceTimersRef.current;
    return () => {
      cancelled = true;
      for (const t of timers.values()) window.clearTimeout(t);
      timers.clear();
    };
  }, [initialDate, makeBlankRow, recentSaleIds]);

  // Persist open daily sheet locally so navigating to Dashboard / refreshing never loses rows
  useEffect(() => {
    if (!hydratedRef.current || finalizingRef.current) return;
    try {
      const hasContent =
        rows.length > 1 ||
        rows.some(
          (r) =>
            r.saleId !== null ||
            Boolean(r.carName.trim()) ||
            Boolean(r.serviceId) ||
            (r.customerMobile && r.customerMobile !== "01")
        );
      if (!hasContent) {
        clearCounterSheetDraft();
        return;
      }
      const firstLiveMemo = rows.find((r) => r.memoId !== null)?.memoId ?? null;
      const draft: PersistedDraft = {
        version: 1,
        saleDate,
        activeMemoId: firstLiveMemo,
        rows: rows.map((r) => ({
          uid: r.uid,
          saleId: r.saleId,
          memoId: r.memoId,
          staffId: r.staffId,
          extraStaffIds: r.extraStaffIds,
          customerMobile: r.customerMobile,
          carName: r.carName,
          color: r.color,
          customColor: r.customColor,
          isCustomColor: r.isCustomColor,
          carReg: r.carReg,
          serviceId: r.serviceId,
          extraServiceIds: r.extraServiceIds,
          grossTotal: r.grossTotal,
          discountPercent: r.discountPercent,
          amountPaid: r.amountPaid,
          paymentStatus: r.paymentStatus,
          accountHolder: r.accountHolder,
          dueReference: r.dueReference,
          dueBillImage: r.dueBillImage,
        })),
      };
      writeCounterSheetDraft(draft);
    } catch {
      // ignore storage quota failure
    }
  }, [rows, saleDate]);

  // Warn before unloading with unsaved changes (SALE-07)
  useUnsavedWarning(dirty);

  const sumServiceCharges = useCallback(
    (primaryId: string, extraIds: string[]) => {
      const ids = Array.from(new Set([primaryId, ...extraIds].filter(Boolean)));
      let sum = new Decimal(0);
      for (const id of ids) {
        const svc = services.find((s) => String(s.serviceId) === id);
        if (svc) sum = sum.plus(toDecimal(svc.serviceCharge));
      }
      return sum;
    },
    [services]
  );

  const applyServicesChange = useCallback(
    (r: MemoRowState, nextPrimary: string, nextExtras: string[]): MemoRowState => {
      const dedupExtras = Array.from(
        new Set(nextExtras.filter((id) => id && id !== nextPrimary))
      );
      const prevHadExtras = r.extraServiceIds.length > 0;
      const nextHasExtras = dedupExtras.length > 0;
      const prevHadAny = Boolean(r.serviceId) || prevHadExtras;
      const prevSum = sumServiceCharges(r.serviceId, r.extraServiceIds);
      const nextSum = sumServiceCharges(nextPrimary, dedupExtras);

      let nextGrossDec: Decimal;
      if (!prevHadAny || (!prevHadExtras && !nextHasExtras)) {
        nextGrossDec = nextPrimary ? nextSum : toDecimal(r.grossTotal);
      } else {
        nextGrossDec = Decimal.max(0, toDecimal(r.grossTotal).plus(nextSum.minus(prevSum)));
      }
      const nextGross = nextGrossDec.isInteger()
        ? nextGrossDec.toFixed(0)
        : nextGrossDec.toFixed(2);
      const merged: MemoRowState = {
        ...r,
        serviceId: nextPrimary,
        extraServiceIds: dedupExtras,
        grossTotal: nextGross,
      };
      const calc = computeRow(merged);
      return {
        ...merged,
        amountPaid: isPaidStatus(merged.paymentStatus) ? calc.netPayable.toFixed(2) : "0.00",
      };
    },
    [sumServiceCharges]
  );

  const addRow = useCallback(() => {
    const uid = nextUidRef.current++;
    const blank = makeBlankRow(uid);
    rowsRef.current = [...rowsRef.current, blank];
    setRows((prev) => [...prev, blank]);
    setDirty(true);
    window.setTimeout(() => document.getElementById(`staff-${uid}`)?.focus(), 10);
  }, [makeBlankRow]);

  const rowHasEnteredData = (r: MemoRowState) =>
    r.saleId !== null ||
    Boolean(r.carName.trim()) ||
    Boolean(r.serviceId) ||
    r.extraServiceIds.length > 0 ||
    (Boolean(r.customerMobile.trim()) && r.customerMobile.trim() !== "01") ||
    toDecimal(r.grossTotal).gt(0);

  const requestRemoveRow = (uid: number) => {
    const target = rowsRef.current.find((r) => r.uid === uid);
    if (!target) return;
    if (rowsRef.current.length <= 1 && !rowHasEnteredData(target)) return;
    setRemoveTargetUid(uid);
  };

  const handleConfirmRemoveRow = async (reason: string) => {
    const uid = removeTargetUid;
    if (uid === null || removingRow) return;
    setRemovingRow(true);
    try {
      clearRowTimer(uid);
      dirtyUidsRef.current.delete(uid);
      if (drainingPromiseRef.current) {
        await drainingPromiseRef.current;
      }
      const target = rowsRef.current.find((r) => r.uid === uid);
      if (!target) {
        setRemoveTargetUid(null);
        return;
      }

      const existingSaleId = liveSaleIdsRef.current.get(uid) ?? target.saleId ?? null;
      const calc = computeRow(target);
      const serviceNames = Array.from(
        new Set([target.serviceId, ...target.extraServiceIds].filter(Boolean))
      )
        .map((id) => services.find((s) => String(s.serviceId) === id)?.serviceName.trim())
        .filter((name): name is string => Boolean(name))
        .join(", ");
      const staffNames = Array.from(
        new Set([target.staffId, ...target.extraStaffIds].filter(Boolean))
      )
        .map((id) => staff.find((s) => String(s.staffId) === id)?.staffName.trim())
        .filter((name): name is string => Boolean(name))
        .join(", ");
      const resolvedColor = (target.isCustomColor ? target.customColor : target.color).trim();

      let res: { ok: boolean; error?: string; nextMemoId?: number };
      try {
        const resp = await fetch("/api/sales/removed", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            saleDate: saleDateRef.current,
            memoId: null,
            saleId: existingSaleId,
            reason,
            customerMobile: target.customerMobile.trim(),
            carName: target.carName.trim(),
            color: resolvedColor,
            carReg: target.carReg.trim(),
            serviceNames,
            staffNames,
            grossTotal: Number(calc.gross.toFixed(2)),
            discountPercent: Number(calc.discPct.toFixed(2)),
            amountPaid: Number(calc.paid.toFixed(2)),
            paymentStatus: target.paymentStatus,
            dueReference:
              target.paymentStatus === "due" && isDueReference(target.dueReference)
                ? target.dueReference
                : null,
            accountHolder:
              target.paymentStatus === "account" && isAccountPayHolder(target.accountHolder)
                ? target.accountHolder
                : null,
          }),
        });
        res = (await resp.json()) as { ok: boolean; error?: string; nextMemoId?: number };
      } catch {
        res = { ok: false, error: "Could not reach server to log removal. Check connection." };
      }

      if (!res.ok) {
        toast(res.error ?? "Could not remove row.", "error");
        return;
      }

      liveSaleIdsRef.current.delete(uid);
      liveMemoIdsRef.current.delete(uid);
      lastSyncedSignatureRef.current.delete(uid);
      if (typeof res.nextMemoId === "number" && res.nextMemoId > 0) {
        setBaseNextMemoId(res.nextMemoId);
      }

      if (rowsRef.current.length <= 1) {
        const fresh = makeBlankRow(nextUidRef.current++);
        commitRows(() => [fresh]);
        setDirty(false);
        clearCounterSheetDraft();
      } else {
        const remaining = commitRows((prev) => prev.filter((r) => r.uid !== uid));
        setDirty(remaining.length > 1 || remaining.some(rowHasEnteredData));
      }

      setRemoveTargetUid(null);
      toast("Entry removed and saved under Reports → Removed Data.", "success");
    } finally {
      setRemovingRow(false);
    }
  };

  const updateRow = (
    uid: number,
    updater: (r: MemoRowState) => MemoRowState,
    options?: { syncImmediate?: boolean }
  ) => {
    const current = rowsRef.current.find((r) => r.uid === uid);
    if (!current) return;
    const nextRow = updater(current);
    rowsRef.current = rowsRef.current.map((r) => (r.uid === uid ? nextRow : r));
    setRows((prev) => prev.map((r) => (r.uid === uid ? nextRow : r)));
    setInvalidKeys((prev) => {
      if (prev.size === 0) return prev;
      const prefix = `${uid}:`;
      let changed = false;
      const next = new Set<string>();
      for (const k of prev) {
        if (k.startsWith(prefix)) {
          changed = true;
        } else {
          next.add(k);
        }
      }
      return changed ? next : prev;
    });
    setDirty(true);
    scheduleRowSync(nextRow, Boolean(options?.syncImmediate));
  };

  const handleMobileChange = (uid: number, raw: string) => {
    const normalized = normalizeMobile(raw);
    updateRow(uid, (r) => ({ ...r, customerMobile: normalized, returningHint: null }));

    if (normalized.length === 11) {
      fetch(`/api/sales/lookup?mobile=${encodeURIComponent(normalized)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { match?: MemoRowState["returningHint"] } | null) => {
          if (data?.match) {
            setRows((prev) => {
              // only if the number hasn't changed while we looked it up
              const updated = prev.map((r) =>
                r.uid === uid && r.customerMobile === normalized
                  ? { ...r, returningHint: data.match ?? null }
                  : r
              );
              rowsRef.current = updated;
              return updated;
            });
          }
        })
        .catch(() => {
          // silent lookup failure
        });
    }
  };

  const handleServiceChange = (uid: number, serviceId: string) => {
    updateRow(
      uid,
      (r) => {
        if (!serviceId && r.extraServiceIds.length > 0) {
          return applyServicesChange(r, r.extraServiceIds[0]!, r.extraServiceIds.slice(1));
        }
        return applyServicesChange(r, serviceId, r.extraServiceIds);
      },
      { syncImmediate: true }
    );
  };

  const addExtraService = (uid: number, extraSvcId: string) => {
    if (!extraSvcId) return;
    updateRow(
      uid,
      (r) => {
        if (!r.serviceId) {
          return applyServicesChange(r, extraSvcId, r.extraServiceIds);
        }
        if (r.serviceId === extraSvcId || r.extraServiceIds.includes(extraSvcId)) {
          return r;
        }
        return applyServicesChange(r, r.serviceId, [...r.extraServiceIds, extraSvcId]);
      },
      { syncImmediate: true }
    );
  };

  const removeExtraService = (uid: number, extraSvcId: string) => {
    updateRow(
      uid,
      (r) =>
        applyServicesChange(
          r,
          r.serviceId,
          r.extraServiceIds.filter((id) => id !== extraSvcId)
        ),
      { syncImmediate: true }
    );
  };

  const handleGrossOrDiscountChange = (
    uid: number,
    patch: Partial<Pick<MemoRowState, "grossTotal" | "discountPercent">>
  ) => {
    updateRow(uid, (r) => {
      const merged = { ...r, ...patch };
      const calc = computeRow(merged);
      return {
        ...merged,
        amountPaid: isPaidStatus(merged.paymentStatus) ? calc.netPayable.toFixed(2) : merged.amountPaid,
      };
    });
  };

  const handleStatusChange = (uid: number, status: PaymentStatus) => {
    const existing = rowsRef.current.find((r) => r.uid === uid);
    if (!existing || existing.paymentStatus === status) return;
    updateRow(
      uid,
      (r) => {
        const calc = computeRow(r);
        if (!isPaidStatus(status)) {
          return { ...r, paymentStatus: status, amountPaid: "0.00" };
        }
        return { ...r, paymentStatus: status, amountPaid: calc.netPayable.toFixed(2) };
      },
      { syncImmediate: true }
    );
    if (status === "due") {
      const nextTargetId = !isDueReference(existing.dueReference)
        ? `dueref-${uid}`
        : !isValidDueBillImage(existing.dueBillImage)
          ? `duebill-btn-${uid}`
          : null;
      if (nextTargetId) {
        window.setTimeout(() => document.getElementById(nextTargetId)?.focus(), 20);
      }
    }
  };

  const handleBillFileUpload = async (uid: number, file: File | undefined) => {
    if (!file) return;
    try {
      const compressed = await compressBillImage(file);
      updateRow(uid, (r) => ({ ...r, dueBillImage: compressed }));
      toast("Due bill photo uploaded.", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not read bill photo.", "error");
    }
  };

  const totals = useMemo(() => {
    let gross = new Decimal(0);
    let discount = new Decimal(0);
    let paid = new Decimal(0);
    let due = new Decimal(0);
    let serviceCount = 0;
    let liveCount = 0;
    let incompleteDueCount = 0;
    let incompleteAccountCount = 0;
    const byChannel: Record<"cash" | "bkash" | "nagad" | "card" | "account", Decimal> = {
      cash: new Decimal(0),
      bkash: new Decimal(0),
      nagad: new Decimal(0),
      card: new Decimal(0),
      account: new Decimal(0),
    };
    const accountByHolder: Record<AccountPayHolder, Decimal> = {
      Rafsun: new Decimal(0),
      Ikti: new Decimal(0),
      Karim: new Decimal(0),
      Hamid: new Decimal(0),
    };

    for (const r of rows) {
      const c = computeRow(r);
      gross = gross.plus(c.gross);
      discount = discount.plus(c.discAmt);
      paid = paid.plus(c.paid);
      due = due.plus(c.due);
      serviceCount += (r.serviceId ? 1 : 0) + r.extraServiceIds.length;
      if (r.saleId !== null) liveCount += 1;
      if (
        r.paymentStatus === "due" &&
        (!isDueReference(r.dueReference) || !isValidDueBillImage(r.dueBillImage))
      ) {
        incompleteDueCount += 1;
      }
      if (r.paymentStatus === "account" && !isAccountPayHolder(r.accountHolder)) {
        incompleteAccountCount += 1;
      }
      if (isPaidStatus(r.paymentStatus)) {
        byChannel[r.paymentStatus] = byChannel[r.paymentStatus].plus(c.paid);
        if (r.paymentStatus === "account" && isAccountPayHolder(r.accountHolder)) {
          accountByHolder[r.accountHolder] = accountByHolder[r.accountHolder].plus(c.paid);
        }
      }
    }

    return {
      gross,
      discount,
      paid,
      due,
      serviceCount,
      liveCount,
      incompleteDueCount,
      incompleteAccountCount,
      byChannel,
      accountByHolder,
    };
  }, [rows]);

  const activeDueCollections =
    saleDate === initialDate && todayDueCollections && todayDueCollections.items.length > 0
      ? todayDueCollections
      : null;
  const dueAddedTotal = activeDueCollections
    ? toDecimal(activeDueCollections.totalAmount)
    : new Decimal(0);
  const combinedRegisterTotal = totals.paid.plus(dueAddedTotal);
  const combinedCashTotal = totals.byChannel.cash.plus(
    activeDueCollections ? toDecimal(activeDueCollections.byChannel.cash) : 0
  );
  const combinedBkashTotal = totals.byChannel.bkash.plus(
    activeDueCollections ? toDecimal(activeDueCollections.byChannel.bkash) : 0
  );
  const combinedNagadTotal = totals.byChannel.nagad.plus(
    activeDueCollections ? toDecimal(activeDueCollections.byChannel.nagad) : 0
  );
  const combinedCardTotal = totals.byChannel.card.plus(
    activeDueCollections ? toDecimal(activeDueCollections.byChannel.card) : 0
  );

  const validateAndOpenConfirm = useCallback(() => {
    const bad = new Set<string>();
    let firstInvalidId: string | null = null;
    let missingDueRequirements = false;
    let missingAccountHolder = false;
    const markBad = (key: string, elementId: string) => {
      bad.add(key);
      if (!firstInvalidId) firstInvalidId = elementId;
    };

    if (!saleDate) markBad("saleDate", "sale-date");

    for (const r of rows) {
      if (!r.staffId) markBad(`${r.uid}:staffId`, `staff-${r.uid}`);
      if (r.customerMobile !== "01" && !/^01\d{9}$/.test(r.customerMobile)) {
        markBad(`${r.uid}:customerMobile`, `mobile-${r.uid}`);
      }
      if (!r.carName.trim()) markBad(`${r.uid}:carName`, `car-${r.uid}`);
      const resolvedColor = r.isCustomColor ? r.customColor.trim() : r.color.trim();
      if (!resolvedColor) markBad(`${r.uid}:color`, `color-${r.uid}`);
      if (!r.serviceId) markBad(`${r.uid}:serviceId`, `svc-${r.uid}`);
      const rawGross = toDecimal(r.grossTotal);
      if (rawGross.lt(0) || r.grossTotal.trim() === "") {
        markBad(`${r.uid}:grossTotal`, `gross-${r.uid}`);
      }
      const rawDisc = toDecimal(r.discountPercent);
      if (rawDisc.lt(0) || rawDisc.gt(100)) {
        markBad(`${r.uid}:discountPercent`, `disc-${r.uid}`);
      }
      const calc = computeRow(r);
      const rawPaid = toDecimal(r.amountPaid);
      if (rawPaid.lt(0) || rawPaid.gt(calc.netPayable)) {
        markBad(`${r.uid}:amountPaid`, `paid-${r.uid}`);
      }
      if (r.paymentStatus === "account" && !isAccountPayHolder(r.accountHolder)) {
        markBad(`${r.uid}:accountHolder`, `accholder-${r.uid}-Rafsun`);
        missingAccountHolder = true;
      }
      if (r.paymentStatus === "due") {
        if (!isDueReference(r.dueReference)) {
          markBad(`${r.uid}:dueReference`, `dueref-${r.uid}`);
          missingDueRequirements = true;
        }
        if (!isValidDueBillImage(r.dueBillImage)) {
          markBad(`${r.uid}:dueBillImage`, `duebill-btn-${r.uid}`);
          missingDueRequirements = true;
        }
      }
    }

    setInvalidKeys(bad);
    if (bad.size > 0) {
      if (firstInvalidId) document.getElementById(firstInvalidId)?.focus();
      toast(
        missingDueRequirements
          ? "Cannot close bills yet: every Due row requires an authorized Reference (Rafsun, Hamid, Ikti, or Karim) and an uploaded Due bill photo."
          : missingAccountHolder
            ? "Select whose account received payment (Rafsun, Ikti, Karim, or Hamid) on every Accounts Pay row."
            : "Complete all highlighted required fields (mobile must be 11 digits starting with 01 or left as 01; paid cannot exceed net payable).",
        "error"
      );
      return;
    }
    setConfirmOpen(true);
  }, [rows, saleDate, toast]);

  // Keyboard shortcuts: Alt+A adds row, Ctrl+Enter opens save confirmation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (confirmOpen || isPending) return;
      if (e.target instanceof Element && e.target.closest("dialog, [role='dialog']")) return;
      if (e.altKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        addRow();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        validateAndOpenConfirm();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [addRow, validateAndOpenConfirm, confirmOpen, isPending]);

  const handleConfirmSave = () => {
    const hasIncompleteDue = rowsRef.current.some(
      (r) =>
        r.paymentStatus === "due" &&
        (!isDueReference(r.dueReference) || !isValidDueBillImage(r.dueBillImage))
    );
    if (hasIncompleteDue) {
      setConfirmOpen(false);
      toast(
        "Cannot close bills: every Due row requires both an authorized Reference (Rafsun, Hamid, Ikti, or Karim) and an uploaded Due bill photo.",
        "error"
      );
      return;
    }

    save(async () => {
      setConfirmOpen(false);
      // Stop further background live syncs and await only the single in-flight fetch (if any)
      finalizingRef.current = true;
      for (const timer of debounceTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      debounceTimersRef.current.clear();
      dirtyUidsRef.current.clear();
      if (drainingPromiseRef.current) {
        await drainingPromiseRef.current;
      }
      // Flush any pending row deletions before finalizing the memo
      while (pendingDeletesRef.current.length > 0) {
        const deleteId = pendingDeletesRef.current.shift()!;
        await deleteLiveSaleById(deleteId);
      }

      const latestRows = rowsRef.current;
      const latestDate = saleDateRef.current;
      const openMemoIds = Array.from(
        new Set(
          [
            ...Array.from(liveMemoIdsRef.current.values()),
            ...latestRows.map((r) => r.memoId),
          ].filter((id): id is number => typeof id === "number" && Number.isInteger(id) && id > 0)
        )
      );
      const payload = {
        saleDate: latestDate,
        openMemoIds,
        rows: latestRows.map((r) => {
          const staffIds = Array.from(
            new Set(
              [r.staffId, ...r.extraStaffIds]
                .map(Number)
                .filter((id) => Number.isInteger(id) && id > 0)
            )
          );
          const serviceIds = Array.from(
            new Set(
              [r.serviceId, ...r.extraServiceIds]
                .map(Number)
                .filter((id) => Number.isInteger(id) && id > 0)
            )
          );
          return {
            staffId: staffIds[0] ?? Number(r.staffId),
            staffIds,
            customerMobile: r.customerMobile.trim(),
            carName: r.carName.trim(),
            color: (r.isCustomColor ? r.customColor : r.color).trim(),
            carReg: r.carReg.trim(),
            serviceId: serviceIds[0] ?? Number(r.serviceId),
            serviceIds,
            grossTotal: Number(toDecimal(r.grossTotal).toFixed(2)),
            discountPercent: Number(toDecimal(r.discountPercent).toFixed(2)),
            amountPaid: Number(toDecimal(r.amountPaid).toFixed(2)),
            paymentStatus: r.paymentStatus,
            accountHolder:
              r.paymentStatus === "account" && isAccountPayHolder(r.accountHolder)
                ? r.accountHolder
                : null,
            dueReference:
              r.paymentStatus === "due" && isDueReference(r.dueReference) ? r.dueReference : null,
            dueBillImage: r.paymentStatus === "due" && r.dueBillImage ? r.dueBillImage : null,
            existingSaleId: liveSaleIdsRef.current.get(r.uid) ?? r.saleId ?? null,
          };
        }),
      };

      const res = await createSaleMemoAction(payload);
      if (!res.ok) {
        finalizingRef.current = false;
        toast(res.error, "error");
        return;
      }

      clearCounterSheetDraft();
      liveSaleIdsRef.current.clear();
      liveMemoIdsRef.current.clear();
      lastSyncedSignatureRef.current.clear();
      setDirty(false);
      const savedRange =
        res.memoIds.length > 1
          ? `Saved ${res.memoIds.length} memos (#${Math.min(...res.memoIds)} – #${Math.max(...res.memoIds)})`
          : `Memo #${res.memoId} saved`;
      toast(
        `${savedRange} · Paid ${formatTaka(res.grandPaid)}${
          toDecimal(res.grandDue).gt(0) ? ` · Due ${formatTaka(res.grandDue)}` : ""
        }`,
        "success"
      );
      return latestDate === initialDate
        ? "/sales?tab=today"
        : `/sales?tab=range&start=${latestDate}&end=${latestDate}`;
    });
  };

  return (
    <div className="space-y-4">
      {/* Memo Header Specification Bar */}
      <div className="kac-sheet p-4 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label
              htmlFor="sale-date"
              className="block text-xs font-semibold uppercase tracking-wider mb-1"
              style={{ color: "var(--fg-secondary)" }}
            >
              Sale Date
            </label>
            <DatePickerField
              id="sale-date"
              value={saleDate}
              invalid={invalidKeys.has("saleDate")}
              onChange={(nextDate) => {
                saleDateRef.current = nextDate;
                setSaleDate(nextDate);
                setInvalidKeys((prev) => {
                  if (!prev.has("saleDate")) return prev;
                  const next = new Set(prev);
                  next.delete("saleDate");
                  return next;
                });
                setDirty(true);
                if (/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
                  for (const r of rowsRef.current) {
                    if (liveSaleIdsRef.current.has(r.uid) || r.saleId !== null) {
                      syncRowNow(r.uid);
                    }
                  }
                }
              }}
              compact
              className="w-44"
              required
            />
          </div>

          <div>
            <span
              className="block text-xs font-semibold uppercase tracking-wider mb-1"
              style={{ color: "var(--fg-secondary)" }}
            >
              {rows.length > 1 ? "Memo Numbers (1 Per Sale)" : "Next Memo Number"}
            </span>
            <div
              className="h-9 px-3 rounded-[7px] border flex items-center gap-2 font-mono text-sm font-bold"
              style={{
                backgroundColor: "var(--gold-soft)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <span style={{ color: "var(--gold-text)" }}>{memoRangeLabel}</span>
              {totals.liveCount > 0 ? (
                <span
                  className="inline-flex items-center gap-1.5 text-[11px] font-sans font-semibold"
                  style={{ color: "var(--success-fg)" }}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                  {totals.liveCount} counted live
                </span>
              ) : (
                <span className="text-[11px] font-sans font-medium" style={{ color: "var(--fg-secondary)" }}>
                  1 unique memo per sale
                </span>
              )}
            </div>
          </div>
        </div>

        <div
          className="hidden xl:flex items-center gap-3 text-xs"
          style={{ color: "var(--fg-muted)" }}
        >
          <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            <kbd className="font-mono px-1.5 py-0.5 rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)]">
              Alt+A
            </kbd>{" "}
            Add row
          </span>
          <span>
            <kbd className="font-mono px-1.5 py-0.5 rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)]">
              Ctrl+Enter
            </kbd>{" "}
            Save memo
          </span>
        </div>
      </div>

      {/* Multi-row Hairline Counter Entry Ledger (7 paired columns — zero truncation at 1366x768) */}
      <div className="kac-sheet overflow-hidden">
        <div className="overflow-x-auto">
          <table className="kac-table min-w-[980px]">
            <thead>
              <tr>
                <th className="w-20 text-center">SL / Memo</th>
                <th className="w-44">Staff &amp; Mobile *</th>
                <th className="w-60">Vehicle · Color · Reg</th>
                <th className="w-60">Service *</th>
                <th className="w-32 text-right">Total &amp; Disc %</th>
                <th className="w-32 text-right">Paid &amp; Due</th>
                <th className="w-40">Status &amp; Row</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => {
                const calc = computeRow(row);
                const rowNum = index + 1;
                const rowMemoId = rowMemoNumbers.get(row.uid) ?? displayMemoId;
                return (
                  <React.Fragment key={row.uid}>
                    <tr>
                      <td className="text-center align-top pt-3 whitespace-nowrap">
                        <div
                          className="font-mono text-xs font-bold"
                          style={{ color: "var(--fg-muted)" }}
                        >
                          {rowNum}
                        </div>
                        <span
                          className="mt-1 inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-bold"
                          title={
                            row.memoId !== null
                              ? `Locked Memo #${rowMemoId}`
                              : `Assigned Memo #${rowMemoId} on save`
                          }
                          style={
                            row.memoId !== null
                              ? {
                                  backgroundColor: "var(--status-cash-bg)",
                                  borderColor: "var(--status-cash-bd)",
                                  color: "var(--status-cash-fg)",
                                }
                              : {
                                  backgroundColor: "var(--gold-soft)",
                                  borderColor: "var(--border-subtle)",
                                  color: "var(--gold-text)",
                                }
                          }
                        >
                          #{rowMemoId}
                        </span>
                      </td>

                      {/* Col 2: Staff + 11-digit BD Mobile */}
                      <td className="align-top">
                        <div className="space-y-1.5">
                          <div>
                            <label htmlFor={`staff-${row.uid}`} className="sr-only">
                              Row {rowNum} Staff
                            </label>
                            <PremiumSelect
                              id={`staff-${row.uid}`}
                              value={row.staffId}
                              options={staffOptions}
                              placeholder="Select staff"
                              invalid={invalidKeys.has(`${row.uid}:staffId`)}
                              searchable
                              searchPlaceholder="Search staff..."
                              minMenuWidth={220}
                              onChange={(nextPrimary) => {
                                updateRow(
                                  row.uid,
                                  (r) => ({
                                    ...r,
                                    staffId: nextPrimary,
                                    extraStaffIds: r.extraStaffIds.filter(
                                      (id) => id !== nextPrimary
                                    ),
                                  }),
                                  { syncImmediate: true }
                                );
                              }}
                            />
                          </div>
                          <div>
                            <label htmlFor={`mobile-${row.uid}`} className="sr-only">
                              Row {rowNum} Customer Mobile
                            </label>
                            <input
                              id={`mobile-${row.uid}`}
                              type="text"
                              inputMode="numeric"
                              value={row.customerMobile}
                              aria-invalid={invalidKeys.has(`${row.uid}:customerMobile`) || undefined}
                              onChange={(e) => handleMobileChange(row.uid, e.target.value)}
                              onKeyDown={(e) => {
                                const input = e.currentTarget;
                                if (
                                  (e.key === "Backspace" &&
                                    (input.selectionStart ?? 0) <= 2 &&
                                    (input.selectionEnd ?? 0) <= 2) ||
                                  (e.key === "Delete" && (input.selectionStart ?? 0) < 2)
                                ) {
                                  e.preventDefault();
                                }
                              }}
                              className="kac-input kac-input-compact font-mono"
                              placeholder="01XXXXXXXXX"
                            />
                          </div>
                        </div>
                      </td>

                      {/* Col 3: Car Name + Color / Reg paired */}
                      <td className="align-top">
                        <div className="space-y-1.5">
                          <div>
                            <label htmlFor={`car-${row.uid}`} className="sr-only">
                              Row {rowNum} Car Name
                            </label>
                            <input
                              id={`car-${row.uid}`}
                              type="text"
                              value={row.carName}
                              aria-invalid={invalidKeys.has(`${row.uid}:carName`) || undefined}
                              onChange={(e) =>
                                updateRow(row.uid, (r) => ({ ...r, carName: e.target.value }))
                              }
                              className="kac-input kac-input-compact"
                              placeholder="Vehicle name (e.g. Noah)"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            <div>
                              <label htmlFor={`color-${row.uid}`} className="sr-only">
                                Row {rowNum} Vehicle Color
                              </label>
                              {!row.isCustomColor ? (
                                <PremiumSelect
                                  id={`color-${row.uid}`}
                                  value={row.color}
                                  options={colorOptions}
                                  placeholder="Color *"
                                  invalid={invalidKeys.has(`${row.uid}:color`)}
                                  minMenuWidth={185}
                                  onChange={(nextColor) => {
                                    if (nextColor === "__custom__") {
                                      updateRow(row.uid, (r) => ({
                                        ...r,
                                        isCustomColor: true,
                                        color: "",
                                        customColor: "",
                                      }));
                                    } else {
                                      updateRow(
                                        row.uid,
                                        (r) => ({ ...r, color: nextColor }),
                                        { syncImmediate: true }
                                      );
                                    }
                                  }}
                                />
                              ) : (
                                <div className="flex items-center gap-1">
                                  <input
                                    id={`color-${row.uid}`}
                                    type="text"
                                    value={row.customColor}
                                    aria-invalid={invalidKeys.has(`${row.uid}:color`) || undefined}
                                    onChange={(e) =>
                                      updateRow(row.uid, (r) => ({
                                        ...r,
                                        customColor: e.target.value,
                                      }))
                                    }
                                    placeholder="Custom"
                                    className="kac-input kac-input-compact"
                                    autoFocus
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateRow(row.uid, (r) => ({
                                        ...r,
                                        isCustomColor: false,
                                        customColor: "",
                                      }))
                                    }
                                    aria-label="Back to color presets"
                                    title="Back to color presets"
                                    className="text-xs min-w-7 px-1.5 h-9 rounded-[3px] border border-[var(--border-strong)] cursor-pointer"
                                  >
                                    ×
                                  </button>
                                </div>
                              )}
                            </div>
                            <div>
                              <label htmlFor={`reg-${row.uid}`} className="sr-only">
                                Row {rowNum} Car Registration
                              </label>
                              <input
                                id={`reg-${row.uid}`}
                                type="text"
                                value={row.carReg}
                                onChange={(e) =>
                                  updateRow(row.uid, (r) => ({ ...r, carReg: e.target.value }))
                                }
                                className="kac-input kac-input-compact font-mono"
                                placeholder="Reg (opt)"
                              />
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Col 4: Service */}
                      <td className="align-top">
                        <label htmlFor={`svc-${row.uid}`} className="sr-only">
                          Row {rowNum} Service
                        </label>
                        <PremiumSelect
                          id={`svc-${row.uid}`}
                          value={row.serviceId}
                          options={serviceOptions}
                          placeholder="Select service"
                          leadingPlaceholder={
                            <Wrench
                              className="h-3.5 w-3.5"
                              style={{ color: "var(--fg-muted)" }}
                              aria-hidden="true"
                            />
                          }
                          invalid={invalidKeys.has(`${row.uid}:serviceId`)}
                          searchable
                          searchPlaceholder="Search services..."
                          minMenuWidth={300}
                          onChange={(nextSvc) => handleServiceChange(row.uid, nextSvc)}
                        />
                        <div className="mt-1.5 text-[11px] num" style={{ color: "var(--fg-muted)" }}>
                          {row.extraServiceIds.length > 0 ? (
                            <span
                              className="font-semibold mr-1.5"
                              style={{ color: "var(--gold-text)" }}
                            >
                              {row.extraServiceIds.length + 1} services ·
                            </span>
                          ) : null}
                          Net payable: <strong style={{ color: "var(--fg-primary)" }}>{formatTaka(calc.netPayable)}</strong>
                        </div>
                      </td>

                      {/* Col 5: Gross Total + Discount % */}
                      <td className="align-top">
                        <div className="space-y-1.5">
                          <div className="relative">
                            <label htmlFor={`gross-${row.uid}`} className="sr-only">
                              Row {rowNum} Gross Total
                            </label>
                            <input
                              id={`gross-${row.uid}`}
                              type="number"
                              min="0"
                              step="0.01"
                              value={row.grossTotal}
                              aria-invalid={invalidKeys.has(`${row.uid}:grossTotal`) || undefined}
                              onChange={(e) =>
                                handleGrossOrDiscountChange(row.uid, { grossTotal: e.target.value })
                              }
                              className="kac-input kac-input-compact num text-right font-medium"
                              placeholder="Total ৳"
                            />
                          </div>
                          <div className="flex items-center gap-1.5">
                            <label
                              htmlFor={`disc-${row.uid}`}
                              className="text-[11px] font-semibold shrink-0"
                              style={{ color: "var(--fg-muted)" }}
                            >
                              Disc%
                            </label>
                            <input
                              id={`disc-${row.uid}`}
                              type="number"
                              min="0"
                              max="100"
                              step="0.5"
                              value={row.discountPercent}
                              aria-invalid={invalidKeys.has(`${row.uid}:discountPercent`) || undefined}
                              onChange={(e) =>
                                handleGrossOrDiscountChange(row.uid, {
                                  discountPercent: e.target.value,
                                })
                              }
                              className="kac-input kac-input-compact num text-right"
                            />
                          </div>
                        </div>
                      </td>

                      {/* Col 6: Paid Now + Live Due */}
                      <td className="align-top">
                        <div className="space-y-1.5">
                          <div>
                            <label htmlFor={`paid-${row.uid}`} className="sr-only">
                              Row {rowNum} Amount Paid
                            </label>
                            <input
                              id={`paid-${row.uid}`}
                              type="number"
                              min="0"
                              step="0.01"
                              value={row.amountPaid}
                              aria-invalid={invalidKeys.has(`${row.uid}:amountPaid`) || undefined}
                              onChange={(e) =>
                                updateRow(row.uid, (r) => ({ ...r, amountPaid: e.target.value }))
                              }
                              className="kac-input kac-input-compact num text-right font-bold"
                            />
                          </div>
                          <div className="flex items-center justify-between text-xs num px-0.5 pt-1">
                            <span style={{ color: "var(--fg-muted)" }}>Due</span>
                            <span
                              className="font-bold"
                              style={{
                                color: calc.due.gt(0)
                                  ? "var(--status-unpaid-fg)"
                                  : "var(--fg-muted)",
                              }}
                            >
                              {formatTaka(calc.due)}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Col 7: Payment Status + Remove */}
                      <td className="align-top">
                        <div className="space-y-1.5">
                          <div>
                            <label htmlFor={`status-${row.uid}`} className="sr-only">
                              Row {rowNum} Payment Status
                            </label>
                            <PaymentStatusSelect
                              id={`status-${row.uid}`}
                              value={row.paymentStatus}
                              onChange={(status) => handleStatusChange(row.uid, status)}
                            />
                          </div>
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="min-w-0">
                              {isPaidStatus(row.paymentStatus) ? (
                                row.syncState === "syncing" ? (
                                  <span
                                    className="text-[11px] font-medium"
                                    style={{ color: "var(--fg-muted)" }}
                                  >
                                    Counting...
                                  </span>
                                ) : row.saleId !== null ? (
                                  <span
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold"
                                    style={{ color: "var(--success-fg)" }}
                                    title="Counted live on Dashboard & Sales Ledger"
                                  >
                                    <span
                                      className="h-1.5 w-1.5 rounded-full bg-current shrink-0"
                                      aria-hidden="true"
                                    />
                                    Counted
                                  </span>
                                ) : (
                                  <span
                                    className="text-[11px] font-medium leading-tight block"
                                    style={{ color: "var(--gold-text)" }}
                                  >
                                    Fill car &amp; service
                                  </span>
                                )
                              ) : row.paymentStatus === "due" ? (
                                isDueReference(row.dueReference) && isValidDueBillImage(row.dueBillImage) ? (
                                  <span
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold"
                                    style={{ color: "var(--gold-text)" }}
                                  >
                                    <Check className="h-3 w-3 shrink-0" />
                                    Due ready
                                  </span>
                                ) : (
                                  <span
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold"
                                    style={{ color: "var(--danger-fg)" }}
                                  >
                                    <AlertTriangle className="h-3 w-3 shrink-0" />
                                    Needs proof
                                  </span>
                                )
                              ) : null}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setBillPrint({ mode: "customer", rowUid: row.uid })}
                                aria-label={`Print customer bill for row ${rowNum}`}
                                title="Open editable Customer Bill for this car"
                                className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2 text-xs shrink-0"
                              >
                                <Printer className="h-3.5 w-3.5" />
                                Bill
                              </button>
                              <button
                                type="button"
                                onClick={() => requestRemoveRow(row.uid)}
                                disabled={rows.length <= 1 && !rowHasEnteredData(row)}
                                aria-label={`Remove row ${rowNum}`}
                                className="kac-btn kac-btn-danger kac-btn-sm py-1 px-2 text-xs shrink-0"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Remove
                              </button>
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                    {staff.length > 1 || services.length > 1 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-2 pl-12 pr-4"
                          style={{
                            backgroundColor: "var(--bg-subtle)",
                            borderTop: "1px dashed var(--border-subtle)",
                          }}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
                            {staff.length > 1 ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className="inline-flex items-center gap-1.5 font-semibold"
                                  style={{ color: "var(--fg-secondary)" }}
                                >
                                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                                  Co-staff:
                                </span>
                                {row.extraStaffIds.map((extraId) => {
                                  const member = staff.find((st) => String(st.staffId) === extraId);
                                  if (!member) return null;
                                  return (
                                    <span
                                      key={extraId}
                                      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold"
                                      style={{
                                        backgroundColor: "var(--bg-surface)",
                                        borderColor: "var(--border-strong)",
                                        color: "var(--fg-primary)",
                                      }}
                                    >
                                      <span>{member.staffName}</span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          updateRow(row.uid, (r) => ({
                                            ...r,
                                            extraStaffIds: r.extraStaffIds.filter((id) => id !== extraId),
                                          }));
                                          window.setTimeout(() => document.getElementById(`costaff-${row.uid}`)?.focus(), 0);
                                        }}
                                        aria-label={`Remove ${member.staffName} from row ${rowNum}`}
                                        className="inline-flex items-center justify-center rounded-full h-6 w-6 -mr-1 hover:opacity-75 cursor-pointer"
                                        style={{ color: "var(--fg-muted)" }}
                                      >
                                        <X className="h-3 w-3" />
                                      </button>
                                    </span>
                                  );
                                })}
                                {(() => {
                                  const taken = new Set([row.staffId, ...row.extraStaffIds]);
                                  const available = staff.filter((st) => !taken.has(String(st.staffId)));
                                  if (available.length === 0) {
                                    return (
                                      <span style={{ color: "var(--fg-muted)" }}>
                                        All active staff assigned
                                      </span>
                                    );
                                  }
                                  return (
                                    <>
                                      <label htmlFor={`costaff-${row.uid}`} className="sr-only">
                                        Row {rowNum} Add Co-Staff
                                      </label>
                                      <PremiumSelect
                                        id={`costaff-${row.uid}`}
                                        value=""
                                        options={available.map((st) => ({
                                          value: String(st.staffId),
                                          label: st.staffName,
                                          leading: <StaffAvatar name={st.staffName} />,
                                        }))}
                                        placeholder="+ Add co-staff..."
                                        searchable
                                        searchPlaceholder="Search co-staff..."
                                        compact
                                        triggerClassName="w-44"
                                        minMenuWidth={220}
                                        onChange={(nextId) => {
                                          if (!nextId) return;
                                          updateRow(
                                            row.uid,
                                            (r) =>
                                              r.staffId === nextId || r.extraStaffIds.includes(nextId)
                                                ? r
                                                : { ...r, extraStaffIds: [...r.extraStaffIds, nextId] },
                                            { syncImmediate: true }
                                          );
                                        }}
                                      />
                                    </>
                                  );
                                })()}
                                {row.extraStaffIds.length > 0 ? (
                                  <span
                                    className="text-[11px] font-medium"
                                    style={{ color: "var(--fg-muted)" }}
                                  >
                                    {row.extraStaffIds.length + 1} staff assigned
                                  </span>
                                ) : null}
                              </div>
                            ) : null}

                            {services.length > 1 ? (
                              <div className="flex flex-wrap items-center gap-2 ml-auto">
                                <span
                                  className="inline-flex items-center gap-1 font-semibold"
                                  style={{ color: "var(--fg-secondary)" }}
                                >
                                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                  More services:
                                </span>
                                {row.extraServiceIds.map((extraId) => {
                                  const svc = services.find((s) => String(s.serviceId) === extraId);
                                  if (!svc) return null;
                                  const label = svc.serviceName.trim();
                                  return (
                                    <span
                                      key={extraId}
                                      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold"
                                      style={{
                                        backgroundColor: "var(--gold-soft)",
                                        borderColor: "var(--border-strong)",
                                        color: "var(--gold-text)",
                                      }}
                                    >
                                      <span>
                                        {label} ({formatTaka(svc.serviceCharge)})
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          removeExtraService(row.uid, extraId);
                                          window.setTimeout(
                                            () => document.getElementById(`addsvc-${row.uid}`)?.focus(),
                                            0
                                          );
                                        }}
                                        aria-label={`Remove ${label} from row ${rowNum}`}
                                        className="inline-flex items-center justify-center rounded-full h-6 w-6 -mr-1 hover:opacity-75 cursor-pointer"
                                        style={{ color: "var(--gold-text)" }}
                                      >
                                        <X className="h-3 w-3" />
                                      </button>
                                    </span>
                                  );
                                })}
                                {(() => {
                                  const takenSvcs = new Set([row.serviceId, ...row.extraServiceIds]);
                                  const availableSvcs = services.filter(
                                    (s) => !takenSvcs.has(String(s.serviceId))
                                  );
                                  if (availableSvcs.length === 0) {
                                    return (
                                      <span style={{ color: "var(--fg-muted)" }}>
                                        All services added
                                      </span>
                                    );
                                  }
                                  return (
                                    <>
                                      <label htmlFor={`addsvc-${row.uid}`} className="sr-only">
                                        Row {rowNum} Add More Services
                                      </label>
                                      <PremiumSelect
                                        id={`addsvc-${row.uid}`}
                                        value=""
                                        options={availableSvcs.map((svc) => ({
                                          value: String(svc.serviceId),
                                          label: svc.serviceName.trim(),
                                          meta: formatTaka(svc.serviceCharge),
                                        }))}
                                        placeholder="+ Add service..."
                                        searchable
                                        searchPlaceholder="Search services..."
                                        compact
                                        triggerClassName="w-48"
                                        minMenuWidth={300}
                                        onChange={(nextSvc) => {
                                          if (!nextSvc) return;
                                          addExtraService(row.uid, nextSvc);
                                        }}
                                      />
                                    </>
                                  );
                                })()}
                              </div>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                    {row.paymentStatus === "account" ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-2.5 pl-12 pr-4"
                          style={{
                            backgroundColor: "rgba(33, 133, 213, 0.08)",
                            borderTop: "1px dashed rgba(33, 133, 213, 0.35)",
                          }}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1.5 font-bold" style={{ color: "var(--fg-primary)" }}>
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src="/images/account-pay-icon.png"
                                  alt=""
                                  width={16}
                                  height={16}
                                  className="h-4 w-4 object-contain rounded-full shrink-0"
                                  aria-hidden="true"
                                />
                                Accounts Pay — Received By *:
                              </span>
                              <div
                                role="group"
                                aria-label={`Row ${rowNum} Accounts Pay recipient`}
                                className="flex flex-wrap items-center gap-1.5"
                              >
                                {ACCOUNT_PAY_HOLDERS.map((holder) => {
                                  const active = row.accountHolder === holder;
                                  return (
                                    <button
                                      key={holder}
                                      id={`accholder-${row.uid}-${holder}`}
                                      type="button"
                                      aria-pressed={active}
                                      onClick={() =>
                                        updateRow(
                                          row.uid,
                                          (r) => ({ ...r, accountHolder: holder }),
                                          { syncImmediate: true }
                                        )
                                      }
                                      className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition-all cursor-pointer"
                                      style={
                                        active
                                          ? {
                                              backgroundColor: "#2185d5",
                                              borderColor: "#1a6fb3",
                                              color: "#ffffff",
                                              boxShadow: "0 2px 8px -2px rgba(33, 133, 213, 0.55)",
                                            }
                                          : {
                                              backgroundColor: "var(--bg-surface)",
                                              borderColor: invalidKeys.has(`${row.uid}:accountHolder`)
                                                ? "var(--danger-fg)"
                                                : "var(--border-strong)",
                                              color: "var(--fg-primary)",
                                            }
                                      }
                                    >
                                      {active ? <Check className="h-3 w-3 shrink-0" /> : null}
                                      <span>{holder}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                            {row.accountHolder ? (
                              <span
                                className="text-[11px] font-semibold"
                                style={{ color: "var(--success-fg)" }}
                              >
                                Received into {row.accountHolder}&apos;s account
                              </span>
                            ) : (
                              <span
                                className="text-[11px] font-semibold"
                                style={{ color: "var(--danger-fg)" }}
                              >
                                Select account holder before Confirm &amp; Save
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                    {row.paymentStatus === "due" ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-2.5 pl-12 pr-4"
                          style={{
                            backgroundColor: "var(--gold-soft)",
                            borderTop: "1px dashed var(--border-strong)",
                          }}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span
                                className="inline-flex items-center gap-1.5 font-bold"
                                style={{ color: "var(--gold-text)" }}
                              >
                                <HandCoins className="h-3.5 w-3.5" aria-hidden="true" />
                                Due Reference *:
                              </span>
                              <div className="w-44">
                                <label htmlFor={`dueref-${row.uid}`} className="sr-only">
                                  Row {rowNum} Due Reference
                                </label>
                                <PremiumSelect
                                  id={`dueref-${row.uid}`}
                                  value={row.dueReference}
                                  options={referenceOptions}
                                  placeholder="Select reference *"
                                  invalid={
                                    invalidKeys.has(`${row.uid}:dueReference`) ||
                                    !isDueReference(row.dueReference)
                                  }
                                  compact
                                  minMenuWidth={185}
                                  onChange={(nextRef) => {
                                    if (!isDueReference(nextRef)) return;
                                    updateRow(row.uid, (r) => ({ ...r, dueReference: nextRef }));
                                  }}
                                />
                              </div>
                              {!isDueReference(row.dueReference) ? (
                                <span
                                  className="text-[11px] font-semibold"
                                  style={{ color: "var(--danger-fg)" }}
                                >
                                  Required
                                </span>
                              ) : null}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className="font-bold"
                                style={{ color: "var(--gold-text)" }}
                              >
                                Due Bill Photo *:
                              </span>
                              <input
                                id={`duebill-input-${row.uid}`}
                                type="file"
                                accept="image/*"
                                aria-label={`Row ${rowNum} Due Bill Photo`}
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  void handleBillFileUpload(row.uid, f);
                                  e.target.value = "";
                                }}
                                className="sr-only"
                              />
                              <button
                                id={`duebill-btn-${row.uid}`}
                                type="button"
                                onClick={() =>
                                  document.getElementById(`duebill-input-${row.uid}`)?.click()
                                }
                                className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2.5 text-xs"
                                style={
                                  invalidKeys.has(`${row.uid}:dueBillImage`) ||
                                  !isValidDueBillImage(row.dueBillImage)
                                    ? { borderColor: "var(--danger-bg)", color: "var(--danger-fg)" }
                                    : undefined
                                }
                              >
                                <Camera className="h-3.5 w-3.5" />
                                {isValidDueBillImage(row.dueBillImage) ? "Change Photo" : "Upload / Camera"}
                              </button>

                              {isValidDueBillImage(row.dueBillImage) ? (
                                <div className="inline-flex items-center gap-1.5 ml-1">
                                  <button
                                    type="button"
                                    onClick={() => setPreviewBillImage(row.dueBillImage)}
                                    className="inline-flex items-center gap-1.5 rounded-md border pl-1 pr-2 py-0.5 text-xs font-semibold cursor-pointer"
                                    style={{
                                      backgroundColor: "var(--success-soft)",
                                      borderColor: "var(--status-cash-bd)",
                                      color: "var(--success-fg)",
                                    }}
                                  >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={row.dueBillImage}
                                      alt=""
                                      className="h-5 w-5 rounded-[4px] object-cover border border-black/15 shrink-0"
                                    />
                                    <Eye className="h-3.5 w-3.5" />
                                    View Bill
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateRow(row.uid, (r) => ({ ...r, dueBillImage: "" }))
                                    }
                                    aria-label={`Remove due bill photo from row ${rowNum}`}
                                    className="inline-flex items-center justify-center rounded-full h-6 w-6 hover:opacity-75 cursor-pointer"
                                    style={{ color: "var(--danger-fg)" }}
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <span
                                  className="text-[11px] font-semibold"
                                  style={{ color: "var(--danger-fg)" }}
                                >
                                  Required before Confirm &amp; Save
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                    {row.returningHint ? (
                      <tr>
                        <td colSpan={7} className="py-1.5 px-4" style={{ backgroundColor: "var(--gold-soft)" }}>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: "var(--gold-text)" }}>
                              <UserCheck className="h-3.5 w-3.5" />
                              Returning customer matched: <strong>{row.returningHint.carName}</strong>
                              {row.returningHint.color ? ` (${row.returningHint.color})` : ""}
                              {row.returningHint.carReg ? ` · Reg ${row.returningHint.carReg}` : ""}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const hint = row.returningHint;
                                if (!hint) return;
                                const isPreset = CAR_COLORS.some(
                                  (c) => c.value === hint.color.toLowerCase()
                                );
                                updateRow(row.uid, (r) => ({
                                  ...r,
                                  carName: hint.carName,
                                  carReg: hint.carReg,
                                  color: isPreset ? hint.color.toLowerCase() : "",
                                  customColor: isPreset ? "" : hint.color,
                                  isCustomColor: !isPreset && Boolean(hint.color),
                                  returningHint: null,
                                }));
                              }}
                              className="kac-btn kac-btn-primary kac-btn-sm py-1 px-2.5 text-xs"
                            >
                              Fill Vehicle Details
                            </button>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Reversed Obsidian Settlement Plate */}
        <div
          className="border-t"
          style={{
            background:
              "radial-gradient(ellipse 42% 110% at 96% 50%, rgba(240, 190, 40, 0.14), transparent 72%), linear-gradient(155deg, #16181c 0%, #0e0f12 65%, #12110e 100%)",
            color: "var(--rail-fg)",
            borderColor: "var(--rail-border)",
          }}
        >
          {combinedRegisterTotal.gt(0) || totals.liveCount > 0 ? (
            <div className="px-5 py-2 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-x-5 gap-y-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#A29F96]">
                  {activeDueCollections ? "Today Register Mix (Sales + Dues)" : "Live Sales Mix"}
                </span>
                {combinedCashTotal.gt(0) ? (
                  <span className="inline-flex items-center gap-1.5 num">
                    <Banknote className="h-3.5 w-3.5 text-[#34d399] shrink-0" aria-hidden="true" />
                    <span className="text-[#C9C7C0]">Cash:</span>
                    <strong className="text-white">{formatTaka(combinedCashTotal)}</strong>
                  </span>
                ) : null}
                {combinedBkashTotal.gt(0) ? (
                  <span className="inline-flex items-center gap-1.5 num">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/images/bkash-logo.png"
                      alt=""
                      width={14}
                      height={14}
                      className="h-3.5 w-3.5 object-contain shrink-0"
                      aria-hidden="true"
                    />
                    <span className="text-[#C9C7C0]">bKash:</span>
                    <strong className="text-white">{formatTaka(combinedBkashTotal)}</strong>
                  </span>
                ) : null}
                {combinedNagadTotal.gt(0) ? (
                  <span className="inline-flex items-center gap-1.5 num">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/images/nagad-logo.png"
                      alt=""
                      width={14}
                      height={14}
                      className="h-3.5 w-3.5 object-contain shrink-0"
                      aria-hidden="true"
                    />
                    <span className="text-[#C9C7C0]">Nagad:</span>
                    <strong className="text-white">{formatTaka(combinedNagadTotal)}</strong>
                  </span>
                ) : null}
                {combinedCardTotal.gt(0) ? (
                  <span className="inline-flex items-center gap-1.5 num">
                    <CreditCard className="h-3.5 w-3.5 text-[#60a5fa] shrink-0" aria-hidden="true" />
                    <span className="text-[#C9C7C0]">Card:</span>
                    <strong className="text-white">{formatTaka(combinedCardTotal)}</strong>
                  </span>
                ) : null}
                {totals.byChannel.account.gt(0) ? (
                  <span className="inline-flex items-center gap-1.5 num">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/images/account-pay-icon.png"
                      alt=""
                      width={14}
                      height={14}
                      className="h-3.5 w-3.5 object-contain rounded-full shrink-0"
                      aria-hidden="true"
                    />
                    <span className="text-[#C9C7C0]">Accounts Pay:</span>
                    <strong className="text-white">{formatTaka(totals.byChannel.account)}</strong>
                    {(() => {
                      const activeHolders = ACCOUNT_PAY_HOLDERS.filter((h) =>
                        totals.accountByHolder[h].gt(0)
                      );
                      if (activeHolders.length === 0) return null;
                      return (
                        <span className="text-[11px] text-[#93c5fd]">
                          ({activeHolders.map((h) => `${h}: ${formatTaka(totals.accountByHolder[h])}`).join(", ")})
                        </span>
                      );
                    })()}
                  </span>
                ) : null}
              </div>
              {totals.liveCount > 0 ? (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#6ee7b7]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#34d399]" aria-hidden="true" />
                  {totals.liveCount} row{totals.liveCount === 1 ? "" : "s"} already live on Dashboard &amp; Ledger
                </span>
              ) : null}
            </div>
          ) : null}

          {totals.incompleteAccountCount > 0 ? (
            <div className="px-5 py-2 border-b border-sky-400/25 bg-sky-950/55 flex items-center gap-2 text-xs text-[#BAE6FD] font-medium">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Select whose account received payment (Rafsun, Ikti, Karim, or Hamid) on{" "}
                {totals.incompleteAccountCount} Accounts Pay row
                {totals.incompleteAccountCount === 1 ? "" : "s"} to unlock Confirm &amp; Save.
              </span>
            </div>
          ) : null}

          {totals.incompleteDueCount > 0 ? (
            <div className="px-5 py-2 border-b border-red-400/25 bg-red-950/55 flex items-center gap-2 text-xs text-[#FCA5A5] font-medium">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Closing locked: select an authorized Reference (Rafsun, Hamid, Ikti, or Karim) and upload the
                Due bill photo on {totals.incompleteDueCount} Due row
                {totals.incompleteDueCount === 1 ? "" : "s"} to unlock Confirm &amp; Save.
              </span>
            </div>
          ) : null}

          <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={addRow}
                title="Add a new car row (Alt+A)"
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
                {rows.length} car{rows.length === 1 ? "" : "s"}
                {totals.serviceCount > 0
                  ? ` · ${totals.serviceCount} service${totals.serviceCount === 1 ? "" : "s"}`
                  : ""}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-6 ml-auto">
              <div aria-live="polite" className="flex flex-wrap items-center gap-6">
                <div className="text-right">
                  <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--rail-muted)" }}>
                    Gross / Discount
                  </div>
                  <div className="num text-xs font-medium text-[#D5D3CB]">
                    {formatTaka(totals.gross)}
                    {totals.discount.gt(0) ? ` (−${formatTaka(totals.discount)})` : ""}
                  </div>
                </div>

                {totals.due.gt(0) ? (
                  <div className="text-right">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#FCA5A5]">
                      Total Due
                    </div>
                    <div className="num text-sm font-bold text-[#FCA5A5]">
                      {formatTaka(totals.due)}
                    </div>
                  </div>
                ) : null}

                {activeDueCollections ? (
                  <div className="text-right">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#6ee7b7]">
                      + Dues Added Today
                    </div>
                    <div className="num text-sm font-bold text-[#6ee7b7]">
                      +{formatTaka(dueAddedTotal)}
                    </div>
                  </div>
                ) : null}

                <div className="text-right sm:pl-4 sm:border-l border-[#2a2d34]">
                  <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--gold-fill)" }}>
                    {activeDueCollections ? "Day Register Total" : "Grand Total Paid"}
                  </div>
                  <div className="num text-2xl font-bold tracking-tight text-white">
                    {formatTaka(activeDueCollections ? combinedRegisterTotal : totals.paid)}
                  </div>
                  {activeDueCollections ? (
                    <div className="num text-[10.5px] text-[#C9C7C0]">
                      New sales: {formatTaka(totals.paid)}
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  id="print-bill-btn"
                  type="button"
                  onClick={() =>
                    setBillPrint({
                      mode: rows.length > 1 ? "whole" : "customer",
                      rowUid: rows[0]?.uid ?? null,
                    })
                  }
                  title="Open editable Customer Bill & Whole Bill print studio"
                  className="kac-btn py-2.5 px-4"
                  style={{
                    backgroundColor: "rgba(255, 255, 255, 0.08)",
                    color: "#f5f3ee",
                    borderColor: "rgba(240, 190, 40, 0.42)",
                  }}
                >
                  <Printer className="h-4 w-4 text-[#f5ca48]" />
                  Print Bill
                </button>

                <button
                  id="confirm-save-btn"
                  type="button"
                  onClick={validateAndOpenConfirm}
                  disabled={isPending || totals.incompleteDueCount > 0 || totals.incompleteAccountCount > 0}
                  title={
                    totals.incompleteDueCount > 0
                      ? "Attach Reference & Due bill photo on all Due rows before closing"
                      : totals.incompleteAccountCount > 0
                        ? "Select account holder (Rafsun, Ikti, Karim, or Hamid) on all Accounts Pay rows"
                        : undefined
                  }
                  className="kac-btn kac-btn-primary py-2.5 px-5"
                >
                  {totals.incompleteDueCount > 0 || totals.incompleteAccountCount > 0 ? (
                    <Lock className="h-4 w-4" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                  Confirm &amp; Save
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Dues Added to Cash Today — Cash Drawer Reconciliation Panel */}
      {activeDueCollections ? (
        <section className="kac-sheet overflow-hidden">
          <div
            className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2"
            style={{
              borderColor: "var(--border-subtle)",
              backgroundColor: "var(--success-soft)",
            }}
          >
            <div className="flex items-center gap-2">
              <HandCoins className="h-4 w-4" style={{ color: "var(--success-fg)" }} />
              <h2 className="text-sm font-bold" style={{ color: "var(--success-fg)" }}>
                Dues Added to Cash Register Today ({activeDueCollections.items.length})
              </h2>
              <span className="text-xs" style={{ color: "var(--fg-secondary)" }}>
                · Included in Day Register Total above so your closing cash matches
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="num text-sm font-bold" style={{ color: "var(--success-fg)" }}>
                +{formatTaka(activeDueCollections.totalAmount)}
              </span>
              <Link href="/dues" className="kac-btn kac-btn-secondary kac-btn-sm text-xs py-1">
                Open Dues
              </Link>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="kac-table">
              <thead>
                <tr>
                  <th>Memo</th>
                  <th>Vehicle &amp; Mobile</th>
                  <th>Reference</th>
                  <th>Added Via</th>
                  <th className="text-right">Amount Added</th>
                </tr>
              </thead>
              <tbody>
                {activeDueCollections.items.map((item) => (
                  <tr key={item.id}>
                    <td className="font-mono font-bold text-xs">#{item.memoId}</td>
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
                      <StatusBadge status={item.paymentMethod} />
                    </td>
                    <td
                      className="text-right num font-bold whitespace-nowrap"
                      style={{ color: "var(--success-fg)" }}
                    >
                      +{formatTaka(item.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {previewBillImage ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Due bill photo preview"
          className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/75 backdrop-blur-[2px]"
          onClick={() => setPreviewBillImage(null)}
        >
          <div
            className="kac-sheet max-w-2xl w-full p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">Uploaded Due Bill Photo</h2>
              <button
                type="button"
                onClick={() => setPreviewBillImage(null)}
                aria-label="Close bill preview"
                className="kac-btn kac-btn-ghost kac-btn-sm p-1.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-lg overflow-hidden bg-black/5 flex items-center justify-center max-h-[75vh]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewBillImage}
                alt="Signed due bill"
                className="max-h-[72vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      ) : null}

      {(() => {
        const targetIndex =
          removeTargetUid !== null ? rows.findIndex((r) => r.uid === removeTargetUid) : -1;
        const target = targetIndex >= 0 ? rows[targetIndex] : null;
        const targetSummary = target
          ? [
              target.carName.trim() || `Row ${targetIndex + 1} (blank vehicle)`,
              (target.isCustomColor ? target.customColor : target.color).trim(),
              target.carReg.trim(),
              Array.from(new Set([target.serviceId, ...target.extraServiceIds].filter(Boolean)))
                .map((id) => services.find((s) => String(s.serviceId) === id)?.serviceName.trim())
                .filter(Boolean)
                .join(", "),
              toDecimal(target.grossTotal).gt(0)
                ? `Bill ${formatTaka(computeRow(target).netPayable)}`
                : "",
            ]
              .filter(Boolean)
              .join(" · ")
          : undefined;
        return (
          <RemoveReasonDialog
            open={target !== null}
            title={`Remove Row ${targetIndex + 1} from Counter Sheet?`}
            summary={targetSummary}
            confirmLabel="Remove Row"
            pending={removingRow}
            onConfirm={handleConfirmRemoveRow}
            onCancel={() => setRemoveTargetUid(null)}
          />
        );
      })()}

      {billPrint ? (
        <SaleBillPrintModal
          open
          initialMode={billPrint.mode}
          initialRowUid={billPrint.rowUid}
          memoId={displayMemoId}
          saleDate={saleDate}
          rows={billSourceRows}
          onClose={closeBillPrint}
        />
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        variant="primary"
        title={
          rows.length > 1
            ? `Save ${rows.length} Sale Memos (${memoRangeLabel})?`
            : `Save Sale Memo #${displayMemoId}?`
        }
        description={`This will record ${rows.length} car row${rows.length === 1 ? "" : "s"} (${
          totals.serviceCount || rows.length
        } service${(totals.serviceCount || rows.length) === 1 ? "" : "s"})${
          totals.liveCount > 0 ? ` — ${totals.liveCount} already counted live —` : ""
        } dated ${saleDate}${rows.length > 1 ? " (1 unique memo per sale)" : ""}, collecting ${formatTaka(
          totals.paid
        )}${totals.due.gt(0) ? ` and creating ${formatTaka(totals.due)} in customer dues` : ""}.`}
        confirmLabel="Confirm & Save Memo"
        pending={isPending}
        onConfirm={handleConfirmSave}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
