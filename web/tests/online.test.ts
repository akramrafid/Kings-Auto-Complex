/** The website's data: uploading it to Turso, using it there, and getting it back. Uses the stand-in, not Turso itself. */
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabaseAt, openTursoDatabase } from "@/lib/db";
import { setStaffArchived } from "@/server/catalog";
import { collectDuePayment } from "@/server/dues";
import { getDashboardData, getMonthlyStatement, getMonthToMonthStatement } from "@/server/reports";
import { createSaleMemo, deleteSale, getNextMemoId } from "@/server/sales";
import { startStandIn, type StandIn } from "./turso-stand-in";

const TODAY = "2026-12-17";
const line = { staffId: 7, customerMobile: "01712345678", carName: "Noah", color: "white", carReg: "", serviceId: 7, grossTotal: 500, discountPercent: 10, amountPaid: 0, paymentStatus: "unpaid" as const };

let dir: string;
let turso: StandIn;
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "kac-online-"));
  turso = await startStandIn(path.join(dir, "turso.sqlite3"));
});
afterEach(async () => {
  await turso.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

function script(...args: string[]): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ["--no-warnings", ...args],
      { env: { ...process.env, TURSO_DATABASE_URL: turso.url, TURSO_AUTH_TOKEN: "test" } },
      (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, output: stdout + stderr })
    );
  });
}

function tableNames(file: string): string[] {
  const db = new DatabaseSync(file, { readOnly: true });
  const rows = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as Array<{ name: string }>;
  db.close();
  return rows.map((row) => row.name);
}

/** Every row of the shop's data, with whole numbers and decimals told apart. */
function shopData(file: string): Record<string, unknown[]> {
  const db = new DatabaseSync(file, { readOnly: true });
  const tables = tableNames(file).filter((name) => name.startsWith("main_") || ["app_sale_meta", "app_sale_staff", "app_sale_service", "app_due_payment", "app_due_meta", "app_archived_entity", "app_removed_sale"].includes(name));
  const data = Object.fromEntries(
    tables.map((name) => {
      const rows = db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`);
      rows.setReadBigInts(true);
      return [name, rows.all()];
    })
  );
  db.close();
  return data;
}

// Only once, although every test file runs for both modes
describe.runIf(process.env.TEST_CLOUD)("the shop's data online", () => {
  it("goes up, comes back and is restored without losing a row", async () => {
    const source = path.join(dir, "shop.sqlite3");
    fs.copyFileSync("../golden/anon/db.anon.sqlite3", source);
    const shop = await openDatabaseAt(source); // the new app was already used on the shop PC
    const memo = await createSaleMemo(shop, { saleDate: TODAY, rows: [line] });
    await collectDuePayment(shop, { dueId: memo.dueIds[0]!, amount: 200, today: TODAY });
    await setStaffArchived(shop, 7, true);
    await shop.close();

    expect(await script("scripts/turso-upload.mjs", "--file", source)).toMatchObject({ code: 0 });
    const online = path.join(dir, "turso.sqlite3");
    expect(shopData(online)).toEqual(shopData(source));

    const db = await openTursoDatabase(turso.url);
    expect(await getNextMemoId(db)).toBe(memo.memoId + 1);
    await createSaleMemo(db, { saleDate: TODAY, rows: [line, line] });
    const mistake = (await createSaleMemo(db, { saleDate: TODAY, rows: [line] })).saleIds[0]!;
    await deleteSale(db, mistake);

    const again = await script("scripts/turso-upload.mjs", "--file", source); // would lose the new memo
    expect(again.code).toBe(1);
    expect(again.output).toContain("Nothing was changed");

    const backup = await script("scripts/backup.mjs", dir);
    expect(backup.output).toContain(`the latest sale is dated ${TODAY}.`);
    const file = path.join(dir, fs.readdirSync(dir).find((name) => name.startsWith("online-"))!);
    expect(shopData(file)).toEqual(shopData(online));
    expect(tableNames(file).filter((name) => /user|session|attempt/.test(name))).toEqual(["django_session"]); // no logins, only the old app's empty table

    await createSaleMemo(db, { saleDate: TODAY, rows: [line] });
    expect(await script("scripts/turso-upload.mjs", "--file", file, "--force")).toMatchObject({ code: 0 });
    expect(shopData(online)).toEqual(shopData(file));
    expect(await getNextMemoId(db)).toBe(memo.memoId + 3); // 1 memo per sale row (+2 from 2-row save, deleted mistake not counted)
    expect((await createSaleMemo(db, { saleDate: TODAY, rows: [line] })).saleIds[0]).toBe(mistake + 1); // the deleted sale's row ID isn't reused
    await db.close();
  }, 60_000);

  it("says what to do when an upload stops halfway", async () => {
    const upload = script("scripts/turso-upload.mjs", "--file", "../golden/anon/db.anon.sqlite3");
    while (turso.trips() < 20) await new Promise((resolve) => setTimeout(resolve, 5));
    await turso.close();
    const { code, output } = await upload;
    expect(code).toBe(1);
    expect(output).toContain("Run the same command again with --force");
  });

  it("says so, and leaves no file, when there is nothing to back up", async () => {
    const result = await script("scripts/backup.mjs", dir);
    expect(result.code).toBe(1);
    expect(result.output).toContain("No backup was made. The Turso database has no shop data yet.");
    expect(fs.readdirSync(dir).filter((name) => name.startsWith("online-"))).toEqual([]);
  });

  it("saves a long memo in a few trips, and gives two memos saved at once their own numbers", async () => {
    fs.copyFileSync("../golden/anon/db.anon.sqlite3", path.join(dir, "turso.sqlite3"));
    const db = await openTursoDatabase(turso.url);
    const before = turso.trips();
    await createSaleMemo(db, { saleDate: TODAY, rows: Array.from({ length: 21 }, () => line) });
    expect(turso.trips() - before).toBeLessThanOrEqual(6); // Turso stops a transaction after 5 seconds

    const next = await getNextMemoId(db);
    const saved = await Promise.all([1, 2, 3].map(() => createSaleMemo(db, { saleDate: TODAY, rows: [line, line] })));
    const allMemos = saved.flatMap((m) => m.memoIds).sort((a, b) => a - b);
    expect(allMemos).toEqual([next, next + 1, next + 2, next + 3, next + 4, next + 5]);
    await expect(createSaleMemo(db, { saleDate: TODAY, rows: [line, { ...line, staffId: null as never }] })).rejects.toThrow(); // undone as a whole
    expect(await getNextMemoId(db)).toBe(next + 6);
    await db.close();
  });

  it("loads Dashboard in 1 Turso round trip, Monthly Statement in 1-2, and Month-to-Month in 2", async () => {
    fs.copyFileSync("../golden/anon/db.anon.sqlite3", path.join(dir, "turso.sqlite3"));
    const db = await openTursoDatabase(turso.url);

    const t0 = turso.trips();
    const dash = await getDashboardData(db, TODAY);
    expect(turso.trips() - t0).toBe(1);
    expect(dash.twelveMonthSeries).toHaveLength(12);

    const t1 = turso.trips();
    await getMonthlyStatement(db, { startDate: "2026-12-01", endDate: TODAY, today: TODAY });
    expect(turso.trips() - t1).toBe(1);

    const t2 = turso.trips();
    const m2m = await getMonthToMonthStatement(db, TODAY);
    expect(turso.trips() - t2).toBe(2);
    expect(m2m.rows).toHaveLength(12);

    await db.close();
  });
});
