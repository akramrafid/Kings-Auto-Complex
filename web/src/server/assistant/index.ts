import Decimal from "decimal.js";
import type { Db } from "@/lib/db";
import { SHOP_INFO } from "@/lib/constants";
import {
  currentMonthToDateRange,
  defaultSalaryPeriod,
  endOfMonth,
  formatDateDisplay,
  isValidIsoDate,
  lastFullMonthRange,
  parseIsoParts,
  toIsoDate,
  todayInDhaka,
} from "@/lib/dates";
import { formatTaka, toDecimal } from "@/lib/money";
import { listCars, listItems, listServices, listStaff } from "@/server/catalog";
import { listDues } from "@/server/dues";
import { listExpensesRange, listExpensesToday } from "@/server/expenses";
import { getJobcardDetail, listJobcards } from "@/server/jobcards";
import {
  calculatePeriodFinancials,
  getDashboardData,
  getTodayPaymentBreakdown,
  globalSearch,
} from "@/server/reports";
import { getSalaryPeriodSummary, listStaffSalaryOverview } from "@/server/salary";
import { listSalesAll, listSalesByService, listSalesRange, listSalesToday, lookupVehicleByMobile } from "@/server/sales";
import { listStocks } from "@/server/stock";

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
    unpaid: string;
  };
  items?: AssistantListItem[];
  steps?: string[];
  actions?: AssistantAction[];
  followUps?: string[];
}

const MONTH_INDEX: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function shiftDays(iso: string, deltaDays: number): string {
  const { year, month, day } = parseIsoParts(iso);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return toIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

interface ParsedRange {
  label: string;
  startDate: string;
  endDate: string;
  isToday: boolean;
}

function extractDateRange(q: string, today: string): ParsedRange | null {
  // Explicit YYYY-MM-DD
  const isoMatch = q.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch && isValidIsoDate(isoMatch[1])) {
    const d = isoMatch[1];
    return { label: formatDateDisplay(d), startDate: d, endDate: d, isToday: d === today };
  }

  // Yesterday / gotokal
  if (/\b(yesterday|gotokal|gotosokal|kal)\b/i.test(q)) {
    const y = shiftDays(today, -1);
    return { label: `Yesterday (${formatDateDisplay(y)})`, startDate: y, endDate: y, isToday: false };
  }

  // Last month / goto mash
  if (/\b(last month|previous month|prev month|goto mash|gotomash)\b/i.test(q)) {
    const r = lastFullMonthRange(today);
    return {
      label: `Last Month (${formatDateDisplay(r.startDate)} — ${formatDateDisplay(r.endDate)})`,
      ...r,
      isToday: false,
    };
  }

  // This month / current month / MTD / ei mash
  if (/\b(this month|current month|mtd|month to date|ei mash|eimash|monthly)\b/i.test(q)) {
    const r = currentMonthToDateRange(today);
    return {
      label: `This Month (${formatDateDisplay(r.startDate)} — ${formatDateDisplay(r.endDate)})`,
      ...r,
      isToday: false,
    };
  }

  // Specific month name + optional year (e.g. "Nov 2026", "October", "Dec 25")
  const monthRegex =
    /\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)(?:\s+(\d{4}))?\b/i;
  const mHit = q.match(monthRegex);
  if (mHit) {
    const monthNum = MONTH_INDEX[(mHit[1] ?? "").toLowerCase()];
    if (monthNum) {
      const todayParts = parseIsoParts(today);
      let year = mHit[2] ? Number(mHit[2]) : todayParts.year;
      if (!mHit[2] && monthNum > todayParts.month) {
        year -= 1;
      }
      const startDate = toIsoDate(year, monthNum, 1);
      const endDate = endOfMonth(year, monthNum);
      return {
        label: `${mHit[1]} ${year}`,
        startDate,
        endDate,
        isToday: false,
      };
    }
  }

  // Today / ajker
  if (/\b(today|today's|todays|ajker|ajke|aj)\b/i.test(q)) {
    return { label: `Today (${formatDateDisplay(today)})`, startDate: today, endDate: today, isToday: true };
  }

  return null;
}

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s#\-/.]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function matchGuide(q: string): AssistantReply | null {
  const isQuestion =
    /\b(how|kivabe|ki vabe|kemne|guide|help|tutorial|steps|shortcut|shortcuts|can i|where|kothay|reset|backup|password|turso)\b/i.test(
      q
    );

  if (/\b(shortcut|shortcuts|keyboard|hotkey|hotkeys)\b/i.test(q)) {
    return {
      intent: "guide_shortcuts",
      title: "Keyboard Shortcuts",
      message: "Kings Auto Complex is built for high-speed counter operation from the keyboard:",
      steps: [
        "Ctrl + K — Open Global Search from any screen to jump to memos, job cards, staff, services, or parts.",
        "Alt + A (on New Sale Memo) — Add a new service row carrying forward the same car and customer mobile.",
        "Ctrl + Enter (on New Sale Memo) — Validate all rows and open the Save confirmation modal.",
        "Enter (on Job Card / Estimate) — Press Enter inside Labor Charge, Diagnosis, or Signature cells to add the next row automatically.",
      ],
      actions: [
        { label: "New Sale Memo", href: "/sales/new" },
        { label: "New Job Card", href: "/job-cards/new" },
      ],
      followUps: ["Today's summary", "How to print a Job Card", "How to collect dues"],
    };
  }

  if (/\b(password|reset password|change password|login|sign out|logout)\b/i.test(q)) {
    return {
      intent: "guide_password",
      title: "Account & Password Management",
      message: "You can update your password anytime while signed in. Changing it signs out all other active browsers immediately.",
      steps: [
        "Click your username (@admin) at the bottom of the Obsidian left sidebar to open Account Settings.",
        "Enter your current password and your new 8+ character password, then save.",
        "If you forgot your password on the login screen, contact the developer to reset it.",
      ],
      actions: [{ label: "Open Account Settings", href: "/account" }],
      followUps: ["Today's summary", "Keyboard shortcuts"],
    };
  }

  if (/\b(estimate|quote|quotation)\b/i.test(q) && (isQuestion || /\b(new|create|make|print|banabo)\b/i.test(q))) {
    return {
      intent: "guide_estimate",
      title: "Create & Print an A4 Estimate",
      message: "Estimates are browser-only quotation sheets formatted cleanly for A4 black-on-white letterhead printing without cluttering your sales ledger.",
      steps: [
        "Open Estimate / Quote from the Counter section in the sidebar or top header.",
        "Enter customer & vehicle details, then add service/part line items with quantities and unit rates.",
        "Click Print A4 (or press Ctrl + P) for a clean single-page dealership letterhead printout.",
      ],
      actions: [{ label: "Open Estimate Builder", href: "/estimates/new" }],
      followUps: ["How to create a Job Card", "Show services & prices"],
    };
  }

  if (!isQuestion) return null;

  if (/\b(memo|sale|sell|bill|invoice|bikri)\b/i.test(q)) {
    return {
      intent: "guide_sale_memo",
      title: "How to Create a Sale Memo",
      message: "Record single or multi-service vehicle sales with automatic service pricing, discounts, and partial due tracking:",
      steps: [
        "Click + New Sale in the top bar (or Counter → New Sale Memo).",
        "Enter the customer mobile (01XXXXXXXXX) — returning customers are auto-matched so you can fill vehicle details in 1 click.",
        "Pick the service to auto-fill its standard charge, adjust discount % or Paid amount, and select Cash, bKash, Nagad, Card, or Unpaid.",
        "Press Alt + A for another service on the same car, then press Ctrl + Enter or click Confirm & Save.",
      ],
      actions: [
        { label: "New Sale Memo", href: "/sales/new" },
        { label: "Sales Ledger", href: "/sales?tab=today" },
      ],
      followUps: ["Today's sales", "Keyboard shortcuts", "How to collect dues"],
    };
  }

  if (/\b(due|dues|baki|collect|receive|partial)\b/i.test(q)) {
    return {
      intent: "guide_dues",
      title: "How to Collect Customer Dues",
      message: "Every partial or full due collection is dated individually so your Monthly Profit Statement stays 100% accurate.",
      steps: [
        "Open Money → Customer Dues from the sidebar.",
        "Find the customer by car name, mobile number, or Memo #.",
        "Enter the collected amount (or click Full for the remaining balance) and click Receive.",
      ],
      actions: [{ label: "Open Customer Dues", href: "/dues" }],
      followUps: ["Show pending dues", "Today's summary"],
    };
  }

  if (/\b(job ?card|order|inspection|diagnosis)\b/i.test(q)) {
    return {
      intent: "guide_jobcard",
      title: "How to Create & Print a Job Card",
      message: "Workshop Job Cards save permanently and print on a clean A4 dealership form with all 3 workshop sections.",
      steps: [
        "Open Counter → Job Cards → + New Job Card (or click Job Card in the top bar).",
        "Fill customer & vehicle intake details (Chassis, Engine, Model, Reg).",
        "Add rows for (1) Customer Requests & Labor Charges, (2) Diagnosis & Inspection, and (3) Issue from Store & Demand from Workshop.",
        "Click Save Job Card, then open the saved order and click Print A4.",
      ],
      actions: [
        { label: "New Job Card", href: "/job-cards/new" },
        { label: "All Job Cards", href: "/job-cards" },
      ],
      followUps: ["Latest job cards", "How to create an Estimate"],
    };
  }

  if (/\b(salary|payroll|beton|advance|15th)\b/i.test(q)) {
    return {
      intent: "guide_salary",
      title: "How Staff Payroll (15th–14th) Works",
      message: "Salary cycles run from the 15th of each month to the 14th of the next month, tracking advances and remaining balances automatically.",
      steps: [
        "Open Money → Salary & Payroll → Pay Salary.",
        "Select the staff member and payroll period (defaults to the current 15th–14th window) to see their monthly salary, paid so far, and remaining balance live.",
        "Enter the payment amount and save — partial payments show as Advance/Remaining until the full salary is settled.",
      ],
      actions: [
        { label: "Pay Salary", href: "/salary/pay" },
        { label: "Staff Salary Overview", href: "/salary/staff" },
      ],
      followUps: ["Salary status this period", "Show staff list"],
    };
  }

  if (/\b(stock|inventory|part|parts|item|restock|buy|sell)\b/i.test(q)) {
    return {
      intent: "guide_stock",
      title: "How to Manage Parts & Stock",
      message: "Add catalog parts first, then record Buy or Sell movements to keep live stock quantities accurate.",
      steps: [
        "Add new parts with unit cost and unit sale price under Inventory → Parts & Items.",
        "Record purchases (Stock IN) or sales/usage (Stock OUT) under Inventory → Stock Register → Buy / Sell Stock.",
        "You can also adjust live quantities inline directly from the Stock Register table.",
      ],
      actions: [
        { label: "Stock Register", href: "/stock" },
        { label: "Buy / Sell Stock", href: "/stock/move" },
      ],
      followUps: ["Check zero-stock parts", "Show parts catalog"],
    };
  }

  if (/\b(expense|expenses|cost|khoroch)\b/i.test(q)) {
    return {
      intent: "guide_expense",
      title: "How to Record & Print Shop Expenses",
      message: "Log multiple daily overhead or purchase rows in one entry and print date-range expense reports anytime.",
      steps: [
        "Click Expense in the top bar (or Money → Expenses → Add Expenses).",
        "Select the expense date, enter descriptions and amounts (add multiple rows as needed), and save.",
        "Switch to the Date Range tab under Expenses and click Print A4 for an auditable expense sheet.",
      ],
      actions: [
        { label: "Add Expenses", href: "/expenses/new" },
        { label: "Today's Expenses", href: "/expenses?tab=today" },
      ],
      followUps: ["Today's expenses", "This month profit"],
    };
  }

  if (/\b(print|statement|monthly|report|pdf|a4)\b/i.test(q)) {
    return {
      intent: "guide_reports",
      title: "Financial Reports & A4 Printing",
      message: "Every financial ledger and dealership form includes a dedicated black-on-white A4 print layout with the Kings Auto Complex letterhead.",
      steps: [
        "Open Reports → Monthly Statement to view daily Sales, Expenses, Salaries, Dues Collected, and Net Profit.",
        "Use Today, This Month, Last Month, or 15th–14th presets (or pick custom dates) and click Print A4.",
        "Open Reports → Month-to-Month for the 12-period annual profit comparison.",
      ],
      actions: [
        { label: "Monthly Statement", href: "/reports/monthly" },
        { label: "Month-to-Month", href: "/reports/month-to-month" },
        { label: "Reports Hub", href: "/reports" },
      ],
      followUps: ["This month profit", "Last month profit", "12-month profit trend"],
    };
  }

  if (/\b(archive|delete|remove|deactivate)\b/i.test(q)) {
    return {
      intent: "guide_archive",
      title: "Safe Archiving vs Deleting",
      message: "To protect your financial history, staff members and services that already appear on past memos or salary records cannot be permanently deleted.",
      steps: [
        "Open Setup → Staff or Setup → Services.",
        "Click the Archive button on any staff member or service with history to hide them from new forms while preserving all past statements.",
        "You can restore an archived staff member or service at any time with 1 click.",
      ],
      actions: [
        { label: "Manage Staff", href: "/staff" },
        { label: "Manage Services", href: "/services" },
      ],
      followUps: ["Show staff list", "Show services & prices"],
    };
  }

  if (/\b(help|what can you|features|about|address|location|who are you|capabilities)\b/i.test(q)) {
    return {
      intent: "help_overview",
      title: `${SHOP_INFO.name} Assistant`,
      message: `I answer live financial, counter, inventory, payroll, and workflow questions for ${SHOP_INFO.name} (${SHOP_INFO.shortAddress}) directly from your database — 100% offline-ready with zero AI guessing.`,
      steps: [
        "Financials: Ask \"Today's summary\", \"This month profit\", \"Last month profit\", \"Nov 2026 profit\", or \"bKash & Nagad today\".",
        "Lookups: Type any Memo # (\"memo 1431\"), Job Card # (\"job card 1\"), mobile (\"017...\"), car name, staff name, or part name.",
        "Operations: Ask \"Pending dues\", \"Zero-stock parts\", \"Salary status\", \"Top services\", or \"How to print an estimate\".",
      ],
      actions: [
        { label: "Dashboard", href: "/" },
        { label: "Reports Hub", href: "/reports" },
      ],
      followUps: ["Today's summary", "Pending dues", "This month profit", "Salary status"],
    };
  }

  return null;
}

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
    items: rows.slice(0, 8).map((r) => ({
      title: r.service_name || "Service",
      subtitle: r.stuff_name ? `Staff: ${r.stuff_name}` : undefined,
      value: formatTaka(r.sale_total),
      badge: r.payment_status,
    })),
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

  const totalPaid = sales.items.reduce((acc, s) => acc.plus(toDecimal(s.amountPaid)), new Decimal(0));
  const vehicleSummary = hint
    ? `${hint.carName}${hint.color ? ` (${hint.color})` : ""}${hint.carReg ? ` · ${hint.carReg}` : ""}`
    : sales.items[0]?.carName || "Customer";

  return {
    intent: "mobile_lookup",
    title: `Customer ${mobile}`,
    message: `Latest vehicle: ${vehicleSummary}. Found ${sales.totalCount} sale line${sales.totalCount === 1 ? "" : "s"}${dues.totalCount > 0 ? ` and ${dues.totalCount} open due balance${dues.totalCount === 1 ? "" : "s"}` : ""}.`,
    metrics: [
      { label: "Total Records", value: String(sales.totalCount) },
      { label: "Recent Page Paid", value: formatTaka(totalPaid), tone: "gold" },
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
 * Answers live financial, sales, dues, expense, payroll, inventory, job card,
 * catalog, and how-to questions directly from SQLite/Turso using audited Decimal math.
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
      title: `${SHOP_INFO.name} Assistant`,
      message: "Ask anything about today's cash flow, profits, dues, stock, salaries, memos, job cards, or how to use any screen.",
      followUps: ["Today's summary", "Pending dues", "This month profit", "Zero-stock parts", "Salary status"],
    };
  }

  const q = normalizeText(trimmed);

  // 1. Greeting
  if (/^(hi|hello|hey|salam|assalamu|assalam|good morning|good evening|good afternoon|yo|hlw)\b/.test(q) && q.split(" ").length <= 4) {
    const dash = await getDashboardData(db, today);
    return {
      intent: "greeting",
      title: "Hello! Workshop Counter Ready",
      message: `Today (${formatDateDisplay(today)}) has ${dash.todayMemoCount} memo${dash.todayMemoCount === 1 ? "" : "s"} with ${formatTaka(dash.todaySales)} in counter sales and ${dash.outstandingDuesCount} open customer due${dash.outstandingDuesCount === 1 ? "" : "s"}. What would you like to check?`,
      metrics: [
        { label: "Today Sales", value: formatTaka(dash.todaySales), tone: "gold" },
        { label: "Today Net", value: formatTaka(dash.todayProfit), tone: toDecimal(dash.todayProfit).lt(0) ? "danger" : "positive" },
        { label: "Open Dues", value: formatTaka(dash.outstandingDuesTotal), tone: dash.outstandingDuesCount > 0 ? "danger" : "positive" },
      ],
      followUps: ["Today's summary", "Pending dues", "This month profit", "Zero-stock parts", "Salary status"],
    };
  }

  // 2. Explicit Memo # lookup ("memo 1431", "#1431")
  const memoMatch = trimmed.match(/(?:\bmemo\s*#?\s*|#)(\d{1,7})\b/i);
  if (memoMatch && !/\b(job\s*card|jobcard|order)\b/i.test(trimmed)) {
    return handleMemoLookup(db, Number(memoMatch[1]));
  }

  // 3. Explicit Job Card # lookup ("job card 1", "order 5")
  const jcMatch = trimmed.match(/\b(?:job\s*card|jobcard|order)\s*#?\s*(\d{1,7})\b/i);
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

  // 5. Interactive How-To & Workflow Guides
  const guide = matchGuide(q);
  if (guide) return guide;

  const parsedRange = extractDateRange(q, today);

  // 6. Payment Channel Mix / bKash / Nagad / Card / Cash breakdown
  if (/\b(bkash|nagad|credit card|card|cash|settlement|payment mix|payment status|payment breakdown)\b/i.test(q) && !/\b(job card|jobcard)\b/i.test(q)) {
    const breakdown = await getTodayPaymentBreakdown(db, today);
    const total = toDecimal(breakdown.cash)
      .plus(breakdown.bkash)
      .plus(breakdown.nagad)
      .plus(breakdown.card);
    return {
      intent: "payment_breakdown",
      title: `Today's Settlement Mix (${formatDateDisplay(today)})`,
      message: `Collected ${formatTaka(total)} across settled channels today, with ${formatTaka(breakdown.unpaid)} marked unpaid without due.`,
      paymentMix: breakdown,
      actions: [
        { label: "Monthly Statement", href: "/reports/monthly" },
        { label: "Today's Sales", href: "/sales?tab=today" },
      ],
      followUps: ["Today's summary", "Pending dues", "This month profit"],
    };
  }

  // 7. 12-Month Trend / Best & Worst Month / Annual Summary
  if (/\b(12 month|12-month|twelve month|year|annual|trend|best month|top month|worst month|month to month|month-to-month)\b/i.test(q)) {
    const dash = await getDashboardData(db, today);
    const totalSales = dash.twelveMonthSeries.reduce((s, p) => s + p.sales, 0);
    const totalProfit = dash.twelveMonthSeries.reduce((s, p) => s + p.profit, 0);
    const margin = totalSales > 0 ? (totalProfit / totalSales) * 100 : 0;
    const sortedByProfit = [...dash.twelveMonthSeries].sort((a, b) => b.profit - a.profit);
    const best = sortedByProfit[0];
    const worst = sortedByProfit[sortedByProfit.length - 1];

    return {
      intent: "annual_trend",
      title: "12-Month Financial Performance",
      message: `Across the rolling 12-month window, net profit is ${formatTaka(totalProfit)} on ${formatTaka(totalSales)} in gross counter sales (${margin.toFixed(1)}% margin).`,
      metrics: [
        { label: "12-Mo Sales", value: formatTaka(totalSales) },
        { label: "12-Mo Net Profit", value: formatTaka(totalProfit), tone: totalProfit < 0 ? "danger" : "gold" },
        { label: "Net Margin", value: `${margin.toFixed(1)}%` },
        ...(best ? [{ label: "Best Month", value: `${best.shortLabel} (${formatTaka(best.profit, { compact: true })})`, tone: "positive" as const }] : []),
      ],
      items: [
        ...(best ? [{ title: `Peak Month: ${best.shortLabel}`, subtitle: `Sales ${formatTaka(best.sales)}`, value: formatTaka(best.profit) }] : []),
        ...(worst ? [{ title: `Lowest Month: ${worst.shortLabel}`, subtitle: `Sales ${formatTaka(worst.sales)}`, value: formatTaka(worst.profit) }] : []),
      ],
      actions: [
        { label: "Month-to-Month Statement", href: "/reports/month-to-month" },
        { label: "Dashboard", href: "/" },
      ],
      followUps: ["This month profit", "Last month profit", "Top services this month"],
    };
  }

  // 8. Customer Dues (baki / pending / unpaid / receivable)
  if (/\b(due|dues|baki|pawna|receivable|receivables|owe|owes|unpaid|pending)\b/i.test(q) && !/\b(salary|payroll|beton)\b/i.test(q)) {
    const pendingOnly = /\bpending\b/i.test(q);
    const dues = await listDues(db, { pendingOnly });
    return {
      intent: "dues_summary",
      title: pendingOnly ? "Pending Customer Dues" : "Outstanding Customer Dues",
      message:
        dues.totalCount === 0
          ? "Great news — there are no open customer dues right now."
          : `${dues.totalCount} open balance${dues.totalCount === 1 ? "" : "s"} totaling ${formatTaka(dues.totalOutstanding)} awaiting collection.`,
      metrics: [
        { label: "Open Accounts", value: String(dues.totalCount) },
        {
          label: "Total Receivable",
          value: formatTaka(dues.totalOutstanding),
          tone: dues.totalCount > 0 ? "danger" : "positive",
        },
      ],
      items: dues.items.slice(0, 6).map((d) => ({
        title: `Memo #${d.memoId} · ${d.carName || "Vehicle"}`,
        subtitle: `${formatDateDisplay(d.dueDate)} · ${d.serviceName} · ${d.customerMobile || "Walk-in"}`,
        value: formatTaka(d.remaining),
        badge: "unpaid",
        href: `/dues?q=${d.memoId}`,
      })),
      actions: [{ label: "Collect Dues", href: pendingOnly ? "/dues?filter=pending" : "/dues" }],
      followUps: ["Today's summary", "How to collect dues", "This month profit"],
    };
  }

  // 9. Salary & Payroll (including specific staff name check!)
  if (/\b(salary|salaries|payroll|beton|advance|paid staff|unpaid staff)\b/i.test(q)) {
    const period = defaultSalaryPeriod(today);
    const allStaff = await listStaff(db, { includeArchived: false });
    const matchedStaff = allStaff.find((s) => {
      const name = s.staffName.toLowerCase();
      return name.length >= 3 && (q.includes(name) || name.split(/\s+/).some((part) => part.length >= 3 && q.includes(part)));
    });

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
          message: `Current payroll period (${formatDateDisplay(period.startDate)} — ${formatDateDisplay(period.endDate)}) status for ${matchedStaff.staffName}:`,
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
          followUps: ["Salary status all staff", "Today's summary"],
        };
      }
    }

    const overview = await listStaffSalaryOverview(db, period);
    const unpaidRows = overview.filter((r) => !r.paidStatus);
    const totalPayable = overview.reduce((acc, r) => acc.plus(toDecimal(r.monthlySalary)), new Decimal(0));
    const totalPaid = overview.reduce((acc, r) => acc.plus(toDecimal(r.received)), new Decimal(0));
    const totalRemaining = overview.reduce((acc, r) => acc.plus(toDecimal(r.remaining)), new Decimal(0));

    return {
      intent: "salary_overview",
      title: `Payroll Cycle (${formatDateDisplay(period.startDate)} — ${formatDateDisplay(period.endDate)})`,
      message: `${overview.length - unpaidRows.length} of ${overview.length} active staff fully paid for this 15th–14th period; ${formatTaka(totalRemaining)} remaining.`,
      metrics: [
        { label: "Total Payroll", value: formatTaka(totalPayable) },
        { label: "Paid So Far", value: formatTaka(totalPaid), tone: "gold" },
        {
          label: "Remaining",
          value: formatTaka(totalRemaining),
          tone: totalRemaining.gt(0) ? "danger" : "positive",
        },
      ],
      items: (unpaidRows.length > 0 ? unpaidRows : overview).slice(0, 6).map((r) => ({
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
      followUps: ["Today's expenses", "This month profit"],
    };
  }

  // 10. Stock & Parts / Zero-Stock / Specific Item Lookup
  if (/\b(stock|inventory|part|parts|item|items|restock|zero stock|out of stock|low stock|sesh)\b/i.test(q)) {
    const { items: stocks } = await listStocks(db);
    const zeroStock = stocks.filter((s) => s.qty <= 0);
    const items = await listItems(db);

    const matchedItem = items.find((it) => {
      const n = it.itemName.toLowerCase();
      return n.length >= 3 && (q.includes(n) || n.split(/\s+/).some((w) => w.length >= 4 && q.includes(w)));
    });

    if (matchedItem && !/\b(zero|out of|low|all|list|summary)\b/i.test(q)) {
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
        followUps: ["Zero-stock parts", "Show parts catalog"],
      };
    }

    if (/\b(zero|out of|low|empty|sesh|restock)\b/i.test(q)) {
      return {
        intent: "zero_stock",
        title: "Zero-Stock Parts Alert",
        message:
          zeroStock.length === 0
            ? `All ${stocks.length} linked catalog items currently have stock available.`
            : `${zeroStock.length} part${zeroStock.length === 1 ? "" : "s"} currently at zero quantity and need restocking.`,
        metrics: [
          { label: "Catalog Parts", value: String(items.length) },
          {
            label: "Zero-Stock Items",
            value: String(zeroStock.length),
            tone: zeroStock.length > 0 ? "danger" : "positive",
          },
        ],
        items: zeroStock.slice(0, 8).map((st) => ({
          title: st.itemName,
          subtitle: `Cost ${formatTaka(st.itemCost)} · Sale ${formatTaka(st.itemCharge)}`,
          value: `Qty ${st.qty}`,
          badge: "unpaid",
          href: `/stock?search=${encodeURIComponent(st.itemName)}`,
        })),
        actions: [
          { label: "Buy / Sell Stock", href: "/stock/move" },
          { label: "Stock Register", href: "/stock" },
        ],
        followUps: ["Show parts catalog", "Today's summary"],
      };
    }

    return {
      intent: "stock_summary",
      title: "Parts & Stock Inventory",
      message: `${items.length} catalog part${items.length === 1 ? "" : "s"} registered (${zeroStock.length} currently out of stock).`,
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
      followUps: ["Zero-stock parts", "How to buy/sell stock"],
    };
  }

  // 11. Top Services / Sales by Service / Service Price Lookup
  if (/\b(top service|by service|service revenue|best service)\b/i.test(q)) {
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

  if (/\b(service|services|charge|charges|rate|price|pricing|wash|polish|alignment|dent|paint)\b/i.test(q) && !/\b(part|item|stock)\b/i.test(q)) {
    const services = await listServices(db, { includeArchived: false });
    const terms = q
      .split(" ")
      .filter((w) => w.length >= 3 && !["service", "services", "charge", "charges", "price", "pricing", "rate", "show", "list", "what", "the", "for", "how", "much", "cost", "koto"].includes(w));
    const filtered =
      terms.length > 0
        ? services.filter((s) => terms.some((t) => s.serviceName.toLowerCase().includes(t)))
        : services;
    const shown = filtered.length > 0 ? filtered : services;

    return {
      intent: "services_list",
      title: filtered.length > 0 && terms.length > 0 ? "Matching Workshop Services" : "Workshop Services & Rates",
      message:
        filtered.length > 0 && terms.length > 0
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
      followUps: ["Top services this month", "How to create a sale memo"],
    };
  }

  // 12. Expenses (today / range / khoroch)
  if (/\b(expense|expenses|cost|costs|khoroch|spend|spending|overhead)\b/i.test(q)) {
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
        followUps: ["This month expenses", "Today's summary", "This month profit"],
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
      followUps: ["This month profit", "Today's expenses"],
    };
  }

  // 13. Sales & Recent Memos (today / range / bikri)
  if (/\b(sale|sales|bikri|memo|memos|recent memo|recent sale)\b/i.test(q) && !/\b(profit|lav|net|reconcil)\b/i.test(q)) {
    if (/\brecent\b/i.test(q) && !parsedRange) {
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
        followUps: ["Today's summary", "Pending dues", "Top services this month"],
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

  // 14. Job Cards List
  if (/\b(job ?card|job ?cards|workshop order|orders)\b/i.test(q)) {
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

  // 15. Staff Directory
  if (/\b(staff|employee|employees|mechanic|mechanics|technician|technicians|worker|workers|team|lok)\b/i.test(q)) {
    const staff = await listStaff(db, { includeArchived: false });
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
      followUps: ["Salary status", "How payroll works"],
    };
  }

  // 16. Cars Directory
  if (/\b(car|cars|vehicle|vehicles|gari)\b/i.test(q) && /\b(list|all|show|directory|saved|count|how many)\b/i.test(q)) {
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
      followUps: ["Recent memos", "Today's summary"],
    };
  }

  // 17. Profit / Monthly Statement / Today's Full Summary
  if (
    /\b(profit|lav|net|income|ay|hisab|summary|overview|dashboard|report|statement|reconcil|status|today|ajker|yesterday|month)\b/i.test(
      q
    ) ||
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
        followUps: ["This month profit", "Pending dues", "Zero-stock parts", "Salary status"],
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
      followUps: ["Today's summary", "12-month profit trend", "Top services this month"],
    };
  }

  // 18. Smart Universal Database Search Fallback (cars, registrations, staff, services, parts, job cards)
  const search = await globalSearch(db, trimmed);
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
      title: `Matches for "${trimmed}"`,
      message: `Found ${foundItems.length} matching workshop record${foundItems.length === 1 ? "" : "s"} across memos, job cards, staff, services, and parts:`,
      items: foundItems,
      followUps: ["Today's summary", "Pending dues", "Zero-stock parts"],
    };
  }

  // 19. Helpful Guided Fallback
  return {
    intent: "fallback",
    title: "Let's Narrow That Down",
    message: `I didn't find a direct record for "${trimmed}". Try asking in plain English or Banglish — for example: "Today's summary", "Last month profit", "Memo 1431", "Pending dues", "Salary status", or "How to print a Job Card".`,
    actions: [
      { label: "Dashboard", href: "/" },
      { label: "Reports Hub", href: "/reports" },
    ],
    followUps: ["Today's summary", "This month profit", "Pending dues", "Zero-stock parts", "Salary status", "Help"],
  };
}
