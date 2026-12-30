import { CAR_COLORS, isDueReference } from "@/lib/constants";

/** A due bill: a photo, or a PDF (its content starts with %PDF, which is JVBER in base64). */
export const DUE_BILL_IMAGE_RE =
  /^data:(?:image\/(?:jpeg|jpg|png|webp);base64,|application\/pdf;base64,JVBER)[A-Za-z0-9+/=]+$/;

export function isValidDueBillImage(value: unknown): value is string {
  return typeof value === "string" && DUE_BILL_IMAGE_RE.test(value.trim());
}

export const COUNTER_SHEET_STORAGE_KEY = "kac-daily-counter-sheet-v1";
export const COUNTER_SHEET_EVENT = "kac-counter-sheet-change";

/** A colour as the sheet holds it: one of the presets, or typed in. */
export function colorFields(raw: string): { color: string; customColor: string; isCustomColor: boolean } {
  const name = raw.trim();
  const preset = CAR_COLORS.find((c) => c.value === name.toLowerCase());
  return preset || !name
    ? { color: preset?.value ?? "", customColor: "", isCustomColor: false }
    : { color: "", customColor: name, isCustomColor: true };
}

export interface CounterSheetDraftRow {
  uid: number;
  key: string;
  rev: number | null;
  saleId: number | null;
  memoId?: number | null;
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
  paymentStatus: string;
  dueReference: string;
  dueBillImage: string;
  accountHolder: string;
  /** Prices agreed for this car only, by service id. */
  serviceRates: Record<string, string>;
}

export interface CounterSheetDraft {
  version: 1;
  saleDate: string;
  activeMemoId: number | null;
  rows: CounterSheetDraftRow[];
}

export interface CounterSheetStatus {
  hasUnconfirmed: boolean;
  rowCount: number;
  liveCount: number;
  incompleteDueCount: number;
}

export const EMPTY_COUNTER_SHEET_STATUS: CounterSheetStatus = Object.freeze({
  hasUnconfirmed: false,
  rowCount: 0,
  liveCount: 0,
  incompleteDueCount: 0,
});

/**
 * Whether anything was entered on the row. A row without it is not a car: closing the sheet skips it and
 * it never blocks signing out. Once a row has content, selecting a staff member is mandatory before saving.
 */
export function rowHasContent(r: Partial<CounterSheetDraftRow>): boolean {
  const mobile = r.customerMobile?.trim() ?? "";
  return (
    Boolean(r.saleId) ||
    [r.carName, r.color, r.customColor, r.carReg, r.serviceId].some((value) => Boolean(value?.trim())) ||
    Boolean(r.extraServiceIds?.length) ||
    (mobile !== "" && mobile !== "01") ||
    Number(r.grossTotal) > 0 ||
    (r.paymentStatus ?? "unpaid") !== "unpaid"
  );
}

function parseCounterSheetRaw(raw: string | null): CounterSheetStatus {
  if (!raw) return EMPTY_COUNTER_SHEET_STATUS;
  try {
    const parsed = JSON.parse(raw) as Partial<CounterSheetDraft>;
    if (parsed?.version !== 1 || !Array.isArray(parsed.rows) || parsed.rows.length === 0) {
      return EMPTY_COUNTER_SHEET_STATUS;
    }
    const meaningfulRows = parsed.rows.filter((r) => rowHasContent(r));
    if (meaningfulRows.length === 0) return EMPTY_COUNTER_SHEET_STATUS;

    let liveCount = 0;
    let incompleteDueCount = 0;
    for (const r of parsed.rows) {
      if (typeof r.saleId === "number" && r.saleId > 0) liveCount += 1;
      if (
        r.paymentStatus === "due" &&
        (!isDueReference(r.dueReference) || !isValidDueBillImage(r.dueBillImage))
      ) {
        incompleteDueCount += 1;
      }
    }

    return Object.freeze({
      hasUnconfirmed: true,
      rowCount: meaningfulRows.length,
      liveCount,
      incompleteDueCount,
    });
  } catch {
    return EMPTY_COUNTER_SHEET_STATUS;
  }
}

let cachedRaw: string | null | undefined = undefined;
let cachedStatus: CounterSheetStatus = EMPTY_COUNTER_SHEET_STATUS;

export function getCounterSheetSnapshot(): CounterSheetStatus {
  if (typeof window === "undefined") return EMPTY_COUNTER_SHEET_STATUS;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(COUNTER_SHEET_STORAGE_KEY);
  } catch {
    return EMPTY_COUNTER_SHEET_STATUS;
  }
  if (raw === cachedRaw) return cachedStatus;
  cachedRaw = raw;
  cachedStatus = parseCounterSheetRaw(raw);
  return cachedStatus;
}

export function getServerCounterSheetSnapshot(): CounterSheetStatus {
  return EMPTY_COUNTER_SHEET_STATUS;
}

export function subscribeCounterSheet(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === COUNTER_SHEET_STORAGE_KEY) {
      onStoreChange();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(COUNTER_SHEET_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(COUNTER_SHEET_EVENT, onStoreChange);
  };
}

function notifyCounterSheetChange(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(COUNTER_SHEET_EVENT));
  }
}

export function writeCounterSheetDraft(draft: CounterSheetDraft): void {
  try {
    window.localStorage.setItem(COUNTER_SHEET_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // ignore storage quota failure
  }
  notifyCounterSheetChange();
}

export function clearCounterSheetDraft(): void {
  try {
    window.localStorage.removeItem(COUNTER_SHEET_STORAGE_KEY);
  } catch {
    // ignore storage failure
  }
  notifyCounterSheetChange();
}

/**
 * Removes a deleted live-counted sale from the locally cached counter sheet
 * so deleting a row from Sales Ledger does not leave a stale logout lock.
 */
export function pruneDeletedSaleFromCounterSheet(saleId: number): void {
  if (typeof window === "undefined" || !Number.isInteger(saleId) || saleId <= 0) return;
  try {
    const raw = window.localStorage.getItem(COUNTER_SHEET_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<CounterSheetDraft>;
    if (parsed?.version !== 1 || !Array.isArray(parsed.rows)) return;
    const remaining = parsed.rows.filter((r) => r.saleId !== saleId);
    if (remaining.length === parsed.rows.length) return;
    if (!remaining.some(rowHasContent)) {
      window.localStorage.removeItem(COUNTER_SHEET_STORAGE_KEY);
    } else {
      const stillHasLive = remaining.some((r) => typeof r.saleId === "number" && r.saleId > 0);
      window.localStorage.setItem(
        COUNTER_SHEET_STORAGE_KEY,
        JSON.stringify({
          ...parsed,
          activeMemoId: stillHasLive ? parsed.activeMemoId ?? null : null,
          rows: remaining,
        })
      );
    }
    notifyCounterSheetChange();
  } catch {
    // ignore malformed draft
  }
}
