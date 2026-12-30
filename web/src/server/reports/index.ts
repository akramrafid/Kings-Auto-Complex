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
  /** Money received today, on sales and on dues. */
  todayByStatus: PaymentsReceived;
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
): Promise<PaymentsReceived> {
  const range = [startDate, endDate];
  return buildPaymentsReceived(await db.all<PaymentRow>(RECEIVED_BY_METHOD_SQL, ...range, ...range, ...range));
}

export type ReceivedPeriod = "daily" | "monthly" | "yearly";

export interface PaymentsReceived extends PaymentStatusTotals {
  /** Paid towards a bill that stayed Due or Unpaid when it was made; the app doesn't ask how. */
  methodNotRecorded: string;
  totalReceived: string;
}

interface PaymentRow {
  payment_status: string;
  account_holder: string | null;
  total: number | string;
}

function buildPaymentsReceived(rows: PaymentRow[]): PaymentsReceived {
  return {
    ...buildPaymentStatusTotals(rows),
    methodNotRecorded: toMoneyString(
      addMoney(
        ...rows.filter((r) => ["due", "unpaid", ""].includes(r.payment_status ?? "")).map((r) => r.total)
      )
    ),
    totalReceived: toMoneyString(addMoney(...rows.map((r) => r.total))),
  };
}

/** Money taken in by payment method, sales and collected dues together. Takes the date range three times. */
const RECEIVED_BY_METHOD_SQL = `SELECT payment_status, account_holder, SUM(amount) AS total FROM (
    SELECT s.payment_status, m.account_holder, s.sale_total AS amount
    FROM main_sale s LEFT JOIN app_sale_meta m ON m.sale_id = s.sale_id
    WHERE s.sale_date BETWEEN ? AND ?
    UNION ALL
    SELECT COALESCE(payment_method, 'cash'), account_holder, CAST(amount AS REAL)
    FROM app_due_payment WHERE paid_date BETWEEN ? AND ? AND CAST(amount AS REAL) > 0
    UNION ALL
    SELECT 'cash', NULL, d.due_received
    FROM main_dues d
    WHERE d.due_received_date BETWEEN ? AND ? AND d.due_received > 0
      AND NOT EXISTS (SELECT 1 FROM app_due_payment p WHERE p.due_id = d.due_id)
  ) GROUP BY payment_status, account_holder`;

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
      sql: RECEIVED_BY_METHOD_SQL,
      args: [...range, ...range, ...range],
    }))
  );
  const [daily, monthly, yearly] = periods.map((raw) => buildPaymentsReceived(raw as unknown as PaymentRow[]));
  return { daily: daily!, monthly: monthly!, yearly: yearly! };
}

export async function getTodayPaymentBreakdown(db: Db, today: string): Promise<PaymentsReceived> {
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
      sql: "SELECT COALESCE(SUM(CAST(amount AS REAL)), 0) AS t FROM app_due_payment WHERE paid_date BETWEEN ? AND ? AND CAST(amount AS REAL) > 0",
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
              AND CAST(amount AS REAL) > 0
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

export async function getMonthToMonthStatement(
  db: Db,
  today: string,
  year = parseIsoParts(today).year
): Promise<MonthToMonthResult> {
  const prefKeys = Array.from({ length: 12 }, (_, i) => `m2m_${year}_${i + 1}`);
  const savedPrefs = await getReportRangePrefs(db, prefKeys);

  // Whole calendar months: the old report ran "Jan-Feb" to 1 Feb inclusive, counting that day twice.
  const windows = Array.from({ length: 12 }, (_, i) => {
    const month = i + 1;
    const defaultStart = toIsoDate(year, month, 1);
    const defaultEnd = endOfMonth(year, month);
    const saved = savedPrefs.get(`m2m_${year}_${month}`) ?? { startDate: defaultStart, endDate: defaultEnd };
    return {
      key: `${year}_${month}`,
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
      sql: "SELECT COALESCE(SUM(CAST(amount AS REAL)), 0) AS t FROM app_due_payment WHERE paid_date BETWEEN ? AND ? AND CAST(amount AS REAL) > 0",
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
              AND CAST(amount AS REAL) > 0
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
      sql: RECEIVED_BY_METHOD_SQL,
      args: [today, today, today, today, today, today],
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

  const todayByStatus = buildPaymentsReceived((todayStatusRaw ?? []) as unknown as PaymentRow[]);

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

export interface StaffReportEntry {
  saleId: number;
  memoId: number;
  saleDate: string;
  carName: string;
  color: string;
  carReg: string;
  staffIds: number[];
  staffNames: string[];
  serviceNames: string[];
  serviceValue: string;
  amountPaid: string;
  paymentStatus: string;
  isShared: boolean;
}

export interface StaffServiceBreakdown {
  serviceName: string;
  count: number;
  value: string;
}

export interface StaffWorkCarItem {
  saleId: number;
  memoId: number;
  carName: string;
  color: string;
  carReg: string;
  serviceNames: string[];
  serviceValue: string;
  amountPaid: string;
  paymentStatus: string;
  coStaffNames: string[];
}

export interface StaffWorkDay {
  date: string;
  carCount: number;
  serviceCount: number;
  totalValue: string;
  services: StaffServiceBreakdown[];
  cars: StaffWorkCarItem[];
}

export interface StaffWorkSummary {
  staffId: number;
  staffName: string;
  isArchived: boolean;
  daysWorked: number;
  carCount: number;
  sharedCarCount: number;
  serviceCount: number;
  totalValue: string;
  serviceBreakdown: StaffServiceBreakdown[];
  days: StaffWorkDay[];
}

export interface StaffWiseReportResult {
  startDate: string;
  endDate: string;
  totalCars: number;
  totalServices: number;
  workingDays: number;
  activeStaffWorked: number;
  grandServiceValue: string;
  grandPaidTotal: string;
  entries: StaffReportEntry[];
  staffSummaries: StaffWorkSummary[];
}

function allocateServiceValues(
  total: Decimal,
  lines: Array<{ name: string; charge: Decimal }>
): Array<{ name: string; value: Decimal }> {
  if (lines.length === 0) return [];
  if (lines.length === 1) return [{ name: lines[0]!.name, value: total }];
  const chargeSum = lines.reduce((acc, item) => acc.plus(item.charge), new Decimal(0));
  let remaining = total;
  return lines.map((line, idx) => {
    const share =
      idx === lines.length - 1
        ? remaining
        : chargeSum.gt(0)
          ? total.times(line.charge).div(chargeSum).toDecimalPlaces(2)
          : total.div(lines.length).toDecimalPlaces(2);
    remaining = remaining.minus(share);
    return { name: line.name, value: share };
  });
}

function summarizeServiceMap(
  map: Map<string, { count: number; value: Decimal }>
): StaffServiceBreakdown[] {
  return [...map.entries()]
    .sort((a, b) => {
      const diff = b[1].value.minus(a[1].value);
      if (!diff.isZero()) return diff.gt(0) ? 1 : -1;
      if (b[1].count !== a[1].count) return b[1].count - a[1].count;
      return a[0].localeCompare(b[0]);
    })
    .map(([serviceName, data]) => ({
      serviceName,
      count: data.count,
      value: toMoneyString(data.value),
    }));
}

export async function getStaffWiseReport(
  db: Db,
  options: { startDate: string; endDate: string }
): Promise<StaffWiseReportResult> {
  const { startDate, endDate } = options;

  const [rosterRaw, salesRaw, extraStaffRaw, extraServicesRaw] = await db.batchRead([
    {
      sql: `SELECT st.stuff_id, COALESCE(st.stuff_name, 'Unassigned Staff') AS stuff_name,
                   CASE WHEN a.entity_id IS NOT NULL THEN 1 ELSE 0 END AS is_archived
            FROM main_stuff st
            LEFT JOIN app_archived_entity a
              ON a.entity_type = 'staff' AND a.entity_id = st.stuff_id
            ORDER BY is_archived ASC, st.stuff_name ASC`,
      args: [],
    },
    {
      sql: `SELECT
              s.sale_id,
              COALESCE(s.memo_id, 0) AS memo_id,
              s.sale_date,
              COALESCE(s.car_name, '') AS car_name,
              COALESCE(s.color, '') AS color,
              COALESCE(s.car_reg, '') AS car_reg,
              s.service_id,
              COALESCE(sv.service_name, 'Unassigned Service') AS service_name,
              s.stuff_id,
              COALESCE(st.stuff_name, 'Unassigned Staff') AS stuff_name,
              CAST(s.sale_total AS TEXT) AS sale_total,
              m.gross_total,
              m.discount_amount,
              COALESCE(s.payment_status, 'unpaid') AS payment_status,
              COALESCE((SELECT SUM(d.due_total) FROM main_dues d WHERE d.memo_id_id = s.sale_id), 0) AS due_total
            FROM main_sale s
            LEFT JOIN main_service sv ON sv.service_id = s.service_id
            LEFT JOIN main_stuff st ON st.stuff_id = s.stuff_id
            LEFT JOIN app_sale_meta m ON m.sale_id = s.sale_id
            WHERE s.sale_date BETWEEN ? AND ?
            ORDER BY s.sale_date DESC, s.memo_id DESC, s.sale_id DESC`,
      args: [startDate, endDate],
    },
    {
      sql: `SELECT ass.sale_id, ass.stuff_id, COALESCE(st.stuff_name, 'Unassigned Staff') AS stuff_name
            FROM app_sale_staff ass
            JOIN main_sale s ON s.sale_id = ass.sale_id
            LEFT JOIN main_stuff st ON st.stuff_id = ass.stuff_id
            WHERE s.sale_date BETWEEN ? AND ?
            ORDER BY ass.sale_id ASC, ass.sort_order ASC, ass.stuff_id ASC`,
      args: [startDate, endDate],
    },
    {
      sql: `SELECT asv.sale_id, asv.service_id,
                   COALESCE(sv.service_name, 'Unassigned Service') AS service_name,
                   COALESCE(asv.service_charge, CAST(sv.service_charge AS TEXT), '0') AS service_charge
            FROM app_sale_service asv
            JOIN main_sale s ON s.sale_id = asv.sale_id
            LEFT JOIN main_service sv ON sv.service_id = asv.service_id
            WHERE s.sale_date BETWEEN ? AND ?
            ORDER BY asv.sale_id ASC, asv.sort_order ASC, asv.service_id ASC`,
      args: [startDate, endDate],
    },
  ]);

  const roster = (rosterRaw ?? []) as Array<{
    stuff_id: number;
    stuff_name: string;
    is_archived: number;
  }>;
  const sales = (salesRaw ?? []) as Array<{
    sale_id: number;
    memo_id: number;
    sale_date: string;
    car_name: string;
    color: string;
    car_reg: string;
    service_id: number | null;
    service_name: string;
    stuff_id: number;
    stuff_name: string;
    sale_total: string;
    gross_total: string | null;
    discount_amount: string | null;
    payment_status: string;
    due_total: number | string;
  }>;

  const extraStaffBySale = new Map<number, Array<{ id: number; name: string }>>();
  for (const row of (extraStaffRaw ?? []) as Array<{
    sale_id: number;
    stuff_id: number;
    stuff_name: string;
  }>) {
    const list = extraStaffBySale.get(row.sale_id) ?? [];
    list.push({ id: row.stuff_id, name: row.stuff_name.trim() || "Unassigned Staff" });
    extraStaffBySale.set(row.sale_id, list);
  }

  const extraServicesBySale = new Map<number, Array<{ name: string; charge: Decimal }>>();
  for (const row of (extraServicesRaw ?? []) as Array<{
    sale_id: number;
    service_id: number;
    service_name: string;
    service_charge: string;
  }>) {
    const list = extraServicesBySale.get(row.sale_id) ?? [];
    list.push({
      name: row.service_name.trim() || "Unassigned Service",
      charge: Decimal.max(0, toDecimal(row.service_charge)),
    });
    extraServicesBySale.set(row.sale_id, list);
  }

  interface DayAccumulator {
    carCount: number;
    serviceCount: number;
    totalValue: Decimal;
    services: Map<string, { count: number; value: Decimal }>;
    cars: StaffWorkCarItem[];
  }

  interface StaffAccumulator {
    staffId: number;
    staffName: string;
    isArchived: boolean;
    carCount: number;
    sharedCarCount: number;
    serviceCount: number;
    totalValue: Decimal;
    services: Map<string, { count: number; value: Decimal }>;
    days: Map<string, DayAccumulator>;
  }

  const staffMap = new Map<number, StaffAccumulator>();
  for (const st of roster) {
    staffMap.set(st.stuff_id, {
      staffId: st.stuff_id,
      staffName: st.stuff_name.trim() || `Staff #${st.stuff_id}`,
      isArchived: Boolean(st.is_archived),
      carCount: 0,
      sharedCarCount: 0,
      serviceCount: 0,
      totalValue: new Decimal(0),
      services: new Map(),
      days: new Map(),
    });
  }

  const ensureStaff = (staffId: number, fallbackName: string): StaffAccumulator => {
    let bucket = staffMap.get(staffId);
    if (!bucket) {
      bucket = {
        staffId,
        staffName: fallbackName.trim() || `Staff #${staffId}`,
        isArchived: true,
        carCount: 0,
        sharedCarCount: 0,
        serviceCount: 0,
        totalValue: new Decimal(0),
        services: new Map(),
        days: new Map(),
      };
      staffMap.set(staffId, bucket);
    }
    return bucket;
  };

  const entries: StaffReportEntry[] = [];
  const distinctDates = new Set<string>();
  let totalServices = 0;
  let grandServiceValue = new Decimal(0);
  let grandPaidTotal = new Decimal(0);

  for (const r of sales) {
    const linkedStaff = extraStaffBySale.get(r.sale_id);
    const assignedStaff =
      linkedStaff && linkedStaff.length > 0
        ? linkedStaff
        : [{ id: r.stuff_id, name: r.stuff_name.trim() || "Unassigned Staff" }];
    // Deduplicate in case a legacy row had duplicate staff entries
    const uniqueStaff: Array<{ id: number; name: string }> = [];
    const seenStaff = new Set<number>();
    for (const s of assignedStaff) {
      if (!seenStaff.has(s.id)) {
        seenStaff.add(s.id);
        uniqueStaff.push(s);
      }
    }

    const linkedServices = extraServicesBySale.get(r.sale_id);
    const rawServices =
      linkedServices && linkedServices.length > 0
        ? linkedServices
        : [{ name: r.service_name.trim() || "Unassigned Service", charge: new Decimal(1) }];

    const paidDec = Decimal.max(0, toDecimal(r.sale_total).toDecimalPlaces(2));
    const serviceValDec =
      r.gross_total !== null && r.gross_total !== ""
        ? Decimal.max(
            0,
            toDecimal(r.gross_total).minus(toDecimal(r.discount_amount ?? 0)).toDecimalPlaces(2)
          )
        : Decimal.max(0, paidDec.plus(toDecimal(r.due_total)).toDecimalPlaces(2));

    const allocatedServices = allocateServiceValues(serviceValDec, rawServices);
    const serviceNames = rawServices.map((s) => s.name);
    const isShared = uniqueStaff.length > 1;
    const serviceValueStr = toMoneyString(serviceValDec);
    const amountPaidStr = toMoneyString(paidDec);

    distinctDates.add(r.sale_date);
    totalServices += serviceNames.length;
    grandServiceValue = grandServiceValue.plus(serviceValDec);
    grandPaidTotal = grandPaidTotal.plus(paidDec);

    entries.push({
      saleId: r.sale_id,
      memoId: r.memo_id,
      saleDate: r.sale_date,
      carName: r.car_name.trim() || "Unnamed Vehicle",
      color: r.color.trim(),
      carReg: r.car_reg.trim(),
      staffIds: uniqueStaff.map((s) => s.id),
      staffNames: uniqueStaff.map((s) => s.name),
      serviceNames,
      serviceValue: serviceValueStr,
      amountPaid: amountPaidStr,
      paymentStatus: (r.payment_status || "unpaid").toLowerCase(),
      isShared,
    });

    for (const member of uniqueStaff) {
      const acc = ensureStaff(member.id, member.name);
      acc.carCount += 1;
      if (isShared) acc.sharedCarCount += 1;
      acc.serviceCount += serviceNames.length;
      acc.totalValue = acc.totalValue.plus(serviceValDec);

      let day = acc.days.get(r.sale_date);
      if (!day) {
        day = {
          carCount: 0,
          serviceCount: 0,
          totalValue: new Decimal(0),
          services: new Map(),
          cars: [],
        };
        acc.days.set(r.sale_date, day);
      }
      day.carCount += 1;
      day.serviceCount += serviceNames.length;
      day.totalValue = day.totalValue.plus(serviceValDec);

      for (const alloc of allocatedServices) {
        const totalSvc = acc.services.get(alloc.name) ?? { count: 0, value: new Decimal(0) };
        totalSvc.count += 1;
        totalSvc.value = totalSvc.value.plus(alloc.value);
        acc.services.set(alloc.name, totalSvc);

        const daySvc = day.services.get(alloc.name) ?? { count: 0, value: new Decimal(0) };
        daySvc.count += 1;
        daySvc.value = daySvc.value.plus(alloc.value);
        day.services.set(alloc.name, daySvc);
      }

      day.cars.push({
        saleId: r.sale_id,
        memoId: r.memo_id,
        carName: r.car_name.trim() || "Unnamed Vehicle",
        color: r.color.trim(),
        carReg: r.car_reg.trim(),
        serviceNames,
        serviceValue: serviceValueStr,
        amountPaid: amountPaidStr,
        paymentStatus: (r.payment_status || "unpaid").toLowerCase(),
        coStaffNames: uniqueStaff.filter((other) => other.id !== member.id).map((other) => other.name),
      });
    }
  }

  const staffSummaries: StaffWorkSummary[] = [...staffMap.values()]
    .map((acc): StaffWorkSummary => {
      const days: StaffWorkDay[] = [...acc.days.entries()]
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([date, day]) => ({
          date,
          carCount: day.carCount,
          serviceCount: day.serviceCount,
          totalValue: toMoneyString(day.totalValue),
          services: summarizeServiceMap(day.services),
          cars: day.cars,
        }));

      return {
        staffId: acc.staffId,
        staffName: acc.staffName,
        isArchived: acc.isArchived,
        daysWorked: days.length,
        carCount: acc.carCount,
        sharedCarCount: acc.sharedCarCount,
        serviceCount: acc.serviceCount,
        totalValue: toMoneyString(acc.totalValue),
        serviceBreakdown: summarizeServiceMap(acc.services),
        days,
      };
    })
    .sort((a, b) => {
      const aWorked = a.carCount > 0 ? 1 : 0;
      const bWorked = b.carCount > 0 ? 1 : 0;
      if (bWorked !== aWorked) return bWorked - aWorked;
      const valDiff = toDecimal(b.totalValue).minus(toDecimal(a.totalValue));
      if (!valDiff.isZero()) return valDiff.gt(0) ? 1 : -1;
      if (b.carCount !== a.carCount) return b.carCount - a.carCount;
      if (a.isArchived !== b.isArchived) return a.isArchived ? 1 : -1;
      return a.staffName.localeCompare(b.staffName);
    });

  return {
    startDate,
    endDate,
    totalCars: entries.length,
    totalServices,
    workingDays: distinctDates.size,
    activeStaffWorked: staffSummaries.filter((s) => s.carCount > 0).length,
    grandServiceValue: toMoneyString(grandServiceValue),
    grandPaidTotal: toMoneyString(grandPaidTotal),
    entries,
    staffSummaries,
  };
}
