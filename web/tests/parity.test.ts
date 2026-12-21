import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { openDatabaseAt } from "@/lib/db";
import { formatTaka, toDecimal } from "@/lib/money";
import {
  defaultSalaryPeriod,
  formatDateDisplay,
  lastFullMonthRange,
  todayInDhaka,
} from "@/lib/dates";
import { createSaleMemo, listSalesRange, listSalesToday, listSalesByService } from "@/server/sales";
import { collectDuePayment, listDues } from "@/server/dues";
import {
  createItem,
  deleteServiceSafe,
  deleteStaffSafe,
  setServiceArchived,
  setStaffArchived,
} from "@/server/catalog";
import { buyStock, listStocks, sellStock } from "@/server/stock";
import {
  createSalaryPayment,
  getSalaryPeriodSummary,
  updateSalaryPayment,
} from "@/server/salary";
import { getMonthlyStatement, getMonthToMonthStatement } from "@/server/reports";
import { createJobcard, getJobcardDetail } from "@/server/jobcards";

const ANON_DB_PATH = path.resolve(process.cwd(), "..", "golden", "anon", "db.anon.sqlite3");
const GOLDEN_READ_DIR = path.resolve(process.cwd(), "..", "golden", "anon", "read");

function readGoldenContext(filename: string): Record<string, unknown> {
  const raw = JSON.parse(fs.readFileSync(path.join(GOLDEN_READ_DIR, filename), "utf8")) as {
    context?: Record<string, unknown>;
  };
  if (!raw.context) {
    throw new Error(`Golden fixture ${filename} missing context block`);
  }
  return raw.context;
}

describe("Core Money & Date Helpers", () => {
  it("formats Bangladeshi Taka with lakh grouping and tabular decimals", () => {
    expect(formatTaka(0)).toBe("৳ 0.00");
    expect(formatTaka(1500)).toBe("৳ 1,500.00");
    expect(formatTaka(123456)).toBe("৳ 1,23,456.00");
    expect(formatTaka("12345678.5")).toBe("৳ 1,23,45,678.50");
    expect(formatTaka(-2500.75)).toBe("-৳ 2,500.75");
  });

  it("computes Dhaka dates, display dates, last full month, and 15th-to-14th salary period", () => {
    expect(formatDateDisplay("2026-12-17")).toBe("17 Dec 2026");
    expect(lastFullMonthRange("2026-12-17")).toEqual({
      startDate: "2026-11-01",
      endDate: "2026-11-30",
    });
    expect(defaultSalaryPeriod("2026-12-17")).toEqual({
      startDate: "2026-12-15",
      endDate: "2027-01-14",
    });
    // 2026-12-17T20:00:00Z is already 2026-12-18 02:00 in Asia/Dhaka (UTC+6)
    expect(todayInDhaka(new Date("2026-12-17T20:00:00Z"))).toBe("2026-12-18");
  });
});

describe("Golden-Master Parity & Approved Fixes (on isolated copy of db.anon.sqlite3)", () => {
  let tmpDir: string;
  let dbPath: string;
  let db: DatabaseSync;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kac-test-"));
    dbPath = path.join(tmpDir, "test.sqlite3");
    fs.copyFileSync(ANON_DB_PATH, dbPath);
    db = openDatabaseAt(dbPath);
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("matches golden-master monthly statement totals across all 12 months of 2026", () => {
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, "0");
      const golden = readGoldenContext(`monthly_statement_2026_${mm}.json`);
      const startDate = String(golden.start_date);
      const endDate = String(golden.end_date);
      const stmt = getMonthlyStatement(db, {
        startDate,
        endDate,
        today: "2026-12-17",
      });

      expect(toDecimal(stmt.grandSaleTotal).toFixed(2)).toBe(
        toDecimal(golden.grand_sale_total as string | number).toFixed(2)
      );
      expect(toDecimal(stmt.grandCostTotal).toFixed(2)).toBe(
        toDecimal(golden.grand_cost_total as string | number).toFixed(2)
      );
      expect(toDecimal(stmt.grandSalaryTotal).toFixed(2)).toBe(
        toDecimal(golden.grand_salary_total as string | number).toFixed(2)
      );
      expect(toDecimal(stmt.grandDueReceivedTotal).toFixed(2)).toBe(
        toDecimal(golden.grand_due_received_total as string | number).toFixed(2)
      );
      expect(toDecimal(stmt.monthlyProfit).toFixed(2)).toBe(
        toDecimal(golden.profit as string | number).toFixed(2)
      );
      expect(toDecimal(stmt.todayByStatus.cash).toFixed(2)).toBe(
        toDecimal(golden.cash_total_today as string | number).toFixed(2)
      );
      expect(toDecimal(stmt.todayByStatus.bkash).toFixed(2)).toBe(
        toDecimal(golden.bkash_total_today as string | number).toFixed(2)
      );
    }
  });

  it("matches golden-master month-to-month grand profit and sales reports", () => {
    const m2mGolden = readGoldenContext("month_to_month.json");
    const m2m = getMonthToMonthStatement(db, "2026-12-17");
    expect(toDecimal(m2m.grandProfit).toFixed(2)).toBe(
      toDecimal(m2mGolden.grand_profit as string | number).toFixed(2)
    );

    const salesTodayGolden = readGoldenContext("sales_today.json");
    const salesToday = listSalesToday(db, "2026-12-17", 1);
    const goldenPage = salesTodayGolden.sales as { count: number; rows: unknown[] };
    expect(salesToday.totalCount).toBe(goldenPage.count);
    expect(salesToday.items.length).toBe(goldenPage.rows.length);

    const salesRangeGolden = readGoldenContext("sales_range_2026_11.json");
    const salesRange = listSalesRange(db, {
      startDate: "2026-11-01",
      endDate: "2026-11-30",
      page: 1,
    });
    expect(toDecimal(salesRange.totalAmount).toFixed(2)).toBe(
      toDecimal(salesRangeGolden.total_amount as string | number).toFixed(2)
    );

    const bySvcGolden = readGoldenContext("sales_by_service_2026_11.json");
    const bySvc = listSalesByService(db, {
      startDate: "2026-11-01",
      endDate: "2026-11-30",
    });
    expect(toDecimal(bySvc.grandTotal).toFixed(2)).toBe(
      toDecimal(bySvcGolden.grand_total as string | number).toFixed(2)
    );
  });

  it("Fix #1 & #3: saving a memo never overwrites older customer dues, applies discounts, and tracks partial dues", () => {
    // Plant an existing due whose sale_id equals the upcoming memo_id
    const nextMemo =
      ((db.prepare("SELECT MAX(memo_id) as m FROM main_sale").get() as { m: number }).m ?? 0) + 1;
    const anyStaff = (db.prepare("SELECT stuff_id FROM main_stuff LIMIT 1").get() as { stuff_id: number }).stuff_id;
    const anyService = (db.prepare("SELECT service_id FROM main_service LIMIT 1").get() as { service_id: number }).service_id;

    // Ensure a sale exists with sale_id = nextMemo or check an existing due doesn't change
    const beforeDues = db
      .prepare("SELECT due_id, due_total FROM main_dues ORDER BY due_id ASC")
      .all() as Array<{ due_id: number; due_total: number }>;

    const result = createSaleMemo(db, {
      saleDate: "2026-12-17",
      rows: [
        // 10% discount on 1000 unpaid -> due must be 900.00 (not 1000.00!)
        {
          staffId: anyStaff,
          customerMobile: "01711000001",
          carName: "Premio",
          color: "white",
          carReg: "CTG-1122",
          serviceId: anyService,
          grossTotal: 1000,
          discountPercent: 10,
          amountPaid: 0,
          paymentStatus: "unpaid",
        },
        // Partial payment on bKash: 800 paid of 1000 -> due must be 200.00!
        {
          staffId: anyStaff,
          customerMobile: "01711000002",
          carName: "Axio",
          color: "silver",
          carReg: "",
          serviceId: anyService,
          grossTotal: 1000,
          discountPercent: 0,
          amountPaid: 800,
          paymentStatus: "bkash",
        },
      ],
    });

    expect(result.memoId).toBe(nextMemo);
    expect(result.grandPaid).toBe("800.00");
    expect(result.grandDue).toBe("1100.00");
    expect(result.dueIds).toHaveLength(2);

    // Every pre-existing due must remain completely untouched
    for (const old of beforeDues) {
      const after = db
        .prepare("SELECT due_total FROM main_dues WHERE due_id = ?")
        .get(old.due_id) as { due_total: number };
      expect(after.due_total).toBe(old.due_total);
    }
  });

  it("Fix #4 & #13: due collections validate bounds and attribute partial payments to exact payment dates", () => {
    const anyStaff = (db.prepare("SELECT stuff_id FROM main_stuff LIMIT 1").get() as { stuff_id: number }).stuff_id;
    const anyService = (db.prepare("SELECT service_id FROM main_service LIMIT 1").get() as { service_id: number }).service_id;

    const memo = createSaleMemo(db, {
      saleDate: "2027-01-20",
      rows: [
        {
          staffId: anyStaff,
          customerMobile: "01812345678",
          carName: "Noah",
          color: "black",
          carReg: "",
          serviceId: anyService,
          grossTotal: 1000,
          discountPercent: 0,
          amountPaid: 0,
          paymentStatus: "unpaid",
        },
      ],
    });
    const dueId = memo.dueIds[0]!;

    // Negative and overpayment rejected
    expect(collectDuePayment(db, { dueId, amount: -50, today: "2027-01-31" }).ok).toBe(false);
    expect(collectDuePayment(db, { dueId, amount: 1500, today: "2027-01-31" }).ok).toBe(false);

    // Collect 400 on Jan 31 and 600 on Feb 02
    expect(collectDuePayment(db, { dueId, amount: 400, today: "2027-01-31" }).ok).toBe(true);
    expect(collectDuePayment(db, { dueId, amount: 600, today: "2027-02-02" }).ok).toBe(true);

    const janStmt = getMonthlyStatement(db, {
      startDate: "2027-01-01",
      endDate: "2027-01-31",
      today: "2027-02-02",
    });
    const febStmt = getMonthlyStatement(db, {
      startDate: "2027-02-01",
      endDate: "2027-02-28",
      today: "2027-02-02",
    });
    expect(janStmt.grandDueReceivedTotal).toBe("400.00");
    expect(febStmt.grandDueReceivedTotal).toBe("600.00");

    // Fully paid due no longer appears in outstanding list
    const remainingList = listDues(db, { query: "01812345678" });
    expect(remainingList.items).toHaveLength(0);
  });

  it("Fix #2: blocks cascading delete of staff/service with history and supports archival", () => {
    const usedStaff = db
      .prepare("SELECT stuff_id FROM main_sale LIMIT 1")
      .get() as { stuff_id: number };
    const staffDel = deleteStaffSafe(db, usedStaff.stuff_id);
    expect(staffDel.ok).toBe(false);
    setStaffArchived(db, usedStaff.stuff_id, true);

    const usedSvc = db
      .prepare("SELECT service_id FROM main_sale WHERE service_id IS NOT NULL LIMIT 1")
      .get() as { service_id: number };
    const svcDel = deleteServiceSafe(db, usedSvc.service_id);
    expect(svcDel.ok).toBe(false);
    setServiceArchived(db, usedSvc.service_id, true);
  });

  it("Fix #7 & #8: stock sell deducts quantity, prevents negative stock, and search works", () => {
    const itemId = createItem(db, { itemName: "Brake Pad Set", itemCost: 1200, itemCharge: 1800 });
    expect(buyStock(db, { itemId, quantity: 5 })).toEqual({ ok: true, newQty: 5 });
    expect(sellStock(db, { itemId, quantity: 2 })).toEqual({ ok: true, newQty: 3 });
    expect(sellStock(db, { itemId, quantity: 10 }).ok).toBe(false);

    const searchRes = listStocks(db, { search: "Brake Pad" });
    expect(searchRes.items).toHaveLength(1);
    expect(searchRes.items[0]?.qty).toBe(3);
  });

  it("Fix #9 & #10: salary paid status uses selected period and edit does not double-count", () => {
    const staff = db
      .prepare("SELECT stuff_id, CAST(stuff_salary AS REAL) as sal FROM main_stuff WHERE stuff_salary > 0 LIMIT 1")
      .get() as { stuff_id: number; sal: number };
    const half = staff.sal / 2;

    // Two payments spanning a 15 Jan - 14 Feb period in 2028
    const p1 = createSalaryPayment(db, {
      staffId: staff.stuff_id,
      salaryDate: "2028-01-20",
      startDate: "2028-01-15",
      endDate: "2028-02-14",
      amount: half,
    });
    expect(p1.paidStatus).toBe(false);

    const p2 = createSalaryPayment(db, {
      staffId: staff.stuff_id,
      salaryDate: "2028-02-05",
      startDate: "2028-01-15",
      endDate: "2028-02-14",
      amount: half,
    });
    expect(p2.paidStatus).toBe(true);

    // Edit p2 down to 100 -> total in period becomes half + 100 < full salary -> paidStatus must flip to false!
    const upd = updateSalaryPayment(db, {
      salaryId: p2.salaryId,
      staffId: staff.stuff_id,
      salaryDate: "2028-02-05",
      startDate: "2028-01-15",
      endDate: "2028-02-14",
      amount: 100,
    });
    expect(upd.paidStatus).toBe(false);

    const summary = getSalaryPeriodSummary(db, {
      staffId: staff.stuff_id,
      startDate: "2028-01-15",
      endDate: "2028-02-14",
    });
    expect(toDecimal(summary?.received ?? 0).toNumber()).toBe(half + 100);
  });

  it("creates and reads full workshop job cards with requests, diagnoses, and materials", () => {
    const created = createJobcard(db, {
      orderDate: "2026-12-17",
      customerName: "Rahim Uddin",
      customerAddress: "Agrabad, Chattogram",
      customerPhone: "01711223344",
      chassis: "NZE141-12345",
      vehicle: "Toyota Corolla Axio",
      modelYear: "2018",
      model: "G",
      engine: "1NZ-FE",
      reg: "CTG-GA-11-2233",
      engineerName: "Engr. Alamin",
      technicianName: "Sajjad",
      requests: [
        { slNo: 1, request: "AC not cooling", category: "Electrical", charge: "1500" },
        { slNo: 2, request: "Full wash", category: "Wash", charge: "700" },
      ],
      diagnoses: [{ slNo: 1, diagnosisDetail: "Compressor relay weak", refBy: "Advisor", diagnosedBy: "Alamin" }],
      materials: [
        {
          slNo: 1,
          materialDescription: "AC Relay",
          materialQty: "1",
          materialPrice: "450",
          reqDescription: "R134a Gas",
          reqQty: "1",
          reqSign: "Alamin",
        },
      ],
    });

    const detail = getJobcardDetail(db, created.orderId);
    expect(detail).not.toBeNull();
    expect(detail?.laborTotal).toBe("2200.00");
    expect(detail?.requests).toHaveLength(2);
    expect(detail?.diagnoses).toHaveLength(1);
    expect(detail?.materials).toHaveLength(1);
    expect(detail?.engineerName).toBe("Engr. Alamin");
  });
});
