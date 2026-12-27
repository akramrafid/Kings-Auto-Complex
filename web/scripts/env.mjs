import fs from "node:fs";
import path from "node:path";

const webDir = path.resolve(import.meta.dirname, "..");

/**
 * SQL that picks the shop's own data out of sqlite_master: the old app's tables and what the new app
 * adds to them. Logins stay out of uploads and online backups; the app creates its missing tables itself.
 */
export const SHOP_TABLES = `(tbl_name GLOB 'main_*' OR tbl_name IN ('app_sale_meta', 'app_sale_staff', 'app_sale_service', 'app_due_payment', 'app_due_meta', 'app_archived_entity', 'app_report_prefs', 'app_removed_sale', 'app_sheet_row', 'app_salary_period'))`;

/** Loads web/.env.local if present without overwriting env vars already set in the shell. */
export function loadEnv() {
  const envFile = path.join(webDir, ".env.local");
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
}

/** Returns Turso connection config when TURSO_DATABASE_URL is configured, or null for local mode. */
export function tursoConfig() {
  loadEnv();
  const url = process.env.TURSO_DATABASE_URL?.trim();
  if (!url) return null;
  const authToken = process.env.TURSO_AUTH_TOKEN?.trim() || undefined;
  return { url, authToken };
}

/** The local SQLite database file: DATABASE_PATH from the environment or web/.env.local. */
export function databasePath() {
  loadEnv();
  const dbRel = process.env.DATABASE_PATH || "../data/db.work.sqlite3";
  const dbPath = path.isAbsolute(dbRel) ? dbRel : path.resolve(webDir, dbRel);
  if (!fs.existsSync(dbPath)) {
    console.error(`Database file not found: ${dbPath}`);
    process.exit(1);
  }
  return dbPath;
}

export function resolveFromWeb(relOrAbs) {
  return path.isAbsolute(relOrAbs) ? relOrAbs : path.resolve(webDir, relOrAbs);
}
