import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const globalForDb = globalThis as unknown as {
  __kacDb?: DatabaseSync;
  __kacDbPath?: string;
};

function resolveDatabasePath(): string {
  const configured = process.env.DATABASE_PATH?.trim() || "../data/db.work.sqlite3";
  if (path.isAbsolute(configured)) {
    return configured;
  }

  const candidateFromCwd = path.resolve(/*turbopackIgnore: true*/ process.cwd(), configured);
  if (fs.existsSync(/*turbopackIgnore: true*/ candidateFromCwd)) {
    return candidateFromCwd;
  }

  // Fallback when invoked from repo root rather than web/
  const candidateFromWeb = path.resolve(/*turbopackIgnore: true*/ process.cwd(), "web", configured);
  if (fs.existsSync(/*turbopackIgnore: true*/ candidateFromWeb)) {
    return candidateFromWeb;
  }

  return candidateFromCwd;
}

/**
 * Ensures additive app-owned tables exist without modifying any Django main_* table.
 */
export function ensureAppSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = DELETE; -- one file: WAL would leave recent sales in a -wal file that a copied backup misses
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS app_user (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT 'Owner',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_session (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_app_session_user ON app_session(user_id);
    CREATE INDEX IF NOT EXISTS idx_app_session_expires ON app_session(expires_at);

    CREATE TABLE IF NOT EXISTS app_archived_entity (
      entity_type TEXT NOT NULL CHECK (entity_type IN ('staff', 'service')),
      entity_id INTEGER NOT NULL,
      archived_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (entity_type, entity_id)
    );

    CREATE TABLE IF NOT EXISTS app_due_payment (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      due_id INTEGER NOT NULL REFERENCES main_dues(due_id) ON DELETE CASCADE,
      amount TEXT NOT NULL,
      paid_date TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_app_due_payment_date ON app_due_payment(paid_date);
    CREATE INDEX IF NOT EXISTS idx_app_due_payment_due ON app_due_payment(due_id);

    CREATE TABLE IF NOT EXISTS app_sale_meta (
      sale_id INTEGER PRIMARY KEY REFERENCES main_sale(sale_id) ON DELETE CASCADE,
      gross_total TEXT NOT NULL,
      discount_percent TEXT NOT NULL DEFAULT '0',
      discount_amount TEXT NOT NULL DEFAULT '0'
    );

    CREATE TABLE IF NOT EXISTS app_report_prefs (
      pref_key TEXT PRIMARY KEY,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

export function openDatabaseAt(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  ensureAppSchema(db);
  return db;
}

export function getDb(): DatabaseSync {
  const dbPath = resolveDatabasePath();
  if (!globalForDb.__kacDb || globalForDb.__kacDbPath !== dbPath) {
    if (globalForDb.__kacDb) {
      try {
        globalForDb.__kacDb.close();
      } catch {
        // ignore close error on hot reload
      }
    }
    if (!fs.existsSync(/*turbopackIgnore: true*/ dbPath)) {
      throw new Error(
        `SQLite database not found at "${dbPath}". Set DATABASE_PATH in web/.env.local.`
      );
    }
    globalForDb.__kacDb = openDatabaseAt(dbPath);
    globalForDb.__kacDbPath = dbPath;
  }
  return globalForDb.__kacDb;
}

export function runTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // already rolled back
    }
    throw error;
  }
}
