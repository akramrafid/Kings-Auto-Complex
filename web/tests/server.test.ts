import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSalaryPeriod, resolveDatePreset, resolveDateRangeParams } from "@/lib/dates";
import { getDb, runTransaction, type Db } from "@/lib/db";
import { toDecimal } from "@/lib/money";
import { createCar, createItem, createService, createStaff, deleteServiceSafe, deleteStaffSafe, getCarById, getItemById, getServiceById, getStaffById, updateStaff } from "@/server/catalog";
import { collectDuePayment, listDueCollectionsForDate, listDues, updateDueBillImage } from "@/server/dues";
import { createExpenses, deleteExpense, getExpenseById, listExpensesRange, updateExpense, upsertLiveExpenseRow } from "@/server/expenses";
import { createJobcard, deleteJobcard, getJobcardDetail, listJobcards } from "@/server/jobcards";
import { getReportRangePref, saveReportRangePref } from "@/server/prefs";
import { getDashboardData, getMonthlyStatement, getStaffWiseReport, getTodayPaymentBreakdown, globalSearch } from "@/server/reports";
import { createSalaryPayment, deleteSalaryPayment, getSalaryById, getSalaryPeriodSummary } from "@/server/salary";
import { createSaleMemo, deleteSale, listRemovedSales, listSalesByService, listSalesRange, listSalesToday, lookupVehicleByMobile, removeCounterRowAndLog, upsertLiveSaleRow } from "@/server/sales";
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
    rows: [{ staffId: 7, customerMobile: "01712345678", carName: "Toyota Noah", color: "white", carReg: "Metro-Ga 11-0001", serviceId: 7, grossTotal: 500, discountAmount: 0, amountPaid: 500, paymentStatus: "cash", ...over }],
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

  it("adds up this month's discounts in taka", async () => {
    const december = async () => (await getDashboardData(db, TODAY)).twelveMonthSeries.at(-1)!;
    const before = await december();
    await memo({ discountAmount: 50, amountPaid: 450 });
    await memo({ discountAmount: 25.5, amountPaid: 0, paymentStatus: "unpaid" }); // given on a due bill too
    const after = await december();
    expect(after.discounts - before.discounts).toBeCloseTo(75.5);
    expect(after.sales - before.sales).toBeCloseTo(450);
  });

  it("lists each payment received on a due, without counting it as a sale", async () => {
    const { memoId } = await memo({ amountPaid: 0, paymentStatus: "unpaid", carName: "Toyota Axio" });
    const due = (await listDues(db)).items.find((item) => item.memoId === memoId)!;
    const before = await getDashboardData(db, TODAY);
    await collectDuePayment(db, { dueId: due.dueId, amount: 200, today: TODAY, paymentMethod: "bkash" });
    await collectDuePayment(db, { dueId: due.dueId, amount: 300, today: TODAY, paymentMethod: "cash" });
    const d = await getDashboardData(db, TODAY);
    expect(d.latestDueCollections.slice(0, 2)).toMatchObject([
      { memoId, carName: "Toyota Axio", amount: "300.00", paymentMethod: "cash", remainingAfter: "0.00" },
      { memoId, carName: "Toyota Axio", amount: "200.00", paymentMethod: "bkash", remainingAfter: "300.00" },
    ]);
    const year = await listDueCollectionsForDate(db, "2026-01-01", TODAY); // as on the Sales Ledger's date range
    expect(year.items.slice(0, 2)).toEqual(d.latestDueCollections.slice(0, 2));
    expect((await listDueCollectionsForDate(db, "2026-01-01", "2026-01-02")).items).toEqual([]);
    expect(d.todaySales).toBe(before.todaySales);
    // The Dashboard's payment mix is all money received: sales and dues
    const more = (key: "cash" | "bkash") => Number(d.todayByStatus[key]) - Number(before.todayByStatus[key]);
    expect([more("bkash"), more("cash")]).toEqual([200, 300]);
    expect(d.latestMemos).toEqual(before.latestMemos);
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
        discountAmount: 0,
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

it("saves multiple services and co-staff on a single car row, allocates By Service proportionally, lists all services in dues, and protects secondary services from deletion", async () => {
  const topcoatId = await createService(db, {
    serviceName: "Ceramic Topcoat",
    serviceCharge: 1200,
  });

  const cleanDate = "2026-12-29";
  const saved = await createSaleMemo(db, {
    saleDate: cleanDate,
    rows: [
      {
        staffId: 7,
        staffIds: [7, 8],
        customerMobile: "01799887766",
        carName: "Toyota Verosa",
        color: "black",
        carReg: "Metro-Ga 22-3344",
        serviceId: 7, // Full Wash (Sedan) ৳500
        serviceIds: [7, 11, topcoatId, 11], // ৳500 + ৳300 + ৳1200 = ৳2000 (duplicate 11 dedupes)
        grossTotal: 2000,
        discountAmount: 0,
        amountPaid: 1000,
        paymentStatus: "cash",
      },
    ],
  });

  // Stored as 1 single car row with ৳1000 paid and ৳1000 due
  expect(saved.saleIds).toHaveLength(1);
  expect(saved.dueIds).toHaveLength(1);
  expect(saved.grandPaid).toBe("1000.00");
  expect(saved.grandDue).toBe("1000.00");

  // Ledger lists all services and all co-staff on that single row without tripling revenue
  const rangeSales = await listSalesRange(db, { startDate: cleanDate, endDate: cleanDate });
  expect(rangeSales.items).toHaveLength(1);
  expect(rangeSales.totalAmount).toBe("1000.00");
  expect(rangeSales.items[0]?.serviceIds).toEqual([7, 11, topcoatId]);
  expect(rangeSales.items[0]?.serviceName).toBe(
    "Full Wash (Sedan), Engine Oil Change, Ceramic Topcoat"
  );
  expect(rangeSales.items[0]?.staffName).toBe("Sumon Sarkar, Fahim Chowdhury");

  // By Service allocates ৳1000 proportionally by catalog charge (500:300:1200 → 250, 150, 600)
  const bySvc = await listSalesByService(db, { startDate: cleanDate, endDate: cleanDate });
  expect(bySvc.grandTotal).toBe("1000.00");
  const totalFor = (name: string) =>
    bySvc.groups.find((g) => g.serviceName.trim() === name)?.serviceTotal;
  expect(totalFor("Full Wash (Sedan)")).toBe("250.00");
  expect(totalFor("Engine Oil Change")).toBe("150.00");
  expect(totalFor("Ceramic Topcoat")).toBe("600.00");

  // Customer Dues displays all services performed on that car
  const dues = await listDues(db, { query: "01799887766" });
  expect(dues.items).toHaveLength(1);
  expect(dues.items[0]?.serviceName).toBe(
    "Full Wash (Sedan), Engine Oil Change, Ceramic Topcoat"
  );

  // Secondary service in app_sale_service cannot be hard-deleted while attached to a sale
  const blocked = await deleteServiceSafe(db, topcoatId);
  expect(blocked.ok).toBe(false);

  // Deleting the sale removes app_sale_service links and permits deletion
  await deleteSale(db, saved.saleIds[0]!);
  const allowed = await deleteServiceSafe(db, topcoatId);
  expect(allowed.ok).toBe(true);
});

it("counts paid rows live via upsertLiveSaleRow, updates or un-counts cleanly, and finalizes end-of-day memo without double-counting", async () => {
  const cleanDate = "2026-12-30";

  // Unpaid rows must not be counted live
  await expect(
    upsertLiveSaleRow(db, {
      saleDate: cleanDate,
      row: {
        staffId: 7,
        customerMobile: "01711002200",
        carName: "Toyota Premio",
        color: "white",
        carReg: "",
        serviceId: 7,
        grossTotal: 500,
        discountAmount: 0,
        amountPaid: 0,
        paymentStatus: "unpaid",
      },
    })
  ).rejects.toThrow(/Only paid rows/);

  // 1. Mark Row 1 Cash Paid -> immediately counted in ledger under a locked memoId
  const live1 = await upsertLiveSaleRow(db, {
    saleDate: cleanDate,
    row: {
      staffId: 7,
      customerMobile: "01711002200",
      carName: "Toyota Premio",
      color: "white",
      carReg: "Metro-Ga 55-1234",
      serviceId: 7, // ৳500
      grossTotal: 500,
      discountAmount: 0,
      amountPaid: 500,
      paymentStatus: "cash",
    },
  });
  let day = await listSalesRange(db, { startDate: cleanDate, endDate: cleanDate });
  expect(day.items).toHaveLength(1);
  expect(day.totalAmount).toBe("500.00");

  // 2. Edit Row 1 mid-day: add co-staff + 2nd service + switch Cash -> bKash (৳800)
  const live1Updated = await upsertLiveSaleRow(db, {
    saleDate: cleanDate,
    memoId: live1.memoId,
    saleId: live1.saleId,
    row: {
      staffId: 7,
      staffIds: [7, 8],
      customerMobile: "01711002200",
      carName: "Toyota Premio",
      color: "white",
      carReg: "Metro-Ga 55-1234",
      serviceId: 7,
      serviceIds: [7, 11], // ৳500 + ৳300 = ৳800
      grossTotal: 800,
      discountAmount: 0,
      amountPaid: 800,
      paymentStatus: "bkash",
    },
  });
  expect(live1Updated.saleId).toBe(live1.saleId);
  expect(live1Updated.memoId).toBe(live1.memoId);
  day = await listSalesRange(db, { startDate: cleanDate, endDate: cleanDate });
  expect(day.items).toHaveLength(1);
  expect(day.totalAmount).toBe("800.00");
  expect(day.items[0]?.paymentStatus).toBe("bkash");
  expect(day.items[0]?.serviceName).toBe("Full Wash (Sedan), Engine Oil Change");
  expect(day.items[0]?.staffName).toBe("Sumon Sarkar, Fahim Chowdhury");

  // 3. Row 2 marked Nagad Paid gets its OWN sequential memo number, then switched back to Unpaid (frees its memo)
  const live2 = await upsertLiveSaleRow(db, {
    saleDate: cleanDate,
    row: {
      staffId: 8,
      customerMobile: "01811002200",
      carName: "Honda Fit",
      color: "black",
      carReg: "",
      serviceId: 8, // ৳700
      grossTotal: 700,
      discountAmount: 0,
      amountPaid: 700,
      paymentStatus: "nagad",
    },
  });
  expect(live2.memoId).toBe(live1.memoId + 1);
  day = await listSalesRange(db, { startDate: cleanDate, endDate: cleanDate });
  expect(day.totalAmount).toBe("1500.00");

  await deleteSale(db, live2.saleId);
  day = await listSalesRange(db, { startDate: cleanDate, endDate: cleanDate });
  expect(day.items).toHaveLength(1);
  expect(day.totalAmount).toBe("800.00");

  // 4. End-of-day Confirm & Save: updates Row 1 in place (keeps live1.memoId) & gives Row 2 its own next memoId
  const finalized = await createSaleMemo(db, {
    saleDate: cleanDate,
    openMemoIds: [live1.memoId],
    rows: [
      {
        existingSaleId: live1.saleId,
        staffId: 7,
        staffIds: [7, 8],
        customerMobile: "01711002200",
        carName: "Toyota Premio",
        color: "white",
        carReg: "Metro-Ga 55-1234",
        serviceId: 7,
        serviceIds: [7, 11],
        grossTotal: 800,
        discountAmount: 0,
        amountPaid: 800,
        paymentStatus: "bkash",
      },
      {
        staffId: 8,
        customerMobile: "01811002200",
        carName: "Honda Fit",
        color: "black",
        carReg: "",
        serviceId: 8,
        grossTotal: 700,
        discountAmount: 0,
        amountPaid: 0,
        paymentStatus: "unpaid",
      },
    ],
  });

  expect(finalized.memoId).toBe(live1.memoId);
  expect(finalized.memoIds).toEqual([live1.memoId, live1.memoId + 1]);
  expect(finalized.saleIds).toHaveLength(2);
  expect(finalized.saleIds[0]).toBe(live1.saleId);
  expect(finalized.grandPaid).toBe("800.00");
  expect(finalized.grandDue).toBe("700.00");

  day = await listSalesRange(db, { startDate: cleanDate, endDate: cleanDate });
  expect(day.items).toHaveLength(2);
  expect(day.totalAmount).toBe("800.00");

  const dues = await listDues(db, { query: "01811002200" });
  expect(dues.items).toHaveLength(1);
  expect(dues.items[0]?.remaining).toBe("700.00");
});

it("enforces authorized Reference and bill image for Due rows, groups by 4 references, and surfaces daily collections for New Sale Memo cash matching", async () => {
  const cleanDate = "2026-12-31";
  const sampleBill =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

  // Rejects Due row missing Reference or Bill photo
  await expect(
    createSaleMemo(db, {
      saleDate: cleanDate,
      rows: [
        {
          staffId: 7,
          customerMobile: "01755667788",
          carName: "Missing Proof Car",
          color: "black",
          carReg: "",
          serviceId: 13,
          grossTotal: 2500,
          discountAmount: 0,
          amountPaid: 0,
          paymentStatus: "due",
        },
      ],
    })
  ).rejects.toThrow(/Reference/);

  // Saves authorized Due under Rafsun with bill photo
  const saved = await createSaleMemo(db, {
    saleDate: cleanDate,
    rows: [
      {
        staffId: 7,
        customerMobile: "01755667788",
        carName: "BMW X5",
        color: "black",
        carReg: "Metro-Gha 14-8899",
        serviceId: 13,
        grossTotal: 2500,
        discountAmount: 0,
        amountPaid: 0,
        paymentStatus: "due",
        dueReference: "Rafsun",
        dueBillImage: sampleBill,
      },
    ],
  });
  expect(saved.dueIds).toHaveLength(1);
  expect(saved.grandPaid).toBe("0.00");
  expect(saved.grandDue).toBe("2500.00");

  // Appears under Rafsun reference with bill image, and NOT under Hamid
  const rafsunDues = await listDues(db, { reference: "Rafsun" });
  expect(rafsunDues.items).toHaveLength(1);
  expect(rafsunDues.items[0]?.referenceName).toBe("Rafsun");
  expect(rafsunDues.items[0]?.billImage).toBe(sampleBill);
  expect(rafsunDues.items[0]?.carName).toBe("BMW X5");
  expect(rafsunDues.referenceSummaries.find((r) => r.reference === "Rafsun")?.totalOutstanding).toBe("2500.00");

  const hamidDues = await listDues(db, { reference: "Hamid" });
  expect(hamidDues.items).toHaveLength(0);

  // Replacing a dark/blurry due bill photo updates app_due_meta in place
  const replacementBill =
    "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
  const replaced = await updateDueBillImage(db, {
    dueId: saved.dueIds[0]!,
    billImage: replacementBill,
  });
  expect(replaced.ok).toBe(true);
  const afterReplace = await listDues(db, { reference: "Rafsun" });
  expect(afterReplace.items[0]?.billImage).toBe(replacementBill);

  const badReplace = await updateDueBillImage(db, {
    dueId: saved.dueIds[0]!,
    billImage: "not-an-image",
  });
  expect(badReplace.ok).toBe(false);

  // Collecting that due into Cash appears immediately in listDueCollectionsForDate for New Sale Memo
  const collected = await collectDuePayment(db, {
    dueId: saved.dueIds[0]!,
    amount: 2500,
    today: cleanDate,
    paymentMethod: "cash",
  });
  expect(collected.ok).toBe(true);

  const drawerDues = await listDueCollectionsForDate(db, cleanDate);
  expect(drawerDues.items).toHaveLength(1);
  expect(drawerDues.items[0]?.referenceName).toBe("Rafsun");
  expect(drawerDues.items[0]?.paymentMethod).toBe("cash");
  expect(drawerDues.totalAmount).toBe("2500.00");
  expect(drawerDues.byChannel.cash).toBe("2500.00");
});

it("keeps a due open through installments and says which one each day's money was", async () => {
  const day = (n: number) => `2028-03-0${n}`;
  const saved = await createSaleMemo(db, {
    saleDate: day(1),
    rows: [{ staffId: 7, customerMobile: "01755667788", carName: "Installment Car", color: "white", carReg: "", serviceId: 7, grossTotal: 10000, discountAmount: 0, amountPaid: 0, paymentStatus: "unpaid" }],
  });
  const dueId = saved.dueIds[0]!;
  const pay = (amount: number, today: string) => collectDuePayment(db, { dueId, amount, today, paymentMethod: "bkash" });

  await pay(5000, day(2));
  await pay(2000.5, day(3));
  const open = (await listDues(db, { query: "Installment Car" })).items;
  expect(open).toHaveLength(1);
  expect(open[0]).toMatchObject({ dueTotal: "10000.00", dueReceived: "7000.50", remaining: "2999.50" });
  expect(open[0]!.payments.map((p) => p.amount)).toEqual(["2000.50", "5000.00"]);

  await pay(2999.5, day(4));
  expect((await listDues(db, { query: "Installment Car" })).items).toHaveLength(0);

  const onDay = async (n: number) => (await listDueCollectionsForDate(db, day(n))).items;
  expect(await onDay(2)).toMatchObject([{ installmentNo: 1, amount: "5000.00", dueTotal: "10000.00", remainingAfter: "5000.00" }]);
  expect(await onDay(3)).toMatchObject([{ installmentNo: 2, amount: "2000.50", remainingAfter: "2999.50" }]);
  expect(await onDay(4)).toMatchObject([{ installmentNo: 3, amount: "2999.50", remainingAfter: "0.00" }]);
});

it("takes a discount in taka and refuses one above the total", async () => {
  const row = { staffId: 7, customerMobile: "01", carName: "Discount Car", color: "white", carReg: "", serviceId: 7, grossTotal: 500, amountPaid: 0, paymentStatus: "unpaid" as const };
  const saved = await createSaleMemo(db, { saleDate: "2028-03-05", rows: [{ ...row, discountAmount: 75.5 }] });
  expect(saved.grandDue).toBe("424.50");
  const [due] = (await listDues(db, { query: "Discount Car" })).items;
  expect(due).toMatchObject({ discountAmount: "75.50", dueTotal: "424.50" });
  await expect(createSaleMemo(db, { saleDate: "2028-03-05", rows: [{ ...row, discountAmount: 501 }] })).rejects.toThrow("Discount");
});

it("logs removed counter rows and deleted ledger sales with reason, date/time, and car info", async () => {
  const cleanDate = "2026-12-29";

  // Rejects blank removal reason
  await expect(
    removeCounterRowAndLog(db, {
      saleDate: cleanDate,
      reason: " ",
      carName: "Test Car",
    })
  ).rejects.toThrow(/reason/i);

  // Live-counted counter row removed with reason: un-counts live sale + clears open lock + logs audit record
  const live = await upsertLiveSaleRow(db, {
    saleDate: cleanDate,
    row: {
      staffId: 7,
      customerMobile: "01744556677",
      carName: "Nissan X-Trail",
      color: "silver",
      carReg: "Metro-Gha 22-4455",
      serviceId: 13,
      grossTotal: 2500,
      discountAmount: 0,
      amountPaid: 2500,
      paymentStatus: "cash",
    },
  });

  const removedCounter = await removeCounterRowAndLog(db, {
    memoId: live.memoId,
    saleId: live.saleId,
    saleDate: cleanDate,
    removedBy: "Owner (@admin)",
    reason: "Customer cancelled wash before bay entry",
    customerMobile: "01744556677",
    carName: "Nissan X-Trail",
    color: "silver",
    carReg: "Metro-Gha 22-4455",
    serviceNames: "Regular Polish (Sedan)",
    staffNames: "Sumon Sarkar",
    grossTotal: 2500,
    discountAmount: 0,
    amountPaid: 2500,
    paymentStatus: "cash",
  });

  // Live sale was un-counted, open counter lock cleared, and memo number released (NOT consumed!)
  expect(removedCounter.nextMemoId).toBe(live.memoId);
  const remainingDay = await listSalesRange(db, { startDate: cleanDate, endDate: cleanDate });
  expect(remainingDay.items).toHaveLength(0);

  // Next real sale reuses live.memoId (the removed entry did NOT count a memo)
  const saved = await createSaleMemo(db, {
    saleDate: cleanDate,
    rows: [
      {
        staffId: 7,
        staffIds: [7, 8],
        customerMobile: "01833221100",
        carName: "Honda Grace",
        color: "blue",
        carReg: "Metro-Ga 19-3300",
        serviceId: 7,
        serviceIds: [7, 13],
        grossTotal: 3000,
        discountAmount: 0,
        amountPaid: 3000,
        paymentStatus: "bkash",
      },
    ],
  });
  expect(saved.memoId).toBe(live.memoId);
  await deleteSale(db, saved.saleIds[0]!, {
    reason: "Duplicate memo created in error",
    removedBy: "Owner (@admin)",
    source: "ledger",
  });

  const allRemoved = await listRemovedSales(db);
  expect(allRemoved.totalCount).toBe(2);
  expect(allRemoved.counterCount).toBe(1);
  expect(allRemoved.ledgerCount).toBe(1);
  expect(allRemoved.totalGrossRemoved).toBe("5500.00");
  expect(allRemoved.totalPaidRemoved).toBe("5500.00");
  // Removed entries must never count/store a memo number
  expect(allRemoved.items.every((i) => i.memoId === null)).toBe(true);

  const ledgerEntry = allRemoved.items.find((i) => i.source === "ledger");
  expect(ledgerEntry?.carName).toBe("Honda Grace");
  expect(ledgerEntry?.carReg).toBe("Metro-Ga 19-3300");
  expect(ledgerEntry?.reason).toBe("Duplicate memo created in error");
  expect(ledgerEntry?.removedTime).toMatch(/AM|PM/);

  const searchResult = await listRemovedSales(db, { query: "X-Trail", source: "counter" });
  expect(searchResult.items).toHaveLength(1);
  expect(searchResult.items[0]?.reason).toBe("Customer cancelled wash before bay entry");
});

it("requires account holder (Rafsun, Ikti, Karim, Hamid) for Accounts Pay and attributes totals per holder", async () => {
  const cleanDate = "2026-12-29";
  await expect(
    upsertLiveSaleRow(db, {
      saleDate: cleanDate,
      row: {
        staffId: 7,
        customerMobile: "01799001122",
        carName: "Toyota Crown",
        color: "black",
        carReg: "Metro-Ga 11-2233",
        serviceId: 7,
        grossTotal: 500,
        discountAmount: 0,
        amountPaid: 500,
        paymentStatus: "account",
      },
    })
  ).rejects.toThrow("Rafsun, Ikti, Karim, or Hamid");

  const live = await upsertLiveSaleRow(db, {
    saleDate: cleanDate,
    row: {
      staffId: 7,
      customerMobile: "01799001122",
      carName: "Toyota Crown",
      color: "black",
      carReg: "Metro-Ga 11-2233",
      serviceId: 7,
      grossTotal: 500,
      discountAmount: 0,
      amountPaid: 500,
      paymentStatus: "account",
      accountHolder: "Ikti",
    },
  });

  await createSaleMemo(db, {
    saleDate: cleanDate,
    existingMemoId: live.memoId,
    rows: [
      {
        existingSaleId: live.saleId,
        staffId: 7,
        customerMobile: "01799001122",
        carName: "Toyota Crown",
        color: "black",
        carReg: "Metro-Ga 11-2233",
        serviceId: 7,
        grossTotal: 500,
        discountAmount: 0,
        amountPaid: 500,
        paymentStatus: "account",
        accountHolder: "Ikti",
      },
      {
        staffId: 8,
        customerMobile: "01899001122",
        carName: "Honda Civic",
        color: "white",
        carReg: "Metro-Ga 44-5566",
        serviceId: 8,
        grossTotal: 700,
        discountAmount: 0,
        amountPaid: 700,
        paymentStatus: "account",
        accountHolder: "Rafsun",
      },
    ],
  });

  const day = await listSalesRange(db, { startDate: cleanDate, endDate: cleanDate });
  expect(day.items).toHaveLength(2);
  expect(day.items.find((i) => i.carName === "Toyota Crown")?.accountHolder).toBe("Ikti");
  expect(day.items.find((i) => i.carName === "Honda Civic")?.accountHolder).toBe("Rafsun");

  const breakdown = await getTodayPaymentBreakdown(db, cleanDate);
  expect(breakdown.account).toBe("1200.00");
  expect(breakdown.accountByHolder).toEqual({
    Rafsun: "700.00",
    Ikti: "500.00",
    Karim: "0.00",
    Hamid: "0.00",
  });
});

it("adds expenses live via upsertLiveExpenseRow, updates in place, and finalizes without double-counting", async () => {
  const cleanDate = "2026-12-30";
  const live1 = await upsertLiveExpenseRow(db, {
    costDate: cleanDate,
    costName: "Tea & Snacks",
    costAmount: 150,
  });
  let day = await listExpensesRange(db, { startDate: cleanDate, endDate: cleanDate });
  expect(day.items).toHaveLength(1);
  expect(day.totalAmount).toBe("150.00");

  // Update same live row in place
  const updated = await upsertLiveExpenseRow(db, {
    costId: live1.costId,
    costDate: cleanDate,
    costName: "Tea & Snacks (Updated)",
    costAmount: 200,
  });
  expect(updated.costId).toBe(live1.costId);
  day = await listExpensesRange(db, { startDate: cleanDate, endDate: cleanDate });
  expect(day.items).toHaveLength(1);
  expect(day.totalAmount).toBe("200.00");

  // End-of-day Confirm & Save updates Row 1 in place and inserts Row 2 without duplicating Row 1
  const ids = await createExpenses(db, {
    costDate: cleanDate,
    rows: [
      { existingCostId: live1.costId, costName: "Tea & Snacks (Updated)", costAmount: 200 },
      { costName: "Car Shampoo", costAmount: 450 },
    ],
  });
  expect(ids).toHaveLength(2);
  expect(ids[0]).toBe(live1.costId);
  day = await listExpensesRange(db, { startDate: cleanDate, endDate: cleanDate });
  expect(day.items).toHaveLength(2);
  expect(day.totalAmount).toBe("650.00");
});

it("applies discounts on dues (discount-only, partial+discount, full settle+discount, and legacy 100% waiver) while reconciling cash drawer, statements, and invoices", async () => {
  const day1 = "2028-04-01";
  const day2 = "2028-04-02";
  const day3 = "2028-04-03";
  const day4 = "2028-04-04";

  const saved = await createSaleMemo(db, {
    saleDate: day1,
    rows: [
      {
        staffId: 7,
        customerMobile: "01711223344",
        carName: "Ali Haider DueDisc",
        color: "blue",
        carReg: "Metro-Ga 15-0001",
        serviceId: 7,
        grossTotal: 17500,
        discountAmount: 0,
        amountPaid: 0,
        paymentStatus: "unpaid",
      },
    ],
  });
  const dueId = saved.dueIds[0]!;

  // Validation guards
  expect((await collectDuePayment(db, { dueId, amount: 0, discount: 0, today: day2 })).ok).toBe(false);
  expect((await collectDuePayment(db, { dueId, amount: 0, discount: -50, today: day2 })).ok).toBe(false);
  expect((await collectDuePayment(db, { dueId, amount: 0, discount: 17501, today: day2 })).ok).toBe(false);
  expect((await collectDuePayment(db, { dueId, amount: 17000, discount: 600, today: day2 })).ok).toBe(false);

  // Day 2: Discount-only (৳ 500 discount, ৳ 0 cash) -> reduces due to ৳ 17,000 without adding fake cash
  const discOnly = await collectDuePayment(db, { dueId, amount: 0, discount: 500, today: day2 });
  expect(discOnly).toMatchObject({
    ok: true,
    newDueTotal: "17000.00",
    newReceived: "0.00",
    newRemaining: "17000.00",
    discountApplied: "500.00",
  });
  expect((await listDueCollectionsForDate(db, day2)).items).toHaveLength(0);
  const stmtDay2 = await getMonthlyStatement(db, { startDate: day2, endDate: day2, today: day2 });
  expect(stmtDay2.grandDueReceivedTotal).toBe("0.00");
  expect(stmtDay2.rows).toHaveLength(0);

  // Day 3: Partial payment + discount (৳ 10,000 bKash + ৳ 200 discount) -> ৳ 6,800 remains
  const partWithDisc = await collectDuePayment(db, {
    dueId,
    amount: 10000,
    discount: 200,
    today: day3,
    paymentMethod: "bkash",
  });
  expect(partWithDisc).toMatchObject({
    ok: true,
    newDueTotal: "16800.00",
    newReceived: "10000.00",
    newRemaining: "6800.00",
    discountApplied: "200.00",
  });

  // Day 4: Final settlement with discount (৳ 6,500 Cash + ৳ 300 discount) -> ৳ 0 remains, Fully Paid!
  const finalSettle = await collectDuePayment(db, {
    dueId,
    amount: 6500,
    discount: 300,
    today: day4,
    paymentMethod: "cash",
  });
  expect(finalSettle).toMatchObject({
    ok: true,
    newDueTotal: "16500.00",
    newReceived: "16500.00",
    newRemaining: "0.00",
    discountApplied: "300.00",
  });

  // Leaves Outstanding and appears under Fully Paid with full history & exact discount totals
  expect((await listDues(db, { query: "Ali Haider DueDisc" })).items).toHaveLength(0);
  const paidList = await listDues(db, { query: "Ali Haider DueDisc", fullyPaid: true });
  expect(paidList.items).toHaveLength(1);
  expect(paidList.items[0]).toMatchObject({
    dueTotal: "16500.00",
    dueReceived: "16500.00",
    remaining: "0.00",
    dueDiscount: "1000.00",
    discountAmount: "1000.00",
    grossTotal: "17500.00",
  });

  // Cash drawer collections reconcile exact actual cash received and historical balances after each step
  const day3Col = await listDueCollectionsForDate(db, day3);
  expect(day3Col.totalAmount).toBe("10000.00");
  expect(day3Col.items[0]).toMatchObject({
    installmentNo: 1,
    amount: "10000.00",
    discountAmount: "200.00",
    remainingAfter: "6800.00",
  });
  const day4Col = await listDueCollectionsForDate(db, day4);
  expect(day4Col.totalAmount).toBe("6500.00");
  expect(day4Col.items[0]).toMatchObject({
    installmentNo: 2,
    amount: "6500.00",
    discountAmount: "300.00",
    remainingAfter: "0.00",
  });

  // Monthly Statement counts ONLY real cash collected (10,000 + 6,500 = 16,500), never the 1,000 discount
  const stmt = await getMonthlyStatement(db, { startDate: day1, endDate: day4, today: day4 });
  expect(stmt.grandDueReceivedTotal).toBe("16500.00");
  expect(stmt.monthlyProfit).toBe("16500.00");

  // Sales Ledger & Invoice source sees exact gross (17,500), total discount (1,000), dueTotal (16,500), dueReceived (16,500)
  const ledger = await listSalesRange(db, { startDate: day1, endDate: day1 });
  expect(ledger.items[0]).toMatchObject({
    grossTotal: "17500.00",
    discountAmount: "1000.00",
    dueTotal: "16500.00",
    dueReceived: "16500.00",
  });

  // Legacy due without app_sale_meta: 100% discount waiver creates app_sale_meta and moves to Fully Paid
  const legacySale = await createSaleMemo(db, {
    saleDate: day1,
    rows: [
      {
        staffId: 7,
        customerMobile: "01",
        carName: "Legacy Waive Car",
        color: "silver",
        carReg: "",
        serviceId: 7,
        grossTotal: 500,
        discountAmount: 0,
        amountPaid: 0,
        paymentStatus: "unpaid",
      },
    ],
  });
  await db.run("DELETE FROM app_sale_meta WHERE sale_id = ?", legacySale.saleIds[0]!);
  const waived = await collectDuePayment(db, { dueId: legacySale.dueIds[0]!, amount: 0, discount: 500, today: day4 });
  expect(waived).toMatchObject({ ok: true, newDueTotal: "0.00", newReceived: "0.00", newRemaining: "0.00" });
  expect((await listDues(db, { query: "Legacy Waive Car" })).items).toHaveLength(0);
  const waivedPaid = await listDues(db, { query: "Legacy Waive Car", fullyPaid: true });
  expect(waivedPaid.items).toHaveLength(1);
  expect(waivedPaid.items[0]).toMatchObject({ grossTotal: "500.00", discountAmount: "500.00", dueDiscount: "500.00" });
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

it("takes a due bill as a PDF, and refuses a page that only calls itself one", async () => {
  const asPdf = (text: string) => `data:application/pdf;base64,${Buffer.from(text).toString("base64")}`;
  const pdf = asPdf("%PDF-1.4\n%%EOF");
  const fake = asPdf("<html><script>alert(1)</script></html>");
  const row = {
    staffId: 7, customerMobile: "01755667788", carName: "PDF Bill Car", color: "black", carReg: "", serviceId: 13,
    grossTotal: 2500, discountAmount: 0, amountPaid: 0, paymentStatus: "due" as const, dueReference: "Karim" as const,
  };
  await expect(createSaleMemo(db, { saleDate: TODAY, rows: [{ ...row, dueBillImage: fake }] })).rejects.toThrow(/a photo or a PDF/);
  const saved = await createSaleMemo(db, { saleDate: TODAY, rows: [{ ...row, dueBillImage: pdf }] });
  const due = (await listDues(db, { reference: "Karim" })).items.find((d) => d.dueId === saved.dueIds[0]);
  expect(due?.billImage).toBe(pdf);
  expect((await updateDueBillImage(db, { dueId: saved.dueIds[0]!, billImage: fake })).ok).toBe(false);
});

it("builds staff-wise report with custom range, multi-service, co-staff, due value, and per-date single-staff breakdown", async () => {
  const day1 = "2026-12-20";
  const day2 = "2026-12-21";
  const staffA = await createStaff(db, {
    staffName: "Rafiq Report Tech",
    joinDate: "2026-01-01",
    fatherName: "",
    nid: "",
    address: "",
    mobile: "",
    monthlySalary: 15000,
    dutyDays: 30,
  });
  const staffB = await createStaff(db, {
    staffName: "Karim Co-Tech",
    joinDate: "2026-01-01",
    fatherName: "",
    nid: "",
    address: "",
    mobile: "",
    monthlySalary: 12000,
    dutyDays: 30,
  });
  const svcWash = await createService(db, { serviceName: "Report Wash", serviceCharge: 600 });
  const svcPolish = await createService(db, { serviceName: "Report Polish", serviceCharge: 1400 });
  const duePhoto = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==";

  // Day 1: Staff A solo paid car with ৳100 discount (net ৳500), plus Staff A + Staff B shared multi-service car (৳2,000)
  await createSaleMemo(db, {
    saleDate: day1,
    rows: [
      {
        staffId: staffA,
        customerMobile: "01711000111",
        carName: "Toyota Axio Solo",
        color: "white",
        carReg: "DH-1111",
        serviceId: svcWash,
        grossTotal: 600,
        discountAmount: 100,
        amountPaid: 500,
        paymentStatus: "cash",
      },
      {
        staffId: staffA,
        staffIds: [staffA, staffB],
        customerMobile: "01711000222",
        carName: "Honda CR-V Shared",
        color: "black",
        carReg: "DH-2222",
        serviceId: svcWash,
        serviceIds: [svcWash, svcPolish],
        grossTotal: 2000,
        discountAmount: 0,
        amountPaid: 2000,
        paymentStatus: "bkash",
      },
    ],
  });

  // Day 2: Staff A solo Due bill (paid ৳0 at counter, service value ৳1,400)
  await createSaleMemo(db, {
    saleDate: day2,
    rows: [
      {
        staffId: staffA,
        customerMobile: "01711000333",
        carName: "Toyota Premio Due",
        color: "silver",
        carReg: "DH-3333",
        serviceId: svcPolish,
        grossTotal: 1400,
        discountAmount: 0,
        amountPaid: 0,
        paymentStatus: "due",
        dueReference: "Rafsun",
        dueBillImage: duePhoto,
      },
    ],
  });

  const report = await getStaffWiseReport(db, { startDate: day1, endDate: day2 });

  // Top table has 3 unique cars (no double-counting co-staffed CR-V)
  expect(report.totalCars).toBe(3);
  expect(report.totalServices).toBe(4);
  expect(report.workingDays).toBe(2);
  expect(report.activeStaffWorked).toBe(2);
  expect(report.grandServiceValue).toBe("3900.00");
  expect(report.grandPaidTotal).toBe("2500.00");
  expect(report.entries).toHaveLength(3);

  // Staff A worked 2 dates, 3 cars (1 shared), 4 services, total value ৳3,900
  const sumA = report.staffSummaries.find((s) => s.staffId === staffA);
  expect(sumA).toBeDefined();
  expect(sumA).toMatchObject({
    staffName: "Rafiq Report Tech",
    daysWorked: 2,
    carCount: 3,
    sharedCarCount: 1,
    serviceCount: 4,
    totalValue: "3900.00",
  });
  expect(sumA!.days.map((d) => ({ date: d.date, cars: d.carCount, value: d.totalValue }))).toEqual([
    { date: day2, cars: 1, value: "1400.00" },
    { date: day1, cars: 2, value: "2500.00" },
  ]);
  const sharedCarForA = sumA!.days[1]!.cars.find((c) => c.carName === "Honda CR-V Shared");
  expect(sharedCarForA?.coStaffNames).toEqual(["Karim Co-Tech"]);

  // Staff B co-worked 1 date, 1 shared car, 2 services, full value ৳2,000, proportional service split ৳600 + ৳1,400
  const sumB = report.staffSummaries.find((s) => s.staffId === staffB);
  expect(sumB).toBeDefined();
  expect(sumB).toMatchObject({
    staffName: "Karim Co-Tech",
    daysWorked: 1,
    carCount: 1,
    sharedCarCount: 1,
    serviceCount: 2,
    totalValue: "2000.00",
  });
  expect(sumB!.serviceBreakdown).toEqual([
    { serviceName: "Report Polish", count: 1, value: "1400.00" },
    { serviceName: "Report Wash", count: 1, value: "600.00" },
  ]);
  expect(sumB!.days[0]!.cars[0]!.coStaffNames).toEqual(["Rafiq Report Tech"]);
});
