import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { todayInDhaka } from "@/lib/dates";
import type { Db } from "@/lib/db";
import { newRowKey, SharedSheet, type SheetChange, type SheetSnapshot } from "@/lib/shared-sheet";
import { listCarNames } from "@/server/catalog";
import { collectDuePayment, listDues } from "@/server/dues";
import { createExpenses, upsertLiveExpenseRow } from "@/server/expenses";
import { getPaymentsReceived } from "@/server/reports";
import { createSaleMemo, deleteSale, getOpenCounterMemos, listSalesToday, removeCounterRowAndLog, uncountSheetRow, updateSaleFromBill, upsertLiveSaleRow, type SaleBillChanges } from "@/server/sales";
import { loadSheet, saveSheetRows } from "@/server/sheets";
import { copyOfAnonDb } from "./anon-db";

const TODAY = todayInDhaka();
let db: Db;
let close: () => Promise<void>;
beforeEach(async () => {
  ({ db, close } = await copyOfAnonDb());
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await close();
});

const saleRow = { staffId: 7, customerMobile: "01712345678", carName: "Toyota Noah", color: "white", carReg: "Metro-Ga 11-0001", serviceId: 7, grossTotal: 500, discountAmount: 0, amountPaid: 500, paymentStatus: "cash" as const };
const saveRow = (key: string, rev: number | null, data: Record<string, unknown>, sheet: "sales" | "expenses" = "sales") =>
  saveSheetRows(db, sheet, { date: TODAY, setDate: false, rows: [{ key, rev, data }], removed: [] });
const count = async (table: string) => (await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM ${table}`))!.c;

/** A sale counted from row `key` of the open sheet, as the counter does. */
async function countedSale(key = newRowKey()) {
  const { revs } = await saveRow(key, null, { carName: "Toyota Noah", paymentStatus: "cash" });
  const live = await upsertLiveSaleRow(db, { sheetKey: key, sheetRev: revs[key]!, saleDate: TODAY, row: saleRow });
  return { key, ...live };
}

const bill = (over: Partial<SaleBillChanges> = {}): SaleBillChanges => ({
  saleDate: TODAY, customerMobile: "01712345678", carName: "Toyota Noah", color: "white", carReg: "Metro-Ga 11-0001",
  lines: null, discountAmount: "0", amountPaid: "500", paymentStatus: "cash", accountHolder: null, dueReference: null, ...over,
});

describe("the open sheet on two devices", () => {
  it("shows a row typed on one device to the other, and keeps the first of two edits", async () => {
    const key = newRowKey();
    const first = await saveRow(key, null, { carName: "Premio" });
    expect(await loadSheet(db, "sales")).toMatchObject({ date: TODAY, keys: [key], rows: [{ key, data: { carName: "Premio" } }] });

    const edit = await saveRow(key, first.revs[key]!, { carName: "Premio 2" });
    const late = await saveRow(key, first.revs[key]!, { carName: "Typed on the old version" });
    expect(late.lost).toEqual([key]);
    const newer = await loadSheet(db, "sales", first.revs[key]!);
    expect(newer.rows).toMatchObject([{ rev: edit.revs[key], data: { carName: "Premio 2" } }]);
  });

  it("counts a row once, whichever device asks, and closes it once", async () => {
    const before = await count("main_sale");
    const sale = await countedSale();
    await expect(upsertLiveSaleRow(db, { sheetKey: sale.key, sheetRev: sale.sheetRev! - 1, saleDate: TODAY, row: saleRow })).rejects.toThrow("another device");
    const again = await upsertLiveSaleRow(db, { sheetKey: sale.key, sheetRev: sale.sheetRev!, saleDate: TODAY, row: { ...saleRow, amountPaid: 400 } });
    expect(again.saleId).toBe(sale.saleId);
    expect(await count("main_sale")).toBe(before + 1);

    const rows = [{ ...saleRow, sheetKey: sale.key, sheetRev: again.sheetRev }];
    await createSaleMemo(db, { saleDate: TODAY, rows });
    await expect(createSaleMemo(db, { saleDate: TODAY, rows })).rejects.toThrow("another device");
    expect(await count("main_sale")).toBe(before + 1);
    expect(await loadSheet(db, "sales")).toMatchObject({ date: null, keys: [] });
  });

  it("takes a row out of the sales when it is unpaid again or removed", async () => {
    const before = await count("main_sale");
    const sale = await countedSale();
    const { sheetRev } = await uncountSheetRow(db, { sheetKey: sale.key, sheetRev: sale.sheetRev! });
    expect(await count("main_sale")).toBe(before);
    expect((await loadSheet(db, "sales")).rows).toMatchObject([{ key: sale.key, liveId: null }]);
    await removeCounterRowAndLog(db, { sheetKey: sale.key, sheetRev: sheetRev!, saleDate: TODAY, carName: "Toyota Noah", reason: "Entered by mistake" } as Parameters<typeof removeCounterRowAndLog>[1]);
    expect((await loadSheet(db, "sales")).keys).toEqual([]);
  });

  it("gives today's figures without the sheet's own rows, which the sheet adds itself", async () => {
    const before = (await loadSheet(db, "sales")).today!;
    const sale = await countedSale();
    const after = (await loadSheet(db, "sales")).today!;
    expect(after.otherSales).toBe(before.otherSales);
    expect(after.nextMemoId).toBe(sale.memoId + 1);
  });

  it("removes a counted expense with its row, and closes the rest", async () => {
    const before = await count("main_cost");
    const [tea, soap] = [newRowKey(), newRowKey()];
    for (const key of [tea, soap]) {
      const { revs } = await saveRow(key, null, { costName: key, costAmount: "50" }, "expenses");
      await upsertLiveExpenseRow(db, { sheetKey: key, sheetRev: revs[key]!, costDate: TODAY, costName: key, costAmount: 50 });
    }
    await saveSheetRows(db, "expenses", { date: TODAY, setDate: false, rows: [], removed: [tea] });
    expect(await count("main_cost")).toBe(before + 1);
    const [row] = (await loadSheet(db, "expenses")).rows;
    await createExpenses(db, { costDate: TODAY, rows: [{ costName: "Soap", costAmount: 50, sheetKey: soap, sheetRev: row!.rev }] });
    expect(await count("main_cost")).toBe(before + 1);
    expect((await loadSheet(db, "expenses")).keys).toEqual([]);
  });
});

describe("SharedSheet", () => {
  const empty: SheetSnapshot = { date: null, keys: [], rows: [] };
  /** Answers the sheet's requests from the test database, as the route does. */
  const online = () =>
    vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
      const body = init?.body
        ? await saveSheetRows(db, "sales", JSON.parse(init.body))
        : await loadSheet(db, "sales", Number(new URL(url, "http://x").searchParams.get("since")));
      return { ok: true, json: async () => JSON.parse(JSON.stringify(body)) };
    });
  const row = (key: string, carName: string) => ({ key, liveId: null, hasContent: carName !== "", data: { carName } });
  /** A device, without the timers and listeners that `start` adds. */
  function device(snapshot: SheetSnapshot = empty) {
    const sheet = new SharedSheet("sales", snapshot);
    const changes: SheetChange[] = [];
    (sheet as unknown as { handlers: unknown }).handlers = { onRemote: (c: SheetChange) => changes.push(c), onSaved: () => undefined };
    return { sheet, changes };
  }

  it("sends what is typed, hands it to the other device, and says when an edit lost", async () => {
    online();
    const [a, b] = [device(), device()];
    const key = newRowKey();
    a.sheet.update([row(key, "Premio"), row(newRowKey(), "")], TODAY);
    expect(await a.sheet.save()).toBe(true);
    expect((await loadSheet(db, "sales")).keys).toEqual([key]); // not the blank row

    await b.sheet.poll();
    expect(b.changes).toMatchObject([{ rows: [{ key, data: { carName: "Premio" } }], date: TODAY }]);
    b.sheet.update([row(key, "Premio")], TODAY);
    a.sheet.update([row(key, "Premio A")], TODAY);
    await a.sheet.save();
    b.sheet.update([row(key, "Premio B")], TODAY);
    await b.sheet.save();
    expect(b.changes.at(-1)).toMatchObject({ rows: [{ data: { carName: "Premio A" } }], lostEdits: true });
  });

  it("keeps the rows and runs nothing that depends on them while offline", async () => {
    vi.stubGlobal("fetch", async () => Promise.reject(new Error("offline")));
    const { sheet } = device();
    const key = newRowKey();
    sheet.update([row(key, "Premio")], TODAY);
    const task = vi.fn();
    expect(await sheet.act(task)).toBeNull();
    expect(task).not.toHaveBeenCalled();
    online();
    expect(await sheet.save()).toBe(true);
    expect((await loadSheet(db, "sales")).keys).toEqual([key]);
  });

  it("keeps an unsent edit from this browser, unless the row has since changed or gone", () => {
    const { sheet } = device();
    const stored = (key: string, rev: number) => ({ key, rev, liveId: null, memoId: null, data: { carName: "Stored" } });
    const kept = (key: string, rev: number | null) => ({ key, rev, json: '{"carName":"Mine"}' });
    const snapshot = { date: TODAY, keys: ["same", "newer"], rows: [stored("same", 5), stored("newer", 9)] };
    const mine = [kept("same", 5), kept("newer", 8), kept("gone", 3), kept("never-sent", null)];
    expect(sheet.adopt(mine, snapshot).map((r) => r.key)).toEqual(["same", "never-sent"]);
  });
});

it("blocks signing out only for a counted car that is on the sheet to be closed", async () => {
  await upsertLiveSaleRow(db, { saleDate: TODAY, row: saleRow }); // counted before sheets were shared
  expect(await getOpenCounterMemos(db)).toEqual([]);
  const sale = await countedSale();
  expect(await getOpenCounterMemos(db)).toMatchObject([{ memoId: sale.memoId, rowCount: 1 }]);
  await createSaleMemo(db, { saleDate: TODAY, rows: [{ ...saleRow, sheetKey: sale.key, sheetRev: sale.sheetRev }] });
  expect(await getOpenCounterMemos(db)).toEqual([]);

  const deleted = await countedSale();
  expect(await getOpenCounterMemos(db)).toHaveLength(1);
  await deleteSale(db, deleted.saleId);
  expect(await getOpenCounterMemos(db)).toEqual([]);
});

it("closes the sheet without its empty rows, so nothing is left to block signing out", async () => {
  const [car, empty] = [newRowKey(), newRowKey()];
  const { revs } = await saveRow(car, null, { carName: "Toyota Noah" });
  const cleared = await saveRow(empty, null, { carName: "" });
  const before = await count("main_sale");
  await createSaleMemo(db, {
    saleDate: TODAY,
    rows: [{ ...saleRow, sheetKey: car, sheetRev: revs[car]! }],
    emptyRows: [{ sheetKey: empty, sheetRev: cleared.revs[empty]! }],
  });
  expect(await count("main_sale")).toBe(before + 1);
  expect(await loadSheet(db, "sales")).toMatchObject({ date: null, keys: [] });
});

it("refuses to count a car as fully paid when part of its due is already collected", async () => {
  const key = newRowKey();
  const { revs } = await saveRow(key, null, { carName: "Part Paid" });
  const row = { ...saleRow, carName: "Part Paid", amountPaid: 200 };
  const live = await upsertLiveSaleRow(db, { sheetKey: key, sheetRev: revs[key]!, saleDate: TODAY, row });
  const due = (await listDues(db, {})).items.find((d) => d.carName === "Part Paid")!;
  await collectDuePayment(db, { dueId: due.dueId, amount: 100, paymentMethod: "cash", today: TODAY });
  const ref = { sheetKey: key, sheetRev: live.sheetRev!, saleDate: TODAY };
  await expect(upsertLiveSaleRow(db, { ...ref, row: { ...row, amountPaid: 500 } })).rejects.toThrow("already collected");
  await expect(upsertLiveSaleRow(db, { ...ref, row: { ...row, amountPaid: 400 } })).resolves.toMatchObject({ saleId: live.saleId });
});

describe("an invoice's changes", () => {
  it("reach the sale, its services, the car list and the open sheet", async () => {
    const { key, saleId } = await countedSale();
    await updateSaleFromBill(db, saleId, bill({
      carName: "Audi Q7 Test", color: "Champagne", discountAmount: "100", amountPaid: "1400", paymentStatus: "account", accountHolder: "Ikti",
      lines: [{ name: "full wash (sedan)", amount: "600" }, { name: "Roof Repair Test", amount: "900" }],
    }));
    const sale = (await listSalesToday(db, TODAY)).items.find((s) => s.saleId === saleId)!;
    expect(sale).toMatchObject({ carName: "Audi Q7 Test", color: "Champagne", grossTotal: "1500.00", discountAmount: "100.00", amountPaid: "1400.00", paymentStatus: "account", accountHolder: "Ikti" });
    expect(sale.serviceNames).toEqual(["Full Wash (Sedan)", "Roof Repair Test"]);
    expect(sale.serviceCharges?.map(Number)).toEqual([600, 900]);
    expect(await listCarNames(db)).toContain("Audi Q7 Test");
    const [row] = (await loadSheet(db, "sales")).rows;
    expect(row).toMatchObject({ key, liveId: saleId, data: { carName: "Audi Q7 Test", customColor: "Champagne", isCustomColor: true, grossTotal: "1500.00", accountHolder: "Ikti" } });
  });

  it("keep the services when no line changed, and turn a smaller payment into a due", async () => {
    const { saleIds: [saleId = 0] } = await createSaleMemo(db, { saleDate: TODAY, rows: [{ ...saleRow, carName: "Bill Due Car" }] });
    await updateSaleFromBill(db, saleId, bill({ carName: "Bill Due Car", amountPaid: "200" }));
    const due = (await listDues(db, {})).items.find((d) => d.carName === "Bill Due Car")!;
    expect(due.dueTotal).toBe("300.00");
    await collectDuePayment(db, { dueId: due.dueId, amount: 250, paymentMethod: "cash", today: TODAY });
    await expect(updateSaleFromBill(db, saleId, bill({ carName: "Bill Due Car", amountPaid: "400" }))).rejects.toThrow("already collected");
  });

  it("are refused when they can't be right", async () => {
    const { saleId } = await countedSale();
    await expect(updateSaleFromBill(db, saleId, bill({ amountPaid: "501" }))).rejects.toThrow("more than");
    await expect(updateSaleFromBill(db, saleId, bill({ discountAmount: "501" }))).rejects.toThrow("Discount");
    await expect(updateSaleFromBill(db, saleId, bill({ paymentStatus: "account" }))).rejects.toThrow("whose account");
    await expect(updateSaleFromBill(db, saleId, bill({ paymentStatus: "due" }))).rejects.toThrow("New Sale Memo");
    await expect(updateSaleFromBill(db, saleId, bill({ saleDate: "2026-01-01" }))).rejects.toThrow("open counter sheet");
    await expect(updateSaleFromBill(db, 99_999_999, bill())).rejects.toThrow("removed");
  });
});

it("remembers each car name once, without a colour", async () => {
  for (const carName of ["Zeta Premio", " zeta  premio ", "ZETA PREMIO"]) {
    await createSaleMemo(db, { saleDate: TODAY, rows: [{ ...saleRow, carName }] });
  }
  expect((await listCarNames(db)).filter((n) => /zeta/i.test(n))).toEqual(["Zeta Premio"]);
  expect(await db.get("SELECT car_color AS c FROM main_car WHERE car_name = 'Zeta Premio'")).toEqual({ c: "" });
});

it("adds up the payments received per method for the day, month and year, with collected dues", async () => {
  const before = await getPaymentsReceived(db, TODAY);
  await createSaleMemo(db, { saleDate: TODAY, rows: [{ ...saleRow, carName: "Received Car", amountPaid: 200 }] });
  const due = (await listDues(db, {})).items.find((d) => d.carName === "Received Car")!;
  await collectDuePayment(db, { dueId: due.dueId, amount: 100, paymentMethod: "cash", today: TODAY });
  const after = await getPaymentsReceived(db, TODAY);
  for (const period of ["daily", "monthly", "yearly"] as const) {
    expect(Number(after[period].totalReceived) - Number(before[period].totalReceived)).toBeCloseTo(300, 2);
  }
});
