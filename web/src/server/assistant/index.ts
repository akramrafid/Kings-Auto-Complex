import Decimal from "decimal.js";
import type { Db } from "@/lib/db";
import { SHOP_INFO } from "@/lib/constants";
import {
  currentMonthToDateRange,
  defaultSalaryPeriod,
  formatDateDisplay,
  lastFullMonthRange,
  todayInDhaka,
} from "@/lib/dates";
import { formatTaka, toDecimal } from "@/lib/money";
import { getItemById, listCars, listItems, listServices, listStaff } from "@/server/catalog";
import { listDues } from "@/server/dues";
import { listExpensesAll, listExpensesRange, listExpensesToday } from "@/server/expenses";
import { getJobcardDetail, listJobcards } from "@/server/jobcards";
import {
  calculatePeriodFinancials,
  getDashboardData,
  getPaymentBreakdownInRange,
  getTodayPaymentBreakdown,
  globalSearch,
} from "@/server/reports";
import { getSalaryPeriodSummary, listSalaries, listStaffSalaryOverview } from "@/server/salary";
import {
  listSalesAll,
  listSalesByService,
  listSalesRange,
  listSalesToday,
  lookupVehicleByMobile,
} from "@/server/sales";
import { listStocks } from "@/server/stock";
import { matchKnowledgeBase } from "./kb";
import { analyzeQuery, extractDateRange, matchNamedEntity } from "./nlu";

export interface AssistantMetric {
  label: string;
  value: string;
  tone?: "neutral" | "gold" | "positive" | "danger";
}

export interface AssistantListItem {
  title: string;
  subtitle?: string;
  value?: string;
  badge?: string;
  href?: string;
}

export interface AssistantAction {
  label: string;
  href: string;
}

export interface AssistantReply {
  intent: string;
  title: string;
  message: string;
  metrics?: AssistantMetric[];
  paymentMix?: {
    cash: string;
    bkash: string;
    nagad: string;
    card: string;
    account?: string;
    unpaid: string;
  };
  items?: AssistantListItem[];
  steps?: string[];
  actions?: AssistantAction[];
  followUps?: string[];
}

const GENERIC_QUERY_WORDS = new Set([
  "salary", "salaries", "payroll", "beton", "staff", "employee", "employees", "mechanic", "mechanics",
  "technician", "technicians", "stock", "inventory", "parts", "part", "item", "items", "price", "prices",
  "rate", "rates", "cost", "costs", "charge", "charges", "service", "services", "how", "much", "many",
  "show", "list", "check", "find", "get", "what", "total", "today", "month", "last", "this", "sale",
  "sales", "memo", "memos", "expense", "expenses", "khoroch", "due", "dues", "baki", "paid", "unpaid",
  "remaining", "left", "available", "quantity", "qty", "phone", "mobile", "number", "status", "report",
  "history", "car", "cars", "vehicle", "vehicles", "gari", "profit", "lav", "record", "records", "all",
  "recent", "latest", "menu", "catalog", "directory", "active", "saved", "current", "workshop", "shop",
]);

async function handleMemoLookup(db: Db, memoId: number): Promise<AssistantReply> {
  const rows = await db.all<{
    sale_id: number;
    sale_date: string;
    customer_name: string | null;
    car_name: string | null;
    color: string | null;
    car_reg: string | null;
    service_name: string | null;
    stuff_name: string | null;
    sale_total: string;
    gross_total: string | null;
    payment_status: string;
  }>(
    `SELECT s.sale_id, s.sale_date, s.customer_name, s.car_name, s.color, s.car_reg,
            sv.service_name, st.stuff_name, CAST(s.sale_total AS TEXT) AS sale_total,
            m.gross_total, s.payment_status
     FROM main_sale s
     LEFT JOIN main_service sv ON sv.service_id = s.service_id
     LEFT JOIN main_stuff st ON st.stuff_id = s.stuff_id
     LEFT JOIN app_sale_meta m ON m.sale_id = s.sale_id
     WHERE s.memo_id = ?
     ORDER BY s.sale_id ASC`,
    memoId
  );

  if (rows.length === 0) {
    return {
      intent: "memo_not_found",
      title: `Memo #${memoId} Not Found`,
      message: `No sale memo with number #${memoId} exists in the ledger.`,
      actions: [{ label: "Search All Sales", href: "/sales?tab=all" }],
      followUps: ["Recent memos", "Today's sales", "Pending dues"],
    };
  }

  const first = rows[0]!;
  const totalPaid = rows.reduce((acc, r) => acc.plus(toDecimal(r.sale_total)), new Decimal(0));
  const totalGross = rows.reduce(
    (acc, r) => acc.plus(toDecimal(r.gross_total ?? r.sale_total)),
    new Decimal(0)
  );
  const dues = await listDues(db, { query: String(memoId) });
  const memoDue = dues.items.filter((d) => d.memoId === memoId);
  const dueRemaining = memoDue.reduce((acc, d) => acc.plus(toDecimal(d.remaining)), new Decimal(0));

  const mobileDisplay =
    first.customer_name && first.customer_name !== "01" ? first.customer_name : "Walk-in";

  const saleIds = rows.map((r) => r.sale_id);
  const staffMap = new Map<number, string[]>();
  const svcMap = new Map<number, string[]>();
  if (saleIds.length > 0) {
    const placeholders = saleIds.map(() => "?").join(", ");
    const [extraStaffRaw, extraSvcRaw] = await db.batchRead([
      {
        sql: `SELECT ass.sale_id, COALESCE(st.stuff_name, '—') AS stuff_name
              FROM app_sale_staff ass
              LEFT JOIN main_stuff st ON st.stuff_id = ass.stuff_id
              WHERE ass.sale_id IN (${placeholders})
              ORDER BY ass.sort_order ASC, ass.stuff_id ASC`,
        args: saleIds,
      },
      {
        sql: `SELECT asv.sale_id, COALESCE(sv.service_name, '—') AS service_name
              FROM app_sale_service asv
              LEFT JOIN main_service sv ON sv.service_id = asv.service_id
              WHERE asv.sale_id IN (${placeholders})
              ORDER BY asv.sort_order ASC, asv.service_id ASC`,
        args: saleIds,
      },
    ]);
    for (const l of (extraStaffRaw ?? []) as Array<{ sale_id: number; stuff_name: string }>) {
      const list = staffMap.get(l.sale_id) ?? [];
      list.push(l.stuff_name);
      staffMap.set(l.sale_id, list);
    }
    for (const l of (extraSvcRaw ?? []) as Array<{ sale_id: number; service_name: string }>) {
      const list = svcMap.get(l.sale_id) ?? [];
      list.push(l.service_name.trim() || "—");
      svcMap.set(l.sale_id, list);
    }
  }

  return {
    intent: "memo_lookup",
    title: `Sale Memo #${memoId}`,
    message: `${first.car_name || "Vehicle"}${first.color ? ` (${first.color})` : ""}${first.car_reg ? ` · Reg ${first.car_reg}` : ""} · ${formatDateDisplay(first.sale_date)} · Mobile: ${mobileDisplay}`,
    metrics: [
      { label: "Lines", value: String(rows.length) },
      { label: "Gross Total", value: formatTaka(totalGross) },
      { label: "Amount Paid", value: formatTaka(totalPaid), tone: "gold" },
      ...(dueRemaining.gt(0)
        ? [{ label: "Due Remaining", value: formatTaka(dueRemaining), tone: "danger" as const }]
        : []),
    ],
    items: rows.slice(0, 8).map((r) => {
      const names = staffMap.get(r.sale_id);
      const staffLabel = names && names.length > 0 ? names.join(", ") : r.stuff_name;
      const svcs = svcMap.get(r.sale_id);
      const svcLabel = svcs && svcs.length > 0 ? svcs.join(", ") : r.service_name || "Service";
      return {
        title: svcLabel,
        subtitle: staffLabel ? `Staff: ${staffLabel}` : undefined,
        value: formatTaka(r.sale_total),
        badge: r.payment_status,
      };
    }),
    actions: [
      {
        label: "Open in Sales Ledger",
        href: `/sales?tab=range&start=${first.sale_date}&end=${first.sale_date}`,
      },
      ...(dueRemaining.gt(0)
        ? [{ label: "Collect Due", href: `/dues?q=${memoId}` }]
        : []),
    ],
    followUps: ["Today's summary", "Pending dues", "Recent memos"],
  };
}

async function handleMobileLookup(db: Db, mobile: string): Promise<AssistantReply> {
  const [hint, sales, dues] = await Promise.all([
    lookupVehicleByMobile(db, mobile),
    listSalesAll(db, { mobile, page: 1 }),
    listDues(db, { query: mobile }),
  ]);

  if (sales.totalCount === 0 && dues.totalCount === 0) {
    return {
      intent: "mobile_not_found",
      title: `No Records for ${mobile}`,
      message: `No sale memos or dues were found matching mobile number ${mobile}.`,
      actions: [{ label: "New Sale Memo", href: "/sales/new" }],
      followUps: ["Today's sales", "Pending dues"],
    };
  }

  const vehicleSummary = hint
    ? `${hint.carName}${hint.color ? ` (${hint.color})` : ""}${hint.carReg ? ` · ${hint.carReg}` : ""}`
    : sales.items[0]?.carName || "Customer";

  return {
    intent: "mobile_lookup",
    title: `Customer ${mobile}`,
    message: `Latest vehicle: ${vehicleSummary}. Found ${sales.totalCount} sale line${sales.totalCount === 1 ? "" : "s"}${dues.totalCount > 0 ? ` and ${dues.totalCount} open due balance${dues.totalCount === 1 ? "" : "s"}` : ""}.`,
    metrics: [
      { label: "Total Records", value: String(sales.totalCount) },
      { label: "Total Paid", value: formatTaka(sales.totalAmount), tone: "gold" },
      {
        label: "Open Dues",
        value: formatTaka(dues.totalOutstanding),
        tone: toDecimal(dues.totalOutstanding).gt(0) ? "danger" : "positive",
      },
    ],
    items: sales.items.slice(0, 5).map((s) => ({
      title: `Memo #${s.memoId} · ${s.serviceName}`,
      subtitle: `${formatDateDisplay(s.saleDate)} · ${s.carName}${s.carReg ? ` (${s.carReg})` : ""}`,
      value: formatTaka(s.amountPaid),
      badge: s.paymentStatus,
    })),
    actions: [
      { label: "View All Sales", href: `/sales?tab=all&mobile=${encodeURIComponent(mobile)}` },
      ...(dues.totalCount > 0
        ? [{ label: "Collect Dues", href: `/dues?q=${encodeURIComponent(mobile)}` }]
        : []),
    ],
    followUps: ["Pending dues", "Today's summary"],
  };
}

/**
 * 100% deterministic, zero-AI workshop assistant engine.
 * Combines English + Banglish synonym canonicalization, fuzzy typo matching,
 * 28 live SQL/Decimal.js query handlers, and a 27-topic workflow knowledge base.
 */
export async function answerWorkshopQuestion(
  db: Db,
  rawQuery: string,
  today: string = todayInDhaka()
): Promise<AssistantReply> {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return {
      intent: "welcome",
      title: "How can I help on the counter?",
      message:
        "Ask in English or Banglish about today's profit, dues (baki), memos, mobile numbers, stock, salaries, or how to use any screen.",
      followUps: ["Today's summary", "This month profit", "Pending dues", "Zero-stock parts", "Salary status"],
    };
  }

  const aq = analyzeQuery(trimmed);
  const { concepts, contentTokens, hasHowToSignal } = aq;

  // 1. Conversational greetings & gratitude
  if (
    /^(hi|hello|hey|salam|assalamu|assalam|good morning|good evening|good afternoon|yo|hlw|hola)\b/i.test(
      trimmed
    ) &&
    trimmed.split(/\s+/).length <= 4
  ) {
    const dash = await getDashboardData(db, today);
    return {
      intent: "greeting",
      title: "Hello! Workshop Counter Ready",
      message: `Today (${formatDateDisplay(today)}) has ${dash.todayMemoCount} memo${dash.todayMemoCount === 1 ? "" : "s"} with ${formatTaka(dash.todaySales)} in counter sales and ${dash.outstandingDuesCount} open customer due${dash.outstandingDuesCount === 1 ? "" : "s"}.`,
      metrics: [
        { label: "Today Sales", value: formatTaka(dash.todaySales), tone: "gold" },
        {
          label: "Today Net",
          value: formatTaka(dash.todayProfit),
          tone: toDecimal(dash.todayProfit).lt(0) ? "danger" : "positive",
        },
        {
          label: "Open Dues",
          value: formatTaka(dash.outstandingDuesTotal),
          tone: dash.outstandingDuesCount > 0 ? "danger" : "positive",
        },
      ],
      followUps: ["Today's summary", "Pending dues", "This month profit", "Zero-stock parts", "Salary status"],
    };
  }

  if (/^(thanks|thank you|thx|tnx|dhonnobad|shukriya|great|awesome|ok|okay|nice|good job)\b/i.test(trimmed) && trimmed.split(/\s+/).length <= 4) {
    return {
      intent: "thanks",
      title: "Happy to Help",
      message: "Let me know anytime you need a profit check, memo lookup, due balance, stock count, or A4 print shortcut.",
      followUps: ["Today's summary", "This month profit", "Pending dues"],
    };
  }

  // 2. Explicit Memo / Receipt / Invoice # lookup ("memo 1431", "#1431", "receipt 1431")
  const memoMatch = trimmed.match(/(?:\b(?:memo|receipt|invoice|bill|slip)\s*#?\s*|#)(\d{1,7})\b/i);
  if (memoMatch && !concepts.has("jobcard")) {
    return handleMemoLookup(db, Number(memoMatch[1]));
  }

  // 3. Explicit Job Card / Work Order # lookup ("job card 1", "order #5")
  const jcMatch = trimmed.match(/\b(?:job\s*card|jobcard|work\s*order|service\s*order|order)\s*#?\s*(\d{1,7})\b/i);
  if (jcMatch) {
    const orderId = Number(jcMatch[1]);
    const detail = await getJobcardDetail(db, orderId);
    if (!detail) {
      return {
        intent: "jobcard_not_found",
        title: `Job Card #${orderId} Not Found`,
        message: `No workshop job card with order #${orderId} exists.`,
        actions: [
          { label: "All Job Cards", href: "/job-cards" },
          { label: "New Job Card", href: "/job-cards/new" },
        ],
        followUps: ["Latest job cards", "How to create a Job Card"],
      };
    }
    const laborTotal = detail.requests.reduce((acc, r) => acc.plus(toDecimal(r.charge)), new Decimal(0));
    return {
      intent: "jobcard_lookup",
      title: `Job Card #${detail.orderId}`,
      message: `${detail.customerName || "Customer"} · ${detail.vehicle || "Vehicle"}${detail.reg ? ` (${detail.reg})` : ""} · ${formatDateDisplay(detail.orderDate)}`,
      metrics: [
        { label: "Requests", value: String(detail.requests.length) },
        { label: "Diagnoses", value: String(detail.diagnoses.length) },
        { label: "Materials", value: String(detail.materials.length) },
        { label: "Labor Total", value: formatTaka(laborTotal), tone: "gold" },
      ],
      items: detail.requests.slice(0, 5).map((r) => ({
        title: r.request || "Customer Request",
        subtitle: r.category || undefined,
        value: formatTaka(r.charge),
      })),
      actions: [{ label: `Open & Print Job Card #${orderId}`, href: `/job-cards/${orderId}` }],
      followUps: ["Latest job cards", "Today's summary"],
    };
  }

  // 4. Direct Bangladesh Mobile Number lookup (01XXXXXXXXX)
  const mobileMatch = trimmed.match(/\b(01[3-9]\d{8})\b/);
  if (mobileMatch) {
    return handleMobileLookup(db, mobileMatch[1]!);
  }

  // 5. Direct Vehicle Registration lookup (e.g. "Metro-Ga 11-0001", "Chatto-Metro...")
  const regMatch = trimmed.match(/\b((?:dhaka|chatto|ctg|sylhet|raj)?[- ]?metro[- ]?[a-z]{1,4}[- ]?\d{2}[- ]?\d{4})\b/i);
  if (regMatch) {
    const reg = regMatch[1]!.trim();
    const sales = await listSalesAll(db, { registration: reg, page: 1 });
    return {
      intent: "registration_lookup",
      title: `Vehicle · ${reg}`,
      message:
        sales.totalCount === 0
          ? `No sales records were found for registration "${reg}".`
          : `Found ${sales.totalCount} service record${sales.totalCount === 1 ? "" : "s"} for vehicle ${reg}.`,
      items: sales.items.slice(0, 6).map((s) => ({
        title: `Memo #${s.memoId} · ${s.serviceName}`,
        subtitle: `${formatDateDisplay(s.saleDate)} · ${s.carName} · ${s.customerMobile || "Walk-in"}`,
        value: formatTaka(s.amountPaid),
        badge: s.paymentStatus,
      })),
      actions: [
        { label: "Search All Sales", href: `/sales?tab=all&registration=${encodeURIComponent(reg)}` },
      ],
      followUps: ["Recent memos", "Pending dues"],
    };
  }

  // 6. Workflow Knowledge Base (How-To guides & direct FAQs)
  const kbHit = matchKnowledgeBase(aq);
  if (kbHit) return kbHit;

  const parsedRange = extractDateRange(trimmed, concepts, today);

  // 7. Compare This Month vs Last Month
  if (concepts.has("compare_month")) {
    const mtdRange = currentMonthToDateRange(today);
    const prevRange = lastFullMonthRange(today);
    const [cur, prev] = await Promise.all([
      calculatePeriodFinancials(db, mtdRange.startDate, mtdRange.endDate),
      calculatePeriodFinancials(db, prevRange.startDate, prevRange.endDate),
    ]);
    const salesDiff = cur.sales.minus(prev.sales);
    const profitDiff = cur.profit.minus(prev.profit);

    return {
      intent: "compare_month",
      title: "This Month vs Last Month",
      message: `Comparing MTD (${formatDateDisplay(mtdRange.startDate)} — ${formatDateDisplay(mtdRange.endDate)}) against Last Month (${formatDateDisplay(prevRange.startDate)} — ${formatDateDisplay(prevRange.endDate)}).`,
      metrics: [
        { label: "This Month Sales", value: formatTaka(cur.sales) },
        { label: "Last Month Sales", value: formatTaka(prev.sales) },
        {
          label: "This Month Profit",
          value: formatTaka(cur.profit),
          tone: cur.profit.lt(0) ? "danger" : "gold",
        },
        {
          label: "Last Month Profit",
          value: formatTaka(prev.profit),
          tone: prev.profit.lt(0) ? "danger" : "positive",
        },
        {
          label: "Sales Delta",
          value: `${salesDiff.gte(0) ? "+" : ""}${formatTaka(salesDiff)}`,
          tone: salesDiff.gte(0) ? "positive" : "danger",
        },
        {
          label: "Profit Delta",
          value: `${profitDiff.gte(0) ? "+" : ""}${formatTaka(profitDiff)}`,
          tone: profitDiff.gte(0) ? "positive" : "danger",
        },
      ],
      actions: [
        { label: "Month-to-Month Statement", href: "/reports/month-to-month" },
        { label: "Monthly Statement", href: "/reports/monthly" },
      ],
      followUps: ["12-month profit trend", "Best month", "Top services this month"],
    };
  }

  // 8. 12-Month Trend / Best Month / Worst Month
  if (concepts.has("annual_trend") || concepts.has("best_month") || concepts.has("worst_month")) {
    const dash = await getDashboardData(db, today);
    const totalSales = dash.twelveMonthSeries.reduce((s, p) => s + p.sales, 0);
    const totalProfit = dash.twelveMonthSeries.reduce((s, p) => s + p.profit, 0);
    const margin = totalSales > 0 ? (totalProfit / totalSales) * 100 : 0;
    const sorted = [...dash.twelveMonthSeries].sort((a, b) => b.profit - a.profit);
    const best = sorted[0];
    const worst = sorted[sorted.length - 1];

    const title = concepts.has("best_month")
      ? "Most Profitable Month (12-Mo)"
      : concepts.has("worst_month")
        ? "Lowest Profit Month (12-Mo)"
        : "12-Month Financial Performance";

    return {
      intent: "annual_trend",
      title,
      message: `Across the rolling 12-month window, net profit is ${formatTaka(totalProfit)} on ${formatTaka(totalSales)} in gross counter sales (${margin.toFixed(1)}% net margin).`,
      metrics: [
        { label: "12-Mo Sales", value: formatTaka(totalSales) },
        { label: "12-Mo Net Profit", value: formatTaka(totalProfit), tone: totalProfit < 0 ? "danger" : "gold" },
        { label: "Net Margin", value: `${margin.toFixed(1)}%` },
        ...(best
          ? [{ label: "Best Month", value: `${best.shortLabel} (${formatTaka(best.profit, { compact: true })})`, tone: "positive" as const }]
          : []),
      ],
      items: [
        ...(best ? [{ title: `Peak Month: ${best.shortLabel}`, subtitle: `Sales ${formatTaka(best.sales)}`, value: formatTaka(best.profit) }] : []),
        ...(worst ? [{ title: `Lowest Month: ${worst.shortLabel}`, subtitle: `Sales ${formatTaka(worst.sales)}`, value: formatTaka(worst.profit) }] : []),
      ],
      actions: [
        { label: "Month-to-Month Statement", href: "/reports/month-to-month" },
        { label: "Dashboard", href: "/" },
      ],
      followUps: ["Compare this month vs last month", "This month profit", "Top services this month"],
    };
  }

  // 9. Payment Channel Mix / bKash / Nagad / Credit Card / Cash spotlight (respects date range)
  const hasExplicitChannel =
    concepts.has("payment_mix") ||
    concepts.has("bkash") ||
    concepts.has("nagad") ||
    concepts.has("card") ||
    (concepts.has("cash") && !concepts.has("statement") && !concepts.has("profit") && !concepts.has("summary"));
  if (hasExplicitChannel && !concepts.has("jobcard")) {
    const startDate = parsedRange ? parsedRange.startDate : today;
    const endDate = parsedRange ? parsedRange.endDate : today;
    const periodLabel = parsedRange ? parsedRange.label : `Today (${formatDateDisplay(today)})`;
    const shortSuffix = parsedRange && !parsedRange.isToday ? parsedRange.label : "Today";
    const breakdown = await getPaymentBreakdownInRange(db, startDate, endDate);
    const total = toDecimal(breakdown.cash)
      .plus(breakdown.bkash)
      .plus(breakdown.nagad)
      .plus(breakdown.card)
      .plus(breakdown.account);

    const askedChannel = concepts.has("bkash") && !concepts.has("nagad") && !concepts.has("card") && !concepts.has("cash")
      ? { label: `bKash · ${shortSuffix}`, value: formatTaka(breakdown.bkash) }
      : concepts.has("nagad") && !concepts.has("bkash") && !concepts.has("card") && !concepts.has("cash")
        ? { label: `Nagad · ${shortSuffix}`, value: formatTaka(breakdown.nagad) }
        : concepts.has("card") && !concepts.has("bkash") && !concepts.has("nagad") && !concepts.has("cash")
          ? { label: `Credit/Debit Card · ${shortSuffix}`, value: formatTaka(breakdown.card) }
          : concepts.has("cash") && !concepts.has("bkash") && !concepts.has("nagad") && !concepts.has("card")
            ? { label: `Cash · ${shortSuffix}`, value: formatTaka(breakdown.cash) }
            : null;

    return {
      intent: "payment_breakdown",
      title: askedChannel
        ? askedChannel.label
        : `Settlement Mix · ${periodLabel}`,
      message: askedChannel
        ? `${askedChannel.label}: ${askedChannel.value}. Full settled channel breakdown across Cash, bKash, Nagad, and Card:`
        : `Collected ${formatTaka(total)} across settled payment channels for ${periodLabel}, with ${formatTaka(breakdown.unpaid)} unpaid without due.`,
      metrics: askedChannel
        ? [
            { label: askedChannel.label, value: askedChannel.value, tone: "gold" },
            { label: "All Settled", value: formatTaka(total) },
          ]
        : undefined,
      paymentMix: breakdown,
      actions: [
        { label: "Monthly Statement", href: `/reports/monthly?start=${startDate}&end=${endDate}` },
        { label: "Sales Ledger", href: parsedRange && !parsedRange.isToday ? `/sales?tab=range&start=${startDate}&end=${endDate}` : "/sales?tab=today" },
      ],
      followUps: ["Today's summary", "Pending dues", "This month profit"],
    };
  }

  // 10. Customer Dues (baki / pending / unpaid / biggest debtor)
  if ((concepts.has("dues") || concepts.has("top_dues")) && !concepts.has("salary") && !concepts.has("unpaid_salary")) {
    const pendingOnly = /\bpending\b/i.test(trimmed);
    const dues = await listDues(db, { pendingOnly });
    const sortedItems = concepts.has("top_dues")
      ? [...dues.items].sort((a, b) => toDecimal(b.remaining).comparedTo(toDecimal(a.remaining)))
      : dues.items;
    const topDebtor = sortedItems[0];

    return {
      intent: "dues_summary",
      title: concepts.has("top_dues")
        ? "Largest Customer Dues"
        : pendingOnly
          ? "Pending Customer Dues"
          : "Outstanding Customer Dues",
      message:
        dues.totalCount === 0
          ? "Great news — there are no open customer dues right now."
          : concepts.has("top_dues") && topDebtor
            ? `Highest balance is Memo #${topDebtor.memoId} (${topDebtor.carName || "Vehicle"}) at ${formatTaka(topDebtor.remaining)}. Total open across ${dues.totalCount} account${dues.totalCount === 1 ? "" : "s"}: ${formatTaka(dues.totalOutstanding)}.`
            : `${dues.totalCount} open balance${dues.totalCount === 1 ? "" : "s"} totaling ${formatTaka(dues.totalOutstanding)} awaiting collection.`,
      metrics: [
        { label: "Open Accounts", value: String(dues.totalCount) },
        {
          label: "Total Receivable",
          value: formatTaka(dues.totalOutstanding),
          tone: dues.totalCount > 0 ? "danger" : "positive",
        },
      ],
      items: sortedItems.slice(0, 6).map((d) => ({
        title: `Memo #${d.memoId} · ${d.carName || "Vehicle"}`,
        subtitle: `${formatDateDisplay(d.dueDate)} · ${d.serviceName} · ${d.customerMobile || "Walk-in"}`,
        value: formatTaka(d.remaining),
        badge: "unpaid",
        href: `/dues?q=${d.memoId}`,
      })),
      actions: [{ label: "Collect Dues", href: pendingOnly ? "/dues?filter=pending" : "/dues" }],
      followUps: ["Biggest due customer", "How to collect dues", "Today's summary"],
    };
  }

  // 11. Salary & Payroll (specific staff, unpaid staff, recent payments, full 15th-14th overview)
  if (
    concepts.has("salary") ||
    concepts.has("unpaid_salary") ||
    concepts.has("paid_salary") ||
    concepts.has("salary_recent") ||
    concepts.has("salary_cycle")
  ) {
    const period = defaultSalaryPeriod(today);
    const allStaff = await listStaff(db, { includeArchived: false });
    const matchedStaff = matchNamedEntity(
      trimmed,
      contentTokens,
      allStaff,
      (s) => s.staffName,
      GENERIC_QUERY_WORDS
    );

    if (matchedStaff) {
      const summary = await getSalaryPeriodSummary(db, {
        staffId: matchedStaff.staffId,
        startDate: period.startDate,
        endDate: period.endDate,
      });
      if (summary) {
        return {
          intent: "staff_salary_lookup",
          title: `Salary · ${matchedStaff.staffName}`,
          message: `Current 15th–14th payroll cycle (${formatDateDisplay(period.startDate)} — ${formatDateDisplay(period.endDate)}) for ${matchedStaff.staffName}:`,
          metrics: [
            { label: "Monthly Salary", value: formatTaka(summary.monthlySalary) },
            { label: "Paid This Period", value: formatTaka(summary.received), tone: "gold" },
            {
              label: "Remaining",
              value: formatTaka(summary.remaining),
              tone: summary.paidStatus ? "positive" : "danger",
            },
          ],
          actions: [
            { label: "Full Salary Report", href: `/salary/staff/${matchedStaff.staffId}` },
            { label: "Pay Salary", href: "/salary/pay" },
          ],
          followUps: ["Who hasn't been paid?", "Salary status", "Today's summary"],
        };
      }
    }

    if ((concepts.has("salary_recent") || concepts.has("recent")) && !concepts.has("unpaid_salary")) {
      const recent = await listSalaries(db, { page: 1 });
      return {
        intent: "salary_recent",
        title: "Recent Salary Payments",
        message: `Showing the latest ${Math.min(6, recent.items.length)} of ${recent.totalCount} recorded salary disbursements:`,
        items: recent.items.slice(0, 6).map((p) => ({
          title: p.staffName,
          subtitle: `#${p.salaryId} · ${formatDateDisplay(p.salaryDate)}`,
          value: formatTaka(p.amount),
          badge: p.paidStatus ? "paid" : "remaining",
          href: `/salary/staff/${p.staffId}`,
        })),
        actions: [
          { label: "All Salary Payments", href: "/salary" },
          { label: "Pay Salary", href: "/salary/pay" },
        ],
        followUps: ["Who hasn't been paid?", "Staff salary overview"],
      };
    }

    const overview = (await listStaffSalaryOverview(db, period)).filter((r) => !r.isArchived);
    const unpaidRows = overview.filter((r) => !r.paidStatus);
    const paidRows = overview.filter((r) => r.paidStatus);
    const totalPayable = overview.reduce((acc, r) => acc.plus(toDecimal(r.monthlySalary)), new Decimal(0));
    const totalPaid = overview.reduce((acc, r) => acc.plus(toDecimal(r.received)), new Decimal(0));
    const totalRemaining = overview.reduce(
      (acc, r) => acc.plus(Decimal.max(0, toDecimal(r.remaining))),
      new Decimal(0)
    );

    const focusList = concepts.has("paid_salary") && !concepts.has("unpaid_salary")
      ? paidRows
      : unpaidRows.length > 0
        ? unpaidRows
        : overview;

    return {
      intent: "salary_overview",
      title: concepts.has("unpaid_salary")
        ? `Unpaid / Remaining Salaries (${unpaidRows.length})`
        : `Payroll Cycle (${formatDateDisplay(period.startDate)} — ${formatDateDisplay(period.endDate)})`,
      message: `${paidRows.length} of ${overview.length} active staff fully settled for this 15th–14th cycle; ${formatTaka(totalRemaining)} remaining.`,
      metrics: [
        { label: "Total Payroll", value: formatTaka(totalPayable) },
        { label: "Paid So Far", value: formatTaka(totalPaid), tone: "gold" },
        {
          label: "Remaining",
          value: formatTaka(totalRemaining),
          tone: totalRemaining.gt(0) ? "danger" : "positive",
        },
      ],
      items: focusList.slice(0, 6).map((r) => ({
        title: r.staffName,
        subtitle: `Salary ${formatTaka(r.monthlySalary)} · Paid ${formatTaka(r.received)}`,
        value: toDecimal(r.remaining).gt(0) ? `${formatTaka(r.remaining)} left` : "Settled",
        badge: r.paidStatus ? "paid" : "remaining",
        href: `/salary/staff/${r.staffId}`,
      })),
      actions: [
        { label: "Staff Salary Overview", href: "/salary/staff" },
        { label: "Pay Salary", href: "/salary/pay" },
      ],
      followUps: ["Recent salary payments", "Today's expenses", "This month profit"],
    };
  }

  // 12. Inventory & Stock (valuation, zero-stock, low-stock, orphan rows, specific part lookup)
  if (
    concepts.has("stock") ||
    concepts.has("zero_stock") ||
    concepts.has("low_stock") ||
    concepts.has("stock_value") ||
    concepts.has("orphan_stock")
  ) {
    const [{ items: stocks, orphanCount }, items] = await Promise.all([
      listStocks(db),
      listItems(db),
    ]);
    const zeroStock = stocks.filter((s) => s.qty <= 0);
    const lowStock = stocks.filter((s) => s.qty > 0 && s.qty <= 3);

    if (concepts.has("stock_value")) {
      const totalUnits = stocks.reduce((acc, s) => acc + Math.max(0, s.qty), 0);
      const totalCostValue = stocks.reduce(
        (acc, s) => acc.plus(toDecimal(s.itemCost).times(Math.max(0, s.qty))),
        new Decimal(0)
      );
      const totalSaleValue = stocks.reduce(
        (acc, s) => acc.plus(toDecimal(s.itemCharge).times(Math.max(0, s.qty))),
        new Decimal(0)
      );
      const potentialMargin = totalSaleValue.minus(totalCostValue);

      return {
        intent: "stock_valuation",
        title: "Live Inventory Valuation",
        message: `${totalUnits} total part units in stock across ${stocks.length} linked catalog items.`,
        metrics: [
          { label: "Total Units", value: String(totalUnits) },
          { label: "Cost Value", value: formatTaka(totalCostValue) },
          { label: "Sale Value", value: formatTaka(totalSaleValue), tone: "gold" },
          { label: "Potential Margin", value: formatTaka(potentialMargin), tone: "positive" },
        ],
        actions: [
          { label: "Stock Register", href: "/stock" },
          { label: "Parts Catalog", href: "/items" },
        ],
        followUps: ["Zero-stock parts", "Low stock parts"],
      };
    }

    if (concepts.has("orphan_stock")) {
      return {
        intent: "orphan_stock",
        title: `Legacy Unlinked Stock Rows (${orphanCount})`,
        message:
          orphanCount === 0
            ? "There are no legacy unlinked stock rows in your register."
            : `There are ${orphanCount} legacy unlinked stock rows carried over from the old system. You can view or clean them from Stock Register.`,
        actions: [{ label: "View Legacy Stock Rows", href: "/stock?legacy=show" }],
        followUps: ["Stock summary", "Zero-stock parts"],
      };
    }

    const matchedItem = matchNamedEntity(
      trimmed,
      contentTokens,
      items,
      (it) => it.itemName,
      GENERIC_QUERY_WORDS
    );

    if (matchedItem && !concepts.has("zero_stock") && !concepts.has("low_stock") && !concepts.has("all") && !concepts.has("list")) {
      return {
        intent: "item_lookup",
        title: `Part · ${matchedItem.itemName}`,
        message: `Live inventory & pricing details for ${matchedItem.itemName}:`,
        metrics: [
          {
            label: "In Stock",
            value: `${matchedItem.stockQty} unit${matchedItem.stockQty === 1 ? "" : "s"}`,
            tone: matchedItem.stockQty <= 0 ? "danger" : "positive",
          },
          { label: "Unit Cost", value: formatTaka(matchedItem.itemCost) },
          { label: "Unit Sale", value: formatTaka(matchedItem.itemCharge), tone: "gold" },
        ],
        actions: [
          { label: "Buy / Sell Stock", href: "/stock/move" },
          { label: "Open in Stock Register", href: `/stock?search=${encodeURIComponent(matchedItem.itemName)}` },
        ],
        followUps: ["Zero-stock parts", "Total stock value"],
      };
    }

    if (concepts.has("zero_stock") || concepts.has("low_stock")) {
      const target = concepts.has("low_stock") && !concepts.has("zero_stock") ? [...zeroStock, ...lowStock] : zeroStock;
      return {
        intent: "zero_stock",
        title: concepts.has("low_stock") && !concepts.has("zero_stock") ? "Low & Zero-Stock Parts" : "Zero-Stock Parts Alert",
        message:
          target.length === 0
            ? `All ${stocks.length} linked catalog items currently have healthy stock levels.`
            : `${target.length} part${target.length === 1 ? "" : "s"} need attention (${zeroStock.length} at zero, ${lowStock.length} at 1–3 units).`,
        metrics: [
          { label: "Catalog Parts", value: String(items.length) },
          { label: "Zero-Stock", value: String(zeroStock.length), tone: zeroStock.length > 0 ? "danger" : "positive" },
          { label: "Low (1–3 units)", value: String(lowStock.length), tone: lowStock.length > 0 ? "gold" : "positive" },
        ],
        items: target.slice(0, 8).map((st) => ({
          title: st.itemName,
          subtitle: `Cost ${formatTaka(st.itemCost)} · Sale ${formatTaka(st.itemCharge)}`,
          value: `Qty ${st.qty}`,
          badge: st.qty <= 0 ? "unpaid" : "remaining",
          href: `/stock?search=${encodeURIComponent(st.itemName)}`,
        })),
        actions: [
          { label: "Buy / Sell Stock", href: "/stock/move" },
          { label: "Stock Register", href: "/stock" },
        ],
        followUps: ["Total stock value", "Show parts catalog"],
      };
    }

    return {
      intent: "stock_summary",
      title: "Parts & Stock Inventory",
      message: `${items.length} catalog part${items.length === 1 ? "" : "s"} registered (${zeroStock.length} out of stock${orphanCount > 0 ? `, ${orphanCount} legacy unlinked` : ""}).`,
      metrics: [
        { label: "Catalog Parts", value: String(items.length) },
        { label: "Tracked Stock Rows", value: String(stocks.length) },
        { label: "Out of Stock", value: String(zeroStock.length), tone: zeroStock.length > 0 ? "danger" : "positive" },
      ],
      items: items.slice(0, 6).map((it) => ({
        title: it.itemName,
        subtitle: `Cost ${formatTaka(it.itemCost)} · Sale ${formatTaka(it.itemCharge)}`,
        value: `Qty ${it.stockQty}`,
        badge: it.stockQty <= 0 ? "unpaid" : "paid",
        href: `/stock?search=${encodeURIComponent(it.itemName)}`,
      })),
      actions: [
        { label: "Stock Register", href: "/stock" },
        { label: "Parts Catalog", href: "/items" },
      ],
      followUps: ["Zero-stock parts", "Total stock value"],
    };
  }

  // 13. Archived Staff / Services check
  if (concepts.has("archived_list")) {
    const [allStaff, allServices] = await Promise.all([
      listStaff(db, { includeArchived: true }),
      listServices(db, { includeArchived: true }),
    ]);
    const archStaff = allStaff.filter((s) => s.isArchived);
    const archSvc = allServices.filter((s) => s.isArchived);
    return {
      intent: "archived_list",
      title: "Archived Staff & Services",
      message: `Currently ${archStaff.length} archived staff member${archStaff.length === 1 ? "" : "s"} and ${archSvc.length} archived service${archSvc.length === 1 ? "" : "s"}. Historical statements remain 100% preserved.`,
      metrics: [
        { label: "Archived Staff", value: String(archStaff.length) },
        { label: "Archived Services", value: String(archSvc.length) },
      ],
      items: [
        ...archStaff.slice(0, 4).map((s) => ({
          title: `Staff · ${s.staffName}`,
          badge: "archived",
          href: "/staff",
        })),
        ...archSvc.slice(0, 4).map((s) => ({
          title: `Service · ${s.serviceName}`,
          value: formatTaka(s.serviceCharge),
          badge: "archived",
          href: "/services",
        })),
      ],
      actions: [
        { label: "Staff Directory", href: "/staff" },
        { label: "Services Catalog", href: "/services" },
      ],
      followUps: ["Show staff list", "Show services & prices"],
    };
  }

  // 14. Top Services / Sales by Service / Service Rates & Extremes
  if (concepts.has("top_services")) {
    const range = parsedRange ?? currentMonthToDateRange(today);
    const bySvc = await listSalesByService(db, range);
    const sortedGroups = [...bySvc.groups].sort((a, b) =>
      toDecimal(b.serviceTotal).comparedTo(toDecimal(a.serviceTotal))
    );
    return {
      intent: "sales_by_service",
      title: `Top Services (${formatDateDisplay(range.startDate)} — ${formatDateDisplay(range.endDate)})`,
      message: `${sortedGroups.length} active service categor${sortedGroups.length === 1 ? "y" : "ies"} generating ${formatTaka(bySvc.grandTotal)} in counter collections.`,
      metrics: [
        { label: "Services Billed", value: String(sortedGroups.length) },
        { label: "Total Revenue", value: formatTaka(bySvc.grandTotal), tone: "gold" },
      ],
      items: sortedGroups.slice(0, 7).map((g) => ({
        title: g.serviceName,
        subtitle: `${g.days.length} active day${g.days.length === 1 ? "" : "s"}`,
        value: formatTaka(g.serviceTotal),
      })),
      actions: [
        {
          label: "Open Sales by Service",
          href: `/sales?tab=by-service&start=${range.startDate}&end=${range.endDate}`,
        },
      ],
      followUps: ["This month profit", "Show services & prices"],
    };
  }

  if (concepts.has("service") || concepts.has("price_extremes")) {
    const services = await listServices(db, { includeArchived: false });
    if (concepts.has("price_extremes") && services.length > 0) {
      const sorted = [...services].sort((a, b) =>
        toDecimal(b.serviceCharge).comparedTo(toDecimal(a.serviceCharge))
      );
      const wantCheapest = /\b(cheap|cheapest|lowest|minimum|min)\b/i.test(trimmed);
      const ordered = wantCheapest ? [...sorted].reverse() : sorted;
      return {
        intent: "services_list",
        title: wantCheapest ? "Lowest-Priced Workshop Services" : "Highest-Priced Workshop Services",
        message: `Sorted across ${services.length} active workshop services:`,
        items: ordered.slice(0, 7).map((s) => ({
          title: s.serviceName,
          value: formatTaka(s.serviceCharge),
          href: `/services/${s.serviceId}/edit`,
        })),
        actions: [{ label: "All Services", href: "/services" }],
        followUps: ["Top services this month", "New Sale Memo"],
      };
    }

    const searchWords = contentTokens.filter(
      (w) => w.length >= 3 && !GENERIC_QUERY_WORDS.has(w) && !w.includes("_")
    );

    // If asking for a specific service's sales/revenue (e.g. "Mechanical Service sales", "Dent & Paint this month"),
    // return live Sales By Service figures rather than only its default rate card price.
    const wantsRate = /\b(price|prices|pricing|rate|rates|charge|charges|fee|fees|tariff)\b/i.test(trimmed);
    if (
      !wantsRate &&
      searchWords.length > 0 &&
      (concepts.has("sales") || concepts.has("memo") || concepts.has("profit") || parsedRange)
    ) {
      const range = parsedRange ?? currentMonthToDateRange(today);
      const bySvc = await listSalesByService(db, range);
      const matchedGroups = bySvc.groups.filter((g) =>
        searchWords.some((t) => g.serviceName.toLowerCase().includes(t))
      );
      if (matchedGroups.length > 0) {
        const primary = matchedGroups[0]!;
        const combinedTotal = matchedGroups.reduce(
          (acc, g) => acc.plus(toDecimal(g.serviceTotal)),
          new Decimal(0)
        );
        const totalDays = matchedGroups.reduce((acc, g) => acc + g.days.length, 0);
        return {
          intent: "sales_by_service",
          title:
            matchedGroups.length === 1
              ? `${primary.serviceName.trim()} (${formatDateDisplay(range.startDate)} — ${formatDateDisplay(range.endDate)})`
              : `Service Sales (${formatDateDisplay(range.startDate)} — ${formatDateDisplay(range.endDate)})`,
          message:
            matchedGroups.length === 1
              ? `${primary.serviceName.trim()} collected ${formatTaka(primary.serviceTotal)} across ${primary.days.length} active day${primary.days.length === 1 ? "" : "s"}.`
              : `${matchedGroups.length} matching services collected ${formatTaka(combinedTotal)} across ${totalDays} service-day entries.`,
          metrics: [
            { label: "Total Collected", value: formatTaka(combinedTotal), tone: "gold" },
            {
              label: matchedGroups.length === 1 ? "Active Days" : "Matching Services",
              value: String(matchedGroups.length === 1 ? primary.days.length : matchedGroups.length),
            },
          ],
          items:
            matchedGroups.length === 1
              ? primary.days.slice(-7).reverse().map((d) => ({
                  title: formatDateDisplay(d.saleDate),
                  value: formatTaka(d.total),
                  href: `/sales?tab=range&start=${d.saleDate}&end=${d.saleDate}`,
                }))
              : matchedGroups.slice(0, 7).map((g) => ({
                  title: g.serviceName.trim(),
                  subtitle: `${g.days.length} active day${g.days.length === 1 ? "" : "s"}`,
                  value: formatTaka(g.serviceTotal),
                })),
          actions: [
            {
              label: "Open Sales by Service",
              href: `/sales?tab=by-service&start=${range.startDate}&end=${range.endDate}`,
            },
          ],
          followUps: ["Top services this month", "This month profit"],
        };
      }
    }

    const filtered =
      searchWords.length > 0
        ? services.filter((s) =>
            searchWords.some((t) => s.serviceName.toLowerCase().includes(t))
          )
        : services;

    // If the user asked for the price/rate of a specific part (not a service), check Parts Catalog!
    if (filtered.length === 0 && searchWords.length > 0 && !/\bservices?\b/i.test(trimmed)) {
      const catalogItems = await listItems(db);
      const matchedPart = matchNamedEntity(
        trimmed,
        contentTokens,
        catalogItems,
        (it) => it.itemName,
        GENERIC_QUERY_WORDS
      );
      if (matchedPart) {
        return {
          intent: "item_lookup",
          title: `Part · ${matchedPart.itemName}`,
          message: `Live inventory & pricing details for ${matchedPart.itemName}:`,
          metrics: [
            {
              label: "In Stock",
              value: `${matchedPart.stockQty} unit${matchedPart.stockQty === 1 ? "" : "s"}`,
              tone: matchedPart.stockQty <= 0 ? "danger" : "positive",
            },
            { label: "Unit Cost", value: formatTaka(matchedPart.itemCost) },
            { label: "Unit Sale", value: formatTaka(matchedPart.itemCharge), tone: "gold" },
          ],
          actions: [
            { label: "Buy / Sell Stock", href: "/stock/move" },
            { label: "Open in Stock Register", href: `/stock?search=${encodeURIComponent(matchedPart.itemName)}` },
          ],
          followUps: ["Zero-stock parts", "Total stock value"],
        };
      }
    }

    const shown = filtered.length > 0 ? filtered : services;

    return {
      intent: "services_list",
      title: filtered.length > 0 && searchWords.length > 0 ? "Matching Workshop Services" : "Workshop Services & Rates",
      message:
        filtered.length > 0 && searchWords.length > 0
          ? `Found ${filtered.length} active service${filtered.length === 1 ? "" : "s"} matching your search:`
          : `${services.length} active workshop services configured with automatic counter pricing:`,
      items: shown.slice(0, 8).map((s) => ({
        title: s.serviceName,
        value: formatTaka(s.serviceCharge),
        href: `/services/${s.serviceId}/edit`,
      })),
      actions: [
        { label: "All Services", href: "/services" },
        { label: "New Sale Memo", href: "/sales/new" },
      ],
      followUps: ["Top services this month", "Most expensive services"],
    };
  }

  // 15. Expenses (today, range, biggest expenses, keyword search like "electricity" / "rent")
  if (concepts.has("expense") || concepts.has("top_expenses")) {
    if (concepts.has("top_expenses")) {
      const range = parsedRange ?? currentMonthToDateRange(today);
      const exp = await listExpensesRange(db, {
        startDate: range.startDate,
        endDate: range.endDate,
        allRows: true,
      });
      const biggest = [...exp.items].sort((a, b) =>
        toDecimal(b.costAmount).comparedTo(toDecimal(a.costAmount))
      );
      return {
        intent: "top_expenses",
        title: `Largest Expenses (${formatDateDisplay(range.startDate)} — ${formatDateDisplay(range.endDate)})`,
        message: `Top expense entries out of ${exp.totalCount} total (${formatTaka(exp.totalAmount)} combined):`,
        metrics: [
          { label: "Total Entries", value: String(exp.totalCount) },
          { label: "Total Expenses", value: formatTaka(exp.totalAmount), tone: "danger" },
        ],
        items: biggest.slice(0, 6).map((e) => ({
          title: e.costName,
          subtitle: formatDateDisplay(e.costDate),
          value: formatTaka(e.costAmount),
          href: `/expenses/${e.costId}/edit`,
        })),
        actions: [
          {
            label: "Open Expense Report",
            href: `/expenses?tab=range&start=${range.startDate}&end=${range.endDate}`,
          },
        ],
        followUps: ["Today's expenses", "This month profit"],
      };
    }

    // Expense keyword search (e.g. "electricity expense", "rent khoroch", "tea cost")
    const expKeywords = contentTokens.filter(
      (w) => w.length >= 3 && !GENERIC_QUERY_WORDS.has(w) && !w.includes("_")
    );
    if (expKeywords.length > 0 && !parsedRange) {
      const term = expKeywords.join(" ");
      const found = await listExpensesAll(db, { search: term, page: 1 });
      if (found.totalCount > 0) {
        return {
          intent: "expenses_search",
          title: `Expenses Matching "${term}"`,
          message: `Found ${found.totalCount} expense entr${found.totalCount === 1 ? "y" : "ies"} totaling ${formatTaka(found.totalAmount)}.`,
          metrics: [
            { label: "Matching Entries", value: String(found.totalCount) },
            { label: "Total Spent", value: formatTaka(found.totalAmount), tone: "danger" },
          ],
          items: found.items.slice(0, 6).map((e) => ({
            title: e.costName,
            subtitle: formatDateDisplay(e.costDate),
            value: formatTaka(e.costAmount),
            href: `/expenses/${e.costId}/edit`,
          })),
          actions: [{ label: "View All Matching Expenses", href: `/expenses?tab=all&search=${encodeURIComponent(term)}` }],
          followUps: ["Today's expenses", "Biggest expenses this month"],
        };
      }
    }

    if (!parsedRange || parsedRange.isToday) {
      const exp = await listExpensesToday(db, today, 1);
      return {
        intent: "expenses_today",
        title: `Today's Expenses (${formatDateDisplay(today)})`,
        message:
          exp.totalCount === 0
            ? "No shop expenses have been logged today."
            : `${exp.totalCount} expense entr${exp.totalCount === 1 ? "y" : "ies"} totaling ${formatTaka(exp.totalAmount)} today.`,
        metrics: [
          { label: "Entries Today", value: String(exp.totalCount) },
          { label: "Today Total", value: formatTaka(exp.totalAmount), tone: exp.totalCount > 0 ? "danger" : "neutral" },
        ],
        items: exp.items.slice(0, 6).map((e) => ({
          title: e.costName,
          subtitle: formatDateDisplay(e.costDate),
          value: formatTaka(e.costAmount),
          href: `/expenses/${e.costId}/edit`,
        })),
        actions: [
          { label: "Today's Expenses", href: "/expenses?tab=today" },
          { label: "Add Expense", href: "/expenses/new" },
        ],
        followUps: ["This month expenses", "Biggest expenses this month", "Today's summary"],
      };
    }

    const expRange = await listExpensesRange(db, {
      startDate: parsedRange.startDate,
      endDate: parsedRange.endDate,
      page: 1,
    });
    return {
      intent: "expenses_range",
      title: `Expenses · ${parsedRange.label}`,
      message: `${expRange.totalCount} expense entr${expRange.totalCount === 1 ? "y" : "ies"} totaling ${formatTaka(expRange.totalAmount)}.`,
      metrics: [
        { label: "Entries", value: String(expRange.totalCount) },
        { label: "Total Expenses", value: formatTaka(expRange.totalAmount), tone: "danger" },
      ],
      items: expRange.items.slice(0, 6).map((e) => ({
        title: e.costName,
        subtitle: formatDateDisplay(e.costDate),
        value: formatTaka(e.costAmount),
        href: `/expenses/${e.costId}/edit`,
      })),
      actions: [
        {
          label: "Open Expense Report",
          href: `/expenses?tab=range&start=${parsedRange.startDate}&end=${parsedRange.endDate}`,
        },
      ],
      followUps: ["Biggest expenses this month", "This month profit"],
    };
  }

  // 16. Average Memo Value / Sales & Recent Memos
  if (concepts.has("avg_memo")) {
    const range = parsedRange ?? currentMonthToDateRange(today);
    const row = await db.get<{ memos: number; lines: number; total: number | string }>(
      `SELECT COUNT(DISTINCT memo_id) AS memos, COUNT(*) AS lines, COALESCE(SUM(sale_total), 0) AS total
       FROM main_sale
       WHERE sale_date >= ? AND sale_date <= ?`,
      range.startDate,
      range.endDate
    );
    const memos = Number(row?.memos ?? 0);
    const lines = Number(row?.lines ?? 0);
    const total = toDecimal(row?.total ?? 0);
    const avg = memos > 0 ? total.dividedBy(memos) : new Decimal(0);

    return {
      intent: "avg_memo",
      title: `Average Memo Value (${formatDateDisplay(range.startDate)} — ${formatDateDisplay(range.endDate)})`,
      message: `${memos} counter memo${memos === 1 ? "" : "s"} (${lines} service lines) averaging ${formatTaka(avg)} per memo.`,
      metrics: [
        { label: "Average / Memo", value: formatTaka(avg), tone: "gold" },
        { label: "Total Memos", value: String(memos) },
        { label: "Service Lines", value: String(lines) },
        { label: "Total Collected", value: formatTaka(total) },
      ],
      actions: [
        { label: "Sales Ledger", href: `/sales?tab=range&start=${range.startDate}&end=${range.endDate}` },
      ],
      followUps: ["Top services this month", "This month profit"],
    };
  }

  if ((concepts.has("sales") || concepts.has("memo")) && !concepts.has("profit") && !concepts.has("summary")) {
    // Check if the user asked for sales of a specific vehicle model (e.g. "X Corolla sales", "Axio memos")
    const vehicleTokens = contentTokens.filter(
      (w) => w.length >= 3 && !GENERIC_QUERY_WORDS.has(w) && !w.includes("_")
    );
    if (!parsedRange && !concepts.has("recent") && !concepts.has("today") && vehicleTokens.length > 0) {
      const carQuery = vehicleTokens.join(" ");
      const [agg, rows] = await Promise.all([
        db.get<{ cnt: number; total: number | string }>(
          `SELECT COUNT(*) AS cnt, COALESCE(SUM(sale_total), 0) AS total
           FROM main_sale
           WHERE LOWER(COALESCE(car_name, '')) LIKE '%' || LOWER(?) || '%'`,
          carQuery
        ),
        db.all<{
          sale_id: number;
          memo_id: number;
          sale_date: string;
          car_name: string | null;
          car_reg: string | null;
          service_name: string | null;
          sale_total: string;
          payment_status: string;
        }>(
          `SELECT s.sale_id, s.memo_id, s.sale_date, s.car_name, s.car_reg, sv.service_name,
                  CAST(s.sale_total AS TEXT) AS sale_total, s.payment_status
           FROM main_sale s
           LEFT JOIN main_service sv ON sv.service_id = s.service_id
           WHERE LOWER(COALESCE(s.car_name, '')) LIKE '%' || LOWER(?) || '%'
           ORDER BY s.sale_date DESC, s.sale_id DESC
           LIMIT 6`,
          carQuery
        ),
      ]);
      const count = Number(agg?.cnt ?? 0);
      if (count > 0) {
        const svcBySale = new Map<number, string[]>();
        if (rows.length > 0) {
          const saleIds = rows.map((r) => r.sale_id);
          const ph = saleIds.map(() => "?").join(", ");
          const extraSvcs = await db.all<{ sale_id: number; service_name: string | null }>(
            `SELECT asv.sale_id, sv.service_name
             FROM app_sale_service asv
             LEFT JOIN main_service sv ON sv.service_id = asv.service_id
             WHERE asv.sale_id IN (${ph})
             ORDER BY asv.sale_id ASC, asv.sort_order ASC, asv.service_id ASC`,
            ...saleIds
          );
          for (const es of extraSvcs) {
            const name = es.service_name?.trim();
            if (!name) continue;
            const list = svcBySale.get(es.sale_id) ?? [];
            if (!list.includes(name)) list.push(name);
            svcBySale.set(es.sale_id, list);
          }
        }
        return {
          intent: "vehicle_sales",
          title: `Sales Matching "${carQuery}"`,
          message: `Found ${count} sale line${count === 1 ? "" : "s"} matching "${carQuery}".`,
          metrics: [
            { label: "Matching Lines", value: String(count) },
            { label: "Total Collected", value: formatTaka(agg?.total ?? 0), tone: "gold" },
          ],
          items: rows.map((s) => {
            const extraNames = svcBySale.get(s.sale_id);
            const svcLabel =
              extraNames && extraNames.length > 0 ? extraNames.join(", ") : s.service_name || "Service";
            return {
              title: `Memo #${s.memo_id} · ${s.car_name || "Vehicle"} (${svcLabel})`,
              subtitle: `${formatDateDisplay(s.sale_date)}${s.car_reg ? ` · ${s.car_reg}` : ""}`,
              value: formatTaka(s.sale_total),
              badge: s.payment_status,
              href: `/sales?tab=range&start=${s.sale_date}&end=${s.sale_date}`,
            };
          }),
          actions: [{ label: "Open Sales Ledger", href: "/sales?tab=all" }],
          followUps: ["Recent memos", "Today's sales", "Pending dues"],
        };
      }
    }

    if (concepts.has("recent") && !parsedRange) {
      const dash = await getDashboardData(db, today);
      return {
        intent: "recent_memos",
        title: "Recent Sale Memos",
        message: `Latest ${dash.latestMemos.length} counter memos recorded in the sales ledger:`,
        items: dash.latestMemos.slice(0, 6).map((m) => ({
          title: `Memo #${m.memoId} · ${m.carName || "Vehicle"}`,
          subtitle: `${formatDateDisplay(m.saleDate)} · ${m.rowCount} line${m.rowCount === 1 ? "" : "s"}`,
          value: formatTaka(m.totalPaid),
          badge: m.statuses[0],
          href: `/sales?tab=range&start=${m.saleDate}&end=${m.saleDate}`,
        })),
        actions: [
          { label: "Sales Ledger", href: "/sales?tab=today" },
          { label: "New Sale Memo", href: "/sales/new" },
        ],
        followUps: ["Today's summary", "Pending dues", "Average memo value"],
      };
    }

    if (!parsedRange || parsedRange.isToday) {
      const [sales, breakdown] = await Promise.all([
        listSalesToday(db, today, 1),
        getTodayPaymentBreakdown(db, today),
      ]);
      return {
        intent: "sales_today",
        title: `Today's Counter Sales (${formatDateDisplay(today)})`,
        message:
          sales.totalCount === 0
            ? "No sales have been recorded today yet."
            : `${sales.totalCount} sale line${sales.totalCount === 1 ? "" : "s"} totaling ${formatTaka(sales.totalAmount)} collected today.`,
        metrics: [
          { label: "Sale Lines", value: String(sales.totalCount) },
          { label: "Today Total", value: formatTaka(sales.totalAmount), tone: "gold" },
        ],
        paymentMix: breakdown,
        actions: [
          { label: "Today's Sales Ledger", href: "/sales?tab=today" },
          { label: "New Sale Memo", href: "/sales/new" },
        ],
        followUps: ["Today's summary", "Today's expenses", "Pending dues"],
      };
    }

    const salesRange = await listSalesRange(db, {
      startDate: parsedRange.startDate,
      endDate: parsedRange.endDate,
      page: 1,
    });
    return {
      intent: "sales_range",
      title: `Sales · ${parsedRange.label}`,
      message: `${salesRange.totalCount} sale line${salesRange.totalCount === 1 ? "" : "s"} totaling ${formatTaka(salesRange.totalAmount)}.`,
      metrics: [
        { label: "Sale Lines", value: String(salesRange.totalCount) },
        { label: "Total Collected", value: formatTaka(salesRange.totalAmount), tone: "gold" },
      ],
      actions: [
        {
          label: "Open Sales Report",
          href: `/sales?tab=range&start=${parsedRange.startDate}&end=${parsedRange.endDate}`,
        },
        {
          label: "View Profit Statement",
          href: `/reports/monthly?start=${parsedRange.startDate}&end=${parsedRange.endDate}`,
        },
      ],
      followUps: ["This month profit", "Top services this month"],
    };
  }

  // 17. Job Cards List
  if (concepts.has("jobcard")) {
    const cards = await listJobcards(db);
    return {
      intent: "jobcards_list",
      title: "Workshop Job Cards",
      message:
        cards.length === 0
          ? "No job cards have been created yet."
          : `${cards.length} saved workshop job card${cards.length === 1 ? "" : "s"}. Most recent orders:`,
      items: cards.slice(0, 6).map((c) => ({
        title: `Order #${c.orderId} · ${c.customerName || "Customer"}`,
        subtitle: `${c.vehicle || "Vehicle"}${c.reg ? ` (${c.reg})` : ""}`,
        value: formatDateDisplay(c.orderDate),
        href: `/job-cards/${c.orderId}`,
      })),
      actions: [
        { label: "All Job Cards", href: "/job-cards" },
        { label: "New Job Card", href: "/job-cards/new" },
      ],
      followUps: ["How to create a Job Card", "Today's summary"],
    };
  }

  // 18. Staff Directory
  if (concepts.has("staff")) {
    const staff = await listStaff(db, { includeArchived: false });
    const matched = matchNamedEntity(trimmed, contentTokens, staff, (s) => s.staffName, GENERIC_QUERY_WORDS);
    if (matched) {
      const period = defaultSalaryPeriod(today);
      const summary = await getSalaryPeriodSummary(db, {
        staffId: matched.staffId,
        startDate: period.startDate,
        endDate: period.endDate,
      });
      return {
        intent: "staff_profile",
        title: `Staff · ${matched.staffName}`,
        message: `Mobile: ${matched.mobile || "Not saved"}${matched.nid ? ` · NID: ${matched.nid}` : ""}`,
        metrics: [
          { label: "Monthly Salary", value: formatTaka(matched.monthlySalary) },
          ...(summary
            ? [
                { label: "Paid This Cycle", value: formatTaka(summary.received), tone: "gold" as const },
                {
                  label: "Remaining",
                  value: formatTaka(summary.remaining),
                  tone: summary.paidStatus ? ("positive" as const) : ("danger" as const),
                },
              ]
            : []),
        ],
        actions: [
          { label: "Salary Report", href: `/salary/staff/${matched.staffId}` },
          { label: "Edit Profile", href: `/staff/${matched.staffId}/edit` },
        ],
        followUps: ["Salary status", "Show staff list"],
      };
    }

    return {
      intent: "staff_list",
      title: `Active Workshop Staff (${staff.length})`,
      message: `${staff.length} active staff member${staff.length === 1 ? "" : "s"} on roster:`,
      items: staff.slice(0, 8).map((s) => ({
        title: s.staffName,
        subtitle: s.mobile ? `Mobile: ${s.mobile}` : "No mobile saved",
        value: `${formatTaka(s.monthlySalary)}/mo`,
        href: `/salary/staff/${s.staffId}`,
      })),
      actions: [
        { label: "Staff Directory", href: "/staff" },
        { label: "Salary Overview", href: "/salary/staff" },
      ],
      followUps: ["Salary status", "Archived staff & services"],
    };
  }

  // 19. Cars Directory
  if (
    concepts.has("car") &&
    (concepts.has("list") ||
      concepts.has("all") ||
      concepts.has("total") ||
      /\b(count|saved|models?|directory|cars|vehicles)\b/i.test(trimmed)) &&
    contentTokens.filter((w) => w.length >= 3 && !GENERIC_QUERY_WORDS.has(w) && !w.includes("_")).length === 0
  ) {
    const cars = await listCars(db);
    return {
      intent: "cars_list",
      title: `Saved Vehicle Models (${cars.length})`,
      message: `${cars.length} vehicle model${cars.length === 1 ? "" : "s"} saved in your Cars directory:`,
      items: cars.slice(0, 8).map((c) => ({
        title: c.carName,
        subtitle: c.carColor ? `Color: ${c.carColor}` : undefined,
        href: `/cars/${c.carId}/edit`,
      })),
      actions: [{ label: "Cars Directory", href: "/cars" }],
      followUps: ["Recent memos", "Vehicle color presets"],
    };
  }

  // 20. Profit / Monthly Statement / Today's Summary / Date-Range Reconciliation
  if (
    concepts.has("profit") ||
    concepts.has("summary") ||
    concepts.has("statement") ||
    concepts.has("report") ||
    concepts.has("ledger") ||
    parsedRange
  ) {
    if (!parsedRange || parsedRange.isToday) {
      const dash = await getDashboardData(db, today);
      const todayNet = toDecimal(dash.todayProfit);
      return {
        intent: "today_summary",
        title: `Today's Counter Summary (${formatDateDisplay(today)})`,
        message: `${dash.todayMemoCount} sale memo${dash.todayMemoCount === 1 ? "" : "s"} recorded today. Net Profit = Sales + Dues Collected − Expenses − Salaries.`,
        metrics: [
          { label: "Today Sales", value: formatTaka(dash.todaySales) },
          { label: "Dues Collected", value: formatTaka(dash.todayDuesReceived), tone: "positive" },
          { label: "Expenses", value: formatTaka(dash.todayExpenses) },
          { label: "Salaries Paid", value: formatTaka(dash.todaySalaries) },
          {
            label: "Today Net Profit",
            value: formatTaka(dash.todayProfit),
            tone: todayNet.lt(0) ? "danger" : "gold",
          },
          {
            label: "Open Dues",
            value: formatTaka(dash.outstandingDuesTotal),
            tone: dash.outstandingDuesCount > 0 ? "danger" : "positive",
          },
        ],
        paymentMix: dash.todayByStatus,
        actions: [
          { label: "Monthly Statement", href: "/reports/monthly" },
          { label: "New Sale Memo", href: "/sales/new" },
        ],
        followUps: ["This month profit", "Compare this month vs last month", "Pending dues", "Salary status"],
      };
    }

    const fin = await calculatePeriodFinancials(db, parsedRange.startDate, parsedRange.endDate);
    const netDec = fin.profit;
    const salesDec = fin.sales;
    const margin = salesDec.gt(0) ? netDec.dividedBy(salesDec).times(100).toNumber() : 0;

    return {
      intent: "period_profit",
      title: `Profit Statement · ${parsedRange.label}`,
      message: `Audited reconciliation for ${formatDateDisplay(parsedRange.startDate)} — ${formatDateDisplay(parsedRange.endDate)} (${margin.toFixed(1)}% net margin on counter sales).`,
      metrics: [
        { label: "Counter Sales", value: formatTaka(fin.sales) },
        { label: "Dues Collected", value: formatTaka(fin.duesReceived), tone: "positive" },
        { label: "Shop Expenses", value: `−${formatTaka(fin.costs)}` },
        { label: "Staff Salaries", value: `−${formatTaka(fin.salaries)}` },
        {
          label: "Net Profit",
          value: formatTaka(fin.profit),
          tone: netDec.lt(0) ? "danger" : "gold",
        },
      ],
      actions: [
        {
          label: "Open & Print Statement",
          href: `/reports/monthly?start=${parsedRange.startDate}&end=${parsedRange.endDate}`,
        },
      ],
      followUps: ["Compare this month vs last month", "12-month profit trend", "Top services this month"],
    };
  }

  // 21. Smart Universal Database Search Fallback (cars, memos, job cards, staff, services, parts)
  let searchTerm = trimmed;
  let search = await globalSearch(db, searchTerm);
  let totalHits =
    search.memos.length +
    search.jobcards.length +
    search.staff.length +
    search.services.length +
    search.items.length;

  if (totalHits === 0) {
    const cleanTokens = contentTokens.filter(
      (w) => w.length >= 3 && !GENERIC_QUERY_WORDS.has(w) && !w.includes("_")
    );
    if (cleanTokens.length > 0) {
      const candidateTerms = [
        cleanTokens.join(" "),
        ...cleanTokens.filter((t) => t.length >= 4),
      ].slice(0, 3);
      for (const cand of candidateTerms) {
        if (cand === searchTerm) continue;
        const retry = await globalSearch(db, cand);
        const hits =
          retry.memos.length +
          retry.jobcards.length +
          retry.staff.length +
          retry.services.length +
          retry.items.length;
        if (hits > 0) {
          search = retry;
          searchTerm = cand;
          totalHits = hits;
          break;
        }
      }
    }
  }

  // If universal search pinpointed a single catalog part (e.g. "how many Brake Pad left"), return rich part telemetry
  if (
    search.items.length === 1 &&
    search.memos.length === 0 &&
    search.jobcards.length === 0 &&
    search.staff.length === 0 &&
    search.services.length === 0
  ) {
    const it = await getItemById(db, search.items[0]!.itemId);
    if (it) {
      return {
        intent: "item_lookup",
        title: `Part · ${it.itemName}`,
        message: `Live inventory & pricing details for ${it.itemName}:`,
        metrics: [
          {
            label: "In Stock",
            value: `${it.stockQty} unit${it.stockQty === 1 ? "" : "s"}`,
            tone: it.stockQty <= 0 ? "danger" : "positive",
          },
          { label: "Unit Cost", value: formatTaka(it.itemCost) },
          { label: "Unit Sale", value: formatTaka(it.itemCharge), tone: "gold" },
        ],
        actions: [
          { label: "Buy / Sell Stock", href: "/stock/move" },
          { label: "Open in Stock Register", href: `/stock?search=${encodeURIComponent(it.itemName)}` },
        ],
        followUps: ["Zero-stock parts", "Total stock value"],
      };
    }
  }

  const foundItems: AssistantListItem[] = [];

  for (const m of search.memos.slice(0, 3)) {
    foundItems.push({
      title: `Memo #${m.memoId} · ${m.carName || "Vehicle"}`,
      subtitle: `${formatDateDisplay(m.saleDate)}${m.carReg ? ` · ${m.carReg}` : ""}${m.customerMobile ? ` · ${m.customerMobile}` : ""}`,
      value: formatTaka(m.totalPaid),
      href: `/sales?tab=range&start=${m.saleDate}&end=${m.saleDate}`,
    });
  }
  for (const j of search.jobcards.slice(0, 2)) {
    foundItems.push({
      title: `Job Card #${j.orderId} · ${j.customerName || "Customer"}`,
      subtitle: `${j.vehicle}${j.reg ? ` (${j.reg})` : ""}`,
      value: formatDateDisplay(j.orderDate),
      href: `/job-cards/${j.orderId}`,
    });
  }
  for (const s of search.staff.slice(0, 2)) {
    foundItems.push({
      title: `Staff · ${s.staffName}`,
      subtitle: s.mobile || "Salary overview",
      href: `/salary/staff/${s.staffId}`,
    });
  }
  for (const sv of search.services.slice(0, 2)) {
    foundItems.push({
      title: `Service · ${sv.serviceName}`,
      value: formatTaka(sv.serviceCharge),
      href: `/services/${sv.serviceId}/edit`,
    });
  }
  for (const it of search.items.slice(0, 2)) {
    foundItems.push({
      title: `Part · ${it.itemName}`,
      value: `Qty ${it.stockQty}`,
      badge: it.stockQty <= 0 ? "unpaid" : "paid",
      href: `/stock?search=${encodeURIComponent(it.itemName)}`,
    });
  }

  if (foundItems.length > 0) {
    return {
      intent: "universal_search",
      title: `Matches for "${searchTerm}"`,
      message: `Found ${foundItems.length} matching workshop record${foundItems.length === 1 ? "" : "s"} across memos, job cards, staff, services, and parts:`,
      items: foundItems,
      followUps: ["Today's summary", "Pending dues", "Zero-stock parts"],
    };
  }

  // 22. If user asked a general "how to" that didn't hit a specific KB threshold, show overview guide
  if (hasHowToSignal) {
    return {
      intent: "guide_help",
      title: "Workshop Guide & Quick Actions",
      message: `Here are the core workflows in ${SHOP_INFO.name} — tap any chip below for exact step-by-step instructions:`,
      actions: [
        { label: "New Sale Memo", href: "/sales/new" },
        { label: "Reports Hub", href: "/reports" },
      ],
      followUps: [
        "How to create a sale memo",
        "How to collect dues",
        "How to print A4",
        "Keyboard shortcuts",
      ],
    };
  }

  // 23. Helpful Guided Fallback
  return {
    intent: "fallback",
    title: "Let's Narrow That Down",
    message: `I didn't find a direct record for "${trimmed}". Try asking in English or Banglish — e.g. "Today's summary", "baki koto", "Compare this month vs last month", "Memo 1431", "Total stock value", or "Keyboard shortcuts".`,
    actions: [
      { label: "Dashboard", href: "/" },
      { label: "Reports Hub", href: "/reports" },
    ],
    followUps: ["Today's summary", "This month profit", "Pending dues", "Zero-stock parts", "Salary status", "Help"],
  };
}
