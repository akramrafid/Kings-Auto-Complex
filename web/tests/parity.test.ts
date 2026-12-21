import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabaseAt, type Db } from "@/lib/db";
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
import { getMonthlyStatement } from "@/server/reports";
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
  let db: Db;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kac-test-"));
    dbPath = path.join(tmpDir, "test.sqlite3");
    fs.copyFileSync(ANON_DB_PATH, dbPath);
    db = await openDatabaseAt(dbPath);
  });

  afterEach(async () => {
    await db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("matches golden-master monthly statement totals across all 12 months of 2026", async () => {
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, "0");
      const golden = readGoldenContext(`monthly_statement_2026_${mm}.json`);
      const startDate = String(golden.start_date);
      const endDate = String(golden.end_date);
      const stmt = await getMonthlyStatement(db, {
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

  it("matches golden-master sales reports", async () => {
    const salesTodayGolden = readGoldenContext("sales_today.json");
    const salesToday = await listSalesToday(db, "2026-12-17", 1);
    const goldenPage = salesTodayGolden.sales as { count: number; rows: unknown[] };
    expect(salesToday.totalCount).toBe(goldenPage.count);
    expect(salesToday.items.length).toBe(goldenPage.rows.length);

    const salesRangeGolden = readGoldenContext("sales_range_2026_11.json");
    const salesRange = await listSalesRange(db, {
      startDate: "2026-11-01",
      endDate: "2026-11-30",
      page: 1,
    });
    expect(toDecimal(salesRange.totalAmount).toFixed(2)).toBe(
      toDecimal(salesRangeGolden.total_amount as string | number).toFixed(2)
    );

    const bySvcGolden = readGoldenContext("sales_by_service_2026_11.json");
    const bySvc = await listSalesByService(db, {
      startDate: "2026-11-01",
      endDate: "2026-11-30",
    });
    expect(toDecimal(bySvc.grandTotal).toFixed(2)).toBe(
      toDecimal(bySvcGolden.grand_total as string | number).toFixed(2)
    );
  });

  it("Fix #1 & #3: saving a memo never overwrites older customer dues, applies discounts, and tracks partial dues", async () => {
    const maxRow = await db.get<{ m: number | null }>("SELECT MAX(memo_id) as m FROM main_sale");
    const nextMemo = (maxRow?.m ?? 0) + 1;
    const anyStaff = (await db.get<{ stuff_id: number }>("SELECT stuff_id FROM main_stuff LIMIT 1"))!.stuff_id;
    const anyService = (await db.get<{ service_id: number }>("SELECT service_id FROM main_service LIMIT 1"))!.service_id;

    const beforeDues = await db.all<{ due_id: number; due_total: number }>(
      "SELECT due_id, due_total FROM main_dues ORDER BY due_id ASC"
    );

    const result = await createSaleMemo(db, {
      saleDate: "2026-12-17",
      rows: [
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

    for (const old of beforeDues) {
      const after = (await db.get<{ due_total: number }>(
        "SELECT due_total FROM main_dues WHERE due_id = ?",
        old.due_id
      ))!;
      expect(after.due_total).toBe(old.due_total);
    }
  });

  it("Fix #4 & #13: due collections validate bounds and attribute partial payments to exact payment dates", async () => {
    const anyStaff = (await db.get<{ stuff_id: number }>("SELECT stuff_id FROM main_stuff LIMIT 1"))!.stuff_id;
    const anyService = (await db.get<{ service_id: number }>("SELECT service_id FROM main_service LIMIT 1"))!.service_id;

    const memo = await createSaleMemo(db, {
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

    expect((await collectDuePayment(db, { dueId, amount: -50, today: "2027-01-31" })).ok).toBe(false);
    expect((await collectDuePayment(db, { dueId, amount: 1500, today: "2027-01-31" })).ok).toBe(false);

    expect((await collectDuePayment(db, { dueId, amount: 400, today: "2027-01-31" })).ok).toBe(true);
    expect((await collectDuePayment(db, { dueId, amount: 600, today: "2027-02-02" })).ok).toBe(true);

    const janStmt = await getMonthlyStatement(db, {
      startDate: "2027-01-01",
      endDate: "2027-01-31",
      today: "2027-02-02",
    });
    const febStmt = await getMonthlyStatement(db, {
      startDate: "2027-02-01",
      endDate: "2027-02-28",
      today: "2027-02-02",
    });
    expect(janStmt.grandDueReceivedTotal).toBe("400.00");
    expect(febStmt.grandDueReceivedTotal).toBe("600.00");

    const remainingList = await listDues(db, { query: "01812345678" });
    expect(remainingList.items).toHaveLength(0);
  });

  it("Fix #2: blocks cascading delete of staff/service with history and supports archival", async () => {
    const usedStaff = (await db.get<{ stuff_id: number }>("SELECT stuff_id FROM main_sale LIMIT 1"))!;
    const staffDel = await deleteStaffSafe(db, usedStaff.stuff_id);
    expect(staffDel.ok).toBe(false);
    await setStaffArchived(db, usedStaff.stuff_id, true);

    const usedSvc = (await db.get<{ service_id: number }>(
      "SELECT service_id FROM main_sale WHERE service_id IS NOT NULL LIMIT 1"
    ))!;
    const svcDel = await deleteServiceSafe(db, usedSvc.service_id);
    expect(svcDel.ok).toBe(false);
    await setServiceArchived(db, usedSvc.service_id, true);
  });

  it("Fix #7 & #8: stock sell deducts quantity, prevents negative stock, and search works", async () => {
    const itemId = await createItem(db, { itemName: "Brake Pad Set", itemCost: 1200, itemCharge: 1800 });
    expect(await buyStock(db, { itemId, quantity: 5 })).toEqual({ ok: true, newQty: 5 });
    expect(await sellStock(db, { itemId, quantity: 2 })).toEqual({ ok: true, newQty: 3 });
    expect((await sellStock(db, { itemId, quantity: 10 })).ok).toBe(false);

    const searchRes = await listStocks(db, { search: "Brake Pad" });
    expect(searchRes.items).toHaveLength(1);
    expect(searchRes.items[0]?.qty).toBe(3);
  });

  it("Fix #9 & #10: salary paid status uses selected period and edit does not double-count", async () => {
    const staff = (await db.get<{ stuff_id: number; sal: number }>(
      "SELECT stuff_id, CAST(stuff_salary AS REAL) as sal FROM main_stuff WHERE stuff_salary > 0 LIMIT 1"
    ))!;
    const half = staff.sal / 2;

    const p1 = await createSalaryPayment(db, {
      staffId: staff.stuff_id,
      salaryDate: "2028-01-20",
      startDate: "2028-01-15",
      endDate: "2028-02-14",
      amount: half,
    });
    expect(p1.paidStatus).toBe(false);

    const p2 = await createSalaryPayment(db, {
      staffId: staff.stuff_id,
      salaryDate: "2028-02-05",
      startDate: "2028-01-15",
      endDate: "2028-02-14",
      amount: half,
    });
    expect(p2.paidStatus).toBe(true);

    const upd = await updateSalaryPayment(db, {
      salaryId: p2.salaryId,
      staffId: staff.stuff_id,
      salaryDate: "2028-02-05",
      startDate: "2028-01-15",
      endDate: "2028-02-14",
      amount: 100,
    });
    expect(upd.paidStatus).toBe(false);

    const summary = await getSalaryPeriodSummary(db, {
      staffId: staff.stuff_id,
      startDate: "2028-01-15",
      endDate: "2028-02-14",
    });
    expect(toDecimal(summary?.received ?? 0).toNumber()).toBe(half + 100);
  });

  it("keeps everything in one file, so copying db.sqlite3 is a complete backup", async () => {
    await createItem(db, { itemName: "Backup check", itemCost: 1, itemCharge: 1 });
    expect(fs.existsSync(`${dbPath}-wal`)).toBe(false);
  });

  it("creates and reads full workshop job cards with requests, diagnoses, and materials", async () => {
    const created = await createJobcard(db, {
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

    const detail = await getJobcardDetail(db, created.orderId);
    expect(detail).not.toBeNull();
    expect(detail?.laborTotal).toBe("2200.00");
    expect(detail?.requests).toHaveLength(2);
    expect(detail?.diagnoses).toHaveLength(1);
    expect(detail?.materials).toHaveLength(1);
    expect(detail?.engineerName).toBe("Engr. Alamin");
  });
});
