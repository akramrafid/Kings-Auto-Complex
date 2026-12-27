import Decimal from "decimal.js";
import { ACCOUNT_PAY_HOLDERS, isAccountPayHolder, type AccountPayHolder } from "@/lib/constants";
import type { Db } from "@/lib/db";
import {
  currentMonthToDateRange,
  endOfMonth,
  formatMonthName,
  getLast12MonthWindows,
  parseIsoParts,
  toIsoDate,
} from "@/lib/dates";
import { addMoney, toDecimal, toMoneyString } from "@/lib/money";
import {
  DUE_COLLECTION_SELECT,
  toDueCollectionItem,
  type DueCollectionRow,
  type TodayDueCollectionItem,
} from "@/server/dues";
import { getReportRangePrefs } from "@/server/prefs";

export interface DailyStatementRow {
  date: string;
  saleTotal: string;
  costTotal: string;
  salaryTotal: string;
  dueReceivedTotal: string;
  netProfit: string;
}

export interface PaymentStatusTotals {
  unpaid: string;
  cash: string;
  bkash: string;
  card: string;
  nagad: string;
  account: string;
  accountByHolder: Record<AccountPayHolder, string>;
}

export interface MonthlyStatementResult {
  startDate: string;
  endDate: string;
  rows: DailyStatementRow[];
  grandSaleTotal: string;
  grandCostTotal: string;
  grandSalaryTotal: string;
  grandDueReceivedTotal: string;
  monthlyProfit: string;
  todayProfit: string;
  todayByStatus: PaymentStatusTotals;
}

export interface MonthToMonthRow {
  key: string;
  name: string;
  startDate: string;
  endDate: string;
  sales: string;
  duesReceived: string;
  costs: string;
  salaries: string;
  profit: string;
}

export interface MonthToMonthResult {
  rows: MonthToMonthRow[];
  grandProfit: string;
}

export interface DashboardMonthPoint {
  label: string;
  shortLabel: string;
  sales: number;
  /** Given on these sales, in taka; `sales` is already without it. */
  discounts: number;
  duesReceived: number;
  costs: number;
  salaries: number;
  profit: number;
}

export interface DashboardData {
  today: string;
  todaySales: string;
  todayDuesReceived: string;
  todayExpenses: string;
  todaySalaries: string;
  todayProfit: string;
  todayByStatus: PaymentStatusTotals;
  todayMemoCount: number;
  monthRange: { startDate: string; endDate: string };
  monthSales: string;
  monthExpenses: string;
  monthSalaries: string;
  monthDuesReceived: string;
  monthProfit: string;
  outstandingDuesTotal: string;
  outstandingDuesCount: number;
  twelveMonthSeries: DashboardMonthPoint[];
  latestMemos: Array<{
    memoId: number;
    saleDate: string;
    carName: string;
    customerMobile: string;
    rowCount: number;
    totalPaid: string;
    statuses: string[];
    accountHolders: AccountPayHolder[];
  }>;
  latestDueCollections: TodayDueCollectionItem[];
  latestJobcards: Array<{
    orderId: number;
    orderDate: string;
    customerName: string;
    vehicle: string;
    reg: string;
  }>;
  zeroStockItems: Array<{
    itemId: number;
    itemName: string;
    qty: number;
  }>;
}

export interface GlobalSearchResult {
  memos: Array<{ memoId: number; saleDate: string; carName: string; customerMobile: string; carReg: string; totalPaid: string }>;
  jobcards: Array<{ orderId: number; orderDate: string; customerName: string; vehicle: string; reg: string }>;
  staff: Array<{ staffId: number; staffName: string; mobile: string }>;
  services: Array<{ serviceId: number; serviceName: string; serviceCharge: string }>;
  items: Array<{ itemId: number; itemName: string; stockQty: number }>;
}

function buildPaymentStatusTotals(
  rows: Array<{ payment_status: string; account_holder?: string | null; total: number | string }>
): PaymentStatusTotals {
  const statusMap = new Map<string, Decimal>();
  const holderMap = new Map<AccountPayHolder, Decimal>();
  for (const h of ACCOUNT_PAY_HOLDERS) holderMap.set(h, new Decimal(0));

  for (const r of rows) {
    const key = (r.payment_status || "unpaid").toLowerCase();
    const amt = toDecimal(r.total);
    statusMap.set(key, (statusMap.get(key) ?? new Decimal(0)).plus(amt));
    if (key === "account" && isAccountPayHolder(r.account_holder)) {
      holderMap.set(r.account_holder, (holderMap.get(r.account_holder) ?? new Decimal(0)).plus(amt));
    }
  }

  return {
    unpaid: toMoneyString(statusMap.get("unpaid") ?? 0),
    cash: toMoneyString(statusMap.get("cash") ?? 0),
    bkash: toMoneyString(statusMap.get("bkash") ?? 0),
    card: toMoneyString(statusMap.get("card") ?? 0),
    nagad: toMoneyString(statusMap.get("nagad") ?? 0),
    account: toMoneyString(statusMap.get("account") ?? 0),
    accountByHolder: {
      Rafsun: toMoneyString(holderMap.get("Rafsun") ?? 0),
      Ikti: toMoneyString(holderMap.get("Ikti") ?? 0),
      Karim: toMoneyString(holderMap.get("Karim") ?? 0),
      Hamid: toMoneyString(holderMap.get("Hamid") ?? 0),
    },
  };
}

export async function getPaymentBreakdownInRange(
  db: Db,
  startDate: string,
  endDate: string
): Promise<PaymentStatusTotals> {
  const rows = await db.all<{
    payment_status: string;
    account_holder: string | null;
    total: number | string;
  }>(
    `SELECT s.payment_status, m.account_holder, COALESCE(SUM(s.sale_total), 0) AS total
     FROM main_sale s
     LEFT JOIN app_sale_meta m ON m.sale_id = s.sale_id
     WHERE s.sale_date BETWEEN ? AND ?
     GROUP BY s.payment_status, m.account_holder`,
    startDate,
    endDate
  );

  return buildPaymentStatusTotals(rows);
}

export type ReceivedPeriod = "daily" | "monthly" | "yearly";

export interface PaymentsReceived extends PaymentStatusTotals {
  /** Paid towards a bill marked Due when it was made; the app doesn't ask how. */
  methodNotRecorded: string;
  totalReceived: string;
}

/** Money taken in today, this month and this year by payment method: sales and collected dues together. */
export async function getPaymentsReceived(
  db: Db,
  today: string
): Promise<Record<ReceivedPeriod, PaymentsReceived>> {
  const { year, month } = parseIsoParts(today);
  const ranges = [
    [today, today],
    [toIsoDate(year, month, 1), endOfMonth(year, month)],
    [toIsoDate(year, 1, 1), toIsoDate(year, 12, 31)],
  ];
  const periods = await db.batchRead(
    ranges.map((range) => ({
      sql: `SELECT payment_status, account_holder, SUM(amount) AS total FROM (
              SELECT s.payment_status, m.account_holder, s.sale_total AS amount
              FROM main_sale s LEFT JOIN app_sale_meta m ON m.sale_id = s.sale_id
              WHERE s.sale_date BETWEEN ? AND ?
              UNION ALL
              SELECT COALESCE(payment_method, 'cash'), account_holder, CAST(amount AS REAL)
              FROM app_due_payment WHERE paid_date BETWEEN ? AND ?
              UNION ALL
              SELECT 'cash', NULL, d.due_received
              FROM main_dues d
              WHERE d.due_received_date BETWEEN ? AND ? AND d.due_received > 0
                AND NOT EXISTS (SELECT 1 FROM app_due_payment p WHERE p.due_id = d.due_id)
            ) GROUP BY payment_status, account_holder`,
      args: [...range, ...range, ...range],
    }))
  );
  const [daily, monthly, yearly] = periods.map((raw): PaymentsReceived => {
    const rows = raw as Array<{ payment_status: string; account_holder: string | null; total: number | string }>;
    const byStatus = buildPaymentStatusTotals(rows);
    const methodNotRecorded = addMoney(...rows.filter((r) => r.payment_status === "due").map((r) => r.total));
    return {
      ...byStatus,
      methodNotRecorded: toMoneyString(methodNotRecorded),
      totalReceived: toMoneyString(
        addMoney(byStatus.cash, byStatus.bkash, byStatus.nagad, byStatus.card, byStatus.account, methodNotRecorded)
      ),
    };
  });
  return { daily: daily!, monthly: monthly!, yearly: yearly! };
}

export async function getTodayPaymentBreakdown(db: Db, today: string): Promise<PaymentStatusTotals> {
  return getPaymentBreakdownInRange(db, today, today);
}

export async function calculatePeriodFinancials(
  db: Db,
  startDate: string,
  endDate: string
): Promise<{
  sales: Decimal;
  duesReceived: Decimal;
  costs: Decimal;
  salaries: Decimal;
  profit: Decimal;
}> {
  const [saleRows, costRows, salRows, newDueRows, legacyDueRows] = await db.batchRead([
    {
      sql: "SELECT COALESCE(SUM(sale_total), 0) AS t FROM main_sale WHERE sale_date BETWEEN ? AND ?",
      args: [startDate, endDate],
    },
    {
      sql: "SELECT COALESCE(SUM(cost_amount), 0) AS t FROM main_cost WHERE cost_date BETWEEN ? AND ?",
      args: [startDate, endDate],
    },
    {
      sql: "SELECT COALESCE(SUM(total), 0) AS t FROM main_salary WHERE salary_date BETWEEN ? AND ?",
      args: [startDate, endDate],
    },
    {
      sql: "SELECT COALESCE(SUM(CAST(amount AS REAL)), 0) AS t FROM app_due_payment WHERE paid_date BETWEEN ? AND ?",
      args: [startDate, endDate],
    },
    {
      sql: `SELECT COALESCE(SUM(d.due_received), 0) AS t
            FROM main_dues d
            WHERE d.due_received_date BETWEEN ? AND ?
              AND d.due_received > 0
              AND NOT EXISTS (SELECT 1 FROM app_due_payment p WHERE p.due_id = d.due_id)`,
      args: [startDate, endDate],
    },
  ]);

  const sales = toDecimal((saleRows?.[0] as { t?: number | string } | undefined)?.t ?? 0);
  const costs = toDecimal((costRows?.[0] as { t?: number | string } | undefined)?.t ?? 0);
  const salaries = toDecimal((salRows?.[0] as { t?: number | string } | undefined)?.t ?? 0);
  const duesReceived = toDecimal((newDueRows?.[0] as { t?: number | string } | undefined)?.t ?? 0).plus(
    toDecimal((legacyDueRows?.[0] as { t?: number | string } | undefined)?.t ?? 0)
  );
  const profit = sales.plus(duesReceived).minus(costs).minus(salaries);

  return { sales, duesReceived, costs, salaries, profit };
}

export async function getMonthlyStatement(
  db: Db,
  options: { startDate: string; endDate: string; today: string }
): Promise<MonthlyStatementResult> {
  const { startDate, endDate, today } = options;

  const [salesRaw, costsRaw, salariesRaw, newDueRaw, legacyDueRaw, todayStatusRaw] = await db.batchRead([
    {
      sql: `SELECT sale_date AS d, SUM(sale_total) AS total
            FROM main_sale
            WHERE sale_date BETWEEN ? AND ?
            GROUP BY sale_date`,
      args: [startDate, endDate],
    },
    {
      sql: `SELECT cost_date AS d, SUM(cost_amount) AS total
            FROM main_cost
            WHERE cost_date BETWEEN ? AND ?
            GROUP BY cost_date`,
      args: [startDate, endDate],
    },
    {
      sql: `SELECT salary_date AS d, SUM(total) AS total
            FROM main_salary
            WHERE salary_date BETWEEN ? AND ?
            GROUP BY salary_date`,
      args: [startDate, endDate],
    },
    {
      sql: `SELECT paid_date AS d, SUM(CAST(amount AS REAL)) AS total
            FROM app_due_payment
            WHERE paid_date BETWEEN ? AND ?
            GROUP BY paid_date`,
      args: [startDate, endDate],
    },
    {
      sql: `SELECT d.due_received_date AS d, SUM(d.due_received) AS total
            FROM main_dues d
            WHERE d.due_received_date BETWEEN ? AND ?
              AND d.due_received > 0
              AND NOT EXISTS (SELECT 1 FROM app_due_payment p WHERE p.due_id = d.due_id)
            GROUP BY d.due_received_date`,
      args: [startDate, endDate],
    },
    {
      sql: `SELECT s.payment_status, m.account_holder, COALESCE(SUM(s.sale_total), 0) AS total
            FROM main_sale s
            LEFT JOIN app_sale_meta m ON m.sale_id = s.sale_id
            WHERE s.sale_date = ?
            GROUP BY s.payment_status, m.account_holder`,
      args: [today],
    },
  ]);

  const sales = (salesRaw ?? []) as Array<{ d: string; total: number | string }>;
  const costs = (costsRaw ?? []) as Array<{ d: string; total: number | string }>;
  const salaries = (salariesRaw ?? []) as Array<{ d: string; total: number | string }>;
  const dueRows = [
    ...((newDueRaw ?? []) as Array<{ d: string; total: number | string }>),
    ...((legacyDueRaw ?? []) as Array<{ d: string; total: number | string }>),
  ];
  const todayByStatus = buildPaymentStatusTotals(
    (todayStatusRaw ?? []) as Array<{
      payment_status: string;
      account_holder: string | null;
      total: number | string;
    }>
  );

  const byDate = new Map<
    string,
    { sale: Decimal; cost: Decimal; salary: Decimal; dueReceived: Decimal }
  >();

  const ensureDay = (d: string) => {
    let entry = byDate.get(d);
    if (!entry) {
      entry = {
        sale: new Decimal(0),
        cost: new Decimal(0),
        salary: new Decimal(0),
        dueReceived: new Decimal(0),
      };
      byDate.set(d, entry);
    }
    return entry;
  };

  let grandSale = new Decimal(0);
  let grandCost = new Decimal(0);
  let grandSalary = new Decimal(0);
  let grandDue = new Decimal(0);

  for (const r of sales) {
    const val = toDecimal(r.total);
    ensureDay(r.d).sale = val;
    grandSale = grandSale.plus(val);
  }
  for (const r of costs) {
    const val = toDecimal(r.total);
    ensureDay(r.d).cost = val;
    grandCost = grandCost.plus(val);
  }
  for (const r of salaries) {
    const val = toDecimal(r.total);
    ensureDay(r.d).salary = val;
    grandSalary = grandSalary.plus(val);
  }
  for (const r of dueRows) {
    if (!r.d) continue;
    const val = toDecimal(r.total);
    const entry = ensureDay(r.d);
    entry.dueReceived = entry.dueReceived.plus(val);
    grandDue = grandDue.plus(val);
  }

  const sortedDates = Array.from(byDate.keys()).sort();
  const rows: DailyStatementRow[] = sortedDates.map((d) => {
    const entry = byDate.get(d)!;
    const net = entry.sale.plus(entry.dueReceived).minus(entry.cost).minus(entry.salary);
    return {
      date: d,
      saleTotal: toMoneyString(entry.sale),
      costTotal: toMoneyString(entry.cost),
      salaryTotal: toMoneyString(entry.salary),
      dueReceivedTotal: toMoneyString(entry.dueReceived),
      netProfit: toMoneyString(net),
    };
  });

  const monthlyProfit = grandSale.plus(grandDue).minus(grandCost).minus(grandSalary);

  // Match Django semantics: todayProfit is today's net profit when today falls in the statement,
  // or computed cleanly for today so the counter cashier always sees accurate today profit.
  const todayEntry = byDate.get(today);
  const todayProfit = todayEntry
    ? todayEntry.sale.plus(todayEntry.dueReceived).minus(todayEntry.cost).minus(todayEntry.salary)
    : (await calculatePeriodFinancials(db, today, today)).profit;

  return {
    startDate,
    endDate,
    rows,
    grandSaleTotal: toMoneyString(grandSale),
    grandCostTotal: toMoneyString(grandCost),
    grandSalaryTotal: toMoneyString(grandSalary),
    grandDueReceivedTotal: toMoneyString(grandDue),
    monthlyProfit: toMoneyString(monthlyProfit),
    todayProfit: toMoneyString(todayProfit),
    todayByStatus,
  };
}

export async function getMonthToMonthStatement(db: Db, today: string): Promise<MonthToMonthResult> {
  const { year } = parseIsoParts(today);
  const prefKeys = Array.from({ length: 12 }, (_, i) => `m2m_${i + 1}`);
  const savedPrefs = await getReportRangePrefs(db, prefKeys);

  // Whole calendar months: the old report ran "Jan-Feb" to 1 Feb inclusive, counting that day twice.
  const windows = Array.from({ length: 12 }, (_, i) => {
    const month = i + 1;
    const defaultStart = toIsoDate(year, month, 1);
    const defaultEnd = endOfMonth(year, month);
    const saved = savedPrefs.get(`m2m_${month}`) ?? { startDate: defaultStart, endDate: defaultEnd };
    return {
      key: String(month),
      name: formatMonthName(defaultStart),
      startDate: saved.startDate,
      endDate: saved.endDate,
    };
  });

  // Execute all 12 months' financial queries in 1 single Turso HTTP batchRead round-trip!
  const statements = windows.flatMap((w) => [
    {
      sql: "SELECT COALESCE(SUM(sale_total), 0) AS t FROM main_sale WHERE sale_date BETWEEN ? AND ?",
      args: [w.startDate, w.endDate],
    },
    {
      sql: "SELECT COALESCE(SUM(cost_amount), 0) AS t FROM main_cost WHERE cost_date BETWEEN ? AND ?",
      args: [w.startDate, w.endDate],
    },
    {
      sql: "SELECT COALESCE(SUM(total), 0) AS t FROM main_salary WHERE salary_date BETWEEN ? AND ?",
      args: [w.startDate, w.endDate],
    },
    {
      sql: "SELECT COALESCE(SUM(CAST(amount AS REAL)), 0) AS t FROM app_due_payment WHERE paid_date BETWEEN ? AND ?",
      args: [w.startDate, w.endDate],
    },
    {
      sql: `SELECT COALESCE(SUM(d.due_received), 0) AS t
            FROM main_dues d
            WHERE d.due_received_date BETWEEN ? AND ?
              AND d.due_received > 0
              AND NOT EXISTS (SELECT 1 FROM app_due_payment p WHERE p.due_id = d.due_id)`,
      args: [w.startDate, w.endDate],
    },
  ]);

  const batchResults = await db.batchRead(statements);
  const rows: MonthToMonthRow[] = windows.map((w, i) => {
    const base = i * 5;
    const readVal = (offset: number) =>
      toDecimal((batchResults[base + offset]?.[0] as { t?: number | string } | undefined)?.t ?? 0);
    const sales = readVal(0);
    const costs = readVal(1);
    const salaries = readVal(2);
    const duesReceived = readVal(3).plus(readVal(4));
    const profit = sales.plus(duesReceived).minus(costs).minus(salaries);
    return {
      key: w.key,
      name: w.name,
      startDate: w.startDate,
      endDate: w.endDate,
      sales: toMoneyString(sales),
      duesReceived: toMoneyString(duesReceived),
      costs: toMoneyString(costs),
      salaries: toMoneyString(salaries),
      profit: toMoneyString(profit),
    };
  });

  const grandProfit = rows.reduce((sum, r) => sum.plus(toDecimal(r.profit)), new Decimal(0));

  return {
    rows,
    grandProfit: toMoneyString(grandProfit),
  };
}

export async function getDashboardData(db: Db, today: string): Promise<DashboardData> {
  const monthRange = currentMonthToDateRange(today);
  const windows = getLast12MonthWindows(today);
  const firstStart = windows[0]!.startDate;
  const lastEnd = windows[windows.length - 1]!.endDate;

  // Execute all Dashboard aggregates & widgets in 1 SINGLE network round-trip (batchRead),
  // collapsing 76 separate queries into 10 lean index-covered queries!
  const [
    salesByMonthRaw,
    costsByMonthRaw,
    salariesByMonthRaw,
    duesByMonthRaw,
    todayStatusRaw,
    memoCountRaw,
    dueAggRaw,
    latestMemosRaw,
    latestJobcardsRaw,
    zeroStockRaw,
    latestDueCollectionsRaw,
  ] = await db.batchRead([
    {
      sql: `SELECT
              substr(sale_date, 1, 7) AS ym,
              COALESCE(SUM(sale_total), 0) AS total,
              COALESCE(SUM(CASE WHEN sale_date BETWEEN ? AND ? THEN sale_total ELSE 0 END), 0) AS mtd_total,
              COALESCE(SUM(CASE WHEN sale_date = ? THEN sale_total ELSE 0 END), 0) AS today_total,
              COALESCE(SUM(CAST(m.discount_amount AS REAL)), 0) AS discounts
            FROM main_sale s
            LEFT JOIN app_sale_meta m ON m.sale_id = s.sale_id
            WHERE sale_date BETWEEN ? AND ?
            GROUP BY ym`,
      args: [monthRange.startDate, monthRange.endDate, today, firstStart, lastEnd],
    },
    {
      sql: `SELECT
              substr(cost_date, 1, 7) AS ym,
              COALESCE(SUM(cost_amount), 0) AS total,
              COALESCE(SUM(CASE WHEN cost_date BETWEEN ? AND ? THEN cost_amount ELSE 0 END), 0) AS mtd_total,
              COALESCE(SUM(CASE WHEN cost_date = ? THEN cost_amount ELSE 0 END), 0) AS today_total
            FROM main_cost
            WHERE cost_date BETWEEN ? AND ?
            GROUP BY ym`,
      args: [monthRange.startDate, monthRange.endDate, today, firstStart, lastEnd],
    },
    {
      sql: `SELECT
              substr(salary_date, 1, 7) AS ym,
              COALESCE(SUM(total), 0) AS total,
              COALESCE(SUM(CASE WHEN salary_date BETWEEN ? AND ? THEN total ELSE 0 END), 0) AS mtd_total,
              COALESCE(SUM(CASE WHEN salary_date = ? THEN total ELSE 0 END), 0) AS today_total
            FROM main_salary
            WHERE salary_date BETWEEN ? AND ?
            GROUP BY ym`,
      args: [monthRange.startDate, monthRange.endDate, today, firstStart, lastEnd],
    },
    {
      sql: `SELECT
              substr(paid_date, 1, 7) AS ym,
              COALESCE(SUM(CAST(amount AS REAL)), 0) AS total,
              COALESCE(SUM(CASE WHEN paid_date BETWEEN ? AND ? THEN CAST(amount AS REAL) ELSE 0 END), 0) AS mtd_total,
              COALESCE(SUM(CASE WHEN paid_date = ? THEN CAST(amount AS REAL) ELSE 0 END), 0) AS today_total
            FROM app_due_payment
            WHERE paid_date BETWEEN ? AND ?
            GROUP BY ym
            UNION ALL
            SELECT
              substr(d.due_received_date, 1, 7) AS ym,
              COALESCE(SUM(d.due_received), 0) AS total,
              COALESCE(SUM(CASE WHEN d.due_received_date BETWEEN ? AND ? THEN d.due_received ELSE 0 END), 0) AS mtd_total,
              COALESCE(SUM(CASE WHEN d.due_received_date = ? THEN d.due_received ELSE 0 END), 0) AS today_total
            FROM main_dues d
            WHERE d.due_received_date BETWEEN ? AND ?
              AND d.due_received > 0
              AND NOT EXISTS (SELECT 1 FROM app_due_payment p WHERE p.due_id = d.due_id)
            GROUP BY ym`,
      args: [
        monthRange.startDate,
        monthRange.endDate,
        today,
        firstStart,
        lastEnd,
        monthRange.startDate,
        monthRange.endDate,
        today,
        firstStart,
        lastEnd,
      ],
    },
    {
      sql: `SELECT s.payment_status, m.account_holder, COALESCE(SUM(s.sale_total), 0) AS total
            FROM main_sale s
            LEFT JOIN app_sale_meta m ON m.sale_id = s.sale_id
            WHERE s.sale_date = ?
            GROUP BY s.payment_status, m.account_holder`,
      args: [today],
    },
    {
      sql: "SELECT COUNT(DISTINCT memo_id) AS c FROM main_sale WHERE sale_date = ?",
      args: [today],
    },
    {
      sql: `SELECT COUNT(*) AS c, COALESCE(SUM(d.due_total - d.due_received), 0) AS remaining
            FROM main_dues d
            JOIN main_sale s ON s.sale_id = d.memo_id_id
            WHERE CAST(d.due_total AS REAL) > CAST(d.due_received AS REAL)`,
      args: [],
    },
    {
      sql: `SELECT
              s.memo_id,
              MAX(s.sale_date) AS sale_date,
              MAX(COALESCE(s.car_name, '')) AS car_name,
              MAX(COALESCE(s.customer_name, '')) AS customer_name,
              COUNT(*) AS row_count,
              SUM(s.sale_total) AS total_paid,
              GROUP_CONCAT(DISTINCT s.payment_status) AS statuses,
              GROUP_CONCAT(DISTINCT CASE WHEN s.payment_status = 'account' AND m.account_holder IS NOT NULL THEN m.account_holder END) AS account_holders
            FROM main_sale s
            LEFT JOIN app_sale_meta m ON m.sale_id = s.sale_id
            WHERE s.memo_id IN (
              SELECT DISTINCT memo_id
              FROM main_sale
              WHERE memo_id IS NOT NULL
              ORDER BY memo_id DESC
              LIMIT 8
            )
            GROUP BY s.memo_id
            ORDER BY s.memo_id DESC`,
      args: [],
    },
    {
      sql: `SELECT order_id, COALESCE(order_date, '') AS order_date,
                   COALESCE(customer_name, '') AS customer_name,
                   COALESCE(vehicle, '') AS vehicle,
                   COALESCE(reg, '') AS reg
            FROM main_jobcard
            ORDER BY order_id DESC
            LIMIT 5`,
      args: [],
    },
    {
      sql: `SELECT i.item_id, i.item_name, COALESCE(st.qty, 0) AS qty
            FROM main_item i
            LEFT JOIN main_stock st ON st.item_id = i.item_id
            WHERE COALESCE(st.qty, 0) <= 0
            ORDER BY i.item_id DESC
            LIMIT 8`,
      args: [],
    },
    {
      sql: `${DUE_COLLECTION_SELECT} ORDER BY p.paid_date DESC, p.id DESC LIMIT 8`,
      args: [],
    },
  ]);

  type MonthlyAggRow = {
    ym: string;
    total: number | string;
    mtd_total: number | string;
    today_total: number | string;
  };

  const sumBucket = (rawRows: Array<Record<string, unknown>> | undefined) => {
    const byYm = new Map<string, Decimal>();
    let mtd = new Decimal(0);
    let day = new Decimal(0);
    for (const r of (rawRows ?? []) as MonthlyAggRow[]) {
      if (r.ym) {
        byYm.set(r.ym, (byYm.get(r.ym) ?? new Decimal(0)).plus(toDecimal(r.total)));
      }
      mtd = mtd.plus(toDecimal(r.mtd_total));
      day = day.plus(toDecimal(r.today_total));
    }
    return { byYm, mtd, day };
  };

  const salesAgg = sumBucket(salesByMonthRaw);
  const discountsByYm = new Map((salesByMonthRaw ?? []).map((r) => [r.ym, toDecimal(r.discounts as number)]));
  const costsAgg = sumBucket(costsByMonthRaw);
  const salariesAgg = sumBucket(salariesByMonthRaw);
  const duesAgg = sumBucket(duesByMonthRaw);

  const todayFin = {
    sales: salesAgg.day,
    duesReceived: duesAgg.day,
    costs: costsAgg.day,
    salaries: salariesAgg.day,
    profit: salesAgg.day.plus(duesAgg.day).minus(costsAgg.day).minus(salariesAgg.day),
  };

  const monthFin = {
    sales: salesAgg.mtd,
    duesReceived: duesAgg.mtd,
    costs: costsAgg.mtd,
    salaries: salariesAgg.mtd,
    profit: salesAgg.mtd.plus(duesAgg.mtd).minus(costsAgg.mtd).minus(salariesAgg.mtd),
  };

  const twelveMonthSeries = windows.map((w) => {
    const ym = w.startDate.slice(0, 7);
    const sales = salesAgg.byYm.get(ym) ?? new Decimal(0);
    const duesReceived = duesAgg.byYm.get(ym) ?? new Decimal(0);
    const costs = costsAgg.byYm.get(ym) ?? new Decimal(0);
    const salaries = salariesAgg.byYm.get(ym) ?? new Decimal(0);
    const profit = sales.plus(duesReceived).minus(costs).minus(salaries);
    return {
      label: w.label,
      shortLabel: w.shortLabel,
      sales: sales.toNumber(),
      discounts: (discountsByYm.get(ym) ?? new Decimal(0)).toNumber(),
      duesReceived: duesReceived.toNumber(),
      costs: costs.toNumber(),
      salaries: salaries.toNumber(),
      profit: profit.toNumber(),
    };
  });

  const todayByStatus = buildPaymentStatusTotals(
    (todayStatusRaw ?? []) as Array<{
      payment_status: string;
      account_holder: string | null;
      total: number | string;
    }>
  );

  const memoCountRow = memoCountRaw?.[0] as { c?: number } | undefined;
  const dueAgg = dueAggRaw?.[0] as { c?: number; remaining?: number | string } | undefined;
  const latestMemoRows = (latestMemosRaw ?? []) as Array<{
    memo_id: number;
    sale_date: string;
    car_name: string;
    customer_name: string;
    row_count: number;
    total_paid: number | string;
    statuses: string | null;
    account_holders: string | null;
  }>;
  const latestJobcards = (latestJobcardsRaw ?? []) as Array<{
    order_id: number;
    order_date: string;
    customer_name: string;
    vehicle: string;
    reg: string;
  }>;
  const zeroStockItems = (zeroStockRaw ?? []) as Array<{
    item_id: number;
    item_name: string;
    qty: number;
  }>;

  return {
    today,
    todaySales: toMoneyString(todayFin.sales),
    todayDuesReceived: toMoneyString(todayFin.duesReceived),
    todayExpenses: toMoneyString(todayFin.costs),
    todaySalaries: toMoneyString(todayFin.salaries),
    todayProfit: toMoneyString(todayFin.profit),
    todayByStatus,
    todayMemoCount: Number(memoCountRow?.c ?? 0),
    monthRange,
    monthSales: toMoneyString(monthFin.sales),
    monthExpenses: toMoneyString(monthFin.costs),
    monthSalaries: toMoneyString(monthFin.salaries),
    monthDuesReceived: toMoneyString(monthFin.duesReceived),
    monthProfit: toMoneyString(monthFin.profit),
    outstandingDuesTotal: toMoneyString(dueAgg?.remaining ?? 0),
    outstandingDuesCount: Number(dueAgg?.c ?? 0),
    twelveMonthSeries,
    latestMemos: latestMemoRows.map((m) => ({
      memoId: m.memo_id,
      saleDate: m.sale_date,
      carName: m.car_name,
      customerMobile: m.customer_name,
      rowCount: m.row_count,
      totalPaid: toMoneyString(m.total_paid),
      statuses: (m.statuses ?? "").split(",").filter(Boolean),
      accountHolders: (m.account_holders ?? "")
        .split(",")
        .map((h) => h.trim())
        .filter((h): h is AccountPayHolder => isAccountPayHolder(h)),
    })),
    latestDueCollections: ((latestDueCollectionsRaw ?? []) as unknown as DueCollectionRow[]).map(toDueCollectionItem),
    latestJobcards: latestJobcards.map((j) => ({
      orderId: j.order_id,
      orderDate: j.order_date,
      customerName: j.customer_name,
      vehicle: j.vehicle,
      reg: j.reg,
    })),
    zeroStockItems: zeroStockItems.map((z) => ({
      itemId: z.item_id,
      itemName: z.item_name,
      qty: z.qty,
    })),
  };
}

export async function globalSearch(db: Db, rawQuery: string): Promise<GlobalSearchResult> {
  const q = rawQuery.trim();
  if (!q) {
    return { memos: [], jobcards: [], staff: [], services: [], items: [] };
  }

  const [memosRaw, jobcardsRaw, staffRaw, servicesRaw, itemsRaw] = await db.batchRead([
    {
      sql: `SELECT
              memo_id,
              MAX(sale_date) AS sale_date,
              MAX(COALESCE(car_name, '')) AS car_name,
              MAX(COALESCE(customer_name, '')) AS customer_name,
              MAX(COALESCE(car_reg, '')) AS car_reg,
              SUM(sale_total) AS total_paid
            FROM main_sale
            WHERE CAST(memo_id AS TEXT) LIKE '%' || ? || '%'
               OR COALESCE(customer_name, '') LIKE '%' || ? || '%'
               OR COALESCE(car_reg, '') LIKE '%' || ? || '%'
               OR COALESCE(car_name, '') LIKE '%' || ? || '%'
            GROUP BY memo_id
            ORDER BY memo_id DESC
            LIMIT 6`,
      args: [q, q, q, q],
    },
    {
      sql: `SELECT order_id, COALESCE(order_date, '') AS order_date,
                   COALESCE(customer_name, '') AS customer_name,
                   COALESCE(vehicle, '') AS vehicle,
                   COALESCE(reg, '') AS reg
            FROM main_jobcard
            WHERE CAST(order_id AS TEXT) LIKE '%' || ? || '%'
               OR COALESCE(customer_name, '') LIKE '%' || ? || '%'
               OR COALESCE(reg, '') LIKE '%' || ? || '%'
               OR COALESCE(customer_phone, '') LIKE '%' || ? || '%'
            ORDER BY order_id DESC
            LIMIT 5`,
      args: [q, q, q, q],
    },
    {
      sql: `SELECT stuff_id, COALESCE(stuff_name, '') AS stuff_name, COALESCE(stuff_mobile, '') AS stuff_mobile
            FROM main_stuff
            WHERE COALESCE(stuff_name, '') LIKE '%' || ? || '%'
               OR COALESCE(stuff_mobile, '') LIKE '%' || ? || '%'
            LIMIT 5`,
      args: [q, q],
    },
    {
      sql: `SELECT service_id, service_name, CAST(service_charge AS TEXT) AS service_charge
            FROM main_service
            WHERE service_name LIKE '%' || ? || '%'
            LIMIT 5`,
      args: [q],
    },
    {
      sql: `SELECT i.item_id, i.item_name, COALESCE(st.qty, 0) AS qty
            FROM main_item i
            LEFT JOIN main_stock st ON st.item_id = i.item_id
            WHERE i.item_name LIKE '%' || ? || '%'
            LIMIT 5`,
      args: [q],
    },
  ]);

  const memos = (memosRaw ?? []) as Array<{
    memo_id: number;
    sale_date: string;
    car_name: string;
    customer_name: string;
    car_reg: string;
    total_paid: number | string;
  }>;
  const jobcards = (jobcardsRaw ?? []) as Array<{
    order_id: number;
    order_date: string;
    customer_name: string;
    vehicle: string;
    reg: string;
  }>;
  const staff = (staffRaw ?? []) as Array<{ stuff_id: number; stuff_name: string; stuff_mobile: string }>;
  const services = (servicesRaw ?? []) as Array<{ service_id: number; service_name: string; service_charge: string }>;
  const items = (itemsRaw ?? []) as Array<{ item_id: number; item_name: string; qty: number }>;

  return {
    memos: memos.map((m) => ({
      memoId: m.memo_id,
      saleDate: m.sale_date,
      carName: m.car_name,
      customerMobile: m.customer_name,
      carReg: m.car_reg,
      totalPaid: toMoneyString(m.total_paid),
    })),
    jobcards: jobcards.map((j) => ({
      orderId: j.order_id,
      orderDate: j.order_date,
      customerName: j.customer_name,
      vehicle: j.vehicle,
      reg: j.reg,
    })),
    staff: staff.map((s) => ({
      staffId: s.stuff_id,
      staffName: s.stuff_name,
      mobile: s.stuff_mobile,
    })),
    services: services.map((s) => ({
      serviceId: s.service_id,
      serviceName: s.service_name,
      serviceCharge: toMoneyString(s.service_charge),
    })),
    items: items.map((i) => ({
      itemId: i.item_id,
      itemName: i.item_name,
      stockQty: i.qty,
    })),
  };
}
