"use client";

import {
  COUNTER_SHEET_STORAGE_KEY,
  clearCounterSheetDraft,
  rowHasContent,
  colorFields,
  isValidDueBillImage,
  writeCounterSheetDraft,
  type CounterSheetDraft,
  type CounterSheetDraftRow,
} from "@/lib/counter-sheet";
import { useSave, useUnsavedWarning } from "@/lib/form-guards";
import { isPdfBill, openPdfBill, readDueBill } from "@/lib/image-compress";
import { normalizeMobile } from "@/lib/mobile";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Decimal from "decimal.js";
import {
  Plus,
  Trash2,
  Check,
  UserCheck,
  Keyboard,
  Car,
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
  Pencil,
  Printer,
  FileText,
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
import { newRowKey, SharedSheet, type SheetChange, type SheetSnapshot, type TodayFigures } from "@/lib/shared-sheet";
import type { TodayDueCollectionsSummary } from "@/server/dues";
import { createServiceAction } from "@/app/actions/catalog";
import { createSaleMemoAction } from "@/app/actions/sales";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DueCollectionsTable } from "@/components/ui/due-collections-table";
import { DatePickerField } from "@/components/ui/calendar-range-select";
import { PaymentStatusSelect } from "@/components/ui/payment-status-select";
import { PremiumCombobox, PremiumSelect, type PremiumSelectOption } from "@/components/ui/premium-select";
import { RemoveReasonDialog } from "@/components/ui/remove-reason-dialog";
import { SaleBillPrintModal } from "@/components/ui/sale-bill-print-modal";
import { SheetDateNotice } from "@/components/ui/sheet-date-notice";
import type { BillChanges, BillPrintMode, BillSourceRow } from "@/lib/sale-bill";
import { useToast } from "@/components/ui/toast";
import { ServiceDialog, type ServiceOption } from "./service-dialog";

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

interface StaffOption {
  staffId: number;
  staffName: string;
}

type LiveResult =
  | { ok: true; memoId?: number; saleId?: number; nextMemoId: number; sheetRev: number }
  | { ok: false; error: string };

type RowSyncState = "idle" | "syncing" | "synced" | "error";

interface MemoRowState {
  uid: number;
  /** The row's name on every device. */
  key: string;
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
  discountAmount: string;
  amountPaid: string;
  paymentStatus: PaymentStatus;
  accountHolder: AccountPayHolder | "";
  dueReference: DueReference | "";
  dueBillImage: string;
  /** Prices agreed for this car only, by service id. */
  serviceRates: Record<string, string>;
  returningHint: { carName: string; color: string; carReg: string; lastVisitDate: string } | null;
}

/** What devices share of a row, always in this order: rows are compared as JSON. */
function sharedData(r: MemoRowState) {
  return {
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
    discountAmount: r.discountAmount,
    amountPaid: r.amountPaid,
    paymentStatus: r.paymentStatus,
    accountHolder: r.accountHolder,
    dueReference: r.dueReference,
    dueBillImage: r.dueBillImage,
    serviceRates: r.serviceRates,
  };
}

/** How long after a failed save a row is sent again. */
const RETRY_MS = 10_000;

/** `blank` with what was stored for the row, by this browser or on the server. */
function withStored(
  blank: MemoRowState,
  stored: Partial<CounterSheetDraftRow> & { discountPercent?: string }
): MemoRowState {
  const text = (value: unknown, fallback: string) => (typeof value === "string" ? value : fallback);
  const grossTotal = text(stored.grossTotal, blank.grossTotal);
  // Sheets kept from before discounts were in taka
  const oldDiscount = percentOf(grossTotal, stored.discountPercent ?? 0).toFixed(2);
  return {
    ...blank,
    staffId: text(stored.staffId, blank.staffId),
    extraStaffIds: Array.isArray(stored.extraStaffIds) ? stored.extraStaffIds : [],
    customerMobile: text(stored.customerMobile, blank.customerMobile),
    carName: text(stored.carName, ""),
    color: text(stored.color, ""),
    customColor: text(stored.customColor, ""),
    isCustomColor: Boolean(stored.isCustomColor),
    carReg: text(stored.carReg, ""),
    serviceId: text(stored.serviceId, ""),
    extraServiceIds: Array.isArray(stored.extraServiceIds) ? stored.extraServiceIds : [],
    grossTotal,
    discountAmount: text(stored.discountAmount, oldDiscount),
    amountPaid: text(stored.amountPaid, blank.amountPaid),
    paymentStatus: (stored.paymentStatus as PaymentStatus | undefined) ?? "unpaid",
    accountHolder: isAccountPayHolder(stored.accountHolder) ? stored.accountHolder : "",
    dueReference: isDueReference(stored.dueReference) ? stored.dueReference : "",
    dueBillImage: text(stored.dueBillImage, ""),
    serviceRates: stored.serviceRates ?? {},
  };
}

function readDraft(): CounterSheetDraft | null {
  try {
    const draft = JSON.parse(window.localStorage.getItem(COUNTER_SHEET_STORAGE_KEY) ?? "null") as CounterSheetDraft | null;
    return draft?.version === 1 && Array.isArray(draft.rows) ? draft : null;
  } catch {
    return null;
  }
}

const byKey = (a: { key: string }, b: { key: string }) => (a.key < b.key ? -1 : 1);

const serviceCharge = (r: MemoRowState, id: string, list: ServiceOption[]) =>
  toDecimal(r.serviceRates[id] ?? list.find((s) => String(s.serviceId) === id)?.serviceCharge);

/** Drops the agreed prices of services the row no longer has. */
const ratesFor = (rates: Record<string, string>, ids: string[]) =>
  Object.fromEntries(Object.entries(rates).filter(([id]) => ids.includes(id)));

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
  const rawDisc = toDecimal(r.discountAmount);
  if (rawDisc.lt(0) || rawDisc.gt(rawGross)) return null;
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
    serviceRates: r.serviceRates,
    grossTotal: Number(rawGross.toFixed(2)),
    discountAmount: Number(rawDisc.toFixed(2)),
    amountPaid: Number(rawPaid.toFixed(2)),
    paymentStatus: r.paymentStatus,
    accountHolder: r.paymentStatus === "account" && isAccountPayHolder(r.accountHolder) ? r.accountHolder : null,
  };
}

/** What keeps a paid row from being counted, in words for the row's own message. */
function missingToCount(r: MemoRowState): string {
  if (buildValidatedRowPayload(r)) return "";
  const missing = [
    !r.carName.trim() && "car name",
    !(r.isCustomColor ? r.customColor : r.color).trim() && "color",
    !r.serviceId && r.extraServiceIds.length === 0 && "service",
    !r.staffId && r.extraStaffIds.length === 0 && "staff",
    r.customerMobile.trim() !== "01" && !/^01\d{9}$/.test(r.customerMobile.trim()) && "11-digit mobile",
    r.paymentStatus === "account" && !isAccountPayHolder(r.accountHolder) && "account holder",
  ].filter(Boolean);
  return missing.join(", ") || "correct amounts";
}

function computeRow(row: MemoRowState) {
  const gross = Decimal.max(0, toDecimal(row.grossTotal));
  const discAmt = Decimal.min(gross, Decimal.max(0, toDecimal(row.discountAmount).toDecimalPlaces(2)));
  const netPayable = Decimal.max(0, gross.minus(discAmt).toDecimalPlaces(2));
  const paid = Decimal.max(0, toDecimal(row.amountPaid).toDecimalPlaces(2));
  const due = Decimal.max(0, netPayable.minus(paid).toDecimalPlaces(2));
  return { gross, discAmt, netPayable, paid, due };
}

export function SaleMemoClient({
  initialDate,
  nextMemoId,
  recentSaleIds = [],
  todayDueCollections,
  initialSheet,
  carNames,
  requireRemovalOtp = false,
  staff,
  services: savedServices,
}: {
  initialDate: string;
  nextMemoId: number;
  recentSaleIds?: number[];
  todayDueCollections?: TodayDueCollectionsSummary;
  initialSheet: SheetSnapshot;
  carNames: string[];
  requireRemovalOtp?: boolean;
  staff: StaffOption[];
  services: ServiceOption[];
}) {
  const { toast } = useToast();
  const router = useRouter();
  const nextUidRef = useRef(2);
  const [sheet] = useState(() => new SharedSheet("sales", initialSheet));
  const [today, setToday] = useState<TodayFigures | undefined>(initialSheet.today);
  const duesReceivedRef = useRef(initialSheet.today?.duesReceived);
  // Services added or changed from this page, until the page's own list has them
  const [serviceEdits, setServiceEdits] = useState<{ base: ServiceOption[]; edits: ServiceOption[] }>({
    base: savedServices,
    edits: [],
  });
  const services = useMemo(() => {
    const edits = serviceEdits.base === savedServices ? serviceEdits.edits : [];
    const changed = new Map(edits.map((s) => [s.serviceId, s]));
    const known = new Set(savedServices.map((s) => s.serviceId));
    return [
      ...savedServices.map((s) => changed.get(s.serviceId) ?? s),
      ...edits.filter((s) => !known.has(s.serviceId)),
    ];
  }, [savedServices, serviceEdits]);
  const [serviceDialog, setServiceDialog] = useState<{
    uid: number;
    service: ServiceOption | null;
    name: string;
    asExtra: boolean;
  } | null>(null);
  const [saleDate, setSaleDate] = useState(initialDate);
  const [todayDate, setTodayDate] = useState(initialDate);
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
    (uid: number, key: string = newRowKey()): MemoRowState => ({
      uid,
      key,
      saleId: null,
      memoId: null,
      syncState: "idle",
      staffId: "",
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
      discountAmount: "0",
      amountPaid: "0",
      paymentStatus: "unpaid",
      accountHolder: "",
      dueReference: "",
      dueBillImage: "",
      serviceRates: {},
      returningHint: null,
    }),
    []
  );

  const [rows, setRows] = useState<MemoRowState[]>(() => [makeBlankRow(1)]);

  // Mutable refs for race-free coalescing live-counting via lightweight JSON API
  const rowsRef = useRef<MemoRowState[]>(rows);
  const saleDateRef = useRef(saleDate);
  const lastSyncedSignatureRef = useRef<Map<number, string>>(new Map());
  const dirtyUidsRef = useRef<Set<number>>(new Set());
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

  const filledRows = useMemo(() => rows.filter(rowHasContent), [rows]);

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
    // Empty rows last: they are not saved, so they take no number
    for (const r of [...filledRows, ...rows]) {
      if (map.has(r.uid)) continue;
      while (used.has(cursor)) cursor += 1;
      map.set(r.uid, cursor);
      used.add(cursor);
      cursor += 1;
    }
    return map;
  }, [rows, filledRows, baseNextMemoId]);

  const memoNumbersOrdered = useMemo(
    () => (filledRows.length > 0 ? filledRows : rows).map((r) => rowMemoNumbers.get(r.uid) ?? baseNextMemoId),
    [rows, filledRows, rowMemoNumbers, baseNextMemoId]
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
        const svcIds = Array.from(new Set([row.serviceId, ...row.extraServiceIds].filter(Boolean)));
        const rowServices = svcIds
          .map((id) => services.find((s) => String(s.serviceId) === id))
          .filter((s): s is ServiceOption => Boolean(s))
          .map((s) => ({
            name: s.serviceName.trim(),
            rate: row.serviceRates[s.serviceId] ?? s.serviceCharge,
          }));
        const colorVal = (row.isCustomColor ? row.customColor : row.color).trim();
        return {
          uid: row.uid,
          rowNum: idx + 1,
          memoId: rowMemoNumbers.get(row.uid) ?? displayMemoId,
          carName: row.carName.trim(),
          color: colorVal,
          carReg: row.carReg.trim(),
          customerMobile: row.customerMobile.trim(),
          services: rowServices,
          grossTotal: row.grossTotal,
          discountAmount: row.discountAmount,
          amountPaid: row.amountPaid,
          paymentStatus: row.paymentStatus,
          accountHolder: row.paymentStatus === "account" ? row.accountHolder : "",
          dueReference: row.dueReference,
        };
      }),
    [rows, services, rowMemoNumbers, displayMemoId]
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

  const carOptions = useMemo<PremiumSelectOption[]>(
    () =>
      carNames.map((name) => ({
        value: name,
        label: name,
        leading: <StaffAvatar name={name} />,
      })),
    [carNames]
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

  /** Gives the sheet what is on screen, before a request that depends on it. */
  const shareRows = useCallback(() => {
    sheet.update(
      rowsRef.current.map((r) => ({
        key: r.key,
        liveId: r.saleId,
        hasContent: rowHasContent(r),
        data: sharedData(r),
      })),
      saleDateRef.current
    );
  }, [sheet]);

  /** Counts a paid row as a sale, or takes it out again. Returns null if skipped because Confirm & Save started. */
  const requestLive = useCallback(
    async (method: "POST" | "DELETE", row: MemoRowState): Promise<LiveResult | null> => {
      shareRows();
      try {
        let skipped = false;
        const res = await sheet.act(async () => {
          if (finalizingRef.current) {
            skipped = true;
            return null;
          }
          const resp = await fetch("/api/sales/live", {
            method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              sheetKey: row.key,
              sheetRev: sheet.rev(row.key),
              ...(method === "POST" ? { saleDate: saleDateRef.current, row: buildValidatedRowPayload(row) } : {}),
            }),
          });
          const result = (await resp.json()) as LiveResult;
          if (result.ok) sheet.setRev(row.key, result.sheetRev);
          return result;
        });
        if (skipped) return null;
        return res ?? { ok: false, error: "Could not save this row. Check the connection." };
      } catch {
        return { ok: false, error: "Could not reach server to count live sale." };
      }
    },
    [sheet, shareRows]
  );

  const drainLiveSync = useCallback(() => {
    if (drainingPromiseRef.current || finalizingRef.current) return;

    const patchRow = (uid: number, patch: Partial<MemoRowState>) =>
      commitRows((prev) => prev.map((r) => (r.uid === uid ? { ...r, ...patch } : r)));

    const syncRow = async (uid: number) => {
      const latest = rowsRef.current.find((r) => r.uid === uid);
      if (!latest) return;
      const isPaid = isPaidStatus(latest.paymentStatus);
      if (!isPaid && latest.saleId === null) return;
      const payload = buildValidatedRowPayload(latest);
      if (isPaid && !payload) return;
      const signature = JSON.stringify({ saleDate: saleDateRef.current, ...payload });
      if (isPaid && latest.saleId !== null && lastSyncedSignatureRef.current.get(uid) === signature) return;

      if (isPaid) patchRow(uid, { syncState: "syncing" });
      const res = await requestLive(isPaid ? "POST" : "DELETE", latest);
      if (res === null) return;
      if (!res.ok) {
        patchRow(uid, { syncState: "error" });
        if (latest.syncState !== "error") toast(res.error, "error"); // said once, then retried quietly
        void sheet.poll();
        return;
      }
      setBaseNextMemoId(res.nextMemoId);
      if (isPaid) {
        lastSyncedSignatureRef.current.set(uid, signature);
        patchRow(uid, { saleId: res.saleId ?? null, memoId: res.memoId ?? null, syncState: "synced" });
      } else {
        lastSyncedSignatureRef.current.delete(uid);
        patchRow(uid, { saleId: null, memoId: null, syncState: "idle" });
      }
      // Switched between paid and unpaid while the request was on its way
      const after = rowsRef.current.find((r) => r.uid === uid);
      if (after && isPaidStatus(after.paymentStatus) !== isPaid) dirtyUidsRef.current.add(uid);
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

  const syncRowNow = useCallback(
    (uid: number) => {
      if (finalizingRef.current) return;
      dirtyUidsRef.current.add(uid);
      drainLiveSync();
    },
    [drainLiveSync]
  );

  useEffect(() => {
    const failed = rows.filter((r) => r.syncState === "error");
    if (failed.length === 0) return;
    const timer = window.setTimeout(() => failed.forEach((r) => syncRowNow(r.uid)), RETRY_MS);
    return () => window.clearTimeout(timer);
  }, [rows, syncRowNow]);

  const scheduleRowSync = useCallback(
    (row: MemoRowState, immediate: boolean) => {
      clearRowTimer(row.uid);
      if (!isPaidStatus(row.paymentStatus)) {
        // Even while it is being counted: the sync then takes it out again
        syncRowNow(row.uid);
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

  const persistDraft = useCallback(() => {
    if (!hydratedRef.current || finalizingRef.current) return;
    const current = rowsRef.current;
    if (!current.some(rowHasContent)) {
      clearCounterSheetDraft();
      return;
    }
    writeCounterSheetDraft({
      version: 1,
      saleDate: saleDateRef.current,
      activeMemoId: current.find((r) => r.memoId !== null)?.memoId ?? null,
      rows: current.map((r) => ({
        uid: r.uid,
        key: r.key,
        rev: sheet.rev(r.key),
        saleId: r.saleId,
        memoId: r.memoId,
        ...sharedData(r),
      })),
    });
  }, [sheet]);

  const showSheet = useCallback((nextRows: MemoRowState[], date: string | null) => {
    rowsRef.current = nextRows;
    setRows(nextRows);
    setDirty(nextRows.some(rowHasContent));
    if (date) {
      saleDateRef.current = date;
      setSaleDate(date);
    }
  }, []);

  const toMemoRow = useCallback(
    (uid: number, stored: SheetSnapshot["rows"][number]): MemoRowState => ({
      ...withStored(makeBlankRow(uid, stored.key), stored.data as Partial<CounterSheetDraftRow>),
      saleId: stored.liveId,
      memoId: stored.memoId,
      syncState: stored.liveId === null ? "idle" : "synced",
    }),
    [makeBlankRow]
  );

  /** Opens the sheet as the other devices have it, with what this browser kept and never sent. */
  const restoreSheet = useCallback(() => {
    const draft = readDraft();
    const recent = new Set(recentSaleIds);
    const counted = new Set(initialSheet.rows.map((r) => r.liveId));
    const kept = (draft?.rows ?? [])
      // Rows from before sheets were shared: not those deleted since, or already brought in by another device
      .filter((item) => item.key || !item.saleId || (recent.has(item.saleId) && !counted.has(item.saleId)))
      .map((item) => {
        const blank = { ...makeBlankRow(0, item.key || newRowKey()), saleId: item.saleId || null, memoId: item.memoId || null };
        const row = withStored(blank, item);
        return { key: row.key, rev: item.rev ?? null, json: JSON.stringify(sharedData(row)), row };
      });
    const mine = new Map(sheet.adopt(kept, initialSheet).map((item) => [item.key, item.row]));
    const merged = [
      ...initialSheet.rows.map((stored) => {
        const local = mine.get(stored.key);
        return local ? { ...local, saleId: stored.liveId, memoId: stored.memoId } : toMemoRow(0, stored);
      }),
      ...[...mine.values()].filter((row) => !initialSheet.keys.includes(row.key)),
    ]
      .sort(byKey)
      // An unused row stays only at the end, where it was just added
      .filter((row, i, all) => i === all.length - 1 || initialSheet.keys.includes(row.key) || rowHasContent(row));
    if (merged.length === 0) {
      clearCounterSheetDraft();
      return;
    }
    nextUidRef.current = merged.length + 1;
    showSheet(
      merged.map((row, i) => ({ ...row, uid: i + 1, syncState: row.saleId === null ? "idle" : "synced" })),
      // A sheet with nothing on it starts on today's date
      merged.some(rowHasContent) ? (initialSheet.date ?? draft?.saleDate ?? null) : null
    );
    // Changed here, but the page was left before the sale was: the sale is brought up to date now
    const storedJson = new Map(initialSheet.rows.map((r) => [r.key, JSON.stringify(r.data)]));
    for (const r of rowsRef.current) {
      if (!mine.has(r.key)) continue;
      const isCounted = r.saleId !== null;
      if (isPaidStatus(r.paymentStatus) !== isCounted || (isCounted && storedJson.get(r.key) !== JSON.stringify(sharedData(r)))) {
        syncRowNow(r.uid);
      }
    }
  }, [initialSheet, makeBlankRow, recentSaleIds, sheet, showSheet, syncRowNow, toMemoRow]);

  /** Another device changed the sheet. */
  const takeRemote = useCallback(
    ({ rows: changed, gone, date, lostEdits }: SheetChange) => {
      const incoming = new Map(changed.map((r) => [r.key, r]));
      const removed = new Set(gone);
      for (const r of rowsRef.current) {
        if (!incoming.has(r.key) && !removed.has(r.key)) continue;
        clearRowTimer(r.uid);
        dirtyUidsRef.current.delete(r.uid);
        lastSyncedSignatureRef.current.delete(r.uid);
      }
      const here = rowsRef.current.filter((r) => !removed.has(r.key));
      const known = new Set(here.map((r) => r.key));
      const added = changed.filter((r) => !known.has(r.key)).map((r) => toMemoRow(nextUidRef.current++, r));
      const stay = here
        .filter((r) => added.length === 0 || here.length > 1 || rowHasContent(r)) // not the one blank row
        .map((r) => {
          const stored = incoming.get(r.key);
          return stored ? toMemoRow(r.uid, stored) : r;
        });
      const next = [...stay, ...added].sort(byKey);
      showSheet(next.length > 0 ? next : [makeBlankRow(nextUidRef.current++)], date);
      shareRows();
      if (lostEdits) {
        toast("A row you were editing was changed or closed on another device. Showing the latest version.", "error");
      }
      if (
        added
          .concat(stay)
          .some((r) =>
            [r.serviceId, ...r.extraServiceIds].some(
              (id) => id && !services.some((s) => String(s.serviceId) === id)
            )
          )
      ) {
        router.refresh(); // a service added on the other device
      }
    },
    [clearRowTimer, makeBlankRow, router, services, shareRows, showSheet, toMemoRow, toast]
  );

  const takeToday = useCallback(
    (figures: TodayFigures) => {
      setToday(figures);
      setBaseNextMemoId(figures.nextMemoId);
      if (duesReceivedRef.current !== figures.duesReceived) {
        duesReceivedRef.current = figures.duesReceived;
        router.refresh(); // the list of dues collected today
      }
    },
    [router]
  );

  // The latest handlers, so a refreshed page doesn't restart the sheet
  const handlersRef = useRef({ takeRemote, takeToday, persistDraft, restoreSheet });
  useEffect(() => {
    handlersRef.current = { takeRemote, takeToday, persistDraft, restoreSheet };
  }, [takeRemote, takeToday, persistDraft, restoreSheet]);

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
        onToday: (figures) => handlersRef.current.takeToday(figures),
        onTodayDate: setTodayDate,
        onSaved: () => handlersRef.current.persistDraft(),
      });
    });
    // Start typing at once. The autofocus attribute is ignored here, because the page streams in.
    document.getElementById("car-1")?.focus();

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
  }, [rows, saleDate, shareRows, persistDraft]);

  // Warn before unloading with unsaved changes (SALE-07)
  useUnsavedWarning(dirty);

  const applyServicesChange = useCallback(
    (r: MemoRowState, nextPrimary: string, nextExtras: string[], list: ServiceOption[] = services): MemoRowState => {
      const sumOf = (ids: string[]) =>
        [...new Set(ids.filter(Boolean))].reduce((sum, id) => sum.plus(serviceCharge(r, id, list)), new Decimal(0));
      const dedupExtras = Array.from(
        new Set(nextExtras.filter((id) => id && id !== nextPrimary))
      );
      const prevHadExtras = r.extraServiceIds.length > 0;
      const nextHasExtras = dedupExtras.length > 0;
      const prevHadAny = Boolean(r.serviceId) || prevHadExtras;
      const nextSum = sumOf([nextPrimary, ...dedupExtras]);

      let nextGrossDec: Decimal;
      if (!prevHadAny || (!prevHadExtras && !nextHasExtras)) {
        nextGrossDec = nextPrimary ? nextSum : toDecimal(r.grossTotal);
      } else {
        const prevSum = sumOf([r.serviceId, ...r.extraServiceIds]);
        nextGrossDec = Decimal.max(0, toDecimal(r.grossTotal).plus(nextSum.minus(prevSum)));
      }
      const nextGross = nextGrossDec.isInteger()
        ? nextGrossDec.toFixed(0)
        : nextGrossDec.toFixed(2);
      const merged: MemoRowState = {
        ...r,
        serviceId: nextPrimary,
        extraServiceIds: dedupExtras,
        serviceRates: ratesFor(r.serviceRates, [nextPrimary, ...dedupExtras]),
        grossTotal: nextGross,
      };
      const calc = computeRow(merged);
      return {
        ...merged,
        amountPaid: isPaidStatus(merged.paymentStatus) ? calc.netPayable.toFixed(2) : merged.amountPaid,
      };
    },
    [services]
  );

  const addRow = useCallback(() => {
    const uid = nextUidRef.current++;
    const blank = makeBlankRow(uid);
    rowsRef.current = [...rowsRef.current, blank];
    setRows((prev) => [...prev, blank]);
    window.setTimeout(() => document.getElementById(`car-${uid}`)?.focus(), 10);
  }, [makeBlankRow]);

  const requestRemoveRow = (uid: number) => {
    const target = rowsRef.current.find((r) => r.uid === uid);
    if (!target) return;
    if (rowsRef.current.length <= 1 && !rowHasContent(target)) return;
    setRemoveTargetUid(uid);
  };

  const buildRemovalRowSnapshot = (target: MemoRowState) => {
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
    return {
      saleDate: saleDateRef.current,
      saleId: target.saleId,
      customerMobile: target.customerMobile.trim(),
      carName: target.carName.trim(),
      color: resolvedColor,
      carReg: target.carReg.trim(),
      serviceNames,
      staffNames,
      grossTotal: Number(calc.gross.toFixed(2)),
      discountAmount: Number(calc.discAmt.toFixed(2)),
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
    };
  };

  const handleRequestRemoveOtp = async (reason: string) => {
    const uid = removeTargetUid;
    if (uid === null) return { ok: false as const, error: "Row is no longer selected." };
    const target = rowsRef.current.find((r) => r.uid === uid);
    if (!target) return { ok: false as const, error: "Row is no longer on the sheet." };
    const snap = buildRemovalRowSnapshot(target);
    try {
      const resp = await fetch("/api/sales/removed/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...snap,
          sheetKey: sheet.rev(target.key) === null ? null : target.key,
          reason,
        }),
      });
      const data = (await resp.json().catch(() => null)) as
        | { ok: true; otpId: number; maskedTo: string; expiresInSeconds: number }
        | { ok: false; error?: string }
        | null;
      if (!resp.ok || !data || !data.ok) {
        return {
          ok: false as const,
          error: (data && !data.ok && data.error) || "Could not send verification email. Try again.",
        };
      }
      return data;
    } catch {
      return {
        ok: false as const,
        error: "Could not reach server to send verification code. Check connection.",
      };
    }
  };

  const handleConfirmRemoveRow = async (
    reason: string,
    otp?: { otpId: number; otpCode: string }
  ): Promise<string | null> => {
    const uid = removeTargetUid;
    if (uid === null || removingRow) return null;
    setRemovingRow(true);
    try {
      clearRowTimer(uid);
      dirtyUidsRef.current.delete(uid);
      const initial = rowsRef.current.find((r) => r.uid === uid);
      if (!initial) {
        setRemoveTargetUid(null);
        return null;
      }
      const needsSheetLock =
        initial.saleId !== null || sheet.rev(initial.key) !== null || rowHasContent(initial);
      if (needsSheetLock && drainingPromiseRef.current) {
        await drainingPromiseRef.current;
      }
      const target = rowsRef.current.find((r) => r.uid === uid);
      if (!target) {
        setRemoveTargetUid(null);
        return null;
      }

      const snap = buildRemovalRowSnapshot(target);
      const removeOnServer = async () => {
        const rev = sheet.rev(target.key);
        const resp = await fetch("/api/sales/removed", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...snap,
            memoId: null,
            sheetKey: rev === null ? null : target.key,
            sheetRev: rev,
            reason,
            otpId: otp?.otpId ?? null,
            otpCode: otp?.otpCode ?? null,
          }),
        });
        const result = (await resp.json()) as { ok: boolean; error?: string; nextMemoId?: number };
        if (result.ok) sheet.forget(target.key);
        return result;
      };
      let res: { ok: boolean; error?: string; nextMemoId?: number } | null;
      if (needsSheetLock) {
        shareRows();
        res = await sheet.act(removeOnServer).catch(() => null);
      } else {
        res = await removeOnServer().catch(() => null);
      }

      if (!res?.ok) {
        const msg = res
          ? (res.error ?? "Could not remove row.")
          : "Could not reach server to log removal. Check connection.";
        if (otp) {
          return msg;
        }
        toast(msg, "error");
        void sheet.poll();
        return null;
      }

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
        setDirty(remaining.some(rowHasContent));
      }

      setRemoveTargetUid(null);
      toast(
        otp
          ? "Code verified — entry removed and saved under Reports → Removed Data."
          : "Entry removed and saved under Reports → Removed Data.",
        "success"
      );
      return null;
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

  const showService = (saved: ServiceOption) =>
    setServiceEdits((prev) => ({
      base: savedServices,
      edits: [
        ...(prev.base === savedServices ? prev.edits.filter((s) => s.serviceId !== saved.serviceId) : []),
        saved,
      ],
    }));

  /** A new service goes on the row it was added from; a new price applies to that row only. */
  const handleServiceSaved = (saved: ServiceOption) => {
    if (!serviceDialog) return;
    const { uid, service: before, asExtra } = serviceDialog;
    const id = String(saved.serviceId);
    setServiceDialog(null);
    showService(saved);
    const list = [...services.filter((s) => s.serviceId !== saved.serviceId), saved];

    if (before && !toDecimal(before.serviceCharge).eq(saved.serviceCharge)) {
      // Keep the prior price on other open rows that already use this service so their bills and pills stay consistent
      commitRows((prev) =>
        prev.map((other) => {
          if (other.uid === uid) return other;
          const uses = other.serviceId === id || other.extraServiceIds.includes(id);
          if (!uses || id in other.serviceRates) return other;
          return {
            ...other,
            serviceRates: { ...other.serviceRates, [id]: before.serviceCharge },
          };
        })
      );
    }

    if (!before) {
      updateRow(
        uid,
        (r) =>
          asExtra && r.serviceId
            ? applyServicesChange(r, r.serviceId, [...r.extraServiceIds, id], list)
            : applyServicesChange(r, id, r.extraServiceIds, list),
        { syncImmediate: true }
      );
      return;
    }

    const target = rowsRef.current.find((r) => r.uid === uid);
    if (!target) return;
    const isOnRow = target.serviceId === id || target.extraServiceIds.includes(id);
    if (!isOnRow || serviceCharge(target, id, [before]).eq(saved.serviceCharge)) return;

    updateRow(
      uid,
      (r) => {
        const isOnly = r.extraServiceIds.length === 0;
        const gross = isOnly
          ? toDecimal(saved.serviceCharge)
          : Decimal.max(0, toDecimal(r.grossTotal).minus(serviceCharge(r, id, [before])).plus(saved.serviceCharge));
        const merged = {
          ...r,
          serviceRates: ratesFor(r.serviceRates, [r.serviceId, ...r.extraServiceIds].filter((other) => other !== id)),
          grossTotal: gross.isInteger() ? gross.toFixed(0) : gross.toFixed(2),
        };
        return {
          ...merged,
          amountPaid: isPaidStatus(r.paymentStatus) ? computeRow(merged).netPayable.toFixed(2) : r.amountPaid,
        };
      },
      { syncImmediate: true }
    );
  };

  /** Puts what was changed on the invoice back on its row. Returns what is wrong, or null. */
  const applyBill = async (uid: number, bill: BillChanges): Promise<string | null> => {
    const rates = new Map<string, Decimal>();
    for (const line of bill.lines ?? []) {
      const name = line.name.trim();
      let id = services.find((s) => s.serviceName.trim().toLowerCase() === name.toLowerCase())?.serviceId;
      if (id === undefined) {
        const added = await createServiceAction({ serviceName: name, serviceCharge: Number(line.amount) });
        if (!added.ok) return added.error;
        id = added.serviceId;
        showService({ serviceId: id, serviceName: name, serviceCharge: line.amount });
      }
      rates.set(String(id), (rates.get(String(id)) ?? new Decimal(0)).plus(line.amount));
    }
    if (!rowsRef.current.some((r) => r.uid === uid)) return "This row was removed or closed on another device.";
    const ids = [...rates.keys()];
    updateRow(
      uid,
      (r) => ({
        ...r,
        customerMobile: bill.customerMobile,
        carName: bill.carName,
        ...colorFields(bill.color),
        carReg: bill.carReg,
        ...(bill.lines && {
          serviceId: ids[0]!,
          extraServiceIds: ids.slice(1),
          serviceRates: Object.fromEntries([...rates].map(([id, rate]) => [id, rate.toFixed(2)])),
          grossTotal: [...rates.values()].reduce((sum, rate) => sum.plus(rate), new Decimal(0)).toFixed(2),
        }),
        discountAmount: bill.discountAmount,
        amountPaid: bill.amountPaid,
        paymentStatus: bill.paymentStatus,
        accountHolder: bill.accountHolder ?? r.accountHolder,
        dueReference: bill.dueReference ?? r.dueReference,
      }),
      { syncImmediate: true }
    );
    return null;
  };

  const handleGrossOrDiscountChange = (
    uid: number,
    patch: Partial<Pick<MemoRowState, "grossTotal" | "discountAmount">>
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
      const bill = await readDueBill(file);
      updateRow(uid, (r) => ({ ...r, dueBillImage: bill }));
      toast("Due bill uploaded.", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not read the bill.", "error");
    }
  };

  const totals = useMemo(() => {
    let gross = new Decimal(0);
    let discount = new Decimal(0);
    let paid = new Decimal(0);
    let due = new Decimal(0);
    let serviceCount = 0;
    let liveCount = 0;
    let uncountedCount = 0;
    let uncountedPaid = new Decimal(0);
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
      else if (isPaidStatus(r.paymentStatus) && missingToCount(r)) {
        uncountedCount += 1;
        uncountedPaid = uncountedPaid.plus(c.paid);
      }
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
      uncountedCount,
      uncountedPaid,
      incompleteDueCount,
      incompleteAccountCount,
      byChannel,
      accountByHolder,
    };
  }, [rows]);

  const activeDueCollections =
    saleDate === todayDate && todayDueCollections && todayDueCollections.items.length > 0
      ? todayDueCollections
      : null;
  const dueAddedTotal = activeDueCollections
    ? toDecimal(activeDueCollections.totalAmount)
    : new Decimal(0);
  const combinedRegisterTotal = totals.paid.plus(dueAddedTotal);
  // Today = sales not on this sheet + this sheet (while it is dated today); profit matches the Dashboard.
  const todaySalesTotal = toDecimal(today?.otherSales).plus(saleDate === todayDate ? totals.paid : 0);
  const todaySalaries = toDecimal(today?.salaries);
  const todayExpensesTotal = toDecimal(today?.expenses).plus(todaySalaries);
  const todayNetProfit = todaySalesTotal.plus(toDecimal(today?.duesReceived)).minus(todayExpensesTotal);
  const combinedAccountTotal = totals.byChannel.account.plus(activeDueCollections?.byChannel.account ?? 0);
  const accountByHolder = ACCOUNT_PAY_HOLDERS.map((holder) => ({
    holder,
    amount: (activeDueCollections?.items ?? [])
      .filter((item) => item.accountHolder === holder)
      .reduce((sum, item) => sum.plus(item.amount), totals.accountByHolder[holder]),
  })).filter(({ amount }) => amount.gt(0));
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
    if (filledRows.length === 0) {
      setInvalidKeys(new Set());
      toast("There is no car to save: this sheet is empty and already closed. You can sign out.", "info");
      return;
    }
    const bad = new Set<string>();
    let firstInvalidId: string | null = null;
    let missingDueRequirements = false;
    let missingAccountHolder = false;
    const markBad = (key: string, elementId: string) => {
      bad.add(key);
      if (!firstInvalidId) firstInvalidId = elementId;
    };

    if (!saleDate) markBad("saleDate", "sale-date");

    for (const r of filledRows) {
      if (!r.carName.trim()) markBad(`${r.uid}:carName`, `car-${r.uid}`);
      const resolvedColor = r.isCustomColor ? r.customColor.trim() : r.color.trim();
      if (!resolvedColor) markBad(`${r.uid}:color`, `color-${r.uid}`);
      if (!r.staffId) markBad(`${r.uid}:staffId`, `staff-${r.uid}`);
      if (r.customerMobile !== "01" && !/^01\d{9}$/.test(r.customerMobile)) {
        markBad(`${r.uid}:customerMobile`, `mobile-${r.uid}`);
      }
      if (!r.serviceId) markBad(`${r.uid}:serviceId`, `svc-${r.uid}`);
      const rawGross = toDecimal(r.grossTotal);
      if (rawGross.lt(0) || r.grossTotal.trim() === "") {
        markBad(`${r.uid}:grossTotal`, `gross-${r.uid}`);
      }
      const rawDisc = toDecimal(r.discountAmount);
      if (rawDisc.lt(0) || rawDisc.gt(rawGross)) {
        markBad(`${r.uid}:discountAmount`, `disc-${r.uid}`);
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
            : "Complete all highlighted required fields — select a staff member, vehicle, color, and service on every row (mobile must be 11 digits starting with 01 or left as 01; discount cannot exceed the total; paid cannot exceed net payable).",
        "error"
      );
      return;
    }
    setConfirmOpen(true);
  }, [filledRows, saleDate, toast]);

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
      const latestRows = rowsRef.current.filter(rowHasContent);
      const emptyRows = rowsRef.current.filter((r) => !rowHasContent(r) && sheet.rev(r.key) !== null);
      const latestDate = saleDateRef.current;
      const shown = JSON.stringify([latestDate, rowsRef.current.map(sharedData)]);
      const openMemoIds = latestRows.map((r) => r.memoId).filter((id): id is number => id !== null);
      const payload = () => ({
        saleDate: latestDate,
        openMemoIds,
        emptyRows: emptyRows.map((r) => ({ sheetKey: r.key, sheetRev: sheet.rev(r.key) })),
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
            serviceRates: r.serviceRates,
            grossTotal: Number(toDecimal(r.grossTotal).toFixed(2)),
            discountAmount: Number(toDecimal(r.discountAmount).toFixed(2)),
            amountPaid: Number(toDecimal(r.amountPaid).toFixed(2)),
            paymentStatus: r.paymentStatus,
            accountHolder:
              r.paymentStatus === "account" && isAccountPayHolder(r.accountHolder)
                ? r.accountHolder
                : null,
            dueReference:
              r.paymentStatus === "due" && isDueReference(r.dueReference) ? r.dueReference : null,
            dueBillImage: r.paymentStatus === "due" && r.dueBillImage ? r.dueBillImage : null,
            sheetKey: sheet.rev(r.key) === null ? null : r.key,
            sheetRev: sheet.rev(r.key),
          };
        }),
      });

      shareRows();
      let res: Awaited<ReturnType<typeof createSaleMemoAction>> | null;
      const abortFinalize = () => {
        finalizingRef.current = false;
        for (const r of rowsRef.current) {
          if (isPaidStatus(r.paymentStatus) && r.saleId === null && buildValidatedRowPayload(r)) {
            syncRowNow(r.uid);
          }
        }
      };
      try {
        res = await sheet.act(async () =>
          JSON.stringify([saleDateRef.current, rowsRef.current.map(sharedData)]) === shown
            ? createSaleMemoAction(payload())
            : { ok: false, error: "The sheet was just changed on another device. Check the rows, then save again." }
        );
      } catch (err) {
        abortFinalize();
        throw err;
      }
      if (!res?.ok) {
        abortFinalize();
        if (!res) throw new Error("The sheet could not be sent.");
        toast(res.error, "error");
        void sheet.poll();
        return;
      }

      sheet.close();
      clearCounterSheetDraft();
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
      return latestDate === todayDate
        ? "/sales?tab=today"
        : `/sales?tab=range&start=${latestDate}&end=${latestDate}`;
    });
  };

  const changeDate = (nextDate: string) => {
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
        if (r.saleId !== null) syncRowNow(r.uid);
      }
    }
  };

  return (
    <div className="space-y-4">
      <SheetDateNotice
        date={saleDate}
        today={todayDate}
        hasCounted={totals.liveCount > 0}
        onUseToday={() => changeDate(todayDate)}
      />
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
              onChange={changeDate}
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
                <th className="w-60">Vehicle · Color · Reg</th>
                <th className="w-44">Staff &amp; Mobile *</th>
                <th className="w-60">Service *</th>
                <th className="w-32 text-right">Total &amp; Disc ৳</th>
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

                      {/* Col 2: Car Name + Color / Reg paired */}
                      <td className="align-top">
                        <div className="max-lg:min-w-[12rem] space-y-1.5">
                          <div>
                            <label htmlFor={`car-${row.uid}`} className="sr-only">
                              Row {rowNum} Car Name
                            </label>
                            <PremiumCombobox
                              id={`car-${row.uid}`}
                              value={row.carName}
                              options={carOptions}
                              placeholder="Vehicle name (e.g. Noah)"
                              leadingPlaceholder={
                                <Car
                                  className="h-3.5 w-3.5"
                                  style={{ color: "var(--fg-muted)" }}
                                  aria-hidden="true"
                                />
                              }
                              leadingSelected={(val) => <StaffAvatar name={val} />}
                              invalid={invalidKeys.has(`${row.uid}:carName`)}
                              minMenuWidth={220}
                              listboxLabel="Saved Vehicles"
                              onChange={(nextCar) =>
                                updateRow(row.uid, (r) => ({ ...r, carName: nextCar }))
                              }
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

                      {/* Col 3: Staff + 11-digit BD Mobile */}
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
                              placeholder="Select staff *"
                              leadingPlaceholder={
                                <Users
                                  className="h-3.5 w-3.5"
                                  style={{ color: "var(--fg-muted)" }}
                                  aria-hidden="true"
                                />
                              }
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
                          onEditOption={(id) =>
                            setServiceDialog({
                              uid: row.uid,
                              service: services.find((s) => String(s.serviceId) === id) ?? null,
                              name: "",
                              asExtra: false,
                            })
                          }
                          onAddOption={(name) =>
                            setServiceDialog({ uid: row.uid, service: null, name, asExtra: false })
                          }
                          addLabel="Add new service"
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

                      {/* Col 5: Gross Total + Discount in taka */}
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
                              Disc ৳
                            </label>
                            <input
                              id={`disc-${row.uid}`}
                              type="number"
                              min="0"
                              step="0.01"
                              value={row.discountAmount}
                              aria-invalid={invalidKeys.has(`${row.uid}:discountAmount`) || undefined}
                              onChange={(e) =>
                                handleGrossOrDiscountChange(row.uid, {
                                  discountAmount: e.target.value,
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
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="min-w-0">
                              {row.syncState === "error" &&
                              (isPaidStatus(row.paymentStatus) ? buildValidatedRowPayload(row) : row.saleId !== null) ? (
                                <span
                                  className="text-[11px] font-semibold leading-tight block"
                                  style={{ color: "var(--danger-fg)" }}
                                >
                                  Not saved yet, retrying
                                </span>
                              ) : isPaidStatus(row.paymentStatus) ? (
                                row.syncState === "syncing" ? (
                                  <span
                                    className="text-[11px] font-medium"
                                    style={{ color: "var(--fg-muted)" }}
                                  >
                                    Counting...
                                  </span>
                                ) : missingToCount(row) ? (
                                  <span
                                    className="text-[11px] font-semibold leading-tight block"
                                    style={{ color: "var(--danger-fg)" }}
                                  >
                                    {row.saleId === null ? "Not counted" : "Change not saved"}: add {missingToCount(row)}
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
                                    style={{ color: "var(--fg-muted)" }}
                                  >
                                    Counting...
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
                                disabled={rows.length <= 1 && !rowHasContent(row)}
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
                                            (r) => {
                                              if (!r.staffId) {
                                                return {
                                                  ...r,
                                                  staffId: nextId,
                                                  extraStaffIds: r.extraStaffIds.filter((id) => id !== nextId),
                                                };
                                              }
                                              return r.staffId === nextId || r.extraStaffIds.includes(nextId)
                                                ? r
                                                : { ...r, extraStaffIds: [...r.extraStaffIds, nextId] };
                                            },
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
                                    className="inline-flex items-center gap-0.5 rounded-full border pl-2.5 pr-1 py-0.5 text-xs font-semibold"
                                    style={{
                                      backgroundColor: "var(--gold-soft)",
                                      borderColor: "var(--border-strong)",
                                      color: "var(--gold-text)",
                                    }}
                                  >
                                    <span className="mr-0.5">
                                      {label} ({formatTaka(row.serviceRates[extraId] ?? svc.serviceCharge)})
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setServiceDialog({
                                          uid: row.uid,
                                          service: svc,
                                          name: "",
                                          asExtra: true,
                                        })
                                      }
                                      aria-label={`Edit ${label} on row ${rowNum}`}
                                      title="Edit name and price"
                                      className="inline-flex items-center justify-center rounded-full h-6 w-6 hover:opacity-75 cursor-pointer"
                                      style={{ color: "var(--gold-text)" }}
                                    >
                                      <Pencil className="h-3 w-3" />
                                    </button>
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
                                      className="inline-flex items-center justify-center rounded-full h-6 w-6 hover:opacity-75 cursor-pointer"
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
                                    <button
                                      id={`addsvc-${row.uid}`}
                                      type="button"
                                      onClick={() =>
                                        setServiceDialog({ uid: row.uid, service: null, name: "", asExtra: true })
                                      }
                                      className="inline-flex items-center gap-1 rounded-[7px] border px-2.5 h-7 text-xs font-semibold cursor-pointer hover:opacity-85 transition-opacity"
                                      style={{
                                        borderColor: "var(--border-strong)",
                                        color: "var(--gold-text)",
                                        backgroundColor: "var(--bg-surface)",
                                      }}
                                    >
                                      <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                      <span>Add new service</span>
                                    </button>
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
                                      minMenuWidth={320}
                                      onChange={(nextSvc) => {
                                        if (!nextSvc) return;
                                        addExtraService(row.uid, nextSvc);
                                      }}
                                      onEditOption={(id) =>
                                        setServiceDialog({
                                          uid: row.uid,
                                          service: services.find((s) => String(s.serviceId) === id) ?? null,
                                          name: "",
                                          asExtra: true,
                                        })
                                      }
                                      onAddOption={(name) =>
                                        setServiceDialog({ uid: row.uid, service: null, name, asExtra: true })
                                      }
                                      addLabel="Add new service"
                                    />
                                  </>
                                );
                              })()}
                            </div>
                          </div>
                        </td>
                      </tr>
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
                                Due Bill (photo or PDF) *:
                              </span>
                              <input
                                id={`duebill-input-${row.uid}`}
                                type="file"
                                accept="image/*,application/pdf"
                                aria-label={`Row ${rowNum} Due Bill Photo or PDF`}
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
                                {isValidDueBillImage(row.dueBillImage) ? "Change Bill" : "Upload / Camera"}
                              </button>

                              {isValidDueBillImage(row.dueBillImage) ? (
                                <div className="inline-flex items-center gap-1.5 ml-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      isPdfBill(row.dueBillImage)
                                        ? openPdfBill(row.dueBillImage)
                                        : setPreviewBillImage(row.dueBillImage)
                                    }
                                    className="inline-flex items-center gap-1.5 rounded-md border pl-1 pr-2 py-0.5 text-xs font-semibold cursor-pointer"
                                    style={{
                                      backgroundColor: "var(--success-soft)",
                                      borderColor: "var(--status-cash-bd)",
                                      color: "var(--success-fg)",
                                    }}
                                  >
                                    {isPdfBill(row.dueBillImage) ? (
                                      <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
                                    ) : (
                                      /* eslint-disable-next-line @next/next/no-img-element */
                                      <img
                                        src={row.dueBillImage}
                                        alt=""
                                        className="h-5 w-5 rounded-[4px] object-cover border border-black/15 shrink-0"
                                      />
                                    )}
                                    <Eye className="h-3.5 w-3.5" />
                                    {isPdfBill(row.dueBillImage) ? "View PDF" : "View Bill"}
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
                                updateRow(row.uid, (r) => ({
                                  ...r,
                                  carName: hint.carName,
                                  carReg: hint.carReg,
                                  ...colorFields(hint.color),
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
                {combinedAccountTotal.gt(0) ? (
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
                    <strong className="text-white">{formatTaka(combinedAccountTotal)}</strong>
                    {accountByHolder.length > 0 ? (
                      <span className="text-[11px] text-[#93c5fd]">
                        ({accountByHolder.map((h) => `${h.holder}: ${formatTaka(h.amount)}`).join(", ")})
                      </span>
                    ) : null}
                  </span>
                ) : null}
              </div>
              {totals.uncountedCount > 0 ? (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#FCA5A5]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {totals.uncountedCount} paid car{totals.uncountedCount === 1 ? "" : "s"} ({formatTaka(totals.uncountedPaid)}) not on Dashboard yet: see the red note on the row
                </span>
              ) : null}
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

            {today ? (
              <div
                className="flex flex-wrap items-center gap-6 sm:pl-5 sm:border-l border-[#2a2d34]"
                title="Net Profit = Sales + Dues Collected − Expenses − Salaries (same as Dashboard)"
              >
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--rail-muted)" }}>
                    Today&apos;s Total Sales
                  </div>
                  <div className="num text-sm font-bold text-white">{formatTaka(todaySalesTotal)}</div>
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--rail-muted)" }}>
                    Today&apos;s Total Expenses
                  </div>
                  <div className="num text-sm font-bold text-[#D5D3CB]">{formatTaka(todayExpensesTotal)}</div>
                  {todaySalaries.gt(0) ? (
                    <div className="num text-[10.5px] text-[#A29F96]">incl. salaries {formatTaka(todaySalaries)}</div>
                  ) : null}
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--gold-fill)" }}>
                    Today&apos;s Net Profit
                  </div>
                  <div
                    className="num text-sm font-bold"
                    style={{ color: todayNetProfit.lt(0) ? "#FCA5A5" : "#F5CA4C" }}
                  >
                    {formatTaka(todayNetProfit)}
                  </div>
                </div>
              </div>
            ) : null}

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
          <DueCollectionsTable items={activeDueCollections.items} />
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
        const needsEmailOtp = Boolean(
          requireRemovalOtp && target && (target.saleId !== null || rowHasContent(target))
        );
        return (
          <RemoveReasonDialog
            open={target !== null}
            title={`Remove Row ${targetIndex + 1} from Counter Sheet?`}
            summary={targetSummary}
            confirmLabel="Remove Row"
            pending={removingRow}
            otpMode={needsEmailOtp ? { requestCode: handleRequestRemoveOtp } : undefined}
            onConfirm={handleConfirmRemoveRow}
            onCancel={() => setRemoveTargetUid(null)}
          />
        );
      })()}

      {billPrint ? (
        <SaleBillPrintModal
          initialMode={billPrint.mode}
          initialRowUid={billPrint.rowUid}
          memoId={displayMemoId}
          saleDate={saleDate}
          rows={billSourceRows}
          onSave={applyBill}
          onClose={closeBillPrint}
        />
      ) : null}

      {serviceDialog ? (
        <ServiceDialog
          service={serviceDialog.service}
          initialName={serviceDialog.name}
          onSaved={handleServiceSaved}
          onClose={() => setServiceDialog(null)}
        />
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        variant="primary"
        title={
          filledRows.length > 1
            ? `Save ${filledRows.length} Sale Memos (${memoRangeLabel})?`
            : `Save Sale Memo #${displayMemoId}?`
        }
        description={`This will record ${filledRows.length} car row${filledRows.length === 1 ? "" : "s"} (${
          totals.serviceCount || filledRows.length
        } service${(totals.serviceCount || filledRows.length) === 1 ? "" : "s"})${
          totals.liveCount > 0 ? ` — ${totals.liveCount} already counted live —` : ""
        } dated ${saleDate}${filledRows.length > 1 ? " (1 unique memo per sale)" : ""}, collecting ${formatTaka(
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
