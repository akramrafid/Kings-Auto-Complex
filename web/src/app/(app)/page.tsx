import React from "react";
import Link from "next/link";
import { ArrowRight, AlertTriangle, HandCoins } from "lucide-react";
import { requirePageSession } from "@/lib/auth";
import { formatDateDisplay, todayInDhaka } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { formatTaka, toDecimal } from "@/lib/money";
import { getDashboardData, type DashboardMonthPoint } from "@/server/reports";
import { StatusBadge } from "@/components/ui/status-badge";

export const metadata = { title: "Workshop Dashboard" };

function formatMobileDisplay(raw: string): string {
  const clean = raw.trim();
  if (!clean || clean === "01") return "Walk-in";
  return clean;
}

export default async function DashboardPage() {
  await requirePageSession();
  const db = await getDb();
  const today = todayInDhaka();
  const data = await getDashboardData(db, today);

  const todayProfitDec = toDecimal(data.todayProfit);
  const monthProfitDec = toDecimal(data.monthProfit);

  const channelEntries = [
    { key: "cash", label: "Cash", amount: toDecimal(data.todayByStatus.cash), color: "#15803d" },
    { key: "bkash", label: "bKash", amount: toDecimal(data.todayByStatus.bkash), color: "#be185d" },
    { key: "nagad", label: "Nagad", amount: toDecimal(data.todayByStatus.nagad), color: "#c2410c" },
    { key: "card", label: "Card", amount: toDecimal(data.todayByStatus.card), color: "#1d4ed8" },
    { key: "unpaid", label: "Unpaid", amount: toDecimal(data.todayByStatus.unpaid), color: "#b91c1c" },
  ];
  const channelSum = channelEntries.reduce((acc, c) => acc.plus(c.amount), toDecimal(0));

  return (
    /* Single unified 1px hairline-ruled Atelier Specification Folio (zero floating rounded card grids) */
    <div
      className="border"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-strong)",
        borderRadius: "2px",
      }}
    >
      {/* Reversed Obsidian Daily Settlement Register Plate (horizontal datum, zero duplicate quick buttons) */}
      <section
        className="border-b"
        style={{
          backgroundColor: "var(--rail-bg)",
          color: "var(--rail-fg)",
          borderColor: "var(--rail-border)",
        }}
      >
        <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#27272a]">
          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              Counter Operations Ledger
            </h1>
            <span className="font-mono text-xs text-[#F0BE28]">
              {formatDateDisplay(today)} · {data.todayMemoCount} memo
              {data.todayMemoCount === 1 ? "" : "s"}
            </span>
          </div>
          <Link
            href="/reports/monthly"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#F0BE28] hover:underline"
          >
            Monthly Statement <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {/* Disciplined 5-column horizontal ledger strip (balanced 2x2 + full-width net on 390px mobile) */}
        <div className="grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-[#27272a]">
          <RegisterCell label="Today Sales" value={formatTaka(data.todaySales)} />
          <RegisterCell label="Dues Collected" value={formatTaka(data.todayDuesReceived)} />
          <RegisterCell label="Today Expenses" value={formatTaka(data.todayExpenses)} muted />
          <RegisterCell label="Salaries Paid" value={formatTaka(data.todaySalaries)} muted />
          <div className="col-span-2 lg:col-span-1 px-5 py-3.5 bg-[#121214] flex flex-row lg:flex-col items-baseline lg:items-end justify-between">
            <span className="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[#F0BE28]">
              Today Net Profit
            </span>
            <span
              className="num text-xl sm:text-2xl font-bold tracking-tight"
              style={{ color: todayProfitDec.lt(0) ? "#FCA5A5" : "var(--gold-fill)" }}
            >
              {formatTaka(data.todayProfit)}
            </span>
          </div>
        </div>

        {/* Today's Payment Channel Mix Strip */}
        <div
          className="px-5 py-2.5 border-t flex flex-col md:flex-row md:items-center justify-between gap-3"
          style={{ borderColor: "var(--rail-border)", backgroundColor: "var(--rail-surface)" }}
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#9E9B93]">
              Settlement Mix
            </span>
            {channelEntries.map((c) => (
              <span key={c.key} className="inline-flex items-center gap-1.5 num">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: c.color }}
                  aria-hidden="true"
                />
                <span className="text-[#C9C7C0]">{c.label}:</span>
                <strong className="text-white">{formatTaka(c.amount)}</strong>
              </span>
            ))}
          </div>

          <div className="h-1.5 w-full md:w-48 overflow-hidden flex bg-[#262629] shrink-0">
            {channelSum.gt(0)
              ? channelEntries.map((c) => {
                  const pct = c.amount.dividedBy(channelSum).times(100).toNumber();
                  if (pct <= 0) return null;
                  return (
                    <div
                      key={c.key}
                      style={{ width: `${pct}%`, backgroundColor: c.color }}
                      title={`${c.label}: ${formatTaka(c.amount)}`}
                    />
                  );
                })
              : null}
          </div>
        </div>
      </section>

      {/* Main Asymmetric Hairline-Divided Folio Body (8 + 4, shared 1px borders, zero gaps) */}
      <div className="grid grid-cols-1 xl:grid-cols-12">
        {/* Left 8 Columns: 12-Month Trajectory + Recent Sale Memos */}
        <div
          className="xl:col-span-8 xl:border-r divide-y"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          {/* 12-Month Financial Trajectory */}
          <section className="p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
              <div>
                <h2 className="text-lg font-bold tracking-tight">12-Month Profit Trajectory</h2>
                <p className="text-xs mt-0.5" style={{ color: "var(--fg-muted)" }}>
                  Sales + Dues Collected − Expenses − Salaries (rolling 12 months)
                </p>
              </div>
              <span className="num text-xs font-bold" style={{ color: "var(--fg-primary)" }}>
                12-Mo Profit:{" "}
                <span style={{ color: "var(--gold-text)" }}>
                  {formatTaka(data.twelveMonthSeries.reduce((sum, p) => sum + p.profit, 0))}
                </span>
              </span>
            </div>

            <TwelveMonthProfitChart series={data.twelveMonthSeries} />
          </section>

          {/* Recent Sale Memos Ledger */}
          <section>
            <div
              className="px-5 py-3.5 border-b flex items-center justify-between gap-2"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
            >
              <h2 className="text-base font-bold tracking-tight">Recent Sale Memos</h2>
              <Link
                href="/sales?tab=today"
                className="inline-flex items-center gap-1 text-xs font-semibold hover:underline"
                style={{ color: "var(--gold-text)" }}
              >
                Full Sales Ledger <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {/* Desktop table (md+) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="kac-table">
                <thead>
                  <tr>
                    <th>Memo</th>
                    <th>Date</th>
                    <th>Vehicle / Contact</th>
                    <th className="text-center">Lines</th>
                    <th>Status</th>
                    <th className="text-right">Paid</th>
                  </tr>
                </thead>
                <tbody>
                  {data.latestMemos.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
                        No sale memos yet.
                      </td>
                    </tr>
                  ) : (
                    data.latestMemos.map((memo) => (
                      <tr key={memo.memoId}>
                        <td className="font-mono font-bold">#{memo.memoId}</td>
                        <td className="num text-xs whitespace-nowrap">
                          {formatDateDisplay(memo.saleDate)}
                        </td>
                        <td>
                          <div className="font-semibold leading-snug">{memo.carName || "—"}</div>
                          <div className="text-xs" style={{ color: "var(--fg-muted)" }}>
                            {formatMobileDisplay(memo.customerMobile)}
                          </div>
                        </td>
                        <td className="text-center num text-xs">{memo.rowCount}</td>
                        <td>
                          <div className="flex flex-wrap gap-1">
                            {memo.statuses.map((st) => (
                              <StatusBadge key={st} status={st} />
                            ))}
                          </div>
                        </td>
                        <td className="text-right num font-semibold whitespace-nowrap">
                          {formatTaka(memo.totalPaid)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile hairline-ruled compact memo list (< md) exposing Memo, Vehicle, Status & Paid cleanly */}
            <ul
              className="md:hidden divide-y"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              {data.latestMemos.length === 0 ? (
                <li className="px-5 py-6 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
                  No sale memos yet.
                </li>
              ) : (
                data.latestMemos.map((memo) => (
                  <li key={memo.memoId} className="px-4 py-3 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-sm">#{memo.memoId}</span>
                        <span className="mx-1.5 opacity-40">·</span>
                        <span className="font-semibold text-sm">{memo.carName || "—"}</span>
                      </div>
                      <span className="num font-bold text-sm shrink-0">
                        {formatTaka(memo.totalPaid)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span style={{ color: "var(--fg-muted)" }}>
                        {formatDateDisplay(memo.saleDate)} · {formatMobileDisplay(memo.customerMobile)} · {memo.rowCount}L
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {memo.statuses.map((st) => (
                          <StatusBadge key={st} status={st} />
                        ))}
                      </div>
                    </div>
                  </li>
                ))
              )}
            </ul>
          </section>
        </div>

        {/* Right 4 Columns: Hairline-Stacked Financial & Workshop Rail */}
        <div
          className="xl:col-span-4 border-t xl:border-t-0 divide-y"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          {/* Month-to-Date Reconciliation */}
          <section>
            <div
              className="px-5 py-3.5 border-b"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
            >
              <h2 className="text-base font-bold tracking-tight">Month-to-Date Reconciliation</h2>
              <p className="text-xs num" style={{ color: "var(--fg-muted)" }}>
                {formatDateDisplay(data.monthRange.startDate)} —{" "}
                {formatDateDisplay(data.monthRange.endDate)}
              </p>
            </div>
            <dl className="divide-y px-5 text-sm" style={{ borderColor: "var(--border-subtle)" }}>
              <ReconcileLine label="Counter Sales" value={formatTaka(data.monthSales)} />
              <ReconcileLine label="Dues Collected" value={formatTaka(data.monthDuesReceived)} />
              <ReconcileLine
                label="Shop Expenses"
                value={`−${formatTaka(data.monthExpenses)}`}
                muted
              />
              <ReconcileLine
                label="Staff Salaries"
                value={`−${formatTaka(data.monthSalaries)}`}
                muted
              />
              <div className="py-3.5 flex items-baseline justify-between gap-3">
                <dt className="font-bold">Net MTD Profit</dt>
                <dd
                  className="num text-lg font-bold"
                  style={{
                    color: monthProfitDec.lt(0)
                      ? "var(--status-unpaid-fg)"
                      : "var(--status-cash-fg)",
                  }}
                >
                  {formatTaka(data.monthProfit)}
                </dd>
              </div>
            </dl>
          </section>

          {/* Outstanding Customer Dues */}
          <section className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold flex items-center gap-2">
                  <HandCoins className="h-4 w-4" style={{ color: "var(--status-unpaid-fg)" }} />
                  Outstanding Dues
                </h2>
                <p className="text-xs mt-0.5" style={{ color: "var(--fg-muted)" }}>
                  {data.outstandingDuesCount} open balance
                  {data.outstandingDuesCount === 1 ? "" : "s"} awaiting collection
                </p>
              </div>
              <Link
                href="/dues"
                className="kac-btn kac-btn-secondary kac-btn-sm py-1 px-2.5 text-xs"
              >
                Collect
              </Link>
            </div>
            <div
              className="mt-3 num text-2xl font-bold"
              style={{
                color:
                  data.outstandingDuesCount > 0
                    ? "var(--status-unpaid-fg)"
                    : "var(--status-cash-fg)",
              }}
            >
              {formatTaka(data.outstandingDuesTotal)}
            </div>
          </section>

          {/* Latest Job Cards */}
          <section>
            <div
              className="px-5 py-3 border-b flex items-center justify-between"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
            >
              <h2 className="text-sm font-bold">Latest Job Cards</h2>
              <Link
                href="/job-cards"
                className="text-xs font-semibold hover:underline"
                style={{ color: "var(--gold-text)" }}
              >
                All Cards
              </Link>
            </div>
            {data.latestJobcards.length === 0 ? (
              <div className="px-5 py-4 text-xs" style={{ color: "var(--fg-muted)" }}>
                No workshop job cards recorded yet.{" "}
                <Link
                  href="/job-cards/new"
                  className="underline font-semibold"
                  style={{ color: "var(--fg-primary)" }}
                >
                  Open first job card
                </Link>
              </div>
            ) : (
              <ul className="divide-y text-sm" style={{ borderColor: "var(--border-subtle)" }}>
                {data.latestJobcards.map((jc) => (
                  <li key={jc.orderId}>
                    <Link
                      href={`/job-cards/${jc.orderId}`}
                      className="flex items-center justify-between gap-2 px-5 py-2.5 hover:bg-[var(--bg-hover)]"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-xs">#{jc.orderId}</span>
                        <span className="ml-2 font-medium truncate">
                          {jc.customerName || "Unnamed"}
                        </span>
                        <div className="text-xs truncate" style={{ color: "var(--fg-muted)" }}>
                          {jc.vehicle || "Vehicle"} {jc.reg ? `(${jc.reg})` : ""}
                        </div>
                      </div>
                      <span className="text-xs num shrink-0" style={{ color: "var(--fg-muted)" }}>
                        {formatDateDisplay(jc.orderDate)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Zero-Stock Parts */}
          <section>
            <div
              className="px-5 py-3 border-b flex items-center justify-between"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
            >
              <h2 className="text-sm font-bold flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4" style={{ color: "var(--gold-text)" }} />
                Zero-Stock Parts
              </h2>
              <Link
                href="/stock/move"
                className="text-xs font-semibold hover:underline"
                style={{ color: "var(--gold-text)" }}
              >
                Restock
              </Link>
            </div>
            {data.zeroStockItems.length === 0 ? (
              <div className="px-5 py-4 text-xs" style={{ color: "var(--fg-muted)" }}>
                All catalog items have stock available, or no parts have been added yet.
              </div>
            ) : (
              <ul className="divide-y text-xs" style={{ borderColor: "var(--border-subtle)" }}>
                {data.zeroStockItems.map((it) => (
                  <li key={it.itemId} className="flex items-center justify-between px-5 py-2.5">
                    <span className="font-medium truncate">{it.itemName}</span>
                    <StatusBadge status="unpaid" label={`Qty ${it.qty}`} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function RegisterCell({
  label,
  value,
  muted,
}: {
  label: string;
  value: string;
  muted?: boolean;
}) {
  return (
    <div className="px-5 py-3.5">
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#9E9B93]">
        {label}
      </div>
      <div className={`num text-base font-bold mt-0.5 ${muted ? "text-[#D4D2CA]" : "text-white"}`}>
        {value}
      </div>
    </div>
  );
}

function ReconcileLine({
  label,
  value,
  muted,
}: {
  label: string;
  value: string;
  muted?: boolean;
}) {
  return (
    <div className="py-2.5 flex items-center justify-between gap-3">
      <dt style={{ color: muted ? "var(--fg-muted)" : "var(--fg-secondary)" }}>{label}</dt>
      <dd
        className="num font-semibold"
        style={{ color: muted ? "var(--fg-secondary)" : "var(--fg-primary)" }}
      >
        {value}
      </dd>
    </div>
  );
}

function TwelveMonthProfitChart({ series }: { series: DashboardMonthPoint[] }) {
  const maxAbs = Math.max(1, ...series.map((p) => Math.max(Math.abs(p.profit), p.sales)));

  return (
    <div className="space-y-3">
      {/* Desktop SVG (md+): full 720px coordinate system */}
      <svg
        viewBox="0 0 720 215"
        className="hidden md:block w-full h-auto"
        role="img"
        aria-label="12-month sales and net profit chart"
      >
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = 18 + t * 148;
          const val = maxAbs * (1 - t);
          return (
            <g key={t}>
              <line
                x1="60"
                y1={y}
                x2="712"
                y2={y}
                stroke="var(--border-subtle)"
                strokeWidth="1"
              />
              <text
                x="54"
                y={y + 3.5}
                textAnchor="end"
                fontSize="11"
                fill="var(--fg-muted)"
                className="font-mono"
              >
                {formatTaka(val, { compact: true })}
              </text>
            </g>
          );
        })}

        {series.map((point, idx) => {
          const slotWidth = 648 / series.length;
          const xBase = 64 + idx * slotWidth;
          const salesHeight = Math.max(0, (point.sales / maxAbs) * 148);
          const profitHeight = Math.max(0, (Math.abs(point.profit) / maxAbs) * 148);
          const isLoss = point.profit < 0;
          const monthShort = point.label.slice(0, 3);

          return (
            <g key={point.shortLabel}>
              <title>
                {`${point.shortLabel}: Sales ${formatTaka(point.sales)}, Profit ${formatTaka(
                  point.profit
                )}`}
              </title>
              <rect
                x={xBase + 4}
                y={166 - salesHeight}
                width={Math.max(10, slotWidth * 0.36)}
                height={salesHeight}
                rx="1"
                fill="var(--chart-sales-bar)"
              />
              <rect
                x={xBase + 4 + Math.max(10, slotWidth * 0.36) + 2}
                y={166 - profitHeight}
                width={Math.max(10, slotWidth * 0.36)}
                height={profitHeight}
                rx="1"
                fill={isLoss ? "var(--danger-bg)" : "var(--gold-fill)"}
              />
              <text
                x={xBase + slotWidth * 0.44}
                y="190"
                textAnchor="middle"
                fontSize="11"
                fill="var(--fg-muted)"
                className="font-mono"
              >
                {monthShort}
              </text>
            </g>
          );
        })}
      </svg>

      {/* Mobile 1:1 pixel-scaled SVG (< md): 10px+ legible Y-axis & month ticks at 390px */}
      <svg
        viewBox="0 0 340 190"
        className="block md:hidden w-full h-auto"
        role="img"
        aria-label="12-month sales and net profit chart"
      >
        {[0, 0.5, 1].map((t) => {
          const y = 16 + t * 136;
          const val = maxAbs * (1 - t);
          return (
            <g key={t}>
              <line
                x1="46"
                y1={y}
                x2="334"
                y2={y}
                stroke="var(--border-subtle)"
                strokeWidth="1"
              />
              <text
                x="41"
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="var(--fg-muted)"
                className="font-mono"
              >
                {formatTaka(val, { compact: true }).replace("৳ ", "")}
              </text>
            </g>
          );
        })}

        {series.map((point, idx) => {
          const slotWidth = 286 / series.length;
          const xBase = 48 + idx * slotWidth;
          const salesHeight = Math.max(0, (point.sales / maxAbs) * 136);
          const profitHeight = Math.max(0, (Math.abs(point.profit) / maxAbs) * 136);
          const isLoss = point.profit < 0;
          const monthInitial = point.label.slice(0, 1);

          return (
            <g key={point.shortLabel}>
              <title>
                {`${point.shortLabel}: Sales ${formatTaka(point.sales)}, Profit ${formatTaka(
                  point.profit
                )}`}
              </title>
              <rect
                x={xBase + 2}
                y={152 - salesHeight}
                width={Math.max(6, slotWidth * 0.38)}
                height={salesHeight}
                rx="1"
                fill="var(--chart-sales-bar)"
              />
              <rect
                x={xBase + 2 + Math.max(6, slotWidth * 0.38) + 1.5}
                y={152 - profitHeight}
                width={Math.max(6, slotWidth * 0.38)}
                height={profitHeight}
                rx="1"
                fill={isLoss ? "var(--danger-bg)" : "var(--gold-fill)"}
              />
              <text
                x={xBase + slotWidth * 0.48}
                y="174"
                textAnchor="middle"
                fontSize="10.5"
                fill="var(--fg-muted)"
                className="font-mono"
              >
                {monthInitial}
              </text>
            </g>
          );
        })}
      </svg>

      <div
        className="flex flex-wrap items-center gap-4 pt-2 border-t text-xs"
        style={{ borderColor: "var(--border-subtle)", color: "var(--fg-muted)" }}
      >
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 inline-block"
            style={{ backgroundColor: "var(--chart-sales-bar)" }}
          />
          Gross Counter Sales
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 inline-block"
            style={{ backgroundColor: "var(--gold-fill)" }}
          />
          Net Profit
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 inline-block"
            style={{ backgroundColor: "var(--danger-bg)" }}
          />
          Net Deficit
        </span>
      </div>
    </div>
  );
}
