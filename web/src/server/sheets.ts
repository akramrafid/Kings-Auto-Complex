import { todayInDhaka } from "@/lib/dates";
import { runTransaction, type Db, type DbExecutor, type Statement } from "@/lib/db";
import { toMoneyString } from "@/lib/money";
import type { SheetName, SheetRow, SheetSaveResult, SheetSnapshot, TodayFigures } from "@/lib/shared-sheet";
import { calculatePeriodFinancials } from "@/server/reports";

/** The sheet's date sits beside its rows, under a key no row can have. */
const DATE_KEY = "@date";

const CHANGED_ELSEWHERE =
  "This sheet was just changed, saved or cleared on another device. Check the rows, then try again.";

interface StoredRow {
  row_key: string;
  rev: number;
  live_id: number | null;
}

/** Which sheet row a request acts on, and the version of it that the device was showing. */
export interface SheetRef {
  sheetKey?: string | null;
  sheetRev?: number | null;
}

const dropDateIfEmpty = (sheet: SheetName): Statement => ({
  sql: `DELETE FROM app_sheet_row WHERE sheet = ? AND row_key = '${DATE_KEY}'
        AND NOT EXISTS (SELECT 1 FROM app_sheet_row WHERE sheet = ? AND row_key <> '${DATE_KEY}')`,
  args: [sheet, sheet],
});

const dropRow = (sheet: SheetName, key: string): Statement => ({
  sql: "DELETE FROM app_sheet_row WHERE sheet = ? AND row_key = ?",
  args: [sheet, key],
});

async function storedRows(tx: DbExecutor, sheet: SheetName): Promise<Map<string, StoredRow>> {
  const rows = await tx.all<StoredRow>("SELECT row_key, rev, live_id FROM app_sheet_row WHERE sheet = ?", sheet);
  return new Map(rows.map((r) => [r.row_key, r]));
}

/** Today's money without the open sale sheet's own rows, which the sheet adds itself as they are typed. */
async function getTodayFigures(db: Db): Promise<TodayFigures> {
  const today = todayInDhaka();
  const [all, onSheet, lastMemo] = await Promise.all([
    calculatePeriodFinancials(db, today, today),
    db.get<{ t: number | string }>(
      `SELECT COALESCE(SUM(s.sale_total), 0) AS t
       FROM app_sheet_row r JOIN main_sale s ON s.sale_id = r.live_id
       WHERE r.sheet = 'sales' AND s.sale_date = ?`,
      today
    ),
    db.get<{ id: number | null }>("SELECT MAX(memo_id) AS id FROM main_sale"),
  ]);
  return {
    nextMemoId: (lastMemo?.id ?? 0) + 1,
    otherSales: toMoneyString(all.sales.minus(onSheet?.t ?? 0)),
    duesReceived: toMoneyString(all.duesReceived),
    expenses: toMoneyString(all.costs),
    salaries: toMoneyString(all.salaries),
  };
}

/** The open sheet as every device sees it; with `since`, only the rows changed after that rev. */
export async function loadSheet(db: Db, sheet: SheetName, since = 0): Promise<SheetSnapshot> {
  const memo = sheet === "sales" ? "(SELECT memo_id FROM main_sale WHERE sale_id = r.live_id)" : "NULL";
  const [[keys, rows, date], today] = await Promise.all([
    db.batchRead([
      { sql: `SELECT row_key FROM app_sheet_row WHERE sheet = ? AND row_key <> '${DATE_KEY}'`, args: [sheet] },
      {
        sql: `SELECT r.row_key, r.rev, r.live_id, r.data, ${memo} AS memo_id
              FROM app_sheet_row r WHERE r.sheet = ? AND r.rev > ? AND r.row_key <> '${DATE_KEY}' ORDER BY r.row_key`,
        args: [sheet, since],
      },
      { sql: `SELECT data FROM app_sheet_row WHERE sheet = ? AND row_key = '${DATE_KEY}'`, args: [sheet] },
    ]),
    sheet === "sales" ? getTodayFigures(db) : undefined,
  ]);
  return {
    date: date?.[0] ? String(date[0].data) : null,
    keys: (keys ?? []).map((r) => String(r.row_key)),
    rows: (rows ?? []).map(
      (r): SheetRow => ({
        key: String(r.row_key),
        rev: Number(r.rev),
        liveId: r.live_id === null ? null : Number(r.live_id),
        memoId: r.memo_id === null ? null : Number(r.memo_id),
        data: JSON.parse(String(r.data)) as Record<string, unknown>,
      })
    ),
    today,
    todayDate: todayInDhaka(),
  };
}

/**
 * Stores the rows one device changed. A row that another device changed first is not overwritten:
 * it comes back in `lost`, and that device's version stands.
 */
export async function saveSheetRows(
  db: Db,
  sheet: SheetName,
  input: {
    date: string;
    setDate: boolean;
    rows: Array<{ key: string; rev: number | null; liveId?: number | null; data: Record<string, unknown> }>;
    removed: string[];
  }
): Promise<SheetSaveResult> {
  return runTransaction(db, async (tx) => {
    const stored = await storedRows(tx, sheet);
    const lost: string[] = [];
    const accepted: Array<{ key: string; put: Statement }> = [];
    for (const row of input.rows) {
      const old = stored.get(row.key);
      if (row.rev !== null && old?.rev !== row.rev) {
        lost.push(row.key);
        continue;
      }
      let liveId = old?.live_id ?? null;
      if (!old && row.liveId) {
        // Counted live before sheets were shared: whichever device brings the row first keeps it
        const taken = [...stored.values()].some((r) => r.live_id === row.liveId);
        const table = sheet === "sales" ? "main_sale WHERE sale_id" : "main_cost WHERE cost_id";
        if (taken || !(await tx.get(`SELECT 1 AS found FROM ${table} = ?`, row.liveId))) {
          lost.push(row.key);
          continue;
        }
        liveId = row.liveId;
      }
      // REPLACE gives the row a new AUTOINCREMENT rev: never reused, so other devices always see the change
      accepted.push({
        key: row.key,
        put: {
          sql: "INSERT OR REPLACE INTO app_sheet_row (sheet, row_key, live_id, data) VALUES (?, ?, ?, ?)",
          args: [sheet, row.key, liveId, JSON.stringify(row.data)],
        },
      });
    }

    const removals = input.removed.flatMap((key): Statement[] => {
      const liveId = stored.get(key)?.live_id;
      return liveId && sheet === "expenses"
        ? [{ sql: "DELETE FROM main_cost WHERE cost_id = ?", args: [liveId] }, dropRow(sheet, key)]
        : [dropRow(sheet, key)];
    });

    const saved = await tx.batch([
      ...accepted.map((row) => row.put),
      {
        sql: `INSERT OR ${input.setDate ? "REPLACE" : "IGNORE"} INTO app_sheet_row (sheet, row_key, data)
              VALUES (?, '${DATE_KEY}', ?)`,
        args: [sheet, input.date],
      },
      ...removals,
      dropDateIfEmpty(sheet),
    ]);
    const date = await tx.get<{ data: string }>(
      `SELECT data FROM app_sheet_row WHERE sheet = ? AND row_key = '${DATE_KEY}'`,
      sheet
    );
    return {
      revs: Object.fromEntries(accepted.map((row, i) => [row.key, saved[i]!.lastInsertRowid])),
      lost,
      date: date?.data ?? null,
    };
  });
}

/** The sale or expense this row is already counted as. Refuses a row that another device has since changed. */
export async function liveIdOfSheetRow(tx: DbExecutor, sheet: SheetName, ref: SheetRef): Promise<number | null> {
  const row = (await storedRows(tx, sheet)).get(ref.sheetKey ?? "");
  if (!row || row.rev !== ref.sheetRev) throw new Error(CHANGED_ELSEWHERE);
  return row.live_id;
}

/** Records what the row is now counted as (null: no longer counted) and returns its new rev. */
export async function linkSheetRow(
  tx: DbExecutor,
  sheet: SheetName,
  key: string,
  liveId: number | null
): Promise<number> {
  const res = await tx.run(
    `INSERT OR REPLACE INTO app_sheet_row (sheet, row_key, live_id, data)
     SELECT sheet, row_key, ?, data FROM app_sheet_row WHERE sheet = ? AND row_key = ?`,
    liveId,
    sheet,
    key
  );
  return res.lastInsertRowid;
}

/** Takes the row counted as this sale or expense off the open sheet, if it is on it. */
export async function deleteLiveSheetRow(tx: DbExecutor, sheet: SheetName, liveId: number): Promise<void> {
  await tx.batch([
    { sql: "DELETE FROM app_sheet_row WHERE sheet = ? AND live_id = ?", args: [sheet, liveId] },
    dropDateIfEmpty(sheet),
  ]);
}

/**
 * Takes rows off the sheet in the same transaction that saves or removes them, so two devices can't
 * both save one row. Returns what each row with a key is already counted as.
 */
export async function claimSheetRows(
  tx: DbExecutor,
  sheet: SheetName,
  refs: SheetRef[]
): Promise<Map<string, number | null>> {
  const claimed = new Map<string, number | null>();
  const keyed = refs.filter((r) => r.sheetKey);
  if (keyed.length === 0) return claimed;
  const stored = await storedRows(tx, sheet);
  for (const ref of keyed) {
    const row = stored.get(ref.sheetKey!);
    if (!row || row.rev !== ref.sheetRev || claimed.has(row.row_key)) throw new Error(CHANGED_ELSEWHERE);
    claimed.set(row.row_key, row.live_id);
  }
  await tx.batch([...[...claimed.keys()].map((key) => dropRow(sheet, key)), dropDateIfEmpty(sheet)]);
  return claimed;
}
