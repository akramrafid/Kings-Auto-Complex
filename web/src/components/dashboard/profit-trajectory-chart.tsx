"use client";

import React, { useMemo, useState } from "react";
import type { DashboardMonthPoint } from "@/server/reports";
import { formatTaka } from "@/lib/money";

export function ProfitTrajectoryChart({ series }: { series: DashboardMonthPoint[] }) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const summary = useMemo(() => {
    const totalSales = series.reduce((acc, p) => acc + p.sales, 0);
    const totalDiscounts = series.reduce((acc, p) => acc + p.discounts, 0);
    const totalProfit = series.reduce((acc, p) => acc + p.profit, 0);
    const margin = totalSales > 0 ? (totalProfit / totalSales) * 100 : 0;
    let peak = series[0] ?? null;
    for (const p of series) {
      if (peak && p.profit > peak.profit) peak = p;
    }
    return { totalSales, totalDiscounts, totalProfit, margin, peak };
  }, [series]);

  const maxAbs = Math.max(1, ...series.map((p) => Math.max(Math.abs(p.profit), p.sales)));
  const activePoint = activeIndex !== null ? series[activeIndex] ?? null : null;
  const activeMargin =
    activePoint && activePoint.sales > 0 ? (activePoint.profit / activePoint.sales) * 100 : 0;

  return (
    <div className="space-y-4">
      {/* Live Executive Readout Strip (updates on mouse hover or keyboard focus — zero layout jump) */}
      <div
        className="rounded-[10px] border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 text-xs"
        style={{
          backgroundColor: "var(--bg-subtle)",
          borderColor: "var(--border-subtle)",
        }}
        aria-live="polite"
      >
        <div className="flex items-center gap-2 min-w-[130px]">
          <span
            className="h-2 w-2 rounded-full shrink-0"
            style={{
              backgroundColor: activePoint
                ? activePoint.profit < 0
                  ? "var(--danger-bg)"
                  : "var(--gold-fill)"
                : "var(--gold-fill)",
            }}
            aria-hidden="true"
          />
          <span className="font-bold tracking-tight" style={{ color: "var(--fg-primary)" }}>
            {activePoint ? activePoint.shortLabel : "12-Month Rolling Total"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 num">
          <div>
            <span className="mr-1.5" style={{ color: "var(--fg-muted)" }}>
              Gross Sales
            </span>
            <strong style={{ color: "var(--fg-primary)" }}>
              {formatTaka(activePoint ? activePoint.sales : summary.totalSales)}
            </strong>
          </div>

          <div title="Discounts given on these sales. Sales are shown after discount.">
            <span className="mr-1.5" style={{ color: "var(--fg-muted)" }}>
              Discounts
            </span>
            <strong style={{ color: "var(--status-unpaid-fg)" }}>
              {formatTaka(activePoint ? activePoint.discounts : summary.totalDiscounts)}
            </strong>
          </div>

          <div>
            <span className="mr-1.5" style={{ color: "var(--fg-muted)" }}>
              Net Profit
            </span>
            <strong
              style={{
                color: (activePoint ? activePoint.profit : summary.totalProfit) < 0
                  ? "var(--status-unpaid-fg)"
                  : "var(--gold-text)",
              }}
            >
              {formatTaka(activePoint ? activePoint.profit : summary.totalProfit)}
            </strong>
          </div>

          <div>
            <span className="mr-1.5" style={{ color: "var(--fg-muted)" }}>
              Margin
            </span>
            <strong style={{ color: "var(--fg-primary)" }}>
              {(activePoint ? activeMargin : summary.margin).toFixed(1)}%
            </strong>
          </div>

          {!activePoint && summary.peak ? (
            <div className="hidden sm:block">
              <span className="mr-1.5" style={{ color: "var(--fg-muted)" }}>
                Peak
              </span>
              <strong style={{ color: "var(--fg-primary)" }}>
                {summary.peak.label.slice(0, 3)}
              </strong>
            </div>
          ) : null}
        </div>
      </div>

      {/* Desktop SVG (md+): sculpted bars with metallic gold gradient & hover/focus column highlight */}
      <svg
        viewBox="0 0 720 222"
        className="hidden md:block w-full h-auto select-none"
        role="group"
        aria-label="12-month sales and net profit chart"
        onMouseLeave={() => setActiveIndex(null)}
      >
        <defs>
          <linearGradient id="kacGoldBar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F7D253" />
            <stop offset="100%" stopColor="#D69E12" />
          </linearGradient>
          <linearGradient id="kacGoldBarActive" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFE173" />
            <stop offset="100%" stopColor="#E6AF1A" />
          </linearGradient>
          <linearGradient id="kacDeficitBar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#EF4444" />
            <stop offset="100%" stopColor="#B91C1C" />
          </linearGradient>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = 18 + t * 154;
          const val = maxAbs * (1 - t);
          return (
            <g key={t}>
              <line
                x1="62"
                y1={y}
                x2="712"
                y2={y}
                stroke="var(--border-subtle)"
                strokeWidth="1"
                strokeDasharray={t === 1 ? undefined : "3 4"}
              />
              <text
                x="54"
                y={y + 3.5}
                textAnchor="end"
                fontSize="10.5"
                fill="var(--fg-muted)"
                className="font-mono"
              >
                {formatTaka(val, { compact: true })}
              </text>
            </g>
          );
        })}

        {series.map((point, idx) => {
          const slotWidth = 644 / series.length;
          const xBase = 66 + idx * slotWidth;
          const salesHeight = Math.max(2, (point.sales / maxAbs) * 154);
          const profitHeight = Math.max(
            point.profit === 0 ? 0 : 2,
            (Math.abs(point.profit) / maxAbs) * 154
          );
          const isLoss = point.profit < 0;
          const monthShort = point.label.slice(0, 3);
          const isActive = activeIndex === idx;
          const isCurrent = idx === series.length - 1;
          const barW = Math.max(11, slotWidth * 0.34);
          const salesX = xBase + (slotWidth - (barW * 2 + 3)) / 2;
          const profitX = salesX + barW + 3;

          return (
            <g
              key={point.shortLabel}
              tabIndex={0}
              role="button"
              aria-label={`${point.shortLabel}: Sales ${formatTaka(point.sales)}, Discounts ${formatTaka(point.discounts)}, Profit ${formatTaka(point.profit)}`}
              className="cursor-pointer outline-none"
              onMouseEnter={() => setActiveIndex(idx)}
              onFocus={() => setActiveIndex(idx)}
              onBlur={() => setActiveIndex((prev) => (prev === idx ? null : prev))}
            >
              <title>
                {`${point.shortLabel}: Sales ${formatTaka(point.sales)}, Discounts ${formatTaka(point.discounts)}, Profit ${formatTaka(
                  point.profit
                )}`}
              </title>

              {/* Column hover/focus hit zone + subtle spotlight */}
              <rect
                x={xBase + 1}
                y={12}
                width={slotWidth - 2}
                height={186}
                rx="6"
                fill={isActive ? "var(--bg-subtle)" : "transparent"}
              />

              {/* Gross Sales Bar */}
              <rect
                x={salesX}
                y={172 - salesHeight}
                width={barW}
                height={salesHeight}
                rx="3"
                fill={isActive ? "var(--chart-sales-bar-hover)" : "var(--chart-sales-bar)"}
              />

              {/* Net Profit / Deficit Bar */}
              <rect
                x={profitX}
                y={172 - profitHeight}
                width={barW}
                height={profitHeight}
                rx="3"
                fill={
                  isLoss
                    ? "url(#kacDeficitBar)"
                    : isActive
                      ? "url(#kacGoldBarActive)"
                      : "url(#kacGoldBar)"
                }
              />

              {/* Month label */}
              <text
                x={xBase + slotWidth / 2}
                y="194"
                textAnchor="middle"
                fontSize="11"
                fontWeight={isActive || isCurrent ? "700" : "500"}
                fill={isActive || isCurrent ? "var(--fg-primary)" : "var(--fg-muted)"}
                className="font-mono"
              >
                {monthShort}
              </text>

              {/* Current month brass dot */}
              {isCurrent ? (
                <circle
                  cx={xBase + slotWidth / 2}
                  cy="206"
                  r="2.5"
                  fill="var(--gold-fill)"
                />
              ) : null}
            </g>
          );
        })}
      </svg>

      {/* Mobile 1:1 pixel-scaled SVG (< md): 10px+ legible Y-axis & month ticks at 390px */}
      <svg
        viewBox="0 0 340 194"
        className="block md:hidden w-full h-auto select-none"
        role="img"
        aria-label="12-month sales and net profit chart"
      >
        <defs>
          <linearGradient id="kacGoldBarSm" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F7D253" />
            <stop offset="100%" stopColor="#D69E12" />
          </linearGradient>
        </defs>

        {[0, 0.5, 1].map((t) => {
          const y = 16 + t * 138;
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
                strokeDasharray={t === 1 ? undefined : "3 3"}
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
          const salesHeight = Math.max(2, (point.sales / maxAbs) * 138);
          const profitHeight = Math.max(
            point.profit === 0 ? 0 : 2,
            (Math.abs(point.profit) / maxAbs) * 138
          );
          const isLoss = point.profit < 0;
          const monthInitial = point.label.slice(0, 1);
          const isActive = activeIndex === idx;

          return (
            <g
              key={point.shortLabel}
              onClick={() => setActiveIndex(isActive ? null : idx)}
              className="cursor-pointer"
            >
              <title>
                {`${point.shortLabel}: Sales ${formatTaka(point.sales)}, Discounts ${formatTaka(point.discounts)}, Profit ${formatTaka(
                  point.profit
                )}`}
              </title>
              <rect
                x={xBase + 2}
                y={154 - salesHeight}
                width={Math.max(6, slotWidth * 0.36)}
                height={salesHeight}
                rx="2"
                fill={isActive ? "var(--chart-sales-bar-hover)" : "var(--chart-sales-bar)"}
              />
              <rect
                x={xBase + 2 + Math.max(6, slotWidth * 0.36) + 1.5}
                y={154 - profitHeight}
                width={Math.max(6, slotWidth * 0.36)}
                height={profitHeight}
                rx="2"
                fill={isLoss ? "var(--danger-bg)" : "url(#kacGoldBarSm)"}
              />
              <text
                x={xBase + slotWidth * 0.48}
                y="176"
                textAnchor="middle"
                fontSize="10.5"
                fontWeight={isActive ? "700" : "500"}
                fill={isActive ? "var(--fg-primary)" : "var(--fg-muted)"}
                className="font-mono"
              >
                {monthInitial}
              </text>
            </g>
          );
        })}
      </svg>

      {/* Legend & Interaction Hint */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t text-xs"
        style={{ borderColor: "var(--border-subtle)", color: "var(--fg-muted)" }}
      >
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-[3px] inline-block"
              style={{ backgroundColor: "var(--chart-sales-bar)" }}
            />
            Gross Counter Sales
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-[3px] inline-block"
              style={{ backgroundColor: "var(--gold-fill)" }}
            />
            Net Profit
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-[3px] inline-block"
              style={{ backgroundColor: "var(--danger-bg)" }}
            />
            Net Deficit
          </span>
        </div>
        <span className="hidden sm:inline text-[11px]">
          Hover or focus any month to inspect
        </span>
      </div>
    </div>
  );
}
