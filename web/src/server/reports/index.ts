import type { DatabaseSync } from "node:sqlite";
import Decimal from "decimal.js";
import { MONTH_TO_MONTH_PAIRS } from "@/lib/constants";
import {
  currentMonthToDateRange,
  getLast12MonthWindows,
  parseIsoParts,
  toIsoDate,
} from "@/lib/dates";
import { toDecimal, toMoneyString } from "@/lib/money";
import { getReportRangePref } from "@/server/prefs";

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
  }>;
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

/**
 * Sums due collections by date using app_due_payment (per-payment accurate dating),
 * plus any legacy main_dues records that were collected prior to app_due_payment.
 */
function getDailyDuesReceived(
  db: DatabaseSync,
  startDate: string,
  endDate: string
): Array<{ date: string; total: Decimal }> {
  const newRows = db
    .prepare(
      `SELECT paid_date AS d, SUM(CAST(amount AS REAL)) AS total
       FROM app_due_payment
       WHERE paid_date BETWEEN ? AND ?
       GROUP BY paid_date`
    )
    .all(startDate, endDate) as Array<{ d: string; total: number | string }>;

  const legacyRows = db
    .prepare(
      `SELECT d.due_received_date AS d, SUM(d.due_received) AS total
       FROM main_dues d
       WHERE d.due_received_date BETWEEN ? AND ?
         AND d.due_received > 0
         AND NOT EXISTS (SELECT 1 FROM app_due_payment p WHERE p.due_id = d.due_id)
       GROUP BY d.due_received_date`
    )
    .all(startDate, endDate) as Array<{ d: string; total: number | string }>;

  const map = new Map<string, Decimal>();
  for (const r of [...newRows, ...legacyRows]) {
    if (!r.d) continue;
    const prev = map.get(r.d) ?? new Decimal(0);
    map.set(r.d, prev.plus(toDecimal(r.total)));
  }

  return Array.from(map.entries()).map(([date, total]) => ({ date, total }));
}

function sumDuesReceivedInRange(db: DatabaseSync, startDate: string, endDate: string): Decimal {
  const daily = getDailyDuesReceived(db, startDate, endDate);
  return daily.reduce((acc, r) => acc.plus(r.total), new Decimal(0));
}

export function getTodayPaymentBreakdown(db: DatabaseSync, today: string): PaymentStatusTotals {
  const rows = db
    .prepare(
      `SELECT payment_status, COALESCE(SUM(sale_total), 0) AS total
       FROM main_sale
       WHERE sale_date = ?
       GROUP BY payment_status`
    )
    .all(today) as Array<{ payment_status: string; total: number | string }>;

  const map = new Map<string, Decimal>();
  for (const r of rows) {
    map.set((r.payment_status || "unpaid").toLowerCase(), toDecimal(r.total));
  }

  return {
    unpaid: toMoneyString(map.get("unpaid") ?? 0),
    cash: toMoneyString(map.get("cash") ?? 0),
    bkash: toMoneyString(map.get("bkash") ?? 0),
    card: toMoneyString(map.get("card") ?? 0),
    nagad: toMoneyString(map.get("nagad") ?? 0),
  };
}

export function calculatePeriodFinancials(
  db: DatabaseSync,
  startDate: string,
  endDate: string
): {
  sales: Decimal;
  duesReceived: Decimal;
  costs: Decimal;
  salaries: Decimal;
  profit: Decimal;
} {
  const saleRow = db
    .prepare("SELECT COALESCE(SUM(sale_total), 0) AS t FROM main_sale WHERE sale_date BETWEEN ? AND ?")
    .get(startDate, endDate) as { t: number | string };
  const costRow = db
    .prepare("SELECT COALESCE(SUM(cost_amount), 0) AS t FROM main_cost WHERE cost_date BETWEEN ? AND ?")
    .get(startDate, endDate) as { t: number | string };
  const salRow = db
    .prepare("SELECT COALESCE(SUM(total), 0) AS t FROM main_salary WHERE salary_date BETWEEN ? AND ?")
    .get(startDate, endDate) as { t: number | string };

  const sales = toDecimal(saleRow.t);
  const costs = toDecimal(costRow.t);
  const salaries = toDecimal(salRow.t);
  const duesReceived = sumDuesReceivedInRange(db, startDate, endDate);
  const profit = sales.plus(duesReceived).minus(costs).minus(salaries);

  return { sales, duesReceived, costs, salaries, profit };
}

export function getMonthlyStatement(
  db: DatabaseSync,
  options: { startDate: string; endDate: string; today: string }
): MonthlyStatementResult {
  const { startDate, endDate, today } = options;

  const sales = db
    .prepare(
      `SELECT sale_date AS d, SUM(sale_total) AS total
       FROM main_sale
       WHERE sale_date BETWEEN ? AND ?
       GROUP BY sale_date`
    )
    .all(startDate, endDate) as Array<{ d: string; total: number | string }>;

  const costs = db
    .prepare(
      `SELECT cost_date AS d, SUM(cost_amount) AS total
       FROM main_cost
       WHERE cost_date BETWEEN ? AND ?
       GROUP BY cost_date`
    )
    .all(startDate, endDate) as Array<{ d: string; total: number | string }>;

  const salaries = db
    .prepare(
      `SELECT salary_date AS d, SUM(total) AS total
       FROM main_salary
       WHERE salary_date BETWEEN ? AND ?
       GROUP BY salary_date`
    )
    .all(startDate, endDate) as Array<{ d: string; total: number | string }>;

  const dues = getDailyDuesReceived(db, startDate, endDate);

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
  for (const r of dues) {
    ensureDay(r.date).dueReceived = r.total;
    grandDue = grandDue.plus(r.total);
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
    : calculatePeriodFinancials(db, today, today).profit;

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
    todayByStatus: getTodayPaymentBreakdown(db, today),
  };
}

export function getMonthToMonthStatement(db: DatabaseSync, today: string): MonthToMonthResult {
  const { year } = parseIsoParts(today);
  let grandProfit = new Decimal(0);

  const rows: MonthToMonthRow[] = MONTH_TO_MONTH_PAIRS.map((pair) => {
    const defaultStart = toIsoDate(year, pair.startMonth, 1);
    const defaultEnd =
      pair.startMonth === 12
        ? toIsoDate(year + 1, 1, 1)
        : toIsoDate(year, pair.endMonth, 1);

    const saved = getReportRangePref(db, `m2m_${pair.key}`, {
      startDate: defaultStart,
      endDate: defaultEnd,
    });

    const fin = calculatePeriodFinancials(db, saved.startDate, saved.endDate);
    grandProfit = grandProfit.plus(fin.profit);

    return {
      key: pair.key,
      name: pair.name,
      startDate: saved.startDate,
      endDate: saved.endDate,
      sales: toMoneyString(fin.sales),
      duesReceived: toMoneyString(fin.duesReceived),
      costs: toMoneyString(fin.costs),
      salaries: toMoneyString(fin.salaries),
      profit: toMoneyString(fin.profit),
    };
  });

  return {
    rows,
    grandProfit: toMoneyString(grandProfit),
  };
}

export function getDashboardData(db: DatabaseSync, today: string): DashboardData {
  const todayFin = calculatePeriodFinancials(db, today, today);
  const todayByStatus = getTodayPaymentBreakdown(db, today);

  const memoCountRow = db
    .prepare("SELECT COUNT(DISTINCT memo_id) AS c FROM main_sale WHERE sale_date = ?")
    .get(today) as { c: number };

  const monthRange = currentMonthToDateRange(today);
  const monthFin = calculatePeriodFinancials(db, monthRange.startDate, monthRange.endDate);

  const dueAgg = db
    .prepare(
      `SELECT COUNT(*) AS c, COALESCE(SUM(due_total - due_received), 0) AS remaining
       FROM main_dues
       WHERE CAST(due_total AS REAL) > CAST(due_received AS REAL)`
    )
    .get() as { c: number; remaining: number | string };

  const windows = getLast12MonthWindows(today);
  const twelveMonthSeries: DashboardMonthPoint[] = windows.map((w) => {
    const f = calculatePeriodFinancials(db, w.startDate, w.endDate);
    return {
      label: w.label,
      shortLabel: w.shortLabel,
      sales: f.sales.toNumber(),
      duesReceived: f.duesReceived.toNumber(),
      costs: f.costs.toNumber(),
      salaries: f.salaries.toNumber(),
      profit: f.profit.toNumber(),
    };
  });

  const latestMemoRows = db
    .prepare(
      `SELECT
         memo_id,
         MAX(sale_date) AS sale_date,
         MAX(COALESCE(car_name, '')) AS car_name,
         MAX(COALESCE(customer_name, '')) AS customer_name,
         COUNT(*) AS row_count,
         SUM(sale_total) AS total_paid,
         GROUP_CONCAT(DISTINCT payment_status) AS statuses
       FROM main_sale
       WHERE memo_id IS NOT NULL
       GROUP BY memo_id
       ORDER BY memo_id DESC
       LIMIT 8`
    )
    .all() as Array<{
    memo_id: number;
    sale_date: string;
    car_name: string;
    customer_name: string;
    row_count: number;
    total_paid: number | string;
    statuses: string | null;
  }>;

  const latestJobcards = db
    .prepare(
      `SELECT order_id, COALESCE(order_date, '') AS order_date,
              COALESCE(customer_name, '') AS customer_name,
              COALESCE(vehicle, '') AS vehicle,
              COALESCE(reg, '') AS reg
       FROM main_jobcard
       ORDER BY order_id DESC
       LIMIT 5`
    )
    .all() as Array<{
    order_id: number;
    order_date: string;
    customer_name: string;
    vehicle: string;
    reg: string;
  }>;

  const zeroStockItems = db
    .prepare(
      `SELECT i.item_id, i.item_name, COALESCE(st.qty, 0) AS qty
       FROM main_item i
       LEFT JOIN main_stock st ON st.item_id = i.item_id
       WHERE COALESCE(st.qty, 0) <= 0
       ORDER BY i.item_id DESC
       LIMIT 8`
    )
    .all() as Array<{ item_id: number; item_name: string; qty: number }>;

  return {
    today,
    todaySales: toMoneyString(todayFin.sales),
    todayDuesReceived: toMoneyString(todayFin.duesReceived),
    todayExpenses: toMoneyString(todayFin.costs),
    todaySalaries: toMoneyString(todayFin.salaries),
    todayProfit: toMoneyString(todayFin.profit),
    todayByStatus,
    todayMemoCount: memoCountRow.c,
    monthRange,
    monthSales: toMoneyString(monthFin.sales),
    monthExpenses: toMoneyString(monthFin.costs),
    monthSalaries: toMoneyString(monthFin.salaries),
    monthDuesReceived: toMoneyString(monthFin.duesReceived),
    monthProfit: toMoneyString(monthFin.profit),
    outstandingDuesTotal: toMoneyString(dueAgg.remaining),
    outstandingDuesCount: dueAgg.c,
    twelveMonthSeries,
    latestMemos: latestMemoRows.map((m) => ({
      memoId: m.memo_id,
      saleDate: m.sale_date,
      carName: m.car_name,
      customerMobile: m.customer_name,
      rowCount: m.row_count,
      totalPaid: toMoneyString(m.total_paid),
      statuses: (m.statuses ?? "").split(",").filter(Boolean),
    })),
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

export function globalSearch(db: DatabaseSync, rawQuery: string): GlobalSearchResult {
  const q = rawQuery.trim();
  if (!q) {
    return { memos: [], jobcards: [], staff: [], services: [], items: [] };
  }

  const memos = db
    .prepare(
      `SELECT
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
       LIMIT 6`
    )
    .all(q, q, q, q) as Array<{
    memo_id: number;
    sale_date: string;
    car_name: string;
    customer_name: string;
    car_reg: string;
    total_paid: number | string;
  }>;

  const jobcards = db
    .prepare(
      `SELECT order_id, COALESCE(order_date, '') AS order_date,
              COALESCE(customer_name, '') AS customer_name,
              COALESCE(vehicle, '') AS vehicle,
              COALESCE(reg, '') AS reg
       FROM main_jobcard
       WHERE CAST(order_id AS TEXT) LIKE '%' || ? || '%'
          OR COALESCE(customer_name, '') LIKE '%' || ? || '%'
          OR COALESCE(reg, '') LIKE '%' || ? || '%'
          OR COALESCE(customer_phone, '') LIKE '%' || ? || '%'
       ORDER BY order_id DESC
       LIMIT 5`
    )
    .all(q, q, q, q) as Array<{
    order_id: number;
    order_date: string;
    customer_name: string;
    vehicle: string;
    reg: string;
  }>;

  const staff = db
    .prepare(
      `SELECT stuff_id, COALESCE(stuff_name, '') AS stuff_name, COALESCE(stuff_mobile, '') AS stuff_mobile
       FROM main_stuff
       WHERE COALESCE(stuff_name, '') LIKE '%' || ? || '%'
          OR COALESCE(stuff_mobile, '') LIKE '%' || ? || '%'
       LIMIT 5`
    )
    .all(q, q) as Array<{ stuff_id: number; stuff_name: string; stuff_mobile: string }>;

  const services = db
    .prepare(
      `SELECT service_id, service_name, CAST(service_charge AS TEXT) AS service_charge
       FROM main_service
       WHERE service_name LIKE '%' || ? || '%'
       LIMIT 5`
    )
    .all(q) as Array<{ service_id: number; service_name: string; service_charge: string }>;

  const items = db
    .prepare(
      `SELECT i.item_id, i.item_name, COALESCE(st.qty, 0) AS qty
       FROM main_item i
       LEFT JOIN main_stock st ON st.item_id = i.item_id
       WHERE i.item_name LIKE '%' || ? || '%'
       LIMIT 5`
    )
    .all(q) as Array<{ item_id: number; item_name: string; qty: number }>;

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
