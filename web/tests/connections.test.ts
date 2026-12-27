import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { todayInDhaka } from "@/lib/dates";
import type { Db } from "@/lib/db";
import { formatTaka } from "@/lib/money";
import { billTotals, buildDraftFromSource } from "@/lib/sale-bill";
import { newRowKey } from "@/lib/shared-sheet";
import { answerWorkshopQuestion } from "@/server/assistant";
import { createStaff } from "@/server/catalog";
import { collectDuePayment } from "@/server/dues";
import { createExpenses, getExpenseById, updateExpense, upsertLiveExpenseRow } from "@/server/expenses";
import { getDashboardData, getMonthToMonthStatement, getPaymentsReceived } from "@/server/reports";
import { createSalaryPayment, deleteSalaryPayment, getSalaryById, getSalaryPeriodSummary, listStaffSalaryOverview, updateSalaryPayment } from "@/server/salary";
import { createSaleMemo, deleteSale, listRemovedSales, listSalesAll, removeCounterRowAndLog, uncountSheetRow, upsertLiveSaleRow } from "@/server/sales";
import { loadSheet, saveSheetRows } from "@/server/sheets";
import { copyOfAnonDb } from "./anon-db";

const TODAY = todayInDhaka();
const row = { staffId: 7, customerMobile: "01", carName: "Toyota Noah", color: "white", carReg: "", serviceId: 7, grossTotal: 1000, discountAmount: 0, amountPaid: 0, paymentStatus: "unpaid" as const };

let db: Db;
let close: () => Promise<void>;
beforeEach(async () => { ({ db, close } = await copyOfAnonDb()); });
afterEach(async () => { vi.unstubAllEnvs(); await close(); });

const liveRow = async (sheet: "sales" | "expenses", data: Record<string, unknown>) => {
  const key = newRowKey();
  const { revs } = await saveSheetRows(db, sheet, { date: TODAY, setDate: false, rows: [{ key, rev: null, data }], removed: [] });
  return { sheetKey: key, sheetRev: revs[key]! };
};

it("an expense edited on the Expenses page keeps its new amount when the open sheet is saved", async () => {
  const ref = await liveRow("expenses", { costName: "Soap", costAmount: "100" });
  const { costId } = await upsertLiveExpenseRow(db, { ...ref, costDate: TODAY, costName: "Soap", costAmount: 100 });

  await updateExpense(db, costId, { costName: "Soap box", costAmount: 700 });

  const [onSheet] = (await loadSheet(db, "expenses")).rows;
  expect(onSheet).toMatchObject({ key: ref.sheetKey, liveId: costId, data: { costName: "Soap box", costAmount: "700.00" } });
  await createExpenses(db, { costDate: TODAY, rows: [{ costName: "Soap box", costAmount: String(onSheet!.data.costAmount), sheetKey: onSheet!.key, sheetRev: onSheet!.rev }] });
  expect(await getExpenseById(db, costId)).toMatchObject({ costName: "Soap box", costAmount: "700.00" });
});

describe("a salary paid late", () => {
  const november = { startDate: "2026-11-15", endDate: "2026-12-14" };
  const december = { startDate: "2026-12-15", endDate: "2027-01-14" };
  const newStaff = () => createStaff(db, { joinDate: "2026-01-01", staffName: "Late Pay", fatherName: "", nid: "", address: "", mobile: "", monthlySalary: 10000, dutyDays: 30 });
  const staffIdOf = async () => (await db.get<{ id: number }>("SELECT MAX(stuff_id) AS id FROM main_stuff"))!.id;

  it("counts for the period it was made for, and can be moved to another", async () => {
    await newStaff();
    const staffId = await staffIdOf();
    const { salaryId, paidStatus } = await createSalaryPayment(db, { staffId, salaryDate: "2026-12-16", ...november, amount: 10000 });

    expect(paidStatus).toBe(true);
    expect((await getSalaryPeriodSummary(db, { staffId, ...november }))!.remaining).toBe("0.00");
    expect((await getSalaryPeriodSummary(db, { staffId, ...december }))!.remaining).toBe("10000.00");
    expect((await listStaffSalaryOverview(db, november)).find((r) => r.staffId === staffId)!.paidStatus).toBe(true);
    expect((await getSalaryById(db, salaryId))!.period).toEqual(november);

    await updateSalaryPayment(db, { salaryId, staffId, salaryDate: "2026-12-16", ...december, amount: 10000 });
    expect((await getSalaryPeriodSummary(db, { staffId, ...november }))!.remaining).toBe("10000.00");
    expect((await getSalaryPeriodSummary(db, { staffId, ...december }))!.remaining).toBe("0.00");
  });

  it("stops saying Paid when the payment that completed it is deleted", async () => {
    await newStaff();
    const staffId = await staffIdOf();
    const pay = (amount: number) => createSalaryPayment(db, { staffId, salaryDate: "2026-12-16", ...november, amount });
    const big = await pay(9500);
    const rest = await pay(500);
    expect((await getSalaryById(db, rest.salaryId))!.paidStatus).toBe(true);

    await deleteSalaryPayment(db, big.salaryId);
    expect((await getSalaryById(db, rest.salaryId))!.paidStatus).toBe(false);
  });

  it("older payments with no period kept still count by their date", async () => {
    await newStaff();
    const staffId = await staffIdOf();
    await db.run("INSERT INTO main_salary (salary_date, stuff_id, total, paid_status) VALUES ('2026-12-16', ?, 4000, 0)", staffId);
    expect((await getSalaryPeriodSummary(db, { staffId, ...december }))!.received).toBe("4000.00");
  });
});

describe("a due collected after the sale", () => {
  const dueSale = async (over: Partial<typeof row> = {}) => {
    const saved = await createSaleMemo(db, { saleDate: TODAY, rows: [{ ...row, ...over }] });
    return { saleId: saved.saleIds[0]!, memoId: saved.memoId, dueId: saved.dueIds[0]! };
  };

  it("shows on the ledger and takes the money off the invoice's total due", async () => {
    const { memoId, saleId, dueId } = await dueSale();
    await collectDuePayment(db, { dueId, amount: 400, today: TODAY, paymentMethod: "bkash" });

    const { items } = await listSalesAll(db, { memoId });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ saleId, dueTotal: "1000.00", dueReceived: "400.00" });

    const source = { uid: 1, rowNum: 1, carName: "", color: "", carReg: "", customerMobile: "01", services: [], grossTotal: "1000", discountAmount: "0", amountPaid: "0", paymentStatus: "unpaid" as const, dueReference: "" };
    const due = (duesCollected?: string) => billTotals(buildDraftFromSource("customer", [{ ...source, duesCollected }], 1, TODAY)).due.toFixed(2);
    expect([due(), due("400"), due("1000")]).toEqual(["1000.00", "600.00", "0.00"]);
  });

  it("is written to Removed Data when the sale is deleted", async () => {
    const { saleId, dueId } = await dueSale();
    await collectDuePayment(db, { dueId, amount: 1000, today: TODAY });
    await deleteSale(db, saleId, { reason: "Entered by mistake" });
    expect((await listRemovedSales(db)).items[0]).toMatchObject({ saleId, amountPaid: "0.00", dueCollected: "1000.00" });
  });

  it("can't be erased from the counter sheet", async () => {
    const ref = await liveRow("sales", { carName: "Toyota Noah", paymentStatus: "cash" });
    const live = await upsertLiveSaleRow(db, { ...ref, saleDate: TODAY, row: { ...row, amountPaid: 600, paymentStatus: "cash" } });
    const due = (await db.get<{ id: number }>("SELECT due_id AS id FROM main_dues WHERE memo_id_id = ?", live.saleId))!;
    await collectDuePayment(db, { dueId: due.id, amount: 100, today: TODAY });

    const now = { sheetKey: ref.sheetKey, sheetRev: live.sheetRev! };
    await expect(uncountSheetRow(db, now)).rejects.toThrow("already collected");
    await expect(removeCounterRowAndLog(db, { ...now, saleDate: TODAY, reason: "Mistake" } as Parameters<typeof removeCounterRowAndLog>[1])).rejects.toThrow("already collected");
    expect((await loadSheet(db, "sales")).rows).toMatchObject([{ key: ref.sheetKey, liveId: live.saleId }]);
  });

  it("is in the Assistant's answer, as on the Dashboard", async () => {
    const { dueId } = await dueSale();
    await collectDuePayment(db, { dueId, amount: 1000, today: TODAY, paymentMethod: "bkash" });
    const dash = await getDashboardData(db, TODAY);
    const reply = await answerWorkshopQuestion(db, "bkash today", TODAY);
    expect(reply.metrics?.[0]?.value).toBe(formatTaka(dash.todayByStatus.bkash));
    expect(reply.paymentMix).toEqual(dash.todayByStatus);
  });

  it("part payments on Due and Unpaid bills are in the money received", async () => {
    const before = await getPaymentsReceived(db, TODAY);
    await dueSale({ amountPaid: 400 });
    const { daily } = await getPaymentsReceived(db, TODAY);
    expect(Number(daily.methodNotRecorded) - Number(before.daily.methodNotRecorded)).toBe(400);
    expect(Number(daily.totalReceived) - Number(before.daily.totalReceived)).toBe(400);
    const dash = await getDashboardData(db, TODAY);
    expect(Number(daily.totalReceived)).toBe(Number(dash.todaySales) + Number(dash.todayDuesReceived));
  });
});

it("Month-to-Month still shows last year after 1 January", async () => {
  const inDecember = await getMonthToMonthStatement(db, "2026-12-17");
  const inJanuary = await getMonthToMonthStatement(db, "2027-01-02", 2026);
  expect(inJanuary).toEqual(inDecember);
  expect((await getMonthToMonthStatement(db, "2027-01-02")).rows[0]!.startDate).toBe("2027-01-01");
});
