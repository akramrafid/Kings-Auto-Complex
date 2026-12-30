import Decimal from "decimal.js";
import {
  isAccountPayHolder,
  isDueReference,
  SHOP_INFO,
  type AccountPayHolder,
  type DueReference,
  type PaymentStatus,
} from "@/lib/constants";
import { toDecimal } from "@/lib/money";

/** What an invoice shows, and which of its edits belong to the sale. The screen is `sale-bill-print-modal.tsx`. */

export interface BillSourceService {
  name: string;
  rate: string;
}

export interface BillSourceRow {
  uid: number;
  rowNum: number;
  memoId?: number;
  carName: string;
  color: string;
  carReg: string;
  customerMobile: string;
  services: BillSourceService[];
  grossTotal: string;
  discountAmount: string;
  amountPaid: string;
  paymentStatus: PaymentStatus;
  accountHolder?: string;
  dueReference: string;
  /** Collected on the Dues page since the sale. */
  duesCollected?: string;
}

export type BillPrintMode = "customer" | "whole";

export interface EditableLineItem {
  id: number;
  description: string;
  sublabel: string;
  qty: string;
  rate: string;
}

export interface EditableBillDraft {
  companyName: string;
  companyBangla: string;
  companyAddressLine1: string;
  companyAddressLine2: string;
  /** One of INVOICE_CREATORS once chosen. Printed, not saved. */
  createdBy: string;
  documentTitle: string;
  saleDate: string;
  billTime: string;
  /** Null on the whole bill, which has `paymentLabel` and `referenceName` as free text instead. */
  paymentStatus: PaymentStatus | null;
  accountHolder: string;
  dueReference: string;
  paymentLabel: string;
  referenceName: string;
  customerName: string;
  customerMobile: string;
  customerAddress: string;
  vehicleName: string;
  vehicleColor: string;
  vehicleReg: string;
  odometer: string;
  items: EditableLineItem[];
  discountAmount: string;
  /** Null: paid in full, whatever the total becomes. */
  amountPaid: string | null;
  /** Paid on the Dues page: printed, never saved from here. */
  duesCollected: string;
  amountInWordsOverride: string | null;
  remarks: string;
  signoffHeadline: string;
  footerContact: string;
  customerSignLabel: string;
  authorizedSignLabel: string;
}

export const STATUS_DISPLAY: Record<PaymentStatus, string> = {
  cash: "Cash Paid",
  bkash: "bKash Paid",
  nagad: "Nagad Paid",
  card: "Card Paid",
  account: "Accounts Pay",
  due: "Due (Credit)",
  unpaid: "Unpaid",
};

export function formatStatusLabel(status: PaymentStatus, accountHolder?: string): string {
  if (status === "account" && accountHolder) {
    return `Accounts Pay (${accountHolder})`;
  }
  return STATUS_DISPLAY[status];
}

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES[n] ?? "";
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o ? `${TENS[t]} ${ONES[o]}` : (TENS[t] ?? "");
}

function threeDigitsToWords(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h && rem) return `${ONES[h]} Hundred ${twoDigitsToWords(rem)}`;
  if (h) return `${ONES[h]} Hundred`;
  return twoDigitsToWords(rem);
}

/** Converts a Taka amount into clean South Asian (Crore / Lakh / Thousand) words. */
function takaToWords(amount: Decimal): string {
  const safe = amount.isNegative() ? new Decimal(0) : amount.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const whole = Math.floor(safe.toNumber());
  const paisa = Math.round((safe.toNumber() - whole) * 100);

  if (whole === 0 && paisa === 0) return "Taka Zero Only";

  const parts: string[] = [];
  let rem = whole;
  const crore = Math.floor(rem / 10_000_000);
  rem %= 10_000_000;
  const lakh = Math.floor(rem / 100_000);
  rem %= 100_000;
  const thousand = Math.floor(rem / 1_000);
  rem %= 1_000;

  if (crore > 0) parts.push(`${threeDigitsToWords(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigitsToWords(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigitsToWords(thousand)} Thousand`);
  if (rem > 0) parts.push(threeDigitsToWords(rem));

  const mainText = parts.length > 0 ? `Taka ${parts.join(" ")}` : "Taka Zero";
  if (paisa > 0) {
    return `${mainText} and ${twoDigitsToWords(paisa)} Paisa Only`;
  }
  return `${mainText} Only`;
}

const isPaidStatus = (status: PaymentStatus) => status !== "unpaid" && status !== "due";

function titleCaseColor(raw: string): string {
  return raw
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function currentDhakaTimeLabel(): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Dhaka",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date());
}

function buildLineItemsForSingleCar(row: BillSourceRow): EditableLineItem[] {
  let idSeq = 1;
  const nextId = () => idSeq++;
  const grossDec = toDecimal(row.grossTotal);

  if (row.services.length === 0) {
    return [
      {
        id: nextId(),
        description: "Workshop Service",
        sublabel: "",
        qty: "1",
        rate: grossDec.toFixed(2),
      },
    ];
  }

  const catalogSum = row.services.reduce((acc, s) => acc.plus(toDecimal(s.rate)), new Decimal(0));
  const needsAdjust = !grossDec.eq(catalogSum);

  return row.services.map((svc, idx) => {
    let rate = toDecimal(svc.rate);
    if (needsAdjust) {
      if (row.services.length === 1) {
        rate = grossDec;
      } else if (catalogSum.gt(0)) {
        if (idx === row.services.length - 1) {
          const priorSum = row.services
            .slice(0, idx)
            .reduce(
              (acc, prev) =>
                acc.plus(
                  grossDec
                    .mul(toDecimal(prev.rate))
                    .div(catalogSum)
                    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
                ),
              new Decimal(0)
            );
          rate = grossDec.minus(priorSum);
        } else {
          rate = grossDec.mul(rate).div(catalogSum).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
        }
      } else if (idx === 0) {
        rate = grossDec;
      }
    }
    return {
      id: nextId(),
      description: svc.name,
      sublabel: "",
      qty: "1",
      rate: rate.toFixed(2),
    };
  });
}

/** The number on the bill: its memo, or the first and last memo of a whole sheet. */
export function billNumber(mode: BillPrintMode, rows: BillSourceRow[], uid: number | null, memoId: number): string {
  const row = rows.find((r) => r.uid === uid) ?? rows[0];
  if (mode === "customer" && row?.memoId) return `#${row.memoId}`;
  const memos = rows.map((r) => r.memoId).filter((id): id is number => typeof id === "number" && id > 0);
  const first = memos.length > 0 ? Math.min(...memos) : memoId;
  const last = memos.length > 0 ? Math.max(...memos) : memoId;
  return first === last ? `#${first}` : `#${first}–#${last}`;
}

export function buildDraftFromSource(
  mode: BillPrintMode,
  rows: BillSourceRow[],
  targetUid: number | null,
  saleDate: string
): EditableBillDraft {
  let idSeq = 1;
  const nextId = () => idSeq++;
  const activeRow = rows.find((r) => r.uid === targetUid) ?? rows[0];

  const base = {
    companyName: SHOP_INFO.name,
    companyBangla: SHOP_INFO.banglaName,
    companyAddressLine1: "Beside Kolka CNG Pump, Shagorika",
    companyAddressLine2: "P.C Road, Chattogram",
    createdBy: "",
    saleDate,
    billTime: currentDhakaTimeLabel(),
    customerName: "",
    customerAddress: "",
    odometer: "",
    amountInWordsOverride: null as string | null,
    remarks:
      "Please check your vehicle and personal belongings before leaving the workshop. Keep this invoice for service reference.",
    signoffHeadline: "Thank you for choosing Kings Auto Complex.",
    footerContact: `${SHOP_INFO.name} · ${SHOP_INFO.shortAddress}`,
    customerSignLabel: "Customer Signature",
    authorizedSignLabel: "Authorized Signature",
  };

  if (mode === "customer" && activeRow) {
    const net = toDecimal(activeRow.grossTotal).minus(toDecimal(activeRow.discountAmount));
    const isPaidInFull = isPaidStatus(activeRow.paymentStatus) && net.eq(toDecimal(activeRow.amountPaid));
    return {
      ...base,
      documentTitle: "Invoice",
      paymentStatus: activeRow.paymentStatus,
      accountHolder: activeRow.accountHolder ?? "",
      dueReference: activeRow.dueReference,
      paymentLabel: "",
      referenceName: "",
      customerMobile: activeRow.customerMobile === "01" ? "" : activeRow.customerMobile,
      vehicleName: activeRow.carName,
      vehicleColor: titleCaseColor(activeRow.color),
      vehicleReg: activeRow.carReg,
      items: buildLineItemsForSingleCar(activeRow),
      discountAmount: toDecimal(activeRow.discountAmount).toString(),
      duesCollected: toDecimal(activeRow.duesCollected).toFixed(2),
      amountPaid: isPaidInFull ? null : toDecimal(activeRow.amountPaid).toFixed(2),
    };
  }

  // Whole Bill mode: consolidate every car row on the counter sheet
  const items: EditableLineItem[] = [];
  let totalDiscountAmt = new Decimal(0);
  let totalPaid = new Decimal(0);

  for (const r of rows) {
    const g = toDecimal(r.grossTotal);
    totalDiscountAmt = totalDiscountAmt.plus(toDecimal(r.discountAmount));
    totalPaid = totalPaid.plus(toDecimal(r.amountPaid));

    const vehicleTag = [
      r.carName || `Vehicle #${r.rowNum}`,
      r.color ? `(${titleCaseColor(r.color)})` : "",
      r.carReg ? `· ${r.carReg}` : "",
    ]
      .filter(Boolean)
      .join(" ");
    const svcSummary =
      r.services.length > 0 ? r.services.map((s) => s.name).join(" + ") : "Workshop Service";
    const metaBits = [
      r.memoId ? `Memo #${r.memoId}` : "",
      vehicleTag,
      r.customerMobile && r.customerMobile !== "01" ? `Mob: ${r.customerMobile}` : "",
      formatStatusLabel(r.paymentStatus, r.accountHolder),
    ].filter(Boolean);

    items.push({
      id: nextId(),
      description: svcSummary,
      sublabel: metaBits.join(" · "),
      qty: "1",
      rate: g.toFixed(2),
    });
  }

  const uniqueStatuses = Array.from(
    new Set(rows.map((r) => formatStatusLabel(r.paymentStatus, r.accountHolder)))
  );
  const uniqueMobiles = Array.from(
    new Set(rows.map((r) => r.customerMobile).filter((m) => m && m !== "01"))
  );
  const uniqueVehicles = Array.from(new Set(rows.map((r) => r.carName).filter(Boolean)));
  const uniqueRegs = Array.from(new Set(rows.map((r) => r.carReg).filter(Boolean)));
  const uniqueRefs = Array.from(new Set(rows.map((r) => r.dueReference).filter(Boolean)));

  return {
    ...base,
    documentTitle: "Invoice",
    paymentStatus: null,
    accountHolder: "",
    dueReference: "",
    paymentLabel: uniqueStatuses.length === 1 ? uniqueStatuses[0]! : "Mixed Settlement",
    referenceName: uniqueRefs.join(", "),
    customerMobile: uniqueMobiles.join(", "),
    vehicleName:
      uniqueVehicles.length <= 2
        ? uniqueVehicles.join(", ")
        : `${uniqueVehicles.length} Vehicles (${uniqueVehicles.slice(0, 2).join(", ")}...)`,
    vehicleColor: rows.length === 1 ? titleCaseColor(rows[0]?.color ?? "") : `${rows.length} Vehicles`,
    vehicleReg: uniqueRegs.join(", "),
    items:
      items.length > 0
        ? items
        : [{ id: nextId(), description: "Workshop Service", sublabel: "", qty: "1", rate: "0.00" }],
    discountAmount: totalDiscountAmt.toString(),
    duesCollected: rows.reduce((sum, r) => sum.plus(toDecimal(r.duesCollected)), new Decimal(0)).toFixed(2),
    amountPaid: totalPaid.toFixed(2),
  };
}

export function billTotals(draft: Pick<EditableBillDraft, "items" | "discountAmount" | "amountPaid" | "duesCollected">) {
  const zero = new Decimal(0);
  const subtotal = draft.items
    .reduce((sum, item) => sum.plus(toDecimal(item.qty || "1").mul(toDecimal(item.rate || "0"))), zero)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const discountAmt = Decimal.min(subtotal, Decimal.max(zero, toDecimal(draft.discountAmount).toDecimalPlaces(2)));
  const netPayable = Decimal.max(zero, subtotal.minus(discountAmt));
  const paid = draft.amountPaid === null ? netPayable : Decimal.max(zero, toDecimal(draft.amountPaid));
  const collected = toDecimal(draft.duesCollected);
  const due = Decimal.max(zero, netPayable.minus(paid).minus(collected));
  return { subtotal, discountAmt, netPayable, paid, collected, due, autoWords: takaToWords(netPayable) };
}

export interface BillChanges {
  saleDate: string;
  customerMobile: string;
  carName: string;
  color: string;
  carReg: string;
  /** Null when no line was changed, so the sale keeps its services and total. */
  lines: Array<{ name: string; amount: string }> | null;
  discountAmount: string;
  amountPaid: string;
  paymentStatus: PaymentStatus;
  accountHolder: AccountPayHolder | null;
  dueReference: DueReference | null;
}

const linesOf = (items: EditableLineItem[]) =>
  items.map((item) => ({
    name: item.description.trim(),
    amount: toDecimal(item.qty || "1").mul(toDecimal(item.rate || "0")).toFixed(2),
  }));

/** The part of an invoice that belongs to the sale; name, address, mileage and notes are only printed. */
export function billChanges(draft: EditableBillDraft, row: BillSourceRow): BillChanges {
  const totals = billTotals(draft);
  const lines = linesOf(draft.items);
  const isSameLines = JSON.stringify(lines) === JSON.stringify(linesOf(buildLineItemsForSingleCar(row)));
  const status = draft.paymentStatus ?? row.paymentStatus;
  return {
    saleDate: draft.saleDate,
    customerMobile: draft.customerMobile.trim() || "01",
    carName: draft.vehicleName.trim(),
    // The invoice shows "pearl white" as "Pearl White"
    color: draft.vehicleColor === titleCaseColor(row.color) ? row.color : draft.vehicleColor.trim(),
    carReg: draft.vehicleReg.trim(),
    lines: isSameLines ? null : lines,
    discountAmount: totals.discountAmt.toFixed(2),
    amountPaid: totals.paid.toFixed(2),
    paymentStatus: status,
    accountHolder: status === "account" && isAccountPayHolder(draft.accountHolder) ? draft.accountHolder : null,
    dueReference: status === "due" && isDueReference(draft.dueReference) ? draft.dueReference : null,
  };
}

/** What stops these changes from being saved, or null. */
export function billError(changes: BillChanges, netPayable: Decimal): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(changes.saleDate)) return "Select a valid sale date.";
  if (changes.customerMobile !== "01" && !/^01\d{9}$/.test(changes.customerMobile)) {
    return "Enter the full 11-digit mobile number, or leave it empty.";
  }
  if (!changes.carName) return "Enter car name.";
  if (changes.lines?.some((line) => !line.name)) return "Every line on the invoice needs a service name.";
  if (changes.lines?.some((line) => toDecimal(line.amount).lt(0))) return "A line's amount cannot be negative.";
  if (toDecimal(changes.amountPaid).gt(netPayable)) {
    return "Amount paid can't be more than the bill's total after discount.";
  }
  if (changes.paymentStatus === "account" && !changes.accountHolder) {
    return "Select whose account received payment (Rafsun, Ikti, Karim, or Hamid).";
  }
  return null;
}

/** The row as it is once these changes are saved. */
export function withBillChanges(row: BillSourceRow, changes: BillChanges): BillSourceRow {
  return {
    ...row,
    customerMobile: changes.customerMobile,
    carName: changes.carName,
    color: changes.color,
    carReg: changes.carReg,
    ...(changes.lines && {
      services: changes.lines.map((line) => ({ name: line.name, rate: line.amount })),
      grossTotal: changes.lines.reduce((sum, line) => sum.plus(line.amount), new Decimal(0)).toFixed(2),
    }),
    discountAmount: changes.discountAmount,
    amountPaid: changes.amountPaid,
    paymentStatus: changes.paymentStatus,
    accountHolder: changes.accountHolder ?? "",
    dueReference: changes.dueReference ?? "",
  };
}
