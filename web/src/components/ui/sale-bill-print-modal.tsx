"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Decimal from "decimal.js";
import {
  Car,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Trash2,
  X,
} from "@/components/ui/icons";
import { SHOP_INFO, type PaymentStatus } from "@/lib/constants";
import { formatDateDisplay } from "@/lib/dates";
import { formatTaka, toDecimal } from "@/lib/money";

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
  staffNames: string[];
  services: BillSourceService[];
  grossTotal: string;
  discountPercent: string;
  amountPaid: string;
  paymentStatus: PaymentStatus;
  accountHolder?: string;
  dueReference: string;
}

export type BillPrintMode = "customer" | "whole";
export type BillPaperFormat = "a4" | "thermal";

interface EditableLineItem {
  id: number;
  description: string;
  sublabel: string;
  qty: string;
  rate: string;
}

interface EditableBillDraft {
  companyName: string;
  companyBangla: string;
  companyAddressLine1: string;
  companyAddressLine2: string;
  companyPhone: string;
  documentTitle: string;
  billNo: string;
  billDate: string;
  billTime: string;
  paymentLabel: string;
  referenceName: string;
  customerName: string;
  customerMobile: string;
  customerAddress: string;
  vehicleName: string;
  vehicleColor: string;
  vehicleReg: string;
  odometer: string;
  technician: string;
  items: EditableLineItem[];
  discountPercent: string;
  amountPaid: string;
  amountInWordsOverride: string | null;
  remarks: string;
  signoffHeadline: string;
  footerContact: string;
  customerSignLabel: string;
  authorizedSignLabel: string;
}

const STATUS_DISPLAY: Record<PaymentStatus, string> = {
  cash: "Cash Paid",
  bkash: "bKash Paid",
  nagad: "Nagad Paid",
  card: "Card Paid",
  account: "Accounts Pay",
  due: "Due (Credit)",
  unpaid: "Unpaid",
};

function formatStatusLabel(status: PaymentStatus, accountHolder?: string): string {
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
  const staffSub = row.staffNames.length > 0 ? `Served by ${row.staffNames.join(", ")}` : "";

  if (row.services.length === 0) {
    return [
      {
        id: nextId(),
        description: "Workshop Service",
        sublabel: staffSub,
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
      sublabel: idx === 0 ? staffSub : "",
      qty: "1",
      rate: rate.toFixed(2),
    };
  });
}

function buildDraftFromSource(
  mode: BillPrintMode,
  rows: BillSourceRow[],
  targetUid: number | null,
  memoId: number,
  saleDate: string
): EditableBillDraft {
  let idSeq = 1;
  const nextId = () => idSeq++;
  const activeRow = rows.find((r) => r.uid === targetUid) ?? rows[0];
  const allRowMemos = rows
    .map((r) => r.memoId)
    .filter((id): id is number => typeof id === "number" && id > 0);
  const minMemo = allRowMemos.length > 0 ? Math.min(...allRowMemos) : memoId;
  const maxMemo = allRowMemos.length > 0 ? Math.max(...allRowMemos) : memoId;
  const resolvedBillNo =
    mode === "customer" && activeRow?.memoId
      ? `#${activeRow.memoId}`
      : minMemo === maxMemo
        ? `#${minMemo}`
        : `#${minMemo}–#${maxMemo}`;

  const base = {
    companyName: SHOP_INFO.name,
    companyBangla: SHOP_INFO.banglaName,
    companyAddressLine1: "Beside Kolka CNG Pump, Shagorika",
    companyAddressLine2: "P.C Road, Chattogram",
    companyPhone: "",
    billNo: resolvedBillNo,
    billDate: formatDateDisplay(saleDate),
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
    return {
      ...base,
      documentTitle: "Invoice",
      paymentLabel: formatStatusLabel(activeRow.paymentStatus, activeRow.accountHolder),
      referenceName: activeRow.dueReference || "",
      customerMobile: activeRow.customerMobile === "01" ? "" : activeRow.customerMobile,
      vehicleName: activeRow.carName,
      vehicleColor: titleCaseColor(activeRow.color),
      vehicleReg: activeRow.carReg,
      technician: activeRow.staffNames.join(", "),
      items: buildLineItemsForSingleCar(activeRow),
      discountPercent: toDecimal(activeRow.discountPercent).gt(0)
        ? toDecimal(activeRow.discountPercent).toString()
        : "0",
      amountPaid: toDecimal(activeRow.amountPaid).toFixed(2),
    };
  }

  // Whole Bill mode: consolidate every car row on the counter sheet
  const items: EditableLineItem[] = [];
  let totalGross = new Decimal(0);
  let totalDiscountAmt = new Decimal(0);
  let totalPaid = new Decimal(0);

  for (const r of rows) {
    const g = toDecimal(r.grossTotal);
    const pct = toDecimal(r.discountPercent);
    const disc = g.mul(pct).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    totalGross = totalGross.plus(g);
    totalDiscountAmt = totalDiscountAmt.plus(disc);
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
      r.staffNames.length > 0 ? `Staff: ${r.staffNames.join(", ")}` : "",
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

  const effectiveDiscPct = totalGross.gt(0)
    ? totalDiscountAmt.mul(100).div(totalGross).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toString()
    : "0";

  const uniqueStatuses = Array.from(
    new Set(rows.map((r) => formatStatusLabel(r.paymentStatus, r.accountHolder)))
  );
  const uniqueMobiles = Array.from(
    new Set(rows.map((r) => r.customerMobile).filter((m) => m && m !== "01"))
  );
  const uniqueVehicles = Array.from(new Set(rows.map((r) => r.carName).filter(Boolean)));
  const uniqueRegs = Array.from(new Set(rows.map((r) => r.carReg).filter(Boolean)));
  const uniqueStaff = Array.from(new Set(rows.flatMap((r) => r.staffNames)));
  const uniqueRefs = Array.from(new Set(rows.map((r) => r.dueReference).filter(Boolean)));

  return {
    ...base,
    documentTitle: "Invoice",
    paymentLabel: uniqueStatuses.length === 1 ? uniqueStatuses[0]! : "Mixed Settlement",
    referenceName: uniqueRefs.join(", "),
    customerMobile: uniqueMobiles.join(", "),
    vehicleName:
      uniqueVehicles.length <= 2
        ? uniqueVehicles.join(", ")
        : `${uniqueVehicles.length} Vehicles (${uniqueVehicles.slice(0, 2).join(", ")}...)`,
    vehicleColor: rows.length === 1 ? titleCaseColor(rows[0]?.color ?? "") : `${rows.length} Vehicles`,
    vehicleReg: uniqueRegs.join(", "),
    technician: uniqueStaff.join(", "),
    items:
      items.length > 0
        ? items
        : [{ id: nextId(), description: "Workshop Service", sublabel: "", qty: "1", rate: "0.00" }],
    discountPercent: effectiveDiscPct,
    amountPaid: totalPaid.toFixed(2),
  };
}

export interface SaleBillPrintModalProps {
  open: boolean;
  initialMode: BillPrintMode;
  initialRowUid: number | null;
  memoId: number;
  saleDate: string;
  rows: BillSourceRow[];
  onClose: () => void;
}

export function SaleBillPrintModal({
  open,
  initialMode,
  initialRowUid,
  memoId,
  saleDate,
  rows,
  onClose,
}: SaleBillPrintModalProps) {
  const [mode, setMode] = useState<BillPrintMode>(initialMode);
  const [selectedUid, setSelectedUid] = useState<number | null>(
    initialRowUid ?? rows[0]?.uid ?? null
  );
  const [paperFormat, setPaperFormat] = useState<BillPaperFormat>("a4");
  const [draft, setDraft] = useState<EditableBillDraft>(() =>
    buildDraftFromSource(initialMode, rows, initialRowUid, memoId, saleDate)
  );

  // Sync draft cleanly when parent switches the target row or mode while open
  const openKey = open ? `${initialMode}:${initialRowUid ?? "all"}:${memoId}:${saleDate}` : "closed";
  const [syncedKey, setSyncedKey] = useState(openKey);
  if (syncedKey !== openKey) {
    setSyncedKey(openKey);
    if (open) {
      const nextUid = initialRowUid ?? rows[0]?.uid ?? null;
      setMode(initialMode);
      setSelectedUid(nextUid);
      setDraft(buildDraftFromSource(initialMode, rows, nextUid, memoId, saleDate));
    }
  }

  // 1. Isolate printable sheet & Escape shortcut once while modal is open
  useEffect(() => {
    if (!open) return;
    document.body.setAttribute("data-kac-printing-bill", "true");
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.removeAttribute("data-kac-printing-bill");
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  // 2. Force @page margin: 0 so Chrome/Edge omits the browser URL & timestamp header/footer
  useEffect(() => {
    if (!open) return;
    const pageStyle = document.createElement("style");
    pageStyle.setAttribute("data-kac-bill-page", "true");
    pageStyle.textContent = `@page { size: ${paperFormat === "thermal" ? "80mm auto" : "A4 portrait"}; margin: 0; }`;
    document.head.appendChild(pageStyle);
    return () => {
      pageStyle.remove();
    };
  }, [open, paperFormat]);

  // 3. Set clean PDF filename while studio is open without re-binding listeners on keystrokes
  useEffect(() => {
    if (!open) return;
    const prevTitle = document.title;
    const safeNo = draft.billNo.trim().replace(/[^A-Za-z0-9_-]+/g, "") || "Bill";
    document.title = `Kings-Auto-Invoice-${safeNo}`;
    return () => {
      document.title = prevTitle;
    };
  }, [open, draft.billNo]);

  const totals = useMemo(() => {
    let subtotal = new Decimal(0);
    for (const item of draft.items) {
      const qty = toDecimal(item.qty || "1");
      const rate = toDecimal(item.rate || "0");
      subtotal = subtotal.plus(qty.mul(rate));
    }
    subtotal = subtotal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const discPct = Decimal.min(
      new Decimal(100),
      Decimal.max(new Decimal(0), toDecimal(draft.discountPercent))
    );
    const discountAmt = subtotal.mul(discPct).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const netPayable = Decimal.max(new Decimal(0), subtotal.minus(discountAmt));
    const paid = Decimal.max(new Decimal(0), toDecimal(draft.amountPaid));
    const due = Decimal.max(new Decimal(0), netPayable.minus(paid));
    return {
      subtotal,
      discPct,
      discountAmt,
      netPayable,
      paid,
      due,
      autoWords: takaToWords(netPayable),
    };
  }, [draft.amountPaid, draft.discountPercent, draft.items]);

  const switchMode = (nextMode: BillPrintMode, nextUid: number | null = selectedUid) => {
    const resolvedUid = nextUid ?? rows[0]?.uid ?? null;
    setMode(nextMode);
    setSelectedUid(resolvedUid);
    setDraft(buildDraftFromSource(nextMode, rows, resolvedUid, memoId, saleDate));
  };

  const resetDraft = () => {
    setDraft(buildDraftFromSource(mode, rows, selectedUid, memoId, saleDate));
  };

  const addItem = () => {
    setDraft((prev) => {
      const nextItemId = prev.items.reduce((max, it) => Math.max(max, it.id), 0) + 1;
      return {
        ...prev,
        items: [
          ...prev.items,
          { id: nextItemId, description: "", sublabel: "", qty: "1", rate: "0.00" },
        ],
      };
    });
  };

  const updateItem = (id: number, patch: Partial<EditableLineItem>) => {
    setDraft((prev) => ({
      ...prev,
      items: prev.items.map((it) => (it.id === id ? { ...it, ...patch } : it)),
    }));
  };

  const removeItem = (id: number) => {
    setDraft((prev) => {
      if (prev.items.length <= 1) return prev;
      return { ...prev, items: prev.items.filter((it) => it.id !== id) };
    });
  };

  if (!open || typeof document === "undefined") return null;

  const isThermal = paperFormat === "thermal";
  const wordsValue = draft.amountInWordsOverride ?? totals.autoWords;
  const hasDue = totals.due.gt(0);
  const isPaidFull = !hasDue && totals.netPayable.gt(0);
  const heroLabel = hasDue ? "Total due" : isPaidFull ? "Total paid" : "Total";
  const heroAmount = hasDue ? totals.due : totals.netPayable;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Editable Customer Bill & Print Preview"
      className="kac-bill-print-portal fixed inset-0 z-[92] flex flex-col bg-black/75 backdrop-blur-[3px]"
    >
      {/* Top Studio Control Bar (Hidden on Paper) */}
      <div
        className="no-print shrink-0 border-b px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3"
        style={{
          background: "linear-gradient(180deg, #16181c 0%, #111215 100%)",
          borderColor: "rgba(240, 190, 40, 0.22)",
          color: "#f3f1ec",
        }}
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span
              className="h-7 w-7 rounded-lg inline-flex items-center justify-center"
              style={{ backgroundColor: "var(--gold-fill)", color: "#171512" }}
              aria-hidden="true"
            >
              <Receipt className="h-4 w-4" />
            </span>
            <div>
              <div className="text-sm font-bold leading-tight">
                Bill &amp; Invoice Print Studio
              </div>
              <div className="text-[11px] text-[#a8a49b]">
                Click any text, item, or amount on the invoice to edit before printing
              </div>
            </div>
          </div>

          {/* Customer Bill vs Whole Bill Toggle */}
          <div
            role="group"
            aria-label="Bill pattern mode"
            className="inline-flex items-center rounded-lg p-0.5 border border-white/15 bg-white/[0.05]"
          >
            <button
              type="button"
              onClick={() => switchMode("customer")}
              className={`px-3 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                mode === "customer"
                  ? "bg-[#f0be28] text-[#171512]"
                  : "text-[#d5d3cb] hover:text-white"
              }`}
            >
              Customer Bill
            </button>
            <button
              type="button"
              onClick={() => switchMode("whole")}
              className={`px-3 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                mode === "whole"
                  ? "bg-[#f0be28] text-[#171512]"
                  : "text-[#d5d3cb] hover:text-white"
              }`}
            >
              Whole Bill ({rows.length} {rows.length === 1 ? "Car" : "Cars"})
            </button>
          </div>

          {/* A4 vs 80mm Receipt Toggle */}
          <div
            role="group"
            aria-label="Paper format"
            className="inline-flex items-center rounded-lg p-0.5 border border-white/15 bg-white/[0.05]"
          >
            <button
              type="button"
              onClick={() => setPaperFormat("a4")}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                paperFormat === "a4"
                  ? "bg-white text-[#171512]"
                  : "text-[#c9c7c0] hover:text-white"
              }`}
            >
              A4 Invoice
            </button>
            <button
              type="button"
              onClick={() => setPaperFormat("thermal")}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                paperFormat === "thermal"
                  ? "bg-white text-[#171512]"
                  : "text-[#c9c7c0] hover:text-white"
              }`}
            >
              80mm Receipt
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 ml-auto">
          <button
            type="button"
            onClick={resetDraft}
            className="kac-btn kac-btn-sm border border-white/15 bg-white/[0.06] text-[#e5e3dc] hover:bg-white/[0.12]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="kac-btn kac-btn-primary kac-btn-sm px-4"
          >
            <Printer className="h-4 w-4" />
            Print Bill
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bill print studio"
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-white/15 bg-white/[0.06] text-[#e5e3dc] hover:bg-white/[0.14] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Car Switcher Strip when in Customer Bill mode with multiple cars */}
      {mode === "customer" && rows.length > 1 ? (
        <div
          className="no-print shrink-0 border-b px-4 sm:px-6 py-2 flex items-center gap-2 overflow-x-auto"
          style={{
            backgroundColor: "#1b1d22",
            borderColor: "rgba(255, 255, 255, 0.08)",
          }}
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#9c9990] shrink-0">
            Select Car:
          </span>
          {rows.map((r) => {
            const active = r.uid === selectedUid;
            return (
              <button
                key={r.uid}
                type="button"
                onClick={() => switchMode("customer", r.uid)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
                  active
                    ? "bg-[#f0be28] text-[#171512]"
                    : "bg-white/[0.07] text-[#dcdad2] hover:bg-white/[0.14]"
                }`}
              >
                <Car className="h-3.5 w-3.5" />
                <span>
                  #{r.rowNum} {r.carName || "Vehicle"}
                  {r.carReg ? ` (${r.carReg})` : ""}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Scrollable Gallery Paper Stage */}
      <div className="kac-bill-stage flex-1 overflow-y-auto px-3 sm:px-6 py-6 sm:py-9 flex justify-center items-start">
        <article
          data-bill-format={paperFormat}
          className={`kac-bill-paper bg-white text-[#111214] shadow-2xl border border-[#e7e5e0] flex flex-col ${
            isThermal
              ? "w-full max-w-[336px] rounded-xl p-5"
              : "w-full max-w-[820px] rounded-2xl px-8 py-9 sm:px-12 sm:py-11"
          }`}
        >
          {/* ─── 1. Brand Mark Row (Official Company Logo + Name) ─── */}
          <div
            className={`flex items-center gap-3 ${
              isThermal ? "flex-col text-center" : ""
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/logo-emblem-light.png"
              alt="Kings Auto Complex official logo"
              className={
                isThermal
                  ? "h-12 w-auto object-contain mx-auto"
                  : "h-10 sm:h-11 w-auto object-contain shrink-0"
              }
            />
            <div className={`min-w-0 ${isThermal ? "w-full text-center" : "flex items-baseline gap-2.5 flex-wrap"}`}>
              <input
                type="text"
                aria-label="Company name"
                value={draft.companyName}
                onChange={(e) => setDraft((p) => ({ ...p, companyName: e.target.value }))}
                style={
                  isThermal
                    ? undefined
                    : { width: `${Math.max(16, draft.companyName.length + 1)}ch` }
                }
                className={`kac-bill-edit font-bold tracking-[-0.02em] text-[#111214] ${
                  isThermal ? "text-base text-center w-full" : "text-[17px]"
                }`}
              />
              <input
                type="text"
                aria-label="Company Bangla name"
                value={draft.companyBangla}
                onChange={(e) => setDraft((p) => ({ ...p, companyBangla: e.target.value }))}
                style={
                  isThermal
                    ? undefined
                    : { width: `${Math.max(12, draft.companyBangla.length + 1)}ch` }
                }
                className={`kac-bill-edit text-xs font-semibold text-[#9a6d00] ${
                  !draft.companyBangla.trim() ? "print:hidden" : ""
                } ${isThermal ? "text-center w-full" : ""}`}
              />
            </div>
          </div>

          {/* ─── 2. Editorial Hero Title ("Invoice") + Borderless Metadata Grid ─── */}
          <header
            className={`mt-6 ${
              isThermal
                ? "space-y-3 text-center"
                : "flex flex-col sm:flex-row sm:items-end sm:justify-between gap-6"
            }`}
          >
            <div className="min-w-0 flex-1">
              <input
                type="text"
                aria-label="Document title"
                value={draft.documentTitle}
                onChange={(e) => setDraft((p) => ({ ...p, documentTitle: e.target.value }))}
                className={`kac-bill-edit font-extrabold tracking-[-0.04em] leading-none text-[#0e0f12] w-full ${
                  isThermal ? "text-3xl text-center" : "text-[46px] sm:text-[54px]"
                }`}
              />
            </div>

            <div
              className={`shrink-0 text-[13px] ${
                isThermal ? "w-full space-y-1 text-left" : "w-full sm:w-[248px] space-y-1.5"
              }`}
            >
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#78746c] font-medium">Invoice no.</span>
                <input
                  type="text"
                  aria-label="Bill number"
                  value={draft.billNo}
                  onChange={(e) => setDraft((p) => ({ ...p, billNo: e.target.value }))}
                  className="kac-bill-edit font-mono font-bold text-[#111214] text-right w-32"
                />
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#78746c] font-medium">Memo no.</span>
                <span
                  aria-label="Memo number"
                  className="font-mono font-bold text-[#111214] text-right"
                >
                  {draft.billNo}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#78746c] font-medium">Issued</span>
                <input
                  type="text"
                  aria-label="Bill date"
                  value={draft.billDate}
                  onChange={(e) => setDraft((p) => ({ ...p, billDate: e.target.value }))}
                  className="kac-bill-edit font-mono font-semibold text-[#111214] text-right w-32"
                />
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#78746c] font-medium">Time</span>
                <input
                  type="text"
                  aria-label="Bill time"
                  value={draft.billTime}
                  onChange={(e) => setDraft((p) => ({ ...p, billTime: e.target.value }))}
                  className="kac-bill-edit font-mono font-medium text-[#111214] text-right w-32"
                />
              </div>
            </div>
          </header>

          {/* Razor-Sharp Hairline Divider */}
          <hr className="my-6 border-0 border-t border-[#18181b]" />

          {/* ─── 3. Airy 3-Column Reference Info Grid (FROM · BILL TO · VEHICLE) ─── */}
          <section
            className={`grid gap-6 text-[13px] leading-[1.48] ${
              isThermal ? "grid-cols-1 gap-4 text-xs" : "grid-cols-1 sm:grid-cols-3"
            }`}
          >
            {/* FROM */}
            <div className="space-y-0.5 min-w-0">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#9a6d00] mb-1.5">
                From
              </div>
              <div className="font-semibold text-[#111214]">{draft.companyName}</div>
              <input
                type="text"
                aria-label="Workshop address line 1"
                value={draft.companyAddressLine1}
                onChange={(e) => setDraft((p) => ({ ...p, companyAddressLine1: e.target.value }))}
                className="kac-bill-edit w-full text-[#302e2a]"
              />
              <input
                type="text"
                aria-label="Workshop address line 2"
                value={draft.companyAddressLine2}
                onChange={(e) => setDraft((p) => ({ ...p, companyAddressLine2: e.target.value }))}
                className="kac-bill-edit w-full text-[#302e2a]"
              />
              <input
                type="text"
                aria-label="Company hotline phone"
                value={draft.companyPhone}
                onChange={(e) => setDraft((p) => ({ ...p, companyPhone: e.target.value }))}
                placeholder="Hotline / Phone (optional)"
                className={`kac-bill-edit w-full font-mono text-xs text-[#4a4740] ${
                  !draft.companyPhone.trim() ? "print:hidden" : ""
                }`}
              />
            </div>

            {/* BILL TO */}
            <div className="space-y-0.5 min-w-0">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#9a6d00] mb-1.5">
                Bill To
              </div>
              <input
                type="text"
                aria-label="Customer"
                value={draft.customerName}
                onChange={(e) => setDraft((p) => ({ ...p, customerName: e.target.value }))}
                placeholder="Customer name (optional)"
                className={`kac-bill-edit w-full font-semibold text-[#111214] ${
                  !draft.customerName.trim() ? "print:hidden" : ""
                }`}
              />
              <input
                type="text"
                aria-label="Mobile"
                value={draft.customerMobile}
                onChange={(e) => setDraft((p) => ({ ...p, customerMobile: e.target.value }))}
                placeholder="01XXXXXXXXX"
                className="kac-bill-edit w-full font-mono text-[#1f1d1a]"
              />
              <input
                type="text"
                aria-label="Address"
                value={draft.customerAddress}
                onChange={(e) => setDraft((p) => ({ ...p, customerAddress: e.target.value }))}
                placeholder="Address / Company (optional)"
                className={`kac-bill-edit w-full text-[#302e2a] ${
                  !draft.customerAddress.trim() ? "print:hidden" : ""
                }`}
              />
            </div>

            {/* VEHICLE */}
            <div className="space-y-0.5 min-w-0">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#9a6d00] mb-1.5">
                Vehicle
              </div>
              <input
                type="text"
                aria-label="Vehicle"
                value={draft.vehicleName}
                onChange={(e) => setDraft((p) => ({ ...p, vehicleName: e.target.value }))}
                placeholder="Vehicle name / model"
                className="kac-bill-edit w-full font-semibold text-[#111214]"
              />
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  aria-label="Color"
                  value={draft.vehicleColor}
                  onChange={(e) => setDraft((p) => ({ ...p, vehicleColor: e.target.value }))}
                  placeholder="Color"
                  className={`kac-bill-edit w-full text-[#302e2a] ${
                    !draft.vehicleColor.trim() ? "print:hidden" : ""
                  }`}
                />
              </div>
              <input
                type="text"
                aria-label="Reg No"
                value={draft.vehicleReg}
                onChange={(e) => setDraft((p) => ({ ...p, vehicleReg: e.target.value }))}
                placeholder="Registration no."
                className={`kac-bill-edit w-full font-mono text-xs text-[#302e2a] ${
                  !draft.vehicleReg.trim() ? "print:hidden" : ""
                }`}
              />
              <input
                type="text"
                aria-label="Served By"
                value={draft.technician}
                onChange={(e) => setDraft((p) => ({ ...p, technician: e.target.value }))}
                placeholder="Staff / Technician"
                className={`kac-bill-edit w-full text-xs text-[#646058] ${
                  !draft.technician.trim() ? "print:hidden" : ""
                }`}
              />
              <input
                type="text"
                aria-label="Mileage"
                value={draft.odometer}
                onChange={(e) => setDraft((p) => ({ ...p, odometer: e.target.value }))}
                placeholder="Mileage km (optional)"
                className={`kac-bill-edit w-full font-mono text-xs text-[#646058] ${
                  !draft.odometer.trim() ? "print:hidden" : ""
                }`}
              />
            </div>
          </section>

          {/* ─── 4. Soft-Tinted Header Pill & Minimalist Borderless Line Items Table ─── */}
          <section className="mt-7">
            <div className="no-print flex items-center justify-end mb-2">
              <button
                type="button"
                onClick={addItem}
                className="inline-flex items-center gap-1 rounded-lg border border-[#e3dccb] bg-[#fbf6e8] hover:bg-[#f5ecd3] px-2.5 py-1 text-xs font-bold text-[#6e4d00] cursor-pointer transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Item
              </button>
            </div>

            <table className="kac-inv-table w-full border-collapse">
              <thead>
                <tr className="kac-inv-headrow">
                  <th
                    className={`py-2.5 text-left text-[10.5px] font-bold uppercase tracking-[0.11em] text-[#27241e] rounded-l-lg ${
                      isThermal ? "pl-2.5 pr-1.5" : "pl-4 pr-3"
                    }`}
                  >
                    Description
                  </th>
                  {!isThermal ? (
                    <th className="py-2.5 px-2 text-center text-[10.5px] font-bold uppercase tracking-[0.11em] text-[#27241e] w-16">
                      Qty
                    </th>
                  ) : null}
                  {!isThermal ? (
                    <th className="py-2.5 px-3 text-right text-[10.5px] font-bold uppercase tracking-[0.11em] text-[#27241e] w-28">
                      Rate
                    </th>
                  ) : null}
                  <th
                    className={`py-2.5 text-right text-[10.5px] font-bold uppercase tracking-[0.11em] text-[#27241e] w-28 rounded-r-lg print:rounded-r-lg ${
                      isThermal ? "pr-2.5 pl-1.5" : "pr-4 pl-3"
                    }`}
                  >
                    Amount
                  </th>
                  <th className="no-print w-8 rounded-r-lg" aria-label="Remove item" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efede8]">
                {draft.items.map((item, idx) => {
                  const lineAmt = toDecimal(item.qty || "1")
                    .mul(toDecimal(item.rate || "0"))
                    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
                  return (
                    <tr key={item.id} className="align-top">
                      <td className={isThermal ? "py-2.5 pl-2 pr-1" : "py-3.5 pl-4 pr-3"}>
                        <input
                          type="text"
                          aria-label={`Item ${idx + 1} description`}
                          value={item.description}
                          onChange={(e) => updateItem(item.id, { description: e.target.value })}
                          placeholder="Service or part description..."
                          className="kac-bill-edit w-full text-[13.5px] font-semibold text-[#111214]"
                        />
                        <textarea
                          aria-label={`Item ${idx + 1} details`}
                          rows={item.sublabel.length > 54 ? 2 : 1}
                          value={item.sublabel}
                          onChange={(e) => updateItem(item.id, { sublabel: e.target.value })}
                          placeholder="Staff / vehicle / note (optional)"
                          className="kac-bill-edit w-full text-[11.5px] leading-snug text-[#78746c] mt-0.5 resize-none overflow-hidden print:hidden"
                        />
                        {item.sublabel.trim() ? (
                          <div className="hidden print:block text-[11.5px] leading-snug text-[#5c5850] mt-0.5">
                            {item.sublabel}
                          </div>
                        ) : null}
                      </td>
                      {!isThermal ? (
                        <td className="py-3.5 px-2 text-center">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            aria-label={`Item ${idx + 1} quantity`}
                            value={item.qty}
                            onChange={(e) => updateItem(item.id, { qty: e.target.value })}
                            className="kac-bill-edit w-full text-center font-mono text-[13.5px] font-medium text-[#111214]"
                          />
                        </td>
                      ) : null}
                      {!isThermal ? (
                        <td className="py-3.5 px-3 text-right">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            aria-label={`Item ${idx + 1} rate`}
                            value={item.rate}
                            onChange={(e) => updateItem(item.id, { rate: e.target.value })}
                            className="kac-bill-edit w-full text-right font-mono text-[13.5px] font-medium text-[#111214] print:hidden"
                          />
                          <span className="hidden print:inline font-mono text-[13.5px] font-medium text-[#111214]">
                            {formatTaka(toDecimal(item.rate || "0"))}
                          </span>
                        </td>
                      ) : null}
                      <td
                        className={`text-right font-mono text-[13.5px] font-semibold text-[#111214] whitespace-nowrap ${
                          isThermal ? "py-2.5 pr-2 pl-1" : "py-3.5 pr-4 pl-3"
                        }`}
                      >
                        {isThermal ? (
                          <>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              aria-label={`Item ${idx + 1} amount`}
                              value={item.rate}
                              onChange={(e) =>
                                updateItem(item.id, { qty: "1", rate: e.target.value })
                              }
                              className="kac-bill-edit w-full text-right font-mono text-[13px] font-semibold print:hidden"
                            />
                            <span className="hidden print:inline font-mono text-[13px] font-semibold">
                              {formatTaka(lineAmt)}
                            </span>
                          </>
                        ) : (
                          formatTaka(lineAmt)
                        )}
                      </td>
                      <td className="no-print py-3 px-1 text-center">
                        <button
                          type="button"
                          disabled={draft.items.length <= 1}
                          onClick={() => removeItem(item.id)}
                          aria-label={`Remove line item ${idx + 1}`}
                          className="h-6 w-6 inline-flex items-center justify-center rounded text-[#b91c1c] hover:bg-red-50 disabled:opacity-25 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          {/* ─── 5. Reference Asymmetric Payment & Total Pill Section ─── */}
          <section
            className={`mt-6 pt-5 border-t border-[#efede8] grid gap-8 items-start ${
              isThermal ? "grid-cols-1 gap-5" : "grid-cols-1 sm:grid-cols-12"
            }`}
          >
            {/* Left: PAYMENT + NOTES */}
            <div className={isThermal ? "space-y-4" : "sm:col-span-6 space-y-5"}>
              <div className="space-y-1">
                <div className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#9a6d00]">
                  Payment
                </div>
                <input
                  type="text"
                  aria-label="Payment"
                  value={draft.paymentLabel}
                  onChange={(e) => setDraft((p) => ({ ...p, paymentLabel: e.target.value }))}
                  placeholder="Cash / bKash / Nagad / Card / Accounts Pay / Due"
                  className="kac-bill-edit w-full text-[13px] font-semibold text-[#111214]"
                />
                <input
                  type="text"
                  aria-label="Reference"
                  value={draft.referenceName}
                  onChange={(e) => setDraft((p) => ({ ...p, referenceName: e.target.value }))}
                  placeholder="Authorized Reference (optional — for Due)"
                  className={`kac-bill-edit w-full text-xs font-medium text-[#524e47] ${
                    !draft.referenceName.trim() ? "print:hidden" : ""
                  }`}
                />
                <input
                  type="text"
                  aria-label="Amount in words"
                  value={wordsValue}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, amountInWordsOverride: e.target.value }))
                  }
                  className="kac-bill-edit w-full text-xs italic text-[#68645c]"
                />
              </div>

              <div className="space-y-1">
                <div className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#9a6d00]">
                  Notes
                </div>
                <textarea
                  aria-label="Bill remarks and notes"
                  rows={3}
                  value={draft.remarks}
                  onChange={(e) => setDraft((p) => ({ ...p, remarks: e.target.value }))}
                  placeholder="Workshop note or warranty terms..."
                  className="kac-bill-edit w-full text-xs leading-relaxed text-[#68645c] resize-none print:hidden"
                />
                {draft.remarks.trim() ? (
                  <p className="hidden print:block text-xs leading-relaxed text-[#68645c] whitespace-pre-wrap">
                    {draft.remarks}
                  </p>
                ) : null}
              </div>
            </div>

            {/* Right: Borderless Totals + Signature Solid Accent Pill Callout */}
            <div className={isThermal ? "space-y-2.5" : "sm:col-span-6 space-y-2.5"}>
              <div className="space-y-2 px-1 text-[13.5px]">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[#68645c]">Subtotal</span>
                  <span className="font-mono font-semibold text-[#111214]">
                    {formatTaka(totals.subtotal)}
                  </span>
                </div>

                <div
                  className={`flex items-center justify-between gap-4 ${
                    totals.discPct.isZero() ? "print:hidden" : ""
                  }`}
                >
                  <span className="text-[#68645c] inline-flex items-center gap-1">
                    Discount (
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      aria-label="Discount percent"
                      value={draft.discountPercent}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, discountPercent: e.target.value }))
                      }
                      className="kac-bill-edit w-10 text-center font-mono font-semibold text-[#9a6d00]"
                    />
                    %)
                  </span>
                  <span className="font-mono font-medium text-[#9a6d00]">
                    −{formatTaka(totals.discountAmt)}
                  </span>
                </div>

                {hasDue ? (
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[#68645c]">Net payable</span>
                    <span className="font-mono font-semibold text-[#111214]">
                      {formatTaka(totals.netPayable)}
                    </span>
                  </div>
                ) : null}

                <div className="flex items-center justify-between gap-4">
                  <span className="text-[#68645c]">Amount paid</span>
                  <div className="flex items-center gap-1 print:hidden">
                    <span className="font-mono font-semibold text-[#111214]">৳</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      aria-label="Amount paid"
                      value={draft.amountPaid}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, amountPaid: e.target.value }))
                      }
                      className="kac-bill-edit w-24 text-right font-mono font-semibold text-[#111214]"
                    />
                  </div>
                  <span className="hidden print:inline font-mono font-semibold text-[#111214]">
                    {formatTaka(totals.paid)}
                  </span>
                </div>
              </div>

              {/* Signature Rounded Solid Forged-Brass Callout Pill (mirrors reference violet block) */}
              <div className="kac-inv-totalpill mt-3 rounded-xl px-5 py-4 flex items-center justify-between gap-4">
                <span className="text-sm font-bold tracking-[-0.01em] text-[#171512]">
                  {heroLabel}
                </span>
                <span
                  className={`font-mono font-extrabold tracking-tight text-[#111214] ${
                    isThermal ? "text-xl" : "text-2xl sm:text-[26px]"
                  }`}
                >
                  {formatTaka(heroAmount)}
                </span>
              </div>
            </div>
          </section>

          {/* ─── 6. Bold Editorial Sign-Off (Exact Reference Rhythm) ─── */}
          <div className={isThermal ? "mt-7" : "mt-10"}>
            <input
              type="text"
              aria-label="Thank you sign-off"
              value={draft.signoffHeadline}
              onChange={(e) => setDraft((p) => ({ ...p, signoffHeadline: e.target.value }))}
              className={`kac-bill-edit w-full font-extrabold tracking-[-0.03em] text-[#0e0f12] ${
                isThermal ? "text-lg text-center" : "text-2xl sm:text-[26px]"
              }`}
            />
          </div>

          {/* ─── 7. Bottom-Anchored Workshop Signature Rules & Hairline Footer ─── */}
          <div className={isThermal ? "mt-10" : "mt-auto pt-20 print:pt-16"}>
            <div
              className={`grid grid-cols-2 text-xs ${
                isThermal ? "gap-4" : "gap-14"
              }`}
            >
              <div>
                <div className="border-t border-[#8c877d] pt-2">
                  <input
                    type="text"
                    aria-label="Customer signature label"
                    value={draft.customerSignLabel}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, customerSignLabel: e.target.value }))
                    }
                    className="kac-bill-edit w-full text-[11.5px] font-semibold text-[#524e47]"
                  />
                </div>
              </div>
              <div>
                <div className="border-t border-[#8c877d] pt-2">
                  <input
                    type="text"
                    aria-label="Authorized signature label"
                    value={draft.authorizedSignLabel}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, authorizedSignLabel: e.target.value }))
                    }
                    className="kac-bill-edit w-full text-[11.5px] font-semibold text-[#524e47] sm:text-right"
                  />
                </div>
              </div>
            </div>

            <footer
              className={`mt-6 pt-3.5 border-t border-[#efede8] flex items-center justify-between gap-3 text-[11px] text-[#8a857c] ${
                isThermal ? "flex-col text-center" : ""
              }`}
            >
              <input
                type="text"
                aria-label="Footer contact strip"
                value={draft.footerContact}
                onChange={(e) => setDraft((p) => ({ ...p, footerContact: e.target.value }))}
                className={`kac-bill-edit text-[11px] text-[#8a857c] flex-1 ${
                  isThermal ? "text-center w-full" : ""
                }`}
              />
              <span className="shrink-0 font-mono text-[11px]">Page 1 of 1</span>
            </footer>
          </div>
        </article>
      </div>
    </div>,
    document.body
  );
}
