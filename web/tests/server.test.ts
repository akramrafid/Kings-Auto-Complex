import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSalaryPeriod, resolveDatePreset, resolveDateRangeParams } from "@/lib/dates";
import { getDb, runTransaction, type Db } from "@/lib/db";
import { toDecimal } from "@/lib/money";
import { createCar, createItem, createStaff, deleteStaffSafe, getCarById, getItemById, getServiceById, getStaffById, updateStaff } from "@/server/catalog";
import { collectDuePayment } from "@/server/dues";
import { createExpenses, deleteExpense, getExpenseById, updateExpense } from "@/server/expenses";
import { createJobcard, deleteJobcard, getJobcardDetail, listJobcards } from "@/server/jobcards";
import { getReportRangePref, saveReportRangePref } from "@/server/prefs";
import { getDashboardData, getMonthlyStatement, globalSearch } from "@/server/reports";
import { createSalaryPayment, deleteSalaryPayment, getSalaryById, getSalaryPeriodSummary } from "@/server/salary";
import { createSaleMemo, deleteSale, listSalesRange, listSalesToday, lookupVehicleByMobile } from "@/server/sales";
import { buyStock, deleteStock, getItemStockInfo, listStocks } from "@/server/stock";
import { copyOfAnonDb } from "./anon-db";

const TODAY = "2026-12-17";
const NONE = { startDate: "2000-01-01", endDate: "2000-01-31" };
type Json = Record<string, number | string>;
const oldPage = (name: string): Json =>
  JSON.parse(fs.readFileSync(path.resolve(process.cwd(), `../golden/anon/read/${name}.json`), "utf8")).context;

let db: Db;
let file: string;
let close: () => Promise<void>;
beforeEach(async () => {
  ({ db, file, close } = await copyOfAnonDb());
  vi.stubEnv("TURSO_DATABASE_URL", "");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await close();
});

const count = async (table: string) => ((await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM ${table}`))?.c ?? 0);
const memo = (over: Partial<Parameters<typeof createSaleMemo>[1]["rows"][number]> = {}) =>
  createSaleMemo(db, {
    saleDate: TODAY,
    rows: [{ staffId: 7, customerMobile: "01712345678", carName: "Toyota Noah", color: "white", carReg: "Metro-Ga 11-0001", serviceId: 7, grossTotal: 500, discountPercent: 0, amountPaid: 500, paymentStatus: "cash", ...over }],
  });

describe("dashboard", () => {
  it("draws the same 12 months as the old app's statements", async () => {
    const { twelveMonthSeries } = await getDashboardData(db, TODAY);
    expect(twelveMonthSeries).toHaveLength(12);
    twelveMonthSeries.forEach((point, i) => {
      const old = oldPage(`monthly_statement_2026_${String(i + 1).padStart(2, "0")}`);
      expect([point.label, point.sales, point.costs, point.salaries, point.duesReceived, point.profit]).toEqual([
        point.label,
        ...[old.grand_sale_total, old.grand_cost_total, old.grand_salary_total, old.grand_due_received_total, old.profit].map(Number),
      ]);
    });
  });

  it("agrees with the statement for today and this month, and with the dues list", async () => {
    const before = await getDashboardData(db, TODAY);
    await memo();
    const { memoId } = await memo({ amountPaid: 0, paymentStatus: "unpaid", carName: "Toyota Axio" });
    const d = await getDashboardData(db, TODAY);
    const day = await getMonthlyStatement(db, { startDate: TODAY, endDate: TODAY, today: TODAY });
    const month = await getMonthlyStatement(db, { startDate: "2026-12-01", endDate: TODAY, today: TODAY });
    expect([d.todaySales, d.todayExpenses, d.todayProfit]).toEqual([day.grandSaleTotal, day.grandCostTotal, day.monthlyProfit]);
    expect([d.monthSales, d.monthExpenses, d.monthProfit]).toEqual([month.grandSaleTotal, month.grandCostTotal, month.monthlyProfit]);
    expect(d.outstandingDuesCount).toBe(before.outstandingDuesCount + 1);
    expect(d.outstandingDuesTotal).toBe(toDecimal(before.outstandingDuesTotal).plus(500).toFixed(2));
    expect(d.latestMemos[0]).toMatchObject({ memoId, carName: "Toyota Axio", statuses: ["unpaid"] });
    expect(d.latestMemos).toHaveLength(8);
  });

  it("lists items that ran out, and the newest job cards", async () => {
    const itemId = await createItem(db, { itemName: "Oil filter", itemCost: 300, itemCharge: 450 });
    await createJobcard(db, {
      orderId: 1,
      orderDate: TODAY,
      customerName: "Karim",
      customerAddress: "",
      customerPhone: "",
      chassis: "",
      vehicle: "",
      modelYear: "",
      model: "",
      engine: "",
      reg: "",
      engineerName: "",
      technicianName: "",
      requests: [],
      diagnoses: [],
      materials: [],
    });
    let d = await getDashboardData(db, TODAY);
    expect(d.zeroStockItems).toEqual([{ itemId, itemName: "Oil filter", qty: 0 }]);
    expect(d.latestJobcards[0]).toMatchObject({ orderId: 1, customerName: "Karim" });
    await buyStock(db, { itemId, quantity: 5 });
    d = await getDashboardData(db, TODAY);
    expect(d.zeroStockItems).toEqual([]);
  });
});

it("finds memos, staff, services and items from one search box", async () => {
  const { memoId } = await memo();
  await createItem(db, { itemName: "Washer fluid", itemCost: 100, itemCharge: 150 });
  expect((await globalSearch(db, String(memoId))).memos[0]).toMatchObject({ memoId, totalPaid: "500.00" });
  expect((await globalSearch(db, "11-0001")).memos[0]?.carReg).toBe("Metro-Ga 11-0001");
  expect((await globalSearch(db, "Sumon")).staff[0]?.staffId).toBe(7);
  const wash = await globalSearch(db, "wash");
  expect(wash.services.length).toBeGreaterThan(0);
  expect(wash.items[0]?.itemName).toBe("Washer fluid");
  expect(await globalSearch(db, "  ")).toEqual({ memos: [], jobcards: [], staff: [], services: [], items: [] });
  expect((await globalSearch(db, "'; DROP TABLE main_sale; --")).memos).toEqual([]);
  expect(await count("main_sale")).toBeGreaterThan(0);
});

it("takes a deleted sale's due payments out of the statement, without help from the database", async () => {
  const day = { startDate: TODAY, endDate: TODAY, today: TODAY };
  const before = await getMonthlyStatement(db, day);
  const sale = await memo({ amountPaid: 0, paymentStatus: "unpaid" });
  await collectDuePayment(db, { dueId: sale.dueIds[0]!, amount: 200, today: TODAY });
  expect((await getMonthlyStatement(db, day)).grandDueReceivedTotal).toBe("200.00");
  if (!db.isRemote) await db.exec("PRAGMA foreign_keys = OFF"); // online, that setting isn't ours to choose
  await deleteSale(db, sale.saleIds[0]!);
  expect(await count("app_due_payment")).toBe(0);
  expect(await getMonthlyStatement(db, day)).toEqual(before);
});

it("recognises a returning customer by the full mobile only", async () => {
  await memo();
  await memo({ carName: "Toyota Axio", color: "black", carReg: "" });
  expect(await lookupVehicleByMobile(db, "01712345678")).toMatchObject({ carName: "Toyota Axio", color: "black", lastVisitDate: TODAY });
  expect(await lookupVehicleByMobile(db, "01")).toBeNull(); // "not entered", on almost every old sale
  expect(await lookupVehicleByMobile(db, "01999999999")).toBeNull();
});

it("reads and edits one staff member, service, item and car", async () => {
  const staff = (await getStaffById(db, 7))!;
  await updateStaff(db, 7, { ...staff, staffName: "Sumon S.", monthlySalary: 13000 });
  const updated = await getStaffById(db, 7);
  expect(updated).toMatchObject({ staffName: "Sumon S.", address: staff.address });
  expect(toDecimal(updated?.monthlySalary ?? 0).toFixed(2)).toBe("13000.00");
  expect((await getServiceById(db, 7))?.serviceName).toBe("Full Wash (Sedan)");
  expect((await getItemById(db, await createItem(db, { itemName: "Fuse", itemCost: 10, itemCharge: 20 })))?.itemName).toBe("Fuse");
  expect((await getCarById(db, await createCar(db, { carName: "Noah", carColor: "white" })))?.carColor).toBe("white");
  expect(await Promise.all([getStaffById(db, 999), getServiceById(db, 999), getItemById(db, 999), getCarById(db, 999)])).toEqual([null, null, null, null]);
});

it("edits and deletes an expense without touching its date", async () => {
  const [id = 0] = await createExpenses(db, { costDate: TODAY, rows: [{ costName: "Tea", costAmount: 120 }] });
  await updateExpense(db, id, { costName: "Tea and snacks", costAmount: 150 });
  expect(await getExpenseById(db, id)).toMatchObject({ costName: "Tea and snacks", costAmount: "150.00", costDate: TODAY });
  await deleteExpense(db, id);
  expect(await getExpenseById(db, id)).toBeNull();
});

it("gives the money back to the period when a salary payment is deleted", async () => {
  const staffId = await createStaff(db, { staffName: "Night Guard", monthlySalary: 9000, address: "Agrabad", joinDate: TODAY, fatherName: "", nid: "", mobile: "", dutyDays: 30 });
  const period = { staffId, startDate: "2026-12-15", endDate: "2027-01-14" };
  const { salaryId } = await createSalaryPayment(db, { ...period, salaryDate: TODAY, amount: 5000 });
  expect((await getSalaryById(db, salaryId))?.amount).toBe("5000.00");
  expect((await getSalaryPeriodSummary(db, period))?.remaining).toBe("4000.00");
  await deleteSalaryPayment(db, salaryId);
  expect(await getSalaryById(db, salaryId)).toBeNull();
  expect((await getSalaryPeriodSummary(db, period))?.remaining).toBe("9000.00");
});

it("deletes a job card with all its rows", async () => {
  const tables = ["main_jobcard", "main_customerrequest", "main_diagnosis", "main_issuedemand", "main_issuedemandengineer"];
  await createJobcard(db, {
    orderId: 1,
    orderDate: TODAY,
    customerName: "Karim",
    customerAddress: "",
    customerPhone: "",
    chassis: "",
    vehicle: "",
    modelYear: "",
    model: "",
    engine: "",
    reg: "",
    engineerName: "Rafiq",
    technicianName: "Sohel",
    requests: [{ slNo: 1, request: "AC not cooling", category: "AC", charge: "1500" }],
    diagnoses: [{ slNo: 1, diagnosisDetail: "Clutch worn" }],
    materials: [{ slNo: 1, materialDescription: "AC gas", materialQty: "1", materialPrice: "2500", reqDescription: "", reqQty: "", reqSign: "" }],
  });
  expect(await Promise.all(tables.map(count))).toEqual([1, 1, 1, 1, 1]);
  expect(await listJobcards(db, "karim")).toHaveLength(1);
  await deleteJobcard(db, 1);
  expect(await getJobcardDetail(db, 1)).toBeNull();
  expect(await Promise.all(tables.map(count))).toEqual([0, 0, 0, 0, 0]);
});

it("shows an item's live quantity, and forgets it when the stock row is deleted", async () => {
  const itemId = await createItem(db, { itemName: "Oil filter", itemCost: 300, itemCharge: 450 });
  await buyStock(db, { itemId, quantity: 5 });
  expect(await getItemStockInfo(db, itemId)).toMatchObject({ qty: 5, itemCost: "300.00", itemCharge: "450.00" });
  const stockList = await listStocks(db, { search: "Oil" });
  await deleteStock(db, stockList.items[0]!.stockId);
  expect((await getItemStockInfo(db, itemId))?.qty).toBe(0);
  expect(await getItemStockInfo(db, 999)).toBeNull();
});

it("remembers a report's dates for 14 days, and never a backwards range", async () => {
  await saveReportRangePref(db, "sales_range", "2026-11-01", "2026-11-30");
  await saveReportRangePref(db, "sales_range", "2026-12-31", "2026-12-01"); // ignored
  expect(await getReportRangePref(db, "sales_range", NONE)).toEqual({ startDate: "2026-11-01", endDate: "2026-11-30" });
  expect(await getReportRangePref(db, "expenses_range", NONE)).toEqual(NONE); // each report has its own
  await db.exec("UPDATE app_report_prefs SET updated_at = datetime('now', '-15 days')");
  expect(await getReportRangePref(db, "sales_range", NONE)).toEqual(NONE);
});

it("fills the date buttons and computes the active 15th-14th payroll cycle on days 1-14 and 15-31", () => {
  expect(resolveDatePreset("today", TODAY)).toEqual({ startDate: TODAY, endDate: TODAY });
  expect(resolveDatePreset("this-month", TODAY)).toEqual({ startDate: "2026-12-01", endDate: TODAY });
  expect(resolveDatePreset("last-month", "2026-01-05")).toEqual({ startDate: "2025-12-01", endDate: "2025-12-31" });
  expect(resolveDatePreset("salary-period", TODAY)).toEqual({ startDate: "2026-12-15", endDate: "2027-01-14" });
  expect(defaultSalaryPeriod("2026-04-01")).toEqual({ startDate: "2026-03-15", endDate: "2026-04-14" });
  expect(defaultSalaryPeriod("2026-04-14")).toEqual({ startDate: "2026-03-15", endDate: "2026-04-14" });
  expect(defaultSalaryPeriod("2026-04-15")).toEqual({ startDate: "2026-04-15", endDate: "2026-05-14" });
  expect(defaultSalaryPeriod("2026-01-05")).toEqual({ startDate: "2025-12-15", endDate: "2026-01-14" });
  expect(resolveDateRangeParams({ start: "2026-12-10" }, { startDate: "2026-11-01", endDate: "2026-11-30" })).toEqual({
    startDate: "2026-12-10",
    endDate: "2026-12-10",
  });
});

it("preserves prior legacy due collections when collecting remaining balance on a pre-migration due", async () => {
  const saved = await createSaleMemo(db, {
    saleDate: "2026-10-10",
    rows: [
      {
        staffId: 7,
        customerMobile: "01712345678",
        carName: "Legacy Due Car",
        color: "white",
        carReg: "",
        serviceId: 7,
        grossTotal: 1000,
        discountPercent: 0,
        amountPaid: 0,
        paymentStatus: "unpaid",
      },
    ],
  });
  const dueId = saved.dueIds[0]!;
  // Simulate pre-migration partial payment recorded directly on main_dues (zero app_due_payment rows)
  await db.run(
    "UPDATE main_dues SET due_date = '2026-10-10', due_received = 400, due_received_date = '2026-10-15' WHERE due_id = ?",
    dueId
  );
  const octBefore = await getMonthlyStatement(db, { startDate: "2026-10-01", endDate: "2026-10-31", today: TODAY });

  const res = await collectDuePayment(db, { dueId, amount: 600, today: "2026-12-20" });
  expect(res.ok).toBe(true);

  const octAfter = await getMonthlyStatement(db, { startDate: "2026-10-01", endDate: "2026-10-31", today: TODAY });
  const decAfter = await getMonthlyStatement(db, { startDate: "2026-12-01", endDate: "2026-12-31", today: TODAY });
  // October retains its historical ৳400 collection instead of losing it
  expect(octAfter.grandDueReceivedTotal).toBe(octBefore.grandDueReceivedTotal);
  expect(toDecimal(decAfter.grandDueReceivedTotal).gte(600)).toBe(true);
});

it("assigns multiple co-staff to a single service row without doubling revenue and protects co-staff from deletion", async () => {
  const helperId = await createStaff(db, {
    joinDate: TODAY,
    staffName: "Helper Rafiq",
    fatherName: "",
    nid: "",
    address: "",
    mobile: "01811223344",
    monthlySalary: 12000,
    dutyDays: 30,
  });

  const saved = await memo({
    staffId: 7,
    staffIds: [7, 8, helperId, 8], // duplicate 8 must deduplicate cleanly
    carName: "Multi-Staff Crown",
    grossTotal: 2500,
    amountPaid: 2500,
    paymentStatus: "bkash",
  });
  expect(saved.saleIds).toHaveLength(1);
  expect(saved.grandPaid).toBe("2500.00");

  const todaySales = await listSalesToday(db, TODAY);
  const row = todaySales.items.find((s) => s.saleId === saved.saleIds[0]);
  expect(row).toBeDefined();
  expect(row!.amountPaid).toBe("2500.00");
  expect(row!.staffIds).toEqual([7, 8, helperId]);
  expect(row!.staffName).toBe("Sumon Sarkar, Fahim Chowdhury, Helper Rafiq");

  const rangeSales = await listSalesRange(db, { startDate: TODAY, endDate: TODAY });
  const rangeRow = rangeSales.items.find((s) => s.saleId === saved.saleIds[0]);
  expect(rangeRow?.staffName).toBe("Sumon Sarkar, Fahim Chowdhury, Helper Rafiq");

  // Co-staff (even without primary main_sale.stuff_id) cannot be hard-deleted while linked
  const blocked = await deleteStaffSafe(db, helperId);
  expect(blocked.ok).toBe(false);

  // Deleting the sale cleans up app_sale_staff and allows deleting the unused helper
  await deleteSale(db, saved.saleIds[0]!);
  const allowed = await deleteStaffSafe(db, helperId);
  expect(allowed.ok).toBe(true);
});

it("undoes a half-finished save, and refuses to start on a missing database", async () => {
  const before = await count("main_cost");
  await expect(
    runTransaction(db, async (tx) => {
      await tx.run("INSERT INTO main_cost (cost_date, cost_name, cost_amount) VALUES (?, 'Half', 1)", TODAY);
      throw new Error("stopped halfway");
    })
  ).rejects.toThrow("stopped halfway");
  expect(await count("main_cost")).toBe(before);

  const previous = process.env.DATABASE_PATH;
  process.env.DATABASE_PATH = `${file}.missing`;
  await expect(getDb()).rejects.toThrow("SQLite database not found");
  process.env.DATABASE_PATH = previous;
});
