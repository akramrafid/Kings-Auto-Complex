import type { Db } from "@/lib/db";
import { isValidIsoDate } from "@/lib/dates";

export interface DateRange {
  startDate: string;
  endDate: string;
}

export async function getReportRangePref(
  db: Db,
  prefKey: string,
  fallback: DateRange
): Promise<DateRange> {
  const row = await db.get<{ start_date: string; end_date: string }>(
    `SELECT start_date, end_date FROM app_report_prefs
     WHERE pref_key = ? AND updated_at > datetime('now', '-14 days')`, // forgotten after two weeks, like the old app
    prefKey
  );

  if (
    row &&
    isValidIsoDate(row.start_date) &&
    isValidIsoDate(row.end_date) &&
    row.start_date <= row.end_date
  ) {
    return { startDate: row.start_date, endDate: row.end_date };
  }
  return fallback;
}

export async function getReportRangePrefs(
  db: Db,
  prefKeys: string[]
): Promise<Map<string, DateRange>> {
  const result = new Map<string, DateRange>();
  if (prefKeys.length === 0) return result;
  const placeholders = prefKeys.map(() => "?").join(", ");
  const rows = await db.all<{ pref_key: string; start_date: string; end_date: string }>(
    `SELECT pref_key, start_date, end_date FROM app_report_prefs
     WHERE pref_key IN (${placeholders}) AND updated_at > datetime('now', '-14 days')`,
    ...prefKeys
  );
  for (const row of rows) {
    if (
      isValidIsoDate(row.start_date) &&
      isValidIsoDate(row.end_date) &&
      row.start_date <= row.end_date
    ) {
      result.set(row.pref_key, { startDate: row.start_date, endDate: row.end_date });
    }
  }
  return result;
}

export async function saveReportRangePref(
  db: Db,
  prefKey: string,
  startDate: string,
  endDate: string
): Promise<void> {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || startDate > endDate) {
    return;
  }
  await db.run(
    `INSERT INTO app_report_prefs (pref_key, start_date, end_date, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(pref_key) DO UPDATE SET
       start_date = excluded.start_date,
       end_date = excluded.end_date,
       updated_at = datetime('now')`,
    prefKey,
    startDate,
    endDate
  );
}
