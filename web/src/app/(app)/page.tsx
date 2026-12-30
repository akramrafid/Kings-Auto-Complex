import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  AlertCircle,
  AlertTriangle,
  HandCoins,
  Receipt,
  ClipboardList,
  Wallet,
  Banknote,
  BarChart3,
  CreditCard,
} from "@/components/ui/icons";
import { ACCOUNT_PAY_HOLDERS } from "@/lib/constants";
import { requirePageSession } from "@/lib/auth";
import { formatDateDisplay, todayInDhaka } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { formatTaka, toDecimal } from "@/lib/money";
import type { TodayDueCollectionItem } from "@/server/dues";
import { getDashboardData } from "@/server/reports";
import { StatusBadge } from "@/components/ui/status-badge";
import { InteractiveHoverButton } from "@/components/ui/interactive-hover-button";
import { ProfitTrajectoryChart } from "@/components/dashboard/profit-trajectory-chart";

export const metadata = { title: "Workshop Dashboard" };

function formatMobileDisplay(raw: string): string {
  const clean = raw.trim();
  if (!clean || clean === "01") return "Walk-in";
  return clean;
}

function DueCollectedLabel({ due }: { due: TodayDueCollectionItem }) {
  return (
    <span className="text-xs font-semibold" style={{ color: "var(--success-fg)" }}>
      Due collected · {toDecimal(due.remainingAfter).gt(0) ? `${formatTaka(due.remainingAfter)} still due` : "Fully paid"}
    </span>
  );
}

function DueMethodBadge({ due }: { due: TodayDueCollectionItem }) {
  return (
    <StatusBadge
      status={due.paymentMethod}
      label={due.accountHolder ? `Accounts · ${due.accountHolder}` : undefined}
    />
  );
}

function DueCollectionRow({ due }: { due: TodayDueCollectionItem }) {
  return (
    <tr>
      <td>
        <span
          className="inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-xs font-bold"
          style={{ backgroundColor: "var(--success-soft)", borderColor: "var(--border-subtle)", color: "var(--success-fg)" }}
        >
          #{due.memoId}
        </span>
      </td>
      <td className="num text-xs whitespace-nowrap" style={{ color: "var(--fg-secondary)" }}>
        {formatDateDisplay(due.paidDate)}
      </td>
      <td>
        <div className="font-semibold leading-snug">{due.carName || "—"}</div>
        <DueCollectedLabel due={due} />
      </td>
      <td className="text-center text-xs" style={{ color: "var(--fg-muted)" }}>—</td>
      <td>
        <DueMethodBadge due={due} />
      </td>
      <td className="text-right num font-bold whitespace-nowrap" style={{ color: "var(--success-fg)" }}>
        +{formatTaka(due.amount)}
      </td>
    </tr>
  );
}

function DueCollectionCard({ due }: { due: TodayDueCollectionItem }) {
  return (
    <li className="px-4 py-3.5 space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <div className="min-w-0">
          <span className="font-mono font-bold text-sm">#{due.memoId}</span>
          <span className="mx-1.5 opacity-40">·</span>
          <span className="font-semibold text-sm">{due.carName || "—"}</span>
        </div>
        <span className="num font-bold text-sm shrink-0" style={{ color: "var(--success-fg)" }}>
          +{formatTaka(due.amount)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span style={{ color: "var(--fg-muted)" }}>
          {formatDateDisplay(due.paidDate)} · <DueCollectedLabel due={due} />
        </span>
        <DueMethodBadge due={due} />
      </div>
    </li>
  );
}

export default async function DashboardPage() {
  const session = await requirePageSession();
  const db = await getDb();
  const today = todayInDhaka();
  const data = await getDashboardData(db, today);

  const todayProfitDec = toDecimal(data.todayProfit);
  const monthProfitDec = toDecimal(data.monthProfit);
  const monthInflow = toDecimal(data.monthSales).plus(toDecimal(data.monthDuesReceived));
  const monthOutflow = toDecimal(data.monthExpenses).plus(toDecimal(data.monthSalaries));
  const monthFlowSum = monthInflow.plus(monthOutflow);
  const inflowPct = monthFlowSum.gt(0)
    ? monthInflow.dividedBy(monthFlowSum).times(100).toNumber()
    : 50;

  const activeAccountHolders = ACCOUNT_PAY_HOLDERS.map((h) => ({
    name: h,
    amount: toDecimal(data.todayByStatus.accountByHolder[h]),
  })).filter((h) => h.amount.gt(0));

  const channelEntries = [
    { key: "cash", label: "Cash", amount: toDecimal(data.todayByStatus.cash), color: "#22c55e" },
    { key: "bkash", label: "bKash", amount: toDecimal(data.todayByStatus.bkash), color: "#e2136e" },
    { key: "nagad", label: "Nagad", amount: toDecimal(data.todayByStatus.nagad), color: "#f26522" },
    { key: "card", label: "Card", amount: toDecimal(data.todayByStatus.card), color: "#3b82f6" },
    { key: "account", label: "Accounts", amount: toDecimal(data.todayByStatus.account), color: "#2185d5" },
    { key: "part", label: "Part paid", amount: toDecimal(data.todayByStatus.methodNotRecorded), color: "#f59e0b" },
  ];
  // A due payment goes above the first memo that isn't newer than it; older ones have scrolled off the list
  const memos = data.latestMemos;
  const recentEntries = memos.flatMap((memo, i) => [
    ...data.latestDueCollections
      .filter((due) => memos.findIndex((m) => m.saleDate <= due.paidDate) === i)
      .map((due) => ({ kind: "due" as const, due })),
    { kind: "sale" as const, memo },
  ]);
  const channelSum = channelEntries.reduce((acc, c) => acc.plus(c.amount), toDecimal(0));

  return (
    <div className="space-y-5">
      {/* Flagship Obsidian Executive Telemetry Deck */}
      <section className="kac-exec-deck">
        <div className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08]">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl sm:text-[24px] font-bold tracking-[-0.025em] text-white">
              Counter Operations Ledger
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 font-mono text-[11px] font-medium text-[#F5CA4C]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#34d399]" aria-hidden="true" />
              {formatDateDisplay(today)} · {data.todayMemoCount} memo
              {data.todayMemoCount === 1 ? "" : "s"}
            </span>
          </div>
          <InteractiveHoverButton
            href={`/reports/monthly?start=${data.monthRange.startDate}&end=${data.monthRange.endDate}`}
            text="Monthly Statement"
            tone="obsidian-gold"
          />
        </div>

        {/* Disciplined 5-column horizontal ledger telemetry strip */}
        <div className="grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.08]">
          <RegisterCell
            label="Today Sales"
            value={formatTaka(data.todaySales)}
            icon={<Receipt className="h-4 w-4 text-[#F0BE28]" />}
          />
          <RegisterCell
            label="Dues Collected"
            value={formatTaka(data.todayDuesReceived)}
            icon={<HandCoins className="h-4 w-4 text-[#6ee7b7]" />}
          />
          <RegisterCell
            label="Today Expenses"
            value={formatTaka(data.todayExpenses)}
            icon={<Wallet className="h-4 w-4 text-[#b5b2a8]" />}
            muted
          />
          <RegisterCell
            label="Salaries Paid"
            value={formatTaka(data.todaySalaries)}
            icon={<Banknote className="h-4 w-4 text-[#b5b2a8]" />}
            muted
          />
          <div className="col-span-2 lg:col-span-1 px-5 py-4 bg-white/[0.03] flex flex-row lg:flex-col items-baseline lg:items-end justify-between gap-1">
            <span className="text-[10.5px] font-bold uppercase tracking-[0.11em] text-[#F5CA4C]">
              Today Net Profit
            </span>
            <span
              className="num text-2xl sm:text-[26px] font-bold tracking-tight"
              style={{ color: todayProfitDec.lt(0) ? "#FCA5A5" : "#F5CA4C" }}
            >
              {formatTaka(data.todayProfit)}
            </span>
          </div>
        </div>

        {/* Today's payment mix. Not on view-only phones: the admin account there doesn't see the till. */}
        {session.readOnly ? null : (
          <div className="px-5 sm:px-6 py-3 border-t border-white/[0.08] bg-black/25 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
              <span className="font-mono text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#A29F96]">
                Received Today (Sales + Dues)
              </span>
              {channelEntries.map((c) => (
                <span key={c.key} className="inline-flex items-center gap-1.5 num">
                  {c.key === "bkash" ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src="/images/bkash-logo.png"
                      alt=""
                      width={14}
                      height={14}
                      className="h-3.5 w-3.5 object-contain shrink-0"
                      aria-hidden="true"
                    />
                  ) : c.key === "nagad" ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src="/images/nagad-logo.png"
                      alt=""
                      width={14}
                      height={14}
                      className="h-3.5 w-3.5 object-contain shrink-0"
                      aria-hidden="true"
                    />
                  ) : c.key === "card" ? (
                    <CreditCard className="h-3.5 w-3.5 shrink-0 text-[#60a5fa]" aria-hidden="true" />
                  ) : c.key === "account" ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src="/images/account-pay-icon.png"
                      alt=""
                      width={14}
                      height={14}
                      className="h-3.5 w-3.5 object-contain rounded-full shrink-0"
                      aria-hidden="true"
                    />
                  ) : c.key === "cash" ? (
                    <Banknote className="h-3.5 w-3.5 shrink-0 text-[#34d399]" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#f87171]" aria-hidden="true" />
                  )}
                  <span className="text-[#C9C7C0]">{c.label}:</span>
                  <strong className="text-white">{formatTaka(c.amount)}</strong>
                  {c.key === "account" && activeAccountHolders.length > 0 ? (
                    <span className="text-[11px] text-[#93c5fd]">
                      ({activeAccountHolders.map((h) => `${h.name}: ${formatTaka(h.amount)}`).join(", ")})
                    </span>
                  ) : null}
                </span>
              ))}
            </div>

            <div className="h-2 w-full md:w-52 rounded-full overflow-hidden flex gap-0.5 bg-white/10 p-0.5 shrink-0">
              {channelSum.gt(0)
                ? channelEntries.map((c) => {
                    const pct = c.amount.dividedBy(channelSum).times(100).toNumber();
                    if (pct <= 0) return null;
                    return (
                      <div
                        key={c.key}
                        className="h-full rounded-full"
                        style={{ width: `${pct}%`, backgroundColor: c.color }}
                        title={`${c.label}: ${formatTaka(c.amount)}`}
                      />
                    );
                  })
                : null}
            </div>
          </div>
        )}
      </section>

      {/* Main Asymmetric 12-Column Executive Workspace (8 + 4) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left 8 Columns: 12-Month Trajectory + Recent Sale Memos */}
        <div className="xl:col-span-8 space-y-5">
          {/* 12-Month Financial Trajectory */}
          <section className="kac-sheet p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
              <div className="flex items-start gap-3">
                <span className="kac-icon-plate" aria-hidden="true">
                  <BarChart3 className="h-4.5 w-4.5" />
                </span>
                <div>
                  <h2 className="text-base sm:text-lg font-bold tracking-[-0.015em]">
                    12-Month Profit Trajectory
                  </h2>
                  <p className="text-xs mt-0.5" style={{ color: "var(--fg-muted)" }}>
                    Sales + Dues Collected − Expenses − Salaries (rolling 12 months)
                  </p>
                </div>
              </div>
              <Link
                href="/reports/month-to-month"
                className="inline-flex items-center gap-1 text-xs font-semibold hover:underline pt-1"
                style={{ color: "var(--gold-text)" }}
              >
                Month-to-Month <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <ProfitTrajectoryChart series={data.twelveMonthSeries} />
          </section>

          {/* Recent sales and dues collected */}
          <section className="kac-sheet overflow-hidden">
            <div
              className="px-5 py-3.5 border-b flex items-center justify-between gap-2"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
            >
              <div className="flex items-center gap-2.5">
                <h2 className="text-base font-bold tracking-[-0.015em]">Recent Sales &amp; Dues Collected</h2>
                <span
                  className="inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold num"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--fg-secondary)",
                  }}
                >
                  {recentEntries.length}
                </span>
              </div>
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
                  {recentEntries.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
                        No sale memos yet.
                      </td>
                    </tr>
                  ) : (
                    recentEntries.map((entry) => {
                      if (entry.kind === "due") return <DueCollectionRow key={`due-${entry.due.id}`} due={entry.due} />;
                      const { memo } = entry;
                      return (
                      <tr key={memo.memoId}>
                        <td>
                          <span
                            className="inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-xs font-bold"
                            style={{
                              backgroundColor: "var(--bg-subtle)",
                              borderColor: "var(--border-subtle)",
                              color: "var(--fg-primary)",
                            }}
                          >
                            #{memo.memoId}
                          </span>
                        </td>
                        <td className="num text-xs whitespace-nowrap" style={{ color: "var(--fg-secondary)" }}>
                          {formatDateDisplay(memo.saleDate)}
                        </td>
                        <td>
                          <div className="font-semibold leading-snug">{memo.carName || "—"}</div>
                          <div className="text-xs" style={{ color: "var(--fg-muted)" }}>
                            {formatMobileDisplay(memo.customerMobile)}
                          </div>
                        </td>
                        <td className="text-center num text-xs font-medium">{memo.rowCount}</td>
                        <td>
                          <div className="flex flex-wrap gap-1">
                            {memo.statuses.flatMap((st) =>
                              st === "account" && memo.accountHolders.length > 0
                                ? memo.accountHolders.map((holder) => (
                                    <StatusBadge
                                      key={`account-${holder}`}
                                      status="account"
                                      label={`Accounts · ${holder}`}
                                    />
                                  ))
                                : [<StatusBadge key={st} status={st} />]
                            )}
                          </div>
                        </td>
                        <td className="text-right num font-bold whitespace-nowrap">
                          {formatTaka(memo.totalPaid)}
                        </td>
                      </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile compact memo list (< md) */}
            <ul
              className="md:hidden divide-y"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              {recentEntries.length === 0 ? (
                <li className="px-5 py-8 text-center text-sm" style={{ color: "var(--fg-muted)" }}>
                  No sale memos yet.
                </li>
              ) : (
                recentEntries.map((entry) => {
                  if (entry.kind === "due") return <DueCollectionCard key={`due-${entry.due.id}`} due={entry.due} />;
                  const { memo } = entry;
                  return (
                  <li key={memo.memoId} className="px-4 py-3.5 space-y-1.5">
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
                        {memo.statuses.flatMap((st) =>
                          st === "account" && memo.accountHolders.length > 0
                            ? memo.accountHolders.map((holder) => (
                                <StatusBadge
                                  key={`account-${holder}`}
                                  status="account"
                                  label={`Accounts · ${holder}`}
                                />
                              ))
                            : [<StatusBadge key={st} status={st} />]
                        )}
                      </div>
                    </div>
                  </li>
                  );
                })
              )}
            </ul>
          </section>
        </div>

        {/* Right 4 Columns: Elevated Financial & Workshop Rail */}
        <div className="xl:col-span-4 space-y-5">
          {/* Month-to-Date Reconciliation */}
          <section className="kac-sheet overflow-hidden">
            <div
              className="px-5 py-3.5 border-b"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
            >
              <h2 className="text-base font-bold tracking-[-0.015em]">Month-to-Date Reconciliation</h2>
              <p className="text-xs num mt-0.5" style={{ color: "var(--fg-muted)" }}>
                {formatDateDisplay(data.monthRange.startDate)} —{" "}
                {formatDateDisplay(data.monthRange.endDate)}
              </p>
            </div>

            {/* Visual Inflow vs Outflow Proportion Bar */}
            <div className="px-5 pt-4 pb-2">
              <div className="flex items-center justify-between text-[11px] font-semibold mb-1.5">
                <span style={{ color: "var(--status-cash-fg)" }}>
                  Inflow · {Math.round(inflowPct)}%
                </span>
                <span style={{ color: "var(--fg-muted)" }}>
                  Outflow · {Math.round(100 - inflowPct)}%
                </span>
              </div>
              <div
                className="h-2 w-full rounded-full overflow-hidden flex gap-0.5 p-0.5"
                style={{ backgroundColor: "var(--bg-well)" }}
              >
                <div
                  className="h-full rounded-full"
                  style={{ width: `${inflowPct}%`, backgroundColor: "var(--gold-fill)" }}
                />
                <div
                  className="h-full rounded-full flex-1"
                  style={{ backgroundColor: "var(--border-strong)" }}
                />
              </div>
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
            </dl>
            <div
              className="px-5 py-3.5 border-t flex items-baseline justify-between gap-3"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
            >
              <span className="text-sm font-bold">Net MTD Profit</span>
              <span
                className="num text-xl font-bold tracking-tight"
                style={{
                  color: monthProfitDec.lt(0)
                    ? "var(--status-unpaid-fg)"
                    : "var(--status-cash-fg)",
                }}
              >
                {formatTaka(data.monthProfit)}
              </span>
            </div>
          </section>

          {/* Outstanding Customer Dues */}
          <section className="kac-sheet p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span
                  className="kac-icon-plate"
                  data-tone={data.outstandingDuesCount > 0 ? "danger" : "success"}
                  aria-hidden="true"
                >
                  <HandCoins className="h-4.5 w-4.5" />
                </span>
                <div>
                  <h2 className="text-base font-bold tracking-[-0.015em]">Outstanding Dues</h2>
                  <p className="text-xs mt-0.5" style={{ color: "var(--fg-muted)" }}>
                    {data.outstandingDuesCount} open balance
                    {data.outstandingDuesCount === 1 ? "" : "s"} awaiting collection
                  </p>
                </div>
              </div>
              <Link
                href="/dues"
                className="kac-btn kac-btn-secondary kac-btn-sm py-1.5 px-3 text-xs"
              >
                Collect
              </Link>
            </div>
            <div
              className="mt-4 pt-3.5 border-t num text-2xl sm:text-[28px] font-bold tracking-tight"
              style={{
                borderColor: "var(--border-subtle)",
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
          <section className="kac-sheet overflow-hidden">
            <div
              className="px-5 py-3.5 border-b flex items-center justify-between"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
            >
              <h2 className="text-sm font-bold flex items-center gap-2">
                <ClipboardList className="h-4 w-4" style={{ color: "var(--gold-text)" }} />
                Latest Job Cards
              </h2>
              <Link
                href="/job-cards"
                className="text-xs font-semibold hover:underline"
                style={{ color: "var(--gold-text)" }}
              >
                All Cards
              </Link>
            </div>
            {data.latestJobcards.length === 0 ? (
              <div className="px-5 py-5 text-xs" style={{ color: "var(--fg-muted)" }}>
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
                      className="flex items-center justify-between gap-2 px-5 py-3 hover:bg-[var(--bg-hover)] transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[11px] font-bold"
                            style={{
                              backgroundColor: "var(--bg-subtle)",
                              borderColor: "var(--border-subtle)",
                            }}
                          >
                            #{jc.orderId}
                          </span>
                          <span className="font-semibold truncate">
                            {jc.customerName || "Unnamed"}
                          </span>
                        </div>
                        <div className="text-xs truncate mt-0.5" style={{ color: "var(--fg-muted)" }}>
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
          <section className="kac-sheet overflow-hidden">
            <div
              className="px-5 py-3.5 border-b flex items-center justify-between"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
            >
              <h2 className="text-sm font-bold flex items-center gap-2">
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
              <div className="px-5 py-5 text-xs" style={{ color: "var(--fg-muted)" }}>
                All catalog items have stock available, or no parts have been added yet.
              </div>
            ) : (
              <ul className="divide-y text-xs" style={{ borderColor: "var(--border-subtle)" }}>
                {data.zeroStockItems.map((it) => (
                  <li key={it.itemId} className="flex items-center justify-between px-5 py-3">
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
  icon,
  muted,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  muted?: boolean;
}) {
  return (
    <div className="kac-kpi-cell px-5 py-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.09em] text-[#A29F96]">
          {label}
        </span>
        <span className="opacity-85 shrink-0">{icon}</span>
      </div>
      <div className={`num text-lg sm:text-xl font-bold mt-1.5 tracking-tight ${muted ? "text-[#D4D2CA]" : "text-white"}`}>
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
