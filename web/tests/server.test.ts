import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveDatePreset } from "@/lib/dates";
import { getDb, runTransaction } from "@/lib/db";
import { toDecimal } from "@/lib/money";
import { createCar, createItem, getCarById, getItemById, getServiceById, getStaffById, updateStaff } from "@/server/catalog";
import { createExpenses, deleteExpense, getExpenseById, updateExpense } from "@/server/expenses";
import { createJobcard, deleteJobcard, getJobcardDetail, listJobcards } from "@/server/jobcards";
import { getReportRangePref, saveReportRangePref } from "@/server/prefs";
import { getDashboardData, getMonthlyStatement, globalSearch } from "@/server/reports";
import { createSalaryPayment, deleteSalaryPayment, getSalaryById, getSalaryPeriodSummary } from "@/server/salary";
import { createSaleMemo, lookupVehicleByMobile } from "@/server/sales";
import { buyStock, deleteStock, getItemStockInfo, listStocks } from "@/server/stock";
import { copyOfAnonDb } from "./anon-db";

const TODAY = "2026-12-17";
const NONE = { startDate: "2000-01-01", endDate: "2000-01-31" };
type Json = Record<string, number | string>;
const oldPage = (name: string): Json =>
  JSON.parse(fs.readFileSync(path.resolve(process.cwd(), `../golden/anon/read/${name}.json`), "utf8")).context;

let db: DatabaseSync;
let file: string;
let close: () => void;
beforeEach(() => {
  ({ db, file, close } = copyOfAnonDb());
});
afterEach(() => close());

const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
const memo = (over: Partial<Parameters<typeof createSaleMemo>[1]["rows"][number]> = {}) =>
  createSaleMemo(db, {
    saleDate: TODAY,
    rows: [{ staffId: 7, customerMobile: "01712345678", carName: "Toyota Noah", color: "white", carReg: "Metro-Ga 11-0001", serviceId: 7, grossTotal: 500, discountPercent: 0, amountPaid: 500, paymentStatus: "cash", ...over }],
  });

describe("dashboard", () => {
  it("draws the same 12 months as the old app's statements", () => {
    const { twelveMonthSeries } = getDashboardData(db, TODAY);
    expect(twelveMonthSeries).toHaveLength(12);
    twelveMonthSeries.forEach((point, i) => {
      const old = oldPage(`monthly_statement_2026_${String(i + 1).padStart(2, "0")}`);
      expect([point.label, point.sales, point.costs, point.salaries, point.duesReceived, point.profit]).toEqual([
        point.label,
        ...[old.grand_sale_total, old.grand_cost_total, old.grand_salary_total, old.grand_due_received_total, old.profit].map(Number),
      ]);
    });
  });

  it("agrees with the statement for today and this month, and with the dues list", () => {
    memo();
    memo({ amountPaid: 0, paymentStatus: "unpaid", carName: "Toyota Axio" });
    const d = getDashboardData(db, TODAY);
    const day = getMonthlyStatement(db, { startDate: TODAY, endDate: TODAY, today: TODAY });
    const month = getMonthlyStatement(db, { startDate: "2026-12-01", endDate: TODAY, today: TODAY });
    expect([d.todaySales, d.todayExpenses, d.todayProfit]).toEqual([day.grandSaleTotal, day.grandCostTotal, day.profit]);
    expect([d.monthSales, d.monthExpenses, d.monthProfit]).toEqual([month.grandSaleTotal, month.grandCostTotal, month.profit]);
    const before = toDecimal("1000"); // the three old dues (docs/FEATURE_INVENTORY.md, appendix A)
    expect([d.outstandingDuesCount, d.outstandingDuesTotal]).toEqual([4, before.plus(500).toFixed(2)]);
    expect(d.latestMemos[0]).toMatchObject({ memoId: 1432, carName: "Toyota Axio", statuses: ["unpaid"] });
    expect(d.latestMemos).toHaveLength(8);
  });

  it("lists items that ran out, and the newest job cards", () => {
    const itemId = createItem(db, { itemName: "Oil filter", itemCost: 300, itemCharge: 450 });
    createJobcard(db, { orderId: 1, orderDate: TODAY, customerName: "Karim", requests: [], diagnoses: [], materials: [] } as never);
    let d = getDashboardData(db, TODAY);
    expect(d.zeroStockItems).toEqual([{ itemId, itemName: "Oil filter", qty: 0 }]);
    expect(d.latestJobcards[0]).toMatchObject({ orderId: 1, customerName: "Karim" });
    buyStock(db, itemId, 5);
    d = getDashboardData(db, TODAY);
    expect(d.zeroStockItems).toEqual([]);
  });
});

it("finds memos, staff, services and items from one search box", () => {
  memo();
  createItem(db, { itemName: "Washer fluid", itemCost: 100, itemCharge: 150 });
  expect(globalSearch(db, "1431").memos[0]).toMatchObject({ memoId: 1431, totalPaid: "500.00" });
  expect(globalSearch(db, "11-0001").memos[0]?.carReg).toBe("Metro-Ga 11-0001");
  expect(globalSearch(db, "Sumon").staff[0]?.staffId).toBe(7);
  const wash = globalSearch(db, "wash");
  expect(wash.services.length).toBeGreaterThan(0);
  expect(wash.items[0]?.itemName).toBe("Washer fluid");
  expect(globalSearch(db, "  ")).toEqual({ memos: [], jobcards: [], staff: [], services: [], items: [] });
  expect(globalSearch(db, "'; DROP TABLE main_sale; --").memos).toEqual([]);
  expect(count("main_sale")).toBeGreaterThan(0);
});

it("recognises a returning customer by the full mobile only", () => {
  memo();
  memo({ carName: "Toyota Axio", color: "black", carReg: "" });
  expect(lookupVehicleByMobile(db, "01712345678")).toMatchObject({ carName: "Toyota Axio", color: "black", lastVisitDate: TODAY });
  expect(lookupVehicleByMobile(db, "01")).toBeNull(); // "not entered", on almost every old sale
  expect(lookupVehicleByMobile(db, "01999999999")).toBeNull();
});

it("reads and edits one staff member, service, item and car", () => {
  const staff = getStaffById(db, 7)!;
  updateStaff(db, 7, { ...staff, staffName: "Sumon S.", monthlySalary: 13000 } as never);
  expect(getStaffById(db, 7)).toMatchObject({ staffName: "Sumon S.", monthlySalary: "13000.00", address: staff.address });
  expect(getServiceById(db, 7)?.serviceName).toBe("Full Wash (Sedan)");
  expect(getItemById(db, createItem(db, { itemName: "Fuse", itemCost: 10, itemCharge: 20 }))?.itemName).toBe("Fuse");
  expect(getCarById(db, createCar(db, { carName: "Noah", carColor: "white" }))?.carColor).toBe("white");
  expect([getStaffById(db, 999), getServiceById(db, 999), getItemById(db, 999), getCarById(db, 999)]).toEqual([null, null, null, null]);
});

it("edits and deletes an expense without touching its date", () => {
  const [id = 0] = createExpenses(db, { costDate: TODAY, rows: [{ costName: "Tea", costAmount: 120 }] });
  updateExpense(db, id, { costName: "Tea and snacks", costAmount: 150 });
  expect(getExpenseById(db, id)).toMatchObject({ costName: "Tea and snacks", costAmount: "150.00", costDate: TODAY });
  deleteExpense(db, id);
  expect(getExpenseById(db, id)).toBeNull();
});

it("gives the money back to the period when a salary payment is deleted", () => {
  const period = { staffId: 7, startDate: "2026-12-15", endDate: "2027-01-14" };
  const { salaryId } = createSalaryPayment(db, { ...period, salaryDate: TODAY, amount: 5000 });
  expect(getSalaryById(db, salaryId)?.amount).toBe("5000.00");
  expect(getSalaryPeriodSummary(db, period.staffId, period.startDate, period.endDate)?.remaining).toBe("4000.00");
  deleteSalaryPayment(db, salaryId);
  expect(getSalaryById(db, salaryId)).toBeNull();
  expect(getSalaryPeriodSummary(db, period.staffId, period.startDate, period.endDate)?.remaining).toBe("9000.00");
});

it("deletes a job card with all its rows", () => {
  const tables = ["main_jobcard", "main_customerrequest", "main_diagnosis", "main_issuedemand", "main_issuedemandengineer"];
  createJobcard(db, {
    orderId: 1, orderDate: TODAY, customerName: "Karim", engineerName: "Rafiq", technicianName: "Sohel",
    requests: [{ slNo: 1, request: "AC not cooling", category: "AC", charge: "1500" }],
    diagnoses: [{ slNo: 1, diagnosisDetail: "Clutch worn" }],
    materials: [{ slNo: 1, materialDescription: "AC gas", materialQty: "1", materialPrice: "2500" }],
  } as never);
  expect(tables.map(count)).toEqual([1, 1, 1, 1, 1]);
  expect(listJobcards(db, "karim")).toHaveLength(1);
  deleteJobcard(db, 1);
  expect(getJobcardDetail(db, 1)).toBeNull();
  expect(tables.map(count)).toEqual([0, 0, 0, 0, 0]);
});

it("shows an item's live quantity, and forgets it when the stock row is deleted", () => {
  const itemId = createItem(db, { itemName: "Oil filter", itemCost: 300, itemCharge: 450 });
  buyStock(db, itemId, 5);
  expect(getItemStockInfo(db, itemId)).toMatchObject({ qty: 5, itemCost: "300.00", itemCharge: "450.00" });
  deleteStock(db, listStocks(db, { search: "Oil" })[0]!.stockId);
  expect(getItemStockInfo(db, itemId)?.qty).toBe(0);
  expect(getItemStockInfo(db, 999)).toBeNull();
});

it("remembers a report's dates for 14 days, and never a backwards range", () => {
  saveReportRangePref(db, "sales_range", "2026-11-01", "2026-11-30");
  saveReportRangePref(db, "sales_range", "2026-12-31", "2026-12-01"); // ignored
  expect(getReportRangePref(db, "sales_range", NONE)).toEqual({ startDate: "2026-11-01", endDate: "2026-11-30" });
  expect(getReportRangePref(db, "expenses_range", NONE)).toEqual(NONE); // each report has its own
  db.exec("UPDATE app_report_prefs SET updated_at = datetime('now', '-15 days')");
  expect(getReportRangePref(db, "sales_range", NONE)).toEqual(NONE);
});

it("fills the date buttons", () => {
  expect(resolveDatePreset("today", TODAY)).toEqual({ startDate: TODAY, endDate: TODAY });
  expect(resolveDatePreset("this-month", TODAY)).toEqual({ startDate: "2026-12-01", endDate: TODAY });
  expect(resolveDatePreset("last-month", "2026-01-05")).toEqual({ startDate: "2025-12-01", endDate: "2025-12-31" });
  expect(resolveDatePreset("salary-period", TODAY)).toEqual({ startDate: "2026-12-15", endDate: "2027-01-14" });
});

it("undoes a half-finished save, and refuses to start on a missing database", () => {
  const before = count("main_cost");
  expect(() =>
    runTransaction(db, () => {
      createExpense();
      throw new Error("stopped halfway");
    })
  ).toThrow("stopped halfway");
  expect(count("main_cost")).toBe(before);
  function createExpense() {
    db.prepare("INSERT INTO main_cost (cost_date, cost_name, cost_amount) VALUES (?, 'Half', 1)").run(TODAY);
  }
  const previous = process.env.DATABASE_PATH;
  process.env.DATABASE_PATH = `${file}.missing`;
  expect(() => getDb()).toThrow("SQLite database not found");
  process.env.DATABASE_PATH = previous;
});
