import type { DatabaseSync } from "node:sqlite";
import { isValidIsoDate } from "@/lib/dates";

export interface DateRange {
  startDate: string;
  endDate: string;
}

export function getReportRangePref(
  db: DatabaseSync,
  prefKey: string,
  fallback: DateRange
): DateRange {
  const row = db
    .prepare(
      `SELECT start_date, end_date FROM app_report_prefs
       WHERE pref_key = ? AND updated_at > datetime('now', '-14 days')` // forgotten after two weeks, like the old app
    )
    .get(prefKey) as { start_date: string; end_date: string } | undefined;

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

export function saveReportRangePref(
  db: DatabaseSync,
  prefKey: string,
  startDate: string,
  endDate: string
): void {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || startDate > endDate) {
    return;
  }
  db.prepare(
    `INSERT INTO app_report_prefs (pref_key, start_date, end_date, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(pref_key) DO UPDATE SET
       start_date = excluded.start_date,
       end_date = excluded.end_date,
       updated_at = datetime('now')`
  ).run(prefKey, startDate, endDate);
}
