"use client";

import { useSave } from "@/lib/form-guards";
import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Decimal from "decimal.js";
import {
  AlertTriangle,
  Banknote,
  Camera,
  CreditCard,
  Eye,
  HandCoins,
  History,
  Search,
  X,
  FileText,
} from "@/components/ui/icons";
import {
  ACCOUNT_PAY_HOLDERS,
  DUE_COLLECTION_CHANNELS,
  isAccountPayHolder,
  isDueReference,
  type AccountPayHolder,
  type DueCollectionChannel,
  type DueReference,
} from "@/lib/constants";
import { isPdfBill, openPdfBill, readDueBill } from "@/lib/image-compress";
import type { DueRecord, ReferenceDueSummary } from "@/server/dues";
import { collectDueAction, getDueBillImageAction, updateDueBillImageAction } from "@/app/actions/dues";
import { formatDateDisplay } from "@/lib/dates";
import { addMoney, formatTaka, toDecimal, toMoneyString } from "@/lib/money";
import { PremiumSelect, type PremiumSelectOption } from "@/components/ui/premium-select";
import { StatusBadge } from "@/components/ui/status-badge";
import { useReadOnly } from "@/components/layout/read-only-context";
import { useToast } from "@/components/ui/toast";

type ReferenceFilter = DueReference | "legacy" | "all";

function buildDuesHref(opts: {
  q?: string;
  fullyPaid?: boolean;
  ref?: ReferenceFilter;
}): string {
  const sp = new URLSearchParams();
  if (opts.fullyPaid) sp.set("filter", "paid");
  if (opts.ref && opts.ref !== "all") sp.set("ref", opts.ref);
  if (opts.q?.trim()) sp.set("q", opts.q.trim());
  const qs = sp.toString();
  return qs ? `/dues?${qs}` : "/dues";
}

function formatMobileCell(raw: string): { text: string; muted: boolean } {
  const clean = raw.trim();
  if (!clean || clean === "01" || clean === "—") {
    return { text: "—", muted: true };
  }
  return { text: clean, muted: false };
}

const CHANNEL_OPTIONS: PremiumSelectOption[] = DUE_COLLECTION_CHANNELS.map((ch) => ({
  value: ch.value,
  label: ch.label,
  leading:
    ch.value === "cash" ? (
      <span
        className="kac-badge-jewel"
        style={{ background: "linear-gradient(180deg, #169458 0%, #0d6e40 100%)" }}
        aria-hidden="true"
      >
        <Banknote className="h-3 w-3" />
      </span>
    ) : ch.value === "bkash" ? (
      <span
        className="kac-badge-jewel"
        style={{ background: "#ffffff", border: "1px solid rgba(226, 19, 110, 0.28)" }}
        aria-hidden="true"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/bkash-logo.png"
          alt=""
          width={14}
          height={14}
          className="h-3.5 w-3.5 object-contain"
        />
      </span>
    ) : ch.value === "nagad" ? (
      <span
        className="kac-badge-jewel"
        style={{ background: "#ffffff", border: "1px solid rgba(242, 101, 34, 0.34)" }}
        aria-hidden="true"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/nagad-logo.png"
          alt=""
          width={14}
          height={14}
          className="h-3.5 w-3.5 object-contain"
        />
      </span>
    ) : ch.value === "account" ? (
      <span
        className="kac-badge-jewel"
        style={{ background: "#ffffff", border: "1px solid rgba(33, 133, 213, 0.34)" }}
        aria-hidden="true"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/account-pay-icon.png"
          alt=""
          width={15}
          height={15}
          className="h-3.5 w-3.5 object-contain rounded-full"
        />
      </span>
    ) : (
      <span
        className="kac-badge-jewel"
        style={{ background: "linear-gradient(180deg, #2563eb 0%, #1d4ed8 100%)" }}
        aria-hidden="true"
      >
        <CreditCard className="h-3 w-3" />
      </span>
    ),
}));

const HOLDER_OPTIONS: PremiumSelectOption[] = ACCOUNT_PAY_HOLDERS.map((name) => ({ value: name, label: name }));

/** Oldest payment/discount first, each with its installment number and what was still owed after it. */
function withBalances(due: DueRecord) {
  const entries = [...due.payments].sort((a, b) => a.id - b.id);
  const originalTotal = toDecimal(due.dueTotal).plus(toDecimal(due.dueDiscount));
  let settled = new Decimal(0);
  let installmentCount = 0;
  return entries.map((p) => {
    const paid = toDecimal(p.amount);
    const disc = toDecimal(p.discountAmount);
    settled = settled.plus(paid).plus(disc);
    const installmentNo = paid.gt(0) ? ++installmentCount : null;
    return {
      ...p,
      installmentNo,
      balance: Decimal.max(0, originalTotal.minus(settled)),
    };
  });
}

const EXPOSURE_COLORS: Record<string, string> = {
  Rafsun: "#f0be28",
  Hamid: "#38bdf8",
  Ikti: "#a78bfa",
  Karim: "#34d399",
  legacy: "#f87171",
};

export function DuesTableClient({
  items,
  referenceSummaries,
  legacySummary,
  initialReference = "all",
  query = "",
  fullyPaid = false,
  olderHidden = false,
}: {
  items: DueRecord[];
  referenceSummaries: ReferenceDueSummary[];
  legacySummary: { count: number; totalOutstanding: string };
  initialReference?: ReferenceFilter;
  query?: string;
  fullyPaid?: boolean;
  olderHidden?: boolean;
}) {
  const router = useRouter();
  const readOnly = useReadOnly();
  const { toast } = useToast();
  const [activeReference, setActiveReference] = useState<ReferenceFilter>(initialReference);
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [discounts, setDiscounts] = useState<Record<number, string>>({});
  const [channels, setChannels] = useState<Record<number, DueCollectionChannel>>({});
  const [holders, setHolders] = useState<Record<number, AccountPayHolder>>({});
  const canCollect = !readOnly && !fullyPaid;
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [billModal, setBillModal] = useState<{
    dueId: number;
    image: string;
    memoId: number;
    carName: string;
    referenceName: DueReference | null;
  } | null>(null);
  const [billOverrides, setBillOverrides] = useState<Record<number, string>>({});
  const [billLoadError, setBillLoadError] = useState(false);
  const [billLooksDark, setBillLooksDark] = useState(false);
  const [replacingBill, setReplacingBill] = useState(false);
  const [, save] = useSave();

  const handleBillImageLoad = (imgEl: HTMLImageElement) => {
    setBillLoadError(false);
    setBillLooksDark(false);
    try {
      const w = imgEl.naturalWidth;
      const h = imgEl.naturalHeight;
      // Only check real camera/photo images (skip tiny synthetic test fixtures)
      if (w < 16 || h < 16) return;
      const sample = document.createElement("canvas");
      sample.width = 16;
      sample.height = 16;
      const ctx = sample.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(imgEl, 0, 0, 16, 16);
      const data = ctx.getImageData(0, 0, 16, 16).data;
      let sum = 0;
      const pxCount = data.length / 4;
      for (let i = 0; i < data.length; i += 4) {
        sum += (data[i]! + data[i + 1]! + data[i + 2]!) / 3;
      }
      const avg = sum / Math.max(1, pxCount);
      if (avg < 8) {
        setBillLooksDark(true);
      }
    } catch {
      // Ignore canvas read errors
    }
  };

  const handleReplaceBillPhoto = async (file: File | undefined) => {
    if (!file || !billModal) return;
    setReplacingBill(true);
    try {
      const compressed = await readDueBill(file);
      const res = await updateDueBillImageAction({
        dueId: billModal.dueId,
        billImage: compressed,
      });
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      setBillOverrides((prev) => ({ ...prev, [billModal.dueId]: compressed }));
      setBillLoadError(false);
      setBillLooksDark(false);
      setBillModal((prev) => (prev ? { ...prev, image: compressed } : null));
      toast(`Updated due bill for Memo #${billModal.memoId}.`, "success");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not process bill photo.", "error");
    } finally {
      setReplacingBill(false);
    }
  };

  useEffect(() => {
    const onPopState = () => {
      const sp = new URLSearchParams(window.location.search);
      const raw = sp.get("ref")?.trim() ?? "all";
      const next: ReferenceFilter =
        raw === "legacy" ? "legacy" : isDueReference(raw) ? raw : "all";
      setActiveReference(next);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (!billModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setBillModal(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [billModal]);

  const selectReference = (nextRef: ReferenceFilter) => {
    setActiveReference(nextRef);
    const nextHref = buildDuesHref({ q: query, fullyPaid, ref: nextRef });
    if (typeof window !== "undefined") {
      window.history.replaceState(window.history.state, "", nextHref);
    }
  };

  const handleRefLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    nextRef: ReferenceFilter
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    selectReference(nextRef);
  };

  const visibleItems = useMemo(() => {
    if (activeReference === "all") return items;
    if (activeReference === "legacy") return items.filter((d) => d.referenceName === null);
    return items.filter((d) => d.referenceName === activeReference);
  }, [items, activeReference]);

  const visibleTotalOutstanding = useMemo(
    () => toMoneyString(addMoney(...visibleItems.map((d) => (fullyPaid ? d.dueReceived : d.remaining)))),
    [visibleItems, fullyPaid]
  );

  const visibleTotalDec = useMemo(
    () => toDecimal(visibleTotalOutstanding),
    [visibleTotalOutstanding]
  );

  const totalAllCount = useMemo(
    () => referenceSummaries.reduce((s, r) => s + r.count, 0) + legacySummary.count,
    [referenceSummaries, legacySummary.count]
  );

  const listedCount = fullyPaid ? items.length : totalAllCount;
  const listedLegacyCount = fullyPaid
    ? items.filter((d) => d.referenceName === null).length
    : legacySummary.count;

  const openBill = async (due: DueRecord) => {
    const image =
      billOverrides[due.dueId] ?? due.billImage ?? (await getDueBillImageAction(due.dueId).catch(() => null));
    if (!image) {
      toast("Could not load this bill photo. Check the connection and try again.", "error");
      return;
    }
    setBillLoadError(false);
    setBillLooksDark(false);
    setBillModal({
      dueId: due.dueId,
      image,
      memoId: due.memoId,
      carName: due.carName,
      referenceName: due.referenceName,
    });
  };

  const exposureSegments = useMemo(() => {
    const segments = [
      ...referenceSummaries.map((r) => ({
        key: r.reference,
        label: r.reference,
        amount: toDecimal(r.totalOutstanding),
        color: EXPOSURE_COLORS[r.reference] ?? "#f0be28",
      })),
      ...(legacySummary.count > 0
        ? [
            {
              key: "legacy",
              label: "Legacy",
              amount: toDecimal(legacySummary.totalOutstanding),
              color: EXPOSURE_COLORS.legacy,
            },
          ]
        : []),
    ];
    const sum = segments.reduce((acc, s) => acc.plus(s.amount), toDecimal(0));
    return { segments, sum };
  }, [referenceSummaries, legacySummary]);

  const handleDiscountChange = (due: DueRecord, raw: string) => {
    if (raw !== "" && !/^\d*(\.\d{0,2})?$/.test(raw)) return;
    const remDec = toDecimal(due.remaining);
    const prevDisc = Decimal.max(0, toDecimal(discounts[due.dueId] ?? ""));
    const nextDisc = Decimal.max(0, toDecimal(raw));
    setDiscounts((prev) => ({ ...prev, [due.dueId]: raw }));

    const currentAmtRaw = amounts[due.dueId]?.trim() ?? "";
    if (currentAmtRaw) {
      const currentAmt = toDecimal(currentAmtRaw);
      const prevFull = Decimal.max(0, remDec.minus(prevDisc));
      if (currentAmt.eq(prevFull) || currentAmt.eq(remDec)) {
        const nextFull = Decimal.max(0, remDec.minus(nextDisc));
        setAmounts((prev) => ({
          ...prev,
          [due.dueId]: nextFull.gt(0) ? nextFull.toFixed(2) : "",
        }));
      }
    }
  };

  const handleCollect = (due: DueRecord) => {
    const rawAmt = amounts[due.dueId]?.trim() ?? "";
    const rawDisc = discounts[due.dueId]?.trim() ?? "";
    const parsedAmt = rawAmt ? toDecimal(rawAmt) : new Decimal(0);
    const parsedDisc = rawDisc ? toDecimal(rawDisc) : new Decimal(0);
    const remDec = toDecimal(due.remaining);

    if (parsedAmt.lt(0) || parsedDisc.lt(0)) {
      toast("Payment and discount amounts cannot be negative.", "error");
      return;
    }
    if (parsedAmt.lte(0) && parsedDisc.lte(0)) {
      toast("Enter a payment amount or discount greater than ৳ 0.00.", "error");
      return;
    }
    if (parsedDisc.gt(remDec)) {
      toast(`Discount cannot exceed remaining balance (${formatTaka(due.remaining)}).`, "error");
      return;
    }
    if (parsedAmt.plus(parsedDisc).gt(remDec)) {
      toast(
        parsedDisc.gt(0)
          ? `Payment + discount cannot exceed remaining balance (${formatTaka(due.remaining)}).`
          : `Amount cannot exceed remaining balance (${formatTaka(due.remaining)}).`,
        "error"
      );
      return;
    }

    const paymentMethod = channels[due.dueId] ?? "cash";
    const channelLabel =
      DUE_COLLECTION_CHANNELS.find((c) => c.value === paymentMethod)?.label ?? "Cash";
    const accountHolder =
      parsedAmt.gt(0) && paymentMethod === "account" ? (holders[due.dueId] ?? null) : null;
    if (parsedAmt.gt(0) && paymentMethod === "account" && !accountHolder) {
      toast("Select whose account received payment (Rafsun, Ikti, Karim, or Hamid).", "error");
      document.getElementById(`due-holder-${due.dueId}`)?.focus();
      return;
    }

    setPendingId(due.dueId);
    save(async () => {
      setPendingId(null);
      const res = await collectDueAction({
        dueId: due.dueId,
        amount: Number(parsedAmt.toFixed(2)),
        discount: Number(parsedDisc.toFixed(2)),
        paymentMethod,
        accountHolder,
      });
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      setAmounts((prev) => ({ ...prev, [due.dueId]: "" }));
      setDiscounts((prev) => ({ ...prev, [due.dueId]: "" }));

      const settledMsg = toDecimal(res.newRemaining).gt(0)
        ? `${formatTaka(res.newRemaining)} stays due.`
        : "This due is now fully settled and moved to Fully Paid.";

      if (parsedAmt.gt(0) && parsedDisc.gt(0)) {
        toast(
          `Added ${formatTaka(parsedAmt)} to ${channelLabel} with ${formatTaka(parsedDisc)} discount (Memo #${due.memoId} — shown on New Sale Memo). ${settledMsg}`,
          "success"
        );
      } else if (parsedDisc.gt(0)) {
        toast(`Applied ${formatTaka(parsedDisc)} discount on Memo #${due.memoId}. ${settledMsg}`, "success");
      } else {
        toast(
          `Added ${formatTaka(parsedAmt)} to ${channelLabel} (Memo #${due.memoId} — shown on New Sale Memo). ${
            toDecimal(res.newRemaining).gt(0)
              ? `${formatTaka(res.newRemaining)} stays due.`
              : "This due is now fully paid. Its installments stay under Fully Paid."
          }`,
          "success"
        );
      }
      router.refresh();
    });
  };

  return (
    <>
      {/* Flagship Obsidian Receivables Command Deck */}
      <section className="kac-exec-deck">
        {/* Top Deck Header */}
        <div className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl sm:text-[24px] font-bold tracking-[-0.025em] text-white">
                Counter Dues
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-[11px] font-semibold text-[#F5CA4C] num">
                <span className="h-1.5 w-1.5 rounded-full bg-[#34d399]" aria-hidden="true" />
                {totalAllCount} {totalAllCount === 1 ? "open bill" : "open bills"}
              </span>
            </div>
            <p className="mt-1 text-xs sm:text-[13px] text-[#B5B2A8] max-w-[66ch]">
              Authorized credit ledger for Rafsun, Hamid, Ikti &amp; Karim with signed bill proof.
            </p>
          </div>

          <div
            className="inline-flex items-center gap-1 rounded-[10px] border border-white/10 bg-white/[0.05] p-1 shrink-0"
            role="group"
            aria-label="Due balance scope"
          >
            <Link
              href={buildDuesHref({ q: query, fullyPaid: false, ref: activeReference })}
              prefetch={false}
              aria-current={!fullyPaid ? "page" : undefined}
              className="rounded-[7px] px-3 py-1.5 text-xs font-semibold transition-colors"
              style={
                !fullyPaid
                  ? {
                      backgroundColor: "#F0BE28",
                      color: "#111214",
                      boxShadow: "0 1px 2px rgba(0, 0, 0, 0.35)",
                    }
                  : { color: "#D5D3CB" }
              }
            >
              Outstanding
            </Link>
            <Link
              href={buildDuesHref({ q: query, fullyPaid: true, ref: activeReference })}
              prefetch={false}
              aria-current={fullyPaid ? "page" : undefined}
              className="rounded-[7px] px-3 py-1.5 text-xs font-semibold transition-colors"
              style={
                fullyPaid
                  ? {
                      backgroundColor: "#F0BE28",
                      color: "#111214",
                      boxShadow: "0 1px 2px rgba(0, 0, 0, 0.35)",
                    }
                  : { color: "#D5D3CB" }
              }
            >
              Fully Paid
            </Link>
          </div>
        </div>

        {/* Integrated 5-Column Reference Telemetry Strip */}
        <div
          aria-label="Dues by Authorized Reference"
          className="grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.08]"
        >
          {referenceSummaries.map((refSummary) => {
            const isActive = activeReference === refSummary.reference;
            const nextRef: ReferenceFilter = isActive ? "all" : refSummary.reference;
            const hasOpen = toDecimal(refSummary.totalOutstanding).gt(0);

            return (
              <a
                key={refSummary.reference}
                href={buildDuesHref({ q: query, fullyPaid, ref: nextRef })}
                onClick={(e) => handleRefLinkClick(e, nextRef)}
                aria-current={isActive ? "page" : undefined}
                className="group relative px-4 py-3.5 flex flex-col justify-between gap-2.5 transition-colors hover:bg-white/[0.05] focus-visible:outline-offset-[-2px]"
                style={
                  isActive
                    ? {
                        backgroundColor: "rgba(240, 190, 40, 0.12)",
                        boxShadow: "inset 0 2px 0 #F0BE28",
                      }
                    : undefined
                }
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="inline-flex items-center justify-center h-7 w-7 rounded-full font-bold text-[11px] shrink-0 transition-colors"
                      style={
                        isActive
                          ? {
                              backgroundColor: "#F0BE28",
                              color: "#111214",
                            }
                          : {
                              backgroundColor: "rgba(240, 190, 40, 0.14)",
                              color: "#F5CA4C",
                              border: "1px solid rgba(240, 190, 40, 0.25)",
                            }
                      }
                      aria-hidden="true"
                    >
                      {refSummary.reference[0]}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-bold tracking-tight text-white leading-tight truncate">
                        {refSummary.reference}
                      </div>
                      <div className="text-[10.5px] text-[#A8A59E] leading-tight truncate">
                        Authorized Reference
                      </div>
                    </div>
                  </div>
                  <span
                    className="inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold num shrink-0"
                    style={
                      hasOpen
                        ? {
                            backgroundColor: "rgba(248, 113, 113, 0.16)",
                            color: "#FCA5A5",
                            border: "1px solid rgba(248, 113, 113, 0.3)",
                          }
                        : {
                            backgroundColor: "rgba(255, 255, 255, 0.06)",
                            color: "#A8A59E",
                            border: "1px solid rgba(255, 255, 255, 0.08)",
                          }
                    }
                  >
                    {refSummary.count} {refSummary.count === 1 ? "bill" : "bills"}
                  </span>
                </div>

                <div className="flex items-baseline justify-between gap-2 pt-1">
                  <span className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#9C9990]">
                    {isActive ? "Active Filter" : "Open Due"}
                  </span>
                  <span
                    className="num text-lg font-bold tracking-tight"
                    style={{ color: hasOpen ? "#FCA5A5" : "#D5D3CB" }}
                  >
                    {formatTaka(refSummary.totalOutstanding)}
                  </span>
                </div>
              </a>
            );
          })}

          {/* Column 5: Focal Total / Active Receivable Readout */}
          <div className="col-span-2 lg:col-span-1 px-5 py-4 bg-white/[0.03] flex flex-row lg:flex-col items-baseline lg:items-end justify-between gap-1.5">
            <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.11em] text-[#F5CA4C]">
              <HandCoins className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {fullyPaid
                  ? "Collected in Full"
                  : activeReference === "all"
                  ? "Total Receivable"
                  : activeReference === "legacy"
                    ? "Legacy Receivable"
                    : `${activeReference}'s Due`}
              </span>
            </div>
            <div className="text-right">
              <div
                className="num text-2xl sm:text-[26px] font-bold tracking-tight leading-none"
                style={{ color: visibleTotalDec.gt(0) && !fullyPaid ? "#FCA5A5" : "#6EE7B7" }}
              >
                {formatTaka(visibleTotalOutstanding)}
              </div>
              <div className="mt-1 text-[11px] text-[#B5B2A8] num">
                {visibleItems.length} {visibleItems.length === 1 ? "bill shown" : "bills shown"}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Deck Sync & Exposure Ribbon */}
        <div className="px-5 sm:px-6 py-2.5 border-t border-white/[0.08] bg-black/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
          <div className="flex items-start sm:items-center gap-2 text-[#C9C7C0]">
            <span
              className="h-1.5 w-1.5 rounded-full bg-[#34d399] shrink-0 mt-1.5 sm:mt-0"
              aria-hidden="true"
            />
            <span>
              Collections received in Cash sync straight into today&apos;s{" "}
              <strong className="text-white font-semibold">New Sale Memo</strong> cash drawer.
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div
              className="h-1.5 w-36 rounded-full overflow-hidden flex gap-0.5 bg-white/10"
              aria-hidden="true"
            >
              {exposureSegments.sum.gt(0) ? (
                exposureSegments.segments.map((seg) => {
                  const pct = seg.amount.dividedBy(exposureSegments.sum).times(100).toNumber();
                  if (pct <= 0) return null;
                  return (
                    <span
                      key={seg.key}
                      style={{ width: `${Math.max(4, pct)}%`, backgroundColor: seg.color }}
                      className="h-full rounded-full"
                    />
                  );
                })
              ) : (
                <span className="h-full w-full bg-[#34d399]/60 rounded-full" />
              )}
            </div>
            <span className="text-[11px] text-[#A8A59E] num">
              {legacySummary.count > 0 ? `${legacySummary.count} legacy` : "100% referenced"}
            </span>
          </div>
        </div>
      </section>

      {/* Unified Precision Receivables Ledger Sheet */}
      <section className="kac-sheet overflow-hidden">
        {/* Integrated Filter & Search Toolbar */}
        <div
          className="px-4 sm:px-5 py-3 border-b flex flex-wrap items-center justify-between gap-3"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--bg-subtle)",
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <nav aria-label="Filter dues by reference" className="kac-tablist">
              <a
                href={buildDuesHref({ q: query, fullyPaid, ref: "all" })}
                onClick={(e) => handleRefLinkClick(e, "all")}
                aria-current={activeReference === "all" ? "page" : undefined}
                className="kac-tab py-1.5 px-3 text-xs"
              >
                All ({listedCount})
              </a>
              {listedLegacyCount > 0 ? (
                <a
                  href={buildDuesHref({ q: query, fullyPaid, ref: "legacy" })}
                  onClick={(e) => handleRefLinkClick(e, "legacy")}
                  aria-current={activeReference === "legacy" ? "page" : undefined}
                  className="kac-tab py-1.5 px-3 text-xs"
                >
                  Legacy / Unassigned ({listedLegacyCount})
                </a>
              ) : null}
            </nav>

            {activeReference !== "all" && activeReference !== "legacy" ? (
              <span
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold"
                style={{
                  backgroundColor: "var(--gold-soft)",
                  borderColor: "var(--border-strong)",
                  color: "var(--gold-text)",
                }}
              >
                <span>Reference: {activeReference}</span>
                <button
                  type="button"
                  onClick={() => selectReference("all")}
                  aria-label={`Clear ${activeReference} reference filter`}
                  className="inline-flex items-center justify-center rounded-full h-4.5 w-4.5 hover:opacity-75 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ) : null}
          </div>

          <form
            method="GET"
            action="/dues"
            className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:ml-auto"
          >
            {fullyPaid ? <input type="hidden" name="filter" value="paid" /> : null}
            {activeReference !== "all" ? (
              <input type="hidden" name="ref" value={activeReference} />
            ) : null}
            <div className="relative flex-1 sm:flex-initial sm:w-72">
              <Search
                className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: "var(--fg-muted)" }}
                aria-hidden="true"
              />
              <label htmlFor="dues-search" className="sr-only">
                Search dues by mobile, car name, reference, or memo number
              </label>
              <input
                id="dues-search"
                name="q"
                type="search"
                defaultValue={query}
                placeholder="Car, reg #, mobile, ref, or memo #..."
                className="kac-input kac-input-compact pl-8 w-full"
              />
            </div>
            <button type="submit" className="kac-btn kac-btn-secondary kac-btn-sm h-9 px-3">
              Search
            </button>
            {query ? (
              <Link
                href={buildDuesHref({ fullyPaid, ref: "all" })}
                prefetch={false}
                className="kac-btn kac-btn-ghost kac-btn-sm h-9 px-2.5"
              >
                Reset
              </Link>
            ) : null}
          </form>
        </div>

        {/* Precision Receivables Table */}
        <div className="overflow-x-auto">
          <table className="kac-table [&_thead_th]:px-2.5 [&_tbody_td]:px-2.5 [&_thead_th:first-child]:pl-4 [&_tbody_td:first-child]:pl-4 [&_thead_th:last-child]:pr-4 [&_tbody_td:last-child]:pr-4">
            <thead>
              <tr>
                <th>Memo &amp; Ref</th>
                <th>ID</th>
                <th>Date</th>
                <th>Mobile</th>
                <th>Vehicle · Service</th>
                <th className="text-right">Total</th>
                <th className="text-right">Paid</th>
                <th className="text-right">{fullyPaid ? "Finished" : "Remaining"}</th>
                {canCollect ? <th className="w-[20.4rem]">Receive Installment or Full</th> : null}
              </tr>
            </thead>
            <tbody>
              {visibleItems.length === 0 ? (
                <tr>
                  <td colSpan={canCollect ? 9 : 8} className="py-14 px-6 text-center">
                    <div className="inline-flex flex-col items-center gap-2 max-w-sm">
                      <span className="kac-icon-plate kac-icon-plate-lg" aria-hidden="true">
                        <HandCoins className="h-4.5 w-4.5" />
                      </span>
                      <div className="text-sm font-semibold">
                        {fullyPaid
                          ? "No fully paid dues match this view"
                          : activeReference !== "all" && activeReference !== "legacy"
                          ? `No open dues under ${activeReference}`
                          : "No outstanding dues match this view"}
                      </div>
                      <p className="text-xs leading-relaxed" style={{ color: "var(--fg-muted)" }}>
                        {fullyPaid
                          ? "Once a due is paid in full it moves here, with every installment and its date."
                          : activeReference !== "all"
                          ? "All bills for this filter are settled, or switch back to All to inspect every credit bill."
                          : "When a row is marked Due on New Sale Memo with an authorized Reference and bill photo, it appears here."}
                      </p>
                      {activeReference !== "all" ? (
                        <button
                          type="button"
                          onClick={() => selectReference("all")}
                          className="mt-1 kac-btn kac-btn-secondary kac-btn-sm"
                        >
                          Show All Dues
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ) : (
                visibleItems.map((due) => {
                  const isBusy = pendingId === due.dueId;
                  const val = amounts[due.dueId] ?? "";
                  const discVal = discounts[due.dueId] ?? "";
                  const remDec = toDecimal(due.remaining);
                  const discDec = Decimal.max(0, toDecimal(discVal));
                  const payDec = Decimal.max(0, toDecimal(val));
                  const maxPayable = Decimal.max(0, remDec.minus(discDec));
                  const afterTotal = remDec.minus(payDec).minus(discDec);
                  const discountOnly = discDec.gt(0) && payDec.lte(0);
                  const ch = channels[due.dueId] ?? "cash";
                  const installments = withBalances(due);
                  const paidInstallmentCount = due.payments.filter((p) => toDecimal(p.amount).gt(0)).length;
                  const mobile = formatMobileCell(due.customerMobile);
                  const carTitle = due.carName?.trim() || "Walk-in vehicle";

                  return (
                    <React.Fragment key={due.dueId}>
                      <tr>
                        <td className="align-middle whitespace-nowrap">
                          <div className="font-bold num text-sm tracking-tight">#{due.memoId}</div>
                          {due.referenceName ? (
                            <span
                              className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-bold mt-1"
                              style={{
                                backgroundColor: "var(--gold-soft)",
                                borderColor: "var(--border-strong)",
                                color: "var(--gold-text)",
                              }}
                            >
                              Ref: {due.referenceName}
                            </span>
                          ) : (
                            <span
                              className="inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-medium mt-1"
                              style={{
                                backgroundColor: "var(--bg-subtle)",
                                borderColor: "var(--border-subtle)",
                                color: "var(--fg-muted)",
                              }}
                            >
                              Legacy
                            </span>
                          )}
                        </td>

                        <td
                          className="num text-xs align-middle whitespace-nowrap"
                          style={{ color: "var(--fg-muted)" }}
                        >
                          #{due.dueId}
                        </td>

                        <td className="num text-xs whitespace-nowrap align-middle">
                          {formatDateDisplay(due.dueDate)}
                        </td>

                        <td
                          className="num text-xs align-middle whitespace-nowrap"
                          style={{ color: mobile.muted ? "var(--fg-muted)" : "var(--fg-primary)" }}
                        >
                          {mobile.text}
                        </td>

                        <td className="align-middle">
                          <div className="flex flex-wrap items-center gap-1.5 leading-snug">
                            <span
                              className="font-semibold text-sm"
                              style={{
                                color: due.carName?.trim()
                                  ? "var(--fg-primary)"
                                  : "var(--fg-muted)",
                              }}
                            >
                              {carTitle}
                            </span>
                            {due.carColor ? (
                              <span
                                className="capitalize text-[11px] font-medium rounded px-1.5 py-0.5"
                                style={{
                                  backgroundColor: "var(--bg-subtle)",
                                  color: "var(--fg-secondary)",
                                }}
                              >
                                {due.carColor}
                              </span>
                            ) : null}
                            {due.carReg ? (
                              <span
                                className="text-[11px] num"
                                style={{ color: "var(--fg-muted)" }}
                              >
                                {due.carReg}
                              </span>
                            ) : null}
                          </div>
                          <div
                            className="text-xs leading-snug mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1"
                            style={{ color: "var(--fg-secondary)" }}
                          >
                            <span>{due.serviceName}</span>
                            {due.staffName && due.staffName !== "—" ? (
                              <span className="text-[11px]" style={{ color: "var(--fg-muted)" }}>
                                · {due.staffName}
                              </span>
                            ) : null}
                            {billOverrides[due.dueId] || due.hasBillImage ? (
                              <button
                                type="button"
                                onClick={() => void openBill(due)}
                                className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold cursor-pointer transition-opacity hover:opacity-80"
                                style={{
                                  backgroundColor: "var(--gold-soft)",
                                  borderColor: "var(--border-strong)",
                                  color: "var(--gold-text)",
                                }}
                              >
                                <Eye className="h-3 w-3" />
                                View Due Bill
                              </button>
                            ) : null}
                          </div>
                        </td>

                        <td className="text-right num font-medium align-middle whitespace-nowrap">
                          <div>{formatTaka(due.dueTotal)}</div>
                          {toDecimal(due.dueDiscount).gt(0) ? (
                            <div className="text-[10.5px] font-semibold" style={{ color: "var(--gold-text)" }}>
                              Disc −{formatTaka(due.dueDiscount)}
                            </div>
                          ) : null}
                          {due.grossTotal &&
                          toDecimal(due.grossTotal).gt(toDecimal(due.dueTotal)) ? (
                            <div className="text-[10.5px]" style={{ color: "var(--fg-muted)" }}>
                              Bill {formatTaka(due.grossTotal)}
                            </div>
                          ) : null}
                        </td>

                        <td
                          className="text-right num text-xs align-middle whitespace-nowrap"
                          style={{ color: "var(--success-fg)" }}
                        >
                          <div className="font-semibold">{formatTaka(due.dueReceived)}</div>
                          {paidInstallmentCount > 0 ? (
                            <div className="text-[11px] mt-0.5" style={{ color: "var(--fg-muted)" }}>
                              {paidInstallmentCount} installment{paidInstallmentCount === 1 ? "" : "s"}
                            </div>
                          ) : null}
                        </td>

                        <td className="text-right num align-middle whitespace-nowrap">
                          {fullyPaid ? (
                            <>
                              <StatusBadge status="paid" label="Fully paid" />
                              <div className="mt-1 text-[11px]" style={{ color: "var(--fg-muted)" }}>
                                {formatDateDisplay(installments.at(-1)?.paidDate)}
                              </div>
                            </>
                          ) : (
                            <span
                              className="inline-flex items-center rounded-md px-2 py-1 text-sm font-bold"
                              style={{
                                backgroundColor: "var(--status-unpaid-bg)",
                                color: "var(--status-unpaid-fg)",
                              }}
                            >
                              {formatTaka(due.remaining)}
                            </span>
                          )}
                        </td>

                        {canCollect ? (
                          <td className="align-middle">
                            <form
                              className="space-y-1.5"
                              onSubmit={(e) => {
                                e.preventDefault();
                                handleCollect(due);
                              }}
                            >
                              <div className="flex items-center gap-1.5 flex-nowrap">
                                <div className="flex items-center shrink-0">
                                  <label htmlFor={`due-pay-${due.dueId}`} className="sr-only">
                                    Amount received for due #{due.dueId}
                                  </label>
                                  <input
                                    id={`due-pay-${due.dueId}`}
                                    type="number"
                                    min={discDec.gt(0) ? "0" : "0.01"}
                                    max={maxPayable.toFixed(2)}
                                    step="0.01"
                                    value={val}
                                    onChange={(e) =>
                                      setAmounts((prev) => ({
                                        ...prev,
                                        [due.dueId]: e.target.value,
                                      }))
                                    }
                                    placeholder="Any ৳"
                                    title={`Any amount up to ${formatTaka(maxPayable)}. The rest stays due.`}
                                    className="kac-input kac-input-compact num w-[4.3rem] px-2 text-right rounded-r-none border-r-0"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setAmounts((prev) => ({
                                        ...prev,
                                        [due.dueId]: maxPayable.gt(0) ? maxPayable.toFixed(2) : "",
                                      }))
                                    }
                                    className="kac-btn kac-btn-secondary kac-btn-sm rounded-l-none px-1.5 h-[34px] text-[11px] font-bold"
                                    title={
                                      discDec.gt(0)
                                        ? `Fill remaining after discount (${formatTaka(maxPayable)})`
                                        : "Fill full remaining balance"
                                    }
                                  >
                                    Full
                                  </button>
                                </div>

                                <div className="w-[8.1rem] shrink-0 space-y-1">
                                  <label htmlFor={`due-ch-${due.dueId}`} className="sr-only">
                                    Payment channel for due #{due.dueId}
                                  </label>
                                  <PremiumSelect
                                    id={`due-ch-${due.dueId}`}
                                    value={ch}
                                    options={CHANNEL_OPTIONS}
                                    compact
                                    minMenuWidth={160}
                                    onChange={(nextCh) =>
                                      setChannels((prev) => ({
                                        ...prev,
                                        [due.dueId]: nextCh as DueCollectionChannel,
                                      }))
                                    }
                                  />
                                  {ch === "account" ? (
                                    <>
                                      <label htmlFor={`due-holder-${due.dueId}`} className="sr-only">
                                        Whose account received due #{due.dueId}
                                      </label>
                                      <PremiumSelect
                                        id={`due-holder-${due.dueId}`}
                                        value={holders[due.dueId] ?? ""}
                                        options={HOLDER_OPTIONS}
                                        placeholder="Whose account?"
                                        compact
                                        minMenuWidth={160}
                                        onChange={(name) => {
                                          if (isAccountPayHolder(name)) {
                                            setHolders((prev) => ({ ...prev, [due.dueId]: name }));
                                          }
                                        }}
                                      />
                                    </>
                                  ) : null}
                                </div>

                                <button
                                  type="submit"
                                  disabled={isBusy}
                                  className="kac-btn kac-btn-primary kac-btn-sm h-[34px] px-2.5 whitespace-nowrap shrink-0"
                                  title={
                                    discountOnly
                                      ? "Apply discount to reduce this due without collecting cash"
                                      : "Receive payment and showcase on today's New Sale Memo register"
                                  }
                                >
                                  <HandCoins className="h-3.5 w-3.5" />
                                  {isBusy ? "..." : discountOnly ? "Apply" : "Receive"}
                                </button>
                              </div>

                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <div className="flex items-center gap-1.5">
                                  <label
                                    htmlFor={`due-disc-${due.dueId}`}
                                    className="font-semibold shrink-0"
                                    style={{ color: "var(--fg-secondary)" }}
                                  >
                                    Disc ৳<span className="sr-only"> for due #{due.dueId}</span>
                                  </label>
                                  <input
                                    id={`due-disc-${due.dueId}`}
                                    type="text"
                                    inputMode="decimal"
                                    value={discVal}
                                    onChange={(e) => handleDiscountChange(due, e.target.value)}
                                    placeholder="0"
                                    title={`Optional discount in Taka up to ${formatTaka(due.remaining)}`}
                                    className="kac-input kac-input-compact num w-[4.8rem] !h-7 px-2 text-right text-xs"
                                  />
                                </div>
                                {discDec.gt(0) ? (
                                  afterTotal.lt(0) ? (
                                    <span className="font-semibold num" style={{ color: "var(--danger-fg)" }}>
                                      Exceeds due
                                    </span>
                                  ) : afterTotal.eq(0) ? (
                                    <span className="font-semibold num" style={{ color: "var(--success-fg)" }}>
                                      Full settle
                                    </span>
                                  ) : payDec.gt(0) ? (
                                    <span className="font-medium num" style={{ color: "var(--fg-secondary)" }}>
                                      {formatTaka(afterTotal)} left
                                    </span>
                                  ) : (
                                    <span className="font-medium num" style={{ color: "var(--gold-text)" }}>
                                      Net: {formatTaka(maxPayable)}
                                    </span>
                                  )
                                ) : null}
                              </div>
                            </form>
                          </td>
                        ) : null}
                      </tr>
                      {installments.length > 0 ? (
                        <tr>
                          <td
                            colSpan={canCollect ? 9 : 8}
                            className="px-6 py-3"
                            style={{ backgroundColor: "var(--bg-subtle)" }}
                          >
                            <div
                              className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider mb-1.5"
                              style={{ color: "var(--fg-muted)" }}
                            >
                              <History className="h-3 w-3" aria-hidden="true" />
                              Installments on this {formatTaka(due.dueTotal)} due
                              {toDecimal(due.dueDiscount).gt(0)
                                ? ` (after ${formatTaka(due.dueDiscount)} discount)`
                                : ""}
                            </div>
                            <ol className="space-y-1.5 text-xs">
                              {installments.map((p) => {
                                const hasPayment = toDecimal(p.amount).gt(0);
                                const hasDiscount = toDecimal(p.discountAmount).gt(0);
                                return (
                                  <li key={p.id} className="flex flex-wrap items-center gap-3 num">
                                    <span className="font-semibold">
                                      {p.installmentNo !== null ? `Installment ${p.installmentNo}` : "Discount"}
                                    </span>
                                    <span style={{ color: "var(--fg-muted)" }}>
                                      {formatDateDisplay(p.paidDate)}
                                    </span>
                                    {hasPayment ? (
                                      <span
                                        className="font-semibold"
                                        style={{ color: "var(--success-fg)" }}
                                      >
                                        +{formatTaka(p.amount)}
                                      </span>
                                    ) : null}
                                    {hasDiscount ? (
                                      <span
                                        className="font-semibold"
                                        style={{ color: "var(--gold-text)" }}
                                      >
                                        Disc −{formatTaka(p.discountAmount)}
                                      </span>
                                    ) : null}
                                    {hasPayment ? (
                                      <StatusBadge
                                        status={p.paymentMethod}
                                        label={p.accountHolder ? `Accounts Pay · ${p.accountHolder}` : undefined}
                                      />
                                    ) : null}
                                    <span>{formatTaka(p.balance)} left</span>
                                    {p.note ? (
                                      <span style={{ color: "var(--fg-secondary)" }}>{p.note}</span>
                                    ) : null}
                                  </li>
                                );
                              })}
                            </ol>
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
        {olderHidden ? (
          <p
            className="px-5 py-2.5 border-t text-xs"
            style={{ borderColor: "var(--border-subtle)", color: "var(--fg-muted)" }}
          >
            Showing the {items.length} most recently finished dues. Search by car, mobile or memo # for older ones.
          </p>
        ) : null}
      </section>

      {billModal ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Due bill photo for Memo #${billModal.memoId}`}
          className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/75 backdrop-blur-[2px]"
          onClick={() => setBillModal(null)}
        >
          <div
            className="kac-sheet max-w-2xl w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="px-5 py-3.5 flex items-center justify-between gap-3 border-b"
              style={{
                backgroundColor: "#111214",
                borderColor: "#262930",
                color: "#F4F3EF",
              }}
            >
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-white truncate">
                  Due Bill Proof · Memo #{billModal.memoId} ({billModal.carName || "Vehicle"})
                </h2>
                {billModal.referenceName ? (
                  <p className="text-xs mt-0.5 text-[#F5CA4C]">
                    Authorized Reference: <strong>{billModal.referenceName}</strong>
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setBillModal(null)}
                aria-label="Close due bill viewer"
                className="p-1.5 rounded-lg text-[#D5D3CB] hover:bg-white/10 hover:text-white cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div
              className="p-4 flex flex-col items-center justify-center gap-3 max-h-[72vh] overflow-auto"
              style={{ backgroundColor: "var(--bg-subtle)" }}
            >
              {isPdfBill(billModal.image) ? (
                <div
                  className="rounded-xl border px-5 py-8 text-center max-w-md space-y-3"
                  style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
                >
                  <FileText className="h-8 w-8 mx-auto" style={{ color: "var(--gold-text)" }} aria-hidden="true" />
                  <p className="text-sm font-semibold">This due bill is a PDF.</p>
                  <button type="button" onClick={() => openPdfBill(billModal.image)} className="kac-btn kac-btn-primary kac-btn-sm">
                    Open PDF
                  </button>
                </div>
              ) : billLoadError ? (
                <div
                  className="rounded-xl border px-5 py-8 text-center max-w-md space-y-2"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <AlertTriangle
                    className="h-6 w-6 mx-auto"
                    style={{ color: "var(--gold-text)" }}
                    aria-hidden="true"
                  />
                  <p className="text-sm font-semibold">Unable to display this bill photo</p>
                  <p className="text-xs" style={{ color: "var(--fg-muted)" }}>
                    The stored image data could not be rendered. Upload a fresh photo of the due bill below.
                  </p>
                </div>
              ) : (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  key={billModal.image.slice(-32)}
                  src={billModal.image}
                  alt={`Signed due bill for Memo #${billModal.memoId}`}
                  onLoad={(e) => handleBillImageLoad(e.currentTarget)}
                  onError={() => setBillLoadError(true)}
                  className="max-h-[60vh] max-w-full w-auto object-contain rounded-lg border"
                  style={{ borderColor: "var(--border-subtle)", backgroundColor: "#ffffff" }}
                />
              )}

              {billLooksDark && !billLoadError ? (
                <div
                  role="status"
                  className="w-full rounded-lg border px-3.5 py-2.5 text-xs flex items-start gap-2"
                  style={{
                    backgroundColor: "var(--gold-soft)",
                    borderColor: "var(--border-strong)",
                    color: "var(--fg-primary)",
                  }}
                >
                  <AlertTriangle
                    className="h-4 w-4 shrink-0 mt-0.5"
                    style={{ color: "var(--gold-text)" }}
                    aria-hidden="true"
                  />
                  <span>
                    This saved photo is completely dark (captured with lens covered or in total darkness). Use{" "}
                    <strong>Replace Bill</strong> below to upload a clear bill image.
                  </span>
                </div>
              ) : null}
            </div>

            <div
              className="px-5 py-3 border-t flex flex-wrap items-center justify-between gap-2"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--bg-surface)",
              }}
            >
              <a
                href={billModal.image}
                download={`due-bill-memo-${billModal.memoId}.${isPdfBill(billModal.image) ? "pdf" : "jpg"}`}
                className="kac-btn kac-btn-secondary kac-btn-sm"
              >
                Download
              </a>

              {!readOnly ? (
                <div className="flex items-center gap-2">
                  <input
                    id="replace-due-bill-input"
                    type="file"
                    accept="image/*,application/pdf"
                    aria-label="Replace due bill photo or PDF"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      void handleReplaceBillPhoto(f);
                      e.target.value = "";
                    }}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    disabled={replacingBill}
                    onClick={() => document.getElementById("replace-due-bill-input")?.click()}
                    className="kac-btn kac-btn-primary kac-btn-sm"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    {replacingBill ? "Uploading..." : "Replace Bill"}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
