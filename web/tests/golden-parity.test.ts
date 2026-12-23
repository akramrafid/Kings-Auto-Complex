/**
 * Every number the old Django app showed, checked against this app on the same anonymized data
 * (golden/anon, see golden/README.md). Where an approved fix (docs/DECISIONS.md) changes a rule,
 * the test states the new rule next to the old number.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { Db } from "@/lib/db";
import { defaultSalaryPeriod, lastFullMonthRange } from "@/lib/dates";
import { toDecimal, type MoneyInput } from "@/lib/money";
import { createSaleMemo, deleteSale, getNextMemoId, listSalesAll, listSalesByService, listSalesRange, listSalesToday, type SaleListItem } from "@/server/sales";
import { collectDuePayment, listDues } from "@/server/dues";
import { createExpenses, listExpensesAll, listExpensesRange, listExpensesToday, type ExpenseRecord } from "@/server/expenses";
import { createSalaryPayment, getSalaryPeriodSummary, listSalaries, listStaffSalaryOverview } from "@/server/salary";
import { createCar, createItem, createService, createStaff, deleteCar, deleteItem, listCars, listItems, listServices, listStaff, updateCar, updateItem, updateService } from "@/server/catalog";
import { buyStock, listStocks, updateStockQty } from "@/server/stock";
import { createJobcard, getNextJobcardOrderId, listJobcards } from "@/server/jobcards";
import { getMonthlyStatement, getMonthToMonthStatement } from "@/server/reports";
import type { PaymentStatus } from "@/lib/constants";
import { copyOfAnonDb } from "./anon-db";

const GOLDEN = path.resolve(process.cwd(), process.env.GOLDEN_DIR ?? "../golden/anon");
const TODAY = "2026-12-17";
type Json = Record<string, unknown>;

const readJson = (kind: "read" | "write", name: string): Json =>
  JSON.parse(fs.readFileSync(path.join(GOLDEN, kind, `${name}.json`), "utf8")) as Json;
const ctx = (name: string): Json => readJson("read", name).context as Json;
const requestData = (name: string): Record<string, string> =>
  (readJson("read", name).request as { data: Record<string, string> }).data;
const money = (v: unknown): string => toDecimal(v as MoneyInput).toFixed(2);
/** The old app sometimes saved the word "None" into empty fields; this app shows those as blank. */
const text = (v: unknown): string => {
  const s = (v ?? "") as string;
  return s.trim().toLowerCase() === "none" ? "" : s;
};

describe("reports show the old app's numbers", () => {
  let db: Db;
  let close: () => Promise<void>;
  beforeAll(async () => { ({ db, close } = await copyOfAnonDb()); });
  afterAll(async () => { await close(); });

  it("numbers the next memo and job card the same", async () => {
    expect(await getNextMemoId(db)).toBe(ctx("sale_form").current_memo_id);
    expect(await getNextJobcardOrderId(db)).toBe(ctx("jobcard_form").order_id);
  });

  const oldSale = (r: Json) => ({
    saleId: r.sale_id, memoId: r.memo_id, saleDate: r.sale_date, mobile: text(r.customer_name), car: text(r.car_name),
    color: text(r.color), reg: text(r.car_reg), service: text((r.service as Json | null)?.service_name),
    staff: text((r.stuff as Json | null)?.stuff_name), paid: money(r.sale_total), status: r.payment_status,
  });
  const newSale = (r: SaleListItem) => ({
    saleId: r.saleId, memoId: r.memoId, saleDate: r.saleDate, mobile: r.customerMobile, car: r.carName, color: r.color,
    reg: r.carReg, service: r.serviceName, staff: r.staffName, paid: money(r.amountPaid), status: r.paymentStatus,
  });
  const range = (name: string) => ({ startDate: requestData(name).start_date!, endDate: requestData(name).end_date! });

  it.each([
    ["sales_today", () => listSalesToday(db, TODAY, 1)],
    ["sales_all_p1", () => listSalesAll(db, { page: 1 })],
    ["sales_all_p2", () => listSalesAll(db, { page: 2 })],
    ["sales_search_mobile", () => listSalesAll(db, { mobile: requestData("sales_search_mobile").mobile })],
    ["sales_search_registration", () => listSalesAll(db, { registration: requestData("sales_search_registration").registration })],
    ["sales_range_2026_10", () => listSalesRange(db, range("sales_range_2026_10"))],
    ["sales_range_2026_11", () => listSalesRange(db, range("sales_range_2026_11"))],
    ["sales_range_2026_12", () => listSalesRange(db, range("sales_range_2026_12"))],
  ])("%s: same rows, in the same order", async (name, list) => {
    const old = ctx(name).sales as { count: number; num_pages: number; rows: Json[] };
    const now = await list();
    expect(now.totalCount).toBe(old.count);
    expect(now.totalPages).toBe(old.num_pages);
    expect(now.items.map(newSale)).toEqual(old.rows.map(oldSale));
    const total = ctx(name).total_amount;
    if (total !== undefined) expect(money(now.totalAmount)).toBe(money(total));
  });

  it.each(["sales_by_service_2026_10", "sales_by_service_2026_11", "sales_by_service_2026_12"])("%s: same totals per service and day", async (name) => {
    const old = ctx(name).sales as Array<[string, { count: number; rows: Array<[string, string]> }, string]>;
    const now = await listSalesByService(db, range(name));
    expect(money(now.grandTotal)).toBe(money(ctx(name).grand_total));
    expect(now.groups.map((g) => g.serviceName).sort()).toEqual(old.map(([service]) => service).sort());
    for (const [service, days, total] of old) {
      const group = now.groups.find((g) => g.serviceName === service)!;
      expect(money(group.serviceTotal)).toBe(money(total));
      expect(group.days).toHaveLength(days.count); // the old page showed 20 days at a time
      const byDate = new Map(group.days.map((d) => [d.saleDate, money(d.total)]));
      for (const [date, dayTotal] of days.rows) expect(byDate.get(date)).toBe(money(dayTotal));
    }
  });

  it.each([
    ["costs_today", () => listExpensesToday(db, TODAY)],
    ["costs_range_2026_10", () => listExpensesRange(db, range("costs_range_2026_10"))],
    ["costs_range_2026_11", () => listExpensesRange(db, range("costs_range_2026_11"))],
    ["costs_range_2026_12", () => listExpensesRange(db, range("costs_range_2026_12"))],
    ["costs_all_p1", () => listExpensesAll(db, { page: 1 })],
    ["costs_search", () => listExpensesAll(db, { search: requestData("costs_search").search })],
  ])("%s: same expenses and total", async (name, list) => {
    const old = ctx(name).costs as { count: number; rows: Json[] };
    const now = await list();
    expect(now.totalCount).toBe(old.count);
    expect(now.items.map((r: ExpenseRecord) => [r.costId, r.costDate, r.costName, money(r.costAmount)])).toEqual(
      old.rows.map((r) => [r.cost_id, r.cost_date, text(r.cost_name), money(r.cost_amount)])
    );
    if (ctx(name).total_amount !== undefined) expect(money(now.totalAmount)).toBe(money(ctx(name).total_amount));
  });

  it.each([["dues", false], ["dues_pending", true]] as const)("%s: same dues", async (name, pendingOnly) => {
    const old = (ctx(name).dues as Json[]).map((d) => [d.due_id, d.memo_id_id, money(d.due_total), money(d.due_received)]);
    const now = (await listDues(db, { pendingOnly })).items.map((d) => [d.dueId, d.saleId, money(d.dueTotal), money(d.dueReceived)]);
    expect(now.sort()).toEqual(old.sort());
  });

  async function allSalaries(query?: string) {
    const first = await listSalaries(db, { query });
    const pages = await Promise.all(
      Array.from({ length: first.totalPages }, (_, i) => listSalaries(db, { query, page: i + 1 }).then((r) => r.items))
    );
    return { count: first.totalCount, items: pages.flat() };
  }

  it.each([["salary_list", undefined], ["salary_search", requestData("salary_search").q]])("%s: every payment is reachable", async (name, query) => {
    const old = (ctx(name).salaries as Json[]).map((s) => [s.salary_id, s.salary_date, s.stuff_id, money(s.total), Boolean(s.paid_status)]);
    const now = await allSalaries(query);
    expect(now.count).toBe(old.length);
    expect(now.items.map((s) => [s.salaryId, s.salaryDate, s.staffId, money(s.amount), s.paidStatus]).sort()).toEqual(old.sort());
  });

  it("salary reports: all 494 staff-period results match", async () => {
    const reports = readJson("read", "salary_reports") as Record<string, Record<string, { context: Json }>>;
    let checked = 0;
    for (const [staffId, periods] of Object.entries(reports)) {
      for (const [period, { context: old }] of Object.entries(periods)) {
        const now = (await getSalaryPeriodSummary(db, {
          staffId: Number(staffId),
          startDate: String(old.start_date),
          endDate: String(old.end_date),
        }))!;
        expect([period, money(now.monthlySalary), money(now.received), money(now.remaining), now.paidStatus]).toEqual([
          period, money(old.total), money(old.received), money(old.remaining), old.status]);
        if (period === "default") expect(defaultSalaryPeriod(TODAY)).toEqual({ startDate: old.start_date, endDate: old.end_date });
        checked += 1;
      }
    }
    expect(checked).toBe(494);
  });

  it("salary lookup on the pay screen matches", async () => {
    const { startDate, endDate } = defaultSalaryPeriod(TODAY);
    for (const [staffId, old] of Object.entries(readJson("read", "salary_info_json") as Record<string, Json>)) {
      const now = (await getSalaryPeriodSummary(db, { staffId: Number(staffId), startDate, endDate }))!;
      expect([money(now.monthlySalary), money(now.received), money(now.remaining), now.paidStatus]).toEqual([
        money(old.total), money(old.received), money(old.remaining), old.status]);
    }
  });

  it("catalog lists match; the 20 stock rows with no item are hidden (decision 10)", async () => {
    expect((await listServices(db, { includeArchived: true })).map((s) => [s.serviceId, s.serviceName, money(s.serviceCharge)]).sort()).toEqual(
      (ctx("service_list").services as Json[]).map((s) => [s.service_id, s.service_name, money(s.service_charge)]).sort());
    expect((await listStaff(db, { includeArchived: true })).map((s) => [s.staffId, s.staffName, s.fatherName, s.nid, s.address, s.mobile, money(s.monthlySalary), s.dutyDays, s.joinDate]).sort()).toEqual(
      (ctx("staff_list").stuffs as Json[]).map((s) => [s.stuff_id, text(s.stuff_name), text(s.stuff_father), text(s.stuff_nid), text(s.stuff_address), text(s.stuff_mobile), money(s.stuff_salary), s.duty_days, text(s.join_date)]).sort());
    expect((await listStaffSalaryOverview(db, defaultSalaryPeriod(TODAY))).map((s) => s.staffId).sort()).toEqual(
      (ctx("salary_view").stuffs as Json[]).map((s) => s.stuff_id).sort());
    const stock = await listStocks(db);
    expect(stock.items).toHaveLength(0);
    expect(stock.orphanCount).toBe((ctx("stock_list").stocks as Json[]).length);
    expect(await listItems(db)).toHaveLength((ctx("item_list").items as Json[]).length);
    expect(await listCars(db)).toHaveLength((ctx("car_list").cars as Json[]).length);
    expect(await listJobcards(db)).toHaveLength(((ctx("jobcard_list").jobcards ?? []) as Json[]).length);
  });

  const months = Array.from({ length: 12 }, (_, i) => `monthly_statement_2026_${String(i + 1).padStart(2, "0")}`);

  it.each([...months, "monthly_statement_default"])("%s: every day, total and today's split match", async (name) => {
    const old = ctx(name);
    const startDate = String(old.start_date), endDate = String(old.end_date);
    if (name === "monthly_statement_default") expect(lastFullMonthRange(TODAY)).toEqual({ startDate, endDate });
    const now = await getMonthlyStatement(db, { startDate, endDate, today: TODAY });
    expect(now.rows.map((r) => [r.date, money(r.saleTotal), money(r.costTotal), money(r.salaryTotal), money(r.dueReceivedTotal)])).toEqual(
      (old.statement as Array<[string, Json]>).map(([date, d]) => [date, money(d.sale_total), money(d.cost_total), money(d.salary_total), money(d.due_received_total)]));
    expect([now.grandSaleTotal, now.grandCostTotal, now.grandSalaryTotal, now.grandDueReceivedTotal, now.monthlyProfit].map(money)).toEqual(
      [old.grand_sale_total, old.grand_cost_total, old.grand_salary_total, old.grand_due_received_total, old.profit].map(money));
    // The old page showed "Today Profit 0.00" unless the range included today; this app always shows today's.
    expect(money(now.todayProfit)).toBe(money(ctx("monthly_statement_2026_12").today_profit));
    expect(now.todayByStatus).toEqual({
      unpaid: money(old.upd_total_today),
      cash: money(old.cash_total_today),
      bkash: money(old.bkash_total_today),
      card: money(old.card_total_today),
      nagad: money(old.nagad_total_today),
      account: "0.00",
      accountByHolder: { Rafsun: "0.00", Ikti: "0.00", Karim: "0.00", Hamid: "0.00" },
    });
  });

  it("month-to-month rows are calendar months (decision 8), so the grand total counts each day once", async () => {
    const now = await getMonthToMonthStatement(db, TODAY);
    const monthly = months.map((name) => money(ctx(name).profit));
    expect(now.rows.map((r) => money(r.profit))).toEqual(monthly);
    expect(money(now.grandProfit)).toBe(money(monthly.reduce((sum, p) => sum.plus(p), toDecimal(0))));
    // The old page ran each row to the 1st of the next month, so it counted every 1st twice.
    expect(money(now.grandProfit)).not.toBe(money(ctx("month_to_month").grand_profit));
  });
});

describe("saving a form leaves the same rows as the old app", () => {
  let db: Db;
  let close: () => Promise<void>;
  beforeEach(async () => { ({ db, close } = await copyOfAnonDb()); });
  afterEach(async () => { await close(); });

  const scenario = (name: string) => readJson("write", name) as {
    steps: Array<{ path: string; data: Record<string, string> }>;
    checkpoints: Array<{ changes: Record<string, { added: Json[]; removed: Json[]; changed: Json[] }> }>;
  };
  const added = (name: string, table: string, checkpoint = 0): Json[] => scenario(name).checkpoints[checkpoint]!.changes[table]?.added ?? [];
  const form = (name: string, urlPath: string) => scenario(name).steps.find((s) => s.path === urlPath)!.data;
  const all = (sql: string, ...params: Array<string | number>) => db.all<Json>(sql, ...params);
  /** Old code wrote NULL where a form box was missing; the old app shows NULL and "" the same way. */
  const blank = (rows: Json[]) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v ?? ""])));

  it("expenses", async () => {
    await createExpenses(db, { costDate: TODAY, rows: [{ costName: "Lunch", costAmount: 350 }, { costName: "Electric bill", costAmount: 4200 }, { costName: "", costAmount: 100 }] });
    expect((await all("SELECT * FROM main_cost ORDER BY cost_id DESC LIMIT 3")).reverse()).toEqual(added("expenses", "main_cost"));
  });

  it("sale memo: 1 unique memo per sale row; dues also cover the bKash shortfall (decision 3)", async () => {
    const f = form("memo_mixed", "/create_sale/");
    const rows = [1, 2, 3].map((n) => ({
      staffId: Number(f[`stuff${n}`]), customerMobile: f[`customer-name${n}`]!, carName: f[`car-name${n}`]!, color: f[`color${n}`]!,
      carReg: f[`car-registration${n}`]!, serviceId: Number(f[`service${n}`]), grossTotal: f[`total${n}`]!, discountPercent: 0,
      amountPaid: f[`paid-total${n}`]!, paymentStatus: f[`payment-status${n}`] as PaymentStatus,
    }));
    await createSaleMemo(db, { saleDate: f.sale_date!, rows });
    const oldSales = added("memo_mixed", "main_sale");
    const baseMemo = Number(oldSales[0]!.memo_id);
    const expectedSales = oldSales.map((row, idx) => ({ ...row, memo_id: baseMemo + idx }));
    expect((await all("SELECT * FROM main_sale ORDER BY sale_id DESC LIMIT 3")).reverse()).toEqual(expectedSales);
    const dues = (await all("SELECT memo_id_id, due_total, due_received, due_date FROM main_dues ORDER BY due_id DESC LIMIT 2")).reverse();
    expect(dues).toEqual([
      { memo_id_id: oldSales[1]!.sale_id, due_total: 200, due_received: 0, due_date: TODAY }, // 1000 billed, 800 paid by bKash: the old app lost this
      ...added("memo_mixed", "main_dues").map(({ memo_id_id, due_total, due_received, due_date }) => ({ memo_id_id, due_total, due_received, due_date })),
    ]);
  });

  it("collecting half a due updates the due exactly as before", async () => {
    const { data } = scenario("due_partial_collect").steps.find((s) => s.path.startsWith("/update_due/"))!;
    const [key, amount] = Object.entries(data)[0]!;
    const dueId = Number(key.split("-")[1]);
    expect((await collectDuePayment(db, { dueId, amount, today: TODAY })).ok).toBe(true);
    const [change] = scenario("due_partial_collect").checkpoints[0]!.changes.main_dues!.changed as Array<Record<string, [unknown, unknown]>>;
    const [row] = await all("SELECT due_received, due_received_date FROM main_dues WHERE due_id = ?", dueId);
    expect(row).toEqual({ due_received: change!.due_received![1], due_received_date: change!.due_received_date![1] });
  });

  it("services, staff and cars", async () => {
    await createService(db, { serviceName: "Ceramic coating", serviceCharge: 15000 });
    expect(await all("SELECT * FROM main_service ORDER BY service_id DESC LIMIT 1")).toEqual(added("service", "main_service"));
    const [edited] = scenario("service").checkpoints[1]!.changes.main_service!.changed as Array<{ pk: number; service_name: [string, string]; service_charge: [number, number] }>;
    await updateService(db, edited!.pk, { serviceName: edited!.service_name[1], serviceCharge: 999 });
    expect(await all("SELECT service_name, service_charge FROM main_service WHERE service_id = ?", edited!.pk)).toEqual([
      { service_name: edited!.service_name[1], service_charge: edited!.service_charge[1] }]);

    const s = form("staff", "/create_stuff/");
    await createStaff(db, { staffName: s.stuff_name!, joinDate: s.join_date!, fatherName: s.stuff_father!, nid: s.stuff_nid!, address: s.stuff_address!, mobile: s.stuff_mobile!, monthlySalary: s.stuff_salary!, dutyDays: Number(s.duty_days) });
    expect(await all("SELECT * FROM main_stuff ORDER BY stuff_id DESC LIMIT 1")).toEqual(added("staff", "main_stuff"));

    const carId = await createCar(db, { carName: "Axio", carColor: "white" });
    expect(await all("SELECT * FROM main_car WHERE car_id = ?", carId)).toEqual(added("car", "main_car"));
    await updateCar(db, carId, { carName: "Axio 2018", carColor: "pearl white" });
    expect(await all("SELECT car_name, car_color FROM main_car WHERE car_id = ?", carId)).toEqual([{ car_name: "Axio 2018", car_color: "pearl white" }]);
    await deleteCar(db, carId);
    expect(await all("SELECT * FROM main_car WHERE car_id = ?", carId)).toEqual([]);
  });

  it("items and stock: create, buy, set quantity, edit, delete", async () => {
    const itemId = await createItem(db, { itemName: "Engine Oil 4L", itemCost: 2800, itemCharge: 3400 });
    expect(await all("SELECT * FROM main_item WHERE item_id = ?", itemId)).toEqual(added("item_and_stock", "main_item"));
    expect(await all("SELECT * FROM main_stock WHERE item_id = ?", itemId)).toEqual(added("item_and_stock", "main_stock"));
    await buyStock(db, { itemId, quantity: 5 });
    const [stock] = (await all("SELECT stock_id, qty FROM main_stock WHERE item_id = ?", itemId)) as Array<{ stock_id: number; qty: number }>;
    const bought = scenario("item_and_stock").checkpoints[1]!.changes.main_stock!.changed[0] as { qty: [number, number] };
    expect(stock!.qty).toBe(bought.qty[1]);
    await updateStockQty(db, { stockId: stock!.stock_id, qty: 7 });
    await updateItem(db, itemId, { itemName: "Engine Oil 4L (synthetic)", itemCost: 3000, itemCharge: 3600 });
    expect(await all("SELECT s.qty, i.item_name, i.item_cost, i.item_charge FROM main_stock s JOIN main_item i USING (item_id) WHERE item_id = ?", itemId))
      .toEqual([{ qty: 7, item_name: "Engine Oil 4L (synthetic)", item_cost: 3000, item_charge: 3600 }]);
    await deleteItem(db, itemId);
    expect(await all("SELECT * FROM main_stock WHERE item_id = ?", itemId)).toEqual([]);
  });

  it("job card with its requests, diagnosis and materials", async () => {
    const f = form("jobcard", "/create_jobcard/");
    await createJobcard(db, {
      orderDate: f.date1!, customerName: f.name!, customerAddress: f.address!, customerPhone: f.phone!, chassis: f.chassisNo!,
      vehicle: f.vehicleName!, modelYear: f.modelYear!, model: f.model!, engine: f.engineNo!, reg: f.vehicleReg!,
      engineerName: f.engineerName!, technicianName: f.technicianname!,
      requests: [1, 2].map((n) => ({ slNo: n, request: f[`customerRequest_${n}`]!, category: f[`category_${n}`]!, charge: f[`laborCharge_${n}`]! })),
      diagnoses: [{ slNo: 1, diagnosisDetail: f.diagnosis_1!, refBy: "", diagnosedBy: "" }],
      materials: [{ slNo: 1, materialDescription: f.mat_des_1!, materialQty: f.mat_qty_1!, materialPrice: f.mat_price_1!, reqDescription: f.req_des_1!, reqQty: f.req_qty_1!, reqSign: f.mat_sign_1! }],
    });
    for (const table of ["main_jobcard", "main_customerrequest", "main_diagnosis", "main_issuedemand", "main_issuedemandengineer"]) {
      expect(blank(await all(`SELECT * FROM ${table}`))).toEqual(blank(added("jobcard", table)));
    }
  });

  it("salary payment stores the same row; paid status follows the salary period (decision 6)", async () => {
    const [old] = added("salary", "main_salary");
    const { startDate, endDate } = defaultSalaryPeriod(TODAY);
    await createSalaryPayment(db, { staffId: Number(old!.stuff_id), salaryDate: String(old!.salary_date), startDate, endDate, amount: Number(old!.total) });
    const [row] = await all("SELECT * FROM main_salary ORDER BY salary_id DESC LIMIT 1");
    expect({ ...row, paid_status: old!.paid_status }).toEqual(old);
  });

  it("deleting a sale removes the same sale and due", async () => {
    const { changes } = scenario("delete_sale_with_due").checkpoints[0]!;
    await deleteSale(db, Number(changes.main_sale!.removed[0]!.sale_id));
    for (const [table, key] of [["main_sale", "sale_id"], ["main_dues", "due_id"]] as const) {
      for (const row of changes[table]!.removed) expect(await all(`SELECT * FROM ${table} WHERE ${key} = ?`, Number(row[key]))).toEqual([]);
    }
  });
});
