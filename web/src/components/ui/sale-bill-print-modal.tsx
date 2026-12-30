"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Decimal from "decimal.js";
import {
  ArrowDownLeft,
  Car,
  Check,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Trash2,
  X,
} from "@/components/ui/icons";
import { PaymentStatusSelect } from "@/components/ui/payment-status-select";
import { PremiumSelect } from "@/components/ui/premium-select";
import { ACCOUNT_PAY_HOLDERS, DUE_REFERENCES, INVOICE_CREATORS, SHOP_INFO, type PaymentStatus } from "@/lib/constants";
import { formatDateDisplay } from "@/lib/dates";
import { pdfOfJpeg } from "@/lib/invoice-pdf";
import { formatTaka, toDecimal } from "@/lib/money";
import {
  billChanges,
  billError,
  billNumber,
  billTotals,
  buildDraftFromSource,
  formatStatusLabel,
  withBillChanges,
  type BillChanges,
  type BillPrintMode,
  type BillSourceRow,
  type EditableBillDraft,
  type EditableLineItem,
} from "@/lib/sale-bill";

type BillPaperFormat = "a4" | "thermal";

const PX_PER_MM = 96 / 25.4;
/** Fits an A4 or Letter page, also in browsers that add their own margins. */
const PRINT_HEIGHT_MM = 265;
const PICTURE_SCALE = 2.5;

export interface SaleBillPrintModalProps {
  initialMode: BillPrintMode;
  initialRowUid: number | null;
  memoId: number;
  saleDate: string;
  rows: BillSourceRow[];
  /** Saves what was changed on one car's invoice; returns what is wrong, or null. Without it, edits are only printed. */
  onSave?: (uid: number, changes: BillChanges) => Promise<string | null>;
  /** The open counter sheet has one date for all its cars, so it can't be changed on an invoice there. */
  canEditDate?: boolean;
  onClose: () => void;
}

export function SaleBillPrintModal({
  initialMode,
  initialRowUid,
  memoId,
  saleDate,
  rows: openedRows,
  onSave,
  canEditDate = false,
  onClose,
}: SaleBillPrintModalProps) {
  const paperRef = useRef<HTMLElement>(null);
  const customerNameInputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<BillPrintMode>(initialMode);
  const [selectedUid, setSelectedUid] = useState<number | null>(
    initialRowUid ?? openedRows[0]?.uid ?? null
  );
  const [paperFormat, setPaperFormat] = useState<BillPaperFormat>("a4");
  // As opened, plus what was saved from here: edits are compared with this
  const [source, setSource] = useState({ rows: openedRows, saleDate });
  const [draft, setDraft] = useState<EditableBillDraft>(() =>
    buildDraftFromSource(initialMode, openedRows, initialRowUid, saleDate)
  );
  const [busy, setBusy] = useState<"save" | "download" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [customerNameMissing, setCustomerNameMissing] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);

  const rows = source.rows;
  const activeRow = rows.find((r) => r.uid === selectedUid) ?? rows[0];
  const billNo = billNumber(mode, openedRows, selectedUid, memoId);
  const totals = useMemo(() => billTotals(draft), [draft]);
  const canSave = Boolean(onSave) && mode === "customer" && activeRow !== undefined;
  const isDirty = useMemo(() => {
    if (!canSave || !activeRow) return false;
    const opened = buildDraftFromSource("customer", [activeRow], activeRow.uid, source.saleDate);
    return JSON.stringify(billChanges(draft, activeRow)) !== JSON.stringify(billChanges(opened, activeRow));
  }, [activeRow, canSave, draft, source.saleDate]);

  const requestClose = () => (isDirty ? setIsLeaving(true) : onClose());
  const requestCloseRef = useRef(requestClose);
  useEffect(() => {
    requestCloseRef.current = requestClose;
  });

  // 1. Isolate printable sheet & Escape shortcut once while modal is open
  useEffect(() => {
    document.body.setAttribute("data-kac-printing-bill", "true");
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        requestCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.removeAttribute("data-kac-printing-bill");
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  // 2. One page on any device: lay the invoice out as on paper, measure it, and shrink it if it is too tall
  useEffect(() => {
    const pageStyle = document.createElement("style");
    document.head.appendChild(pageStyle);
    const setPage = (size: string) => {
      // No margin, so Chrome/Edge leaves out the page address and time
      pageStyle.textContent = `@page { size: ${size}; margin: 0; }`;
    };
    setPage(paperFormat === "thermal" ? "80mm 297mm" : "A4 portrait");
    const beforePrint = () => {
      const paper = paperRef.current;
      if (!paper) return;
      paper.setAttribute("data-paper", "");
      const heightMm = paper.offsetHeight / PX_PER_MM;
      if (paperFormat === "thermal") setPage(`80mm ${Math.ceil(heightMm) + 6}mm`);
      else paper.style.setProperty("--bill-fit", Math.min(1, PRINT_HEIGHT_MM / heightMm).toFixed(3));
    };
    const afterPrint = () => {
      paperRef.current?.removeAttribute("data-paper");
      paperRef.current?.style.removeProperty("--bill-fit");
    };
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);
    return () => {
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", afterPrint);
      pageStyle.remove();
    };
  }, [paperFormat]);

  // 3. Set clean PDF filename while studio is open
  const fileName = `Kings-Auto-Invoice-${billNo.replace(/[^A-Za-z0-9_-]+/g, "") || "Bill"}`;
  useEffect(() => {
    const prevTitle = document.title;
    document.title = fileName;
    return () => {
      document.title = prevTitle;
    };
  }, [fileName]);

  /** Saves the edits that belong to the sale. False if they could not be saved. */
  const saveChanges = async (): Promise<boolean> => {
    setProblem(null);
    if (!isDirty || !activeRow || !onSave) return true;
    const changes = billChanges(draft, activeRow);
    setBusy("save");
    const error =
      billError(changes, totals.netPayable) ??
      (await onSave(activeRow.uid, changes).catch(
        () => "No answer from the app, so this may not be saved. Check the connection, then try again."
      ));
    setBusy(null);
    if (error) {
      setProblem(error);
      return false;
    }
    setSource((prev) => ({
      rows: prev.rows.map((r) => (r.uid === activeRow.uid ? withBillChanges(r, changes) : r)),
      saleDate: changes.saleDate,
    }));
    return true;
  };

  const requireCustomerName = (): boolean => {
    if (draft.customerName.trim()) {
      setCustomerNameMissing(false);
      return true;
    }
    setCustomerNameMissing(true);
    setProblem("Customer's name is required before printing or downloading the invoice.");
    customerNameInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    customerNameInputRef.current?.focus();
    return false;
  };

  const printBill = async () => {
    if (!requireCustomerName()) return;
    if (await saveChanges()) window.print();
  };

  const downloadBill = async () => {
    if (!requireCustomerName()) return;
    if (!(await saveChanges())) return;
    const paper = paperRef.current;
    if (!paper) return;
    setBusy("download");
    paper.setAttribute("data-paper", "download");
    try {
      const { toJpeg } = await import("html-to-image");
      const size = { width: paper.offsetWidth, height: paper.offsetHeight };
      const options = { ...size, pixelRatio: PICTURE_SCALE, quality: 0.92, backgroundColor: "#ffffff" };
      await toJpeg(paper, options); // Safari leaves the logo out of the first picture
      const picture = await toJpeg(paper, options);
      const jpeg = Uint8Array.from(atob(picture.slice(picture.indexOf(",") + 1)), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(pdfOfJpeg(jpeg, size, paperFormat));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${fileName}.pdf`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      console.error(err);
      setProblem("The invoice could not be downloaded. Use Print Bill and choose Save as PDF.");
    } finally {
      paper.removeAttribute("data-paper");
      setBusy(null);
    }
  };

  const switchMode = async (nextMode: BillPrintMode, nextUid: number | null = selectedUid) => {
    if (nextMode === mode && nextUid === selectedUid) return;
    const saved = isDirty && activeRow ? withBillChanges(activeRow, billChanges(draft, activeRow)) : null;
    if (!(await saveChanges())) return;
    const latest = rows.map((r) => (r.uid === saved?.uid ? saved : r));
    setMode(nextMode);
    setSelectedUid(nextUid);
    setCustomerNameMissing(false);
    setDraft(buildDraftFromSource(nextMode, latest, nextUid, saved ? draft.saleDate : source.saleDate));
  };

  const resetDraft = () => {
    setProblem(null);
    setCustomerNameMissing(false);
    setDraft(buildDraftFromSource(mode, rows, selectedUid, source.saleDate));
  };

  const changeStatus = (status: PaymentStatus) =>
    setDraft((prev) => {
      const isPaid = status !== "unpaid" && status !== "due";
      const wasPaid = prev.paymentStatus !== "unpaid" && prev.paymentStatus !== "due";
      return { ...prev, paymentStatus: status, amountPaid: !isPaid ? "0.00" : wasPaid ? prev.amountPaid : null };
    });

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

  if (typeof document === "undefined") return null;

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
                {canSave
                  ? "Car, services, discount and payment are saved to the sale. Customer name, address, mileage and notes are only printed."
                  : "Click any text, item, or amount to edit it. Changes here are only printed."}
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
              disabled={busy !== null}
              onClick={() => void switchMode("customer")}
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
              disabled={busy !== null}
              onClick={() => void switchMode("whole")}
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
            disabled={busy !== null}
            onClick={resetDraft}
            className="kac-btn kac-btn-sm border border-white/15 bg-white/[0.06] text-[#e5e3dc] hover:bg-white/[0.12]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
          {isDirty ? (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void saveChanges()}
              className="kac-btn kac-btn-sm border border-[#f0be28]/60 bg-[#f0be28]/15 text-[#f7d774] hover:bg-[#f0be28]/25"
            >
              <Check className="h-3.5 w-3.5" />
              {busy === "save" ? "Saving…" : "Save Changes"}
            </button>
          ) : null}
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void downloadBill()}
            className="kac-btn kac-btn-sm border border-white/15 bg-white/[0.06] text-[#e5e3dc] hover:bg-white/[0.12]"
          >
            <ArrowDownLeft className="h-3.5 w-3.5" />
            {busy === "download" ? "Preparing…" : "Download"}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void printBill()}
            className="kac-btn kac-btn-primary kac-btn-sm px-4"
          >
            <Printer className="h-4 w-4" />
            Print Bill
          </button>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Close bill print studio"
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-white/15 bg-white/[0.06] text-[#e5e3dc] hover:bg-white/[0.14] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {problem || isLeaving ? (
        <div
          role="alert"
          className="no-print shrink-0 px-4 sm:px-6 py-2 flex flex-wrap items-center gap-3 bg-[#fbf6e8] text-sm font-semibold text-[#4d3600]"
        >
          <span>{problem ?? "This invoice has changes that aren't saved."}</span>
          {isLeaving ? (
            <span className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                disabled={busy !== null}
                onClick={async () => {
                  if (await saveChanges()) onClose();
                }}
                className="kac-btn kac-btn-primary kac-btn-sm"
              >
                Save and Close
              </button>
              <button type="button" onClick={onClose} className="kac-btn kac-btn-secondary kac-btn-sm">
                Discard
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsLeaving(false);
                  setProblem(null);
                }}
                className="kac-btn kac-btn-secondary kac-btn-sm"
              >
                Keep Editing
              </button>
            </span>
          ) : null}
        </div>
      ) : null}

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
                disabled={busy !== null}
                onClick={() => void switchMode("customer", r.uid)}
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
          ref={paperRef}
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
                  : "h-10 sm:h-11 paper:h-11 w-auto object-contain shrink-0"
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
                  !draft.companyBangla.trim() ? "paper:hidden" : ""
                } ${isThermal ? "text-center w-full" : ""}`}
              />
            </div>
          </div>

          {/* ─── 2. Editorial Hero Title ("Invoice") + Borderless Metadata Grid ─── */}
          <header
            className={`mt-6 ${
              isThermal
                ? "space-y-3 text-center"
                : "flex flex-col sm:flex-row paper:flex-row sm:items-end paper:items-end sm:justify-between paper:justify-between gap-6"
            }`}
          >
            <div className="min-w-0 flex-1">
              <input
                type="text"
                aria-label="Document title"
                value={draft.documentTitle}
                onChange={(e) => setDraft((p) => ({ ...p, documentTitle: e.target.value }))}
                className={`kac-bill-edit font-extrabold tracking-[-0.04em] leading-none text-[#0e0f12] w-full ${
                  isThermal ? "text-3xl text-center" : "text-[46px] sm:text-[54px] paper:text-[54px]"
                }`}
              />
            </div>

            <div
              className={`shrink-0 text-[13px] ${
                isThermal ? "w-full space-y-1 text-left" : "w-full sm:w-[248px] paper:w-[248px] space-y-1.5"
              }`}
            >
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#78746c] font-medium">Invoice no.</span>
                <span aria-label="Bill number" className="font-mono font-bold text-[#111214] text-right">
                  {billNo}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#78746c] font-medium">Memo no.</span>
                <span
                  aria-label="Memo number"
                  className="font-mono font-bold text-[#111214] text-right"
                >
                  {billNo}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#78746c] font-medium">Issued</span>
                {canSave && canEditDate ? (
                  <input
                    type="date"
                    aria-label="Bill date"
                    value={draft.saleDate}
                    onChange={(e) => setDraft((p) => ({ ...p, saleDate: e.target.value }))}
                    className="kac-bill-edit font-mono font-semibold text-[#111214] text-right paper:hidden"
                  />
                ) : null}
                <span
                  className={`font-mono font-semibold text-[#111214] text-right ${
                    canSave && canEditDate ? "hidden paper:inline" : ""
                  }`}
                >
                  {formatDateDisplay(canEditDate ? draft.saleDate : saleDate)}
                </span>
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
              <div className={`flex items-center justify-between gap-4 ${draft.createdBy ? "" : "paper:hidden"}`}>
                <label htmlFor="bill-created-by" className="text-[#78746c] font-medium">
                  Created by
                </label>
                <div className="w-36 paper:hidden">
                  <PremiumSelect
                    id="bill-created-by"
                    value={draft.createdBy}
                    options={INVOICE_CREATORS.map((name) => ({ value: name, label: name }))}
                    placeholder="Choose"
                    compact
                    minMenuWidth={160}
                    onChange={(createdBy) => setDraft((p) => ({ ...p, createdBy }))}
                  />
                </div>
                <span className="hidden paper:inline font-semibold text-[#111214] text-right">{draft.createdBy}</span>
              </div>
            </div>
          </header>

          {/* Razor-Sharp Hairline Divider */}
          <hr className="my-6 border-0 border-t border-[#18181b]" />

          {/* ─── 3. Airy 3-Column Reference Info Grid (FROM · BILL TO · VEHICLE) ─── */}
          <section
            className={`grid gap-6 text-[13px] leading-[1.48] ${
              isThermal ? "grid-cols-1 gap-4 text-xs" : "grid-cols-1 sm:grid-cols-3 paper:grid-cols-3"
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
              <div className="font-mono text-xs text-[#4a4740]">{SHOP_INFO.phone}</div>
            </div>

            {/* BILL TO */}
            <div className="space-y-0.5 min-w-0">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#9a6d00] mb-1.5">
                Bill To <span className="no-print text-[#dc2626]" aria-hidden="true">*</span>
              </div>
              <input
                ref={customerNameInputRef}
                type="text"
                required
                aria-required="true"
                aria-label="Customer"
                aria-invalid={customerNameMissing || undefined}
                value={draft.customerName}
                onChange={(e) => {
                  const next = e.target.value;
                  setDraft((p) => ({ ...p, customerName: next }));
                  if (customerNameMissing && next.trim()) {
                    setCustomerNameMissing(false);
                    setProblem(null);
                  }
                }}
                placeholder="Customer name *"
                className={`kac-bill-edit w-full font-semibold text-[#111214] ${
                  customerNameMissing
                    ? "rounded border border-[#dc2626] bg-[#fef2f2] px-1.5 py-0.5 ring-2 ring-[#dc2626]/20"
                    : ""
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
                  !draft.customerAddress.trim() ? "paper:hidden" : ""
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
                    !draft.vehicleColor.trim() ? "paper:hidden" : ""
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
                  !draft.vehicleReg.trim() ? "paper:hidden" : ""
                }`}
              />
              <input
                type="text"
                aria-label="Mileage"
                value={draft.odometer}
                onChange={(e) => setDraft((p) => ({ ...p, odometer: e.target.value }))}
                placeholder="Mileage km (optional)"
                className={`kac-bill-edit w-full font-mono text-xs text-[#646058] ${
                  !draft.odometer.trim() ? "paper:hidden" : ""
                }`}
              />
            </div>
          </section>

          {/* ─── 4. Soft-Tinted Header Pill & Minimalist Borderless Line Items Table ─── */}
          <section className="mt-7">
            <div className="paper:hidden flex items-center justify-end mb-2">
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
                    className={`py-2.5 text-right text-[10.5px] font-bold uppercase tracking-[0.11em] text-[#27241e] w-28 rounded-r-lg paper:rounded-r-lg ${
                      isThermal ? "pr-2.5 pl-1.5" : "pr-4 pl-3"
                    }`}
                  >
                    Amount
                  </th>
                  <th className="paper:hidden w-8 rounded-r-lg" aria-label="Remove item" />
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
                          placeholder="Note (optional)"
                          className="kac-bill-edit w-full text-[11.5px] leading-snug text-[#78746c] mt-0.5 resize-none overflow-hidden paper:hidden"
                        />
                        {item.sublabel.trim() ? (
                          <div className="hidden paper:block text-[11.5px] leading-snug text-[#5c5850] mt-0.5">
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
                            className="kac-bill-edit w-full text-right font-mono text-[13.5px] font-medium text-[#111214] paper:hidden"
                          />
                          <span className="hidden paper:inline font-mono text-[13.5px] font-medium text-[#111214]">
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
                              className="kac-bill-edit w-full text-right font-mono text-[13px] font-semibold paper:hidden"
                            />
                            <span className="hidden paper:inline font-mono text-[13px] font-semibold">
                              {formatTaka(lineAmt)}
                            </span>
                          </>
                        ) : (
                          formatTaka(lineAmt)
                        )}
                      </td>
                      <td className="paper:hidden py-3 px-1 text-center">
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
              isThermal ? "grid-cols-1 gap-5" : "grid-cols-1 sm:grid-cols-12 paper:grid-cols-12"
            }`}
          >
            {/* Left: PAYMENT + NOTES */}
            <div className={isThermal ? "space-y-4" : "sm:col-span-6 paper:col-span-6 space-y-5"}>
              <div className="space-y-1">
                <div className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#9a6d00]">
                  Payment
                </div>
                {draft.paymentStatus === null ? (
                  <>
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
                        !draft.referenceName.trim() ? "paper:hidden" : ""
                      }`}
                    />
                  </>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2 paper:hidden">
                      <div className="w-44">
                        <label htmlFor="bill-payment" className="sr-only">Payment</label>
                        <PaymentStatusSelect
                          id="bill-payment"
                          value={draft.paymentStatus}
                          // A bill becomes Due on New Sale Memo, with its reference and signed photo
                          exclude={activeRow?.paymentStatus === "due" ? undefined : "due"}
                          onChange={changeStatus}
                        />
                      </div>
                      {draft.paymentStatus === "account" ? (
                        <div className="w-44">
                          <label htmlFor="bill-account-holder" className="sr-only">Account holder</label>
                          <PremiumSelect
                            id="bill-account-holder"
                            value={draft.accountHolder}
                            options={ACCOUNT_PAY_HOLDERS.map((name) => ({ value: name, label: name }))}
                            placeholder="Whose account?"
                            compact
                            minMenuWidth={176}
                            onChange={(accountHolder) => setDraft((p) => ({ ...p, accountHolder }))}
                          />
                        </div>
                      ) : null}
                      {draft.paymentStatus === "due" ? (
                        <div className="w-44">
                          <label htmlFor="bill-due-reference" className="sr-only">Reference</label>
                          <PremiumSelect
                            id="bill-due-reference"
                            value={draft.dueReference}
                            options={DUE_REFERENCES.map((name) => ({ value: name, label: name }))}
                            placeholder="Reference"
                            compact
                            minMenuWidth={176}
                            onChange={(dueReference) => setDraft((p) => ({ ...p, dueReference }))}
                          />
                        </div>
                      ) : null}
                    </div>
                    <div className="hidden paper:block text-[13px] font-semibold text-[#111214]">
                      {formatStatusLabel(draft.paymentStatus, draft.accountHolder)}
                      {draft.paymentStatus === "due" && draft.dueReference ? (
                        <div className="text-xs font-medium text-[#524e47]">{draft.dueReference}</div>
                      ) : null}
                    </div>
                  </>
                )}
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
                  className="kac-bill-edit w-full text-xs leading-relaxed text-[#68645c] resize-none paper:hidden"
                />
                {draft.remarks.trim() ? (
                  <p className="hidden paper:block text-xs leading-relaxed text-[#68645c] whitespace-pre-wrap">
                    {draft.remarks}
                  </p>
                ) : null}
              </div>
            </div>

            {/* Right: Borderless Totals + Signature Solid Accent Pill Callout */}
            <div className={isThermal ? "space-y-2.5" : "sm:col-span-6 paper:col-span-6 space-y-2.5"}>
              <div className="space-y-2 px-1 text-[13.5px]">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[#68645c]">Subtotal</span>
                  <span className="font-mono font-semibold text-[#111214]">
                    {formatTaka(totals.subtotal)}
                  </span>
                </div>

                <div
                  className={`flex items-center justify-between gap-4 ${
                    totals.discountAmt.isZero() ? "paper:hidden" : ""
                  }`}
                >
                  <span className="text-[#68645c] inline-flex items-center gap-1">
                    Discount
                    <span className="inline-flex items-center gap-1 paper:hidden">
                      ৳
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        aria-label="Discount amount in taka"
                        value={draft.discountAmount}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, discountAmount: e.target.value }))
                        }
                        className="kac-bill-edit w-20 text-right font-mono font-semibold text-[#9a6d00]"
                      />
                    </span>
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
                  <div className="flex items-center gap-1 paper:hidden">
                    <span className="font-mono font-semibold text-[#111214]">৳</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      aria-label="Amount paid"
                      value={draft.amountPaid ?? totals.paid.toFixed(2)}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, amountPaid: e.target.value }))
                      }
                      className="kac-bill-edit w-24 text-right font-mono font-semibold text-[#111214]"
                    />
                  </div>
                  <span className="hidden paper:inline font-mono font-semibold text-[#111214]">
                    {formatTaka(totals.paid)}
                  </span>
                </div>

                {totals.collected.gt(0) ? (
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[#68645c]">Due paid later</span>
                    <span className="font-mono font-semibold text-[#111214]">{formatTaka(totals.collected)}</span>
                  </div>
                ) : null}
              </div>

              {/* Signature Rounded Solid Forged-Brass Callout Pill (mirrors reference violet block) */}
              <div className="kac-inv-totalpill mt-3 rounded-xl px-5 py-4 flex items-center justify-between gap-4">
                <span className="text-sm font-bold tracking-[-0.01em] text-[#171512]">
                  {heroLabel}
                </span>
                <span
                  className={`font-mono font-extrabold tracking-tight text-[#111214] ${
                    isThermal ? "text-xl" : "text-2xl sm:text-[26px] paper:text-[26px]"
                  }`}
                >
                  {formatTaka(heroAmount)}
                </span>
              </div>
            </div>
          </section>

          {/* ─── 6. Bold Editorial Sign-Off (Exact Reference Rhythm) ─── */}
          <div className={isThermal ? "mt-7" : "mt-10"}>
            {isThermal ? (
              <>
                <textarea
                  aria-label="Thank you sign-off"
                  rows={2}
                  value={draft.signoffHeadline}
                  onChange={(e) => setDraft((p) => ({ ...p, signoffHeadline: e.target.value }))}
                  className="kac-bill-edit w-full font-extrabold tracking-[-0.03em] leading-snug text-[#0e0f12] text-lg text-center resize-none overflow-hidden paper:hidden"
                />
                {draft.signoffHeadline.trim() ? (
                  <p className="hidden paper:block font-extrabold tracking-[-0.03em] leading-snug text-[#0e0f12] text-lg text-center whitespace-pre-wrap">
                    {draft.signoffHeadline}
                  </p>
                ) : null}
              </>
            ) : (
              <input
                type="text"
                aria-label="Thank you sign-off"
                value={draft.signoffHeadline}
                onChange={(e) => setDraft((p) => ({ ...p, signoffHeadline: e.target.value }))}
                className="kac-bill-edit w-full font-extrabold tracking-[-0.03em] text-[#0e0f12] text-2xl sm:text-[26px] paper:text-[26px]"
              />
            )}
          </div>

          {/* ─── 7. Bottom-Anchored Workshop Signature Rules & Hairline Footer ─── */}
          <div className={isThermal ? "mt-10" : "mt-auto pt-20 paper:pt-16"}>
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
                    className="kac-bill-edit w-full text-[11.5px] font-semibold text-[#524e47] sm:text-right paper:text-right"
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
