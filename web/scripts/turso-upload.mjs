#!/usr/bin/env node
/**
 * Uploads a local SQLite database (default: ../kingsapp/db.sqlite3) into a Turso cloud database.
 * Opens the local SQLite file read-only so the source database is never modified.
 *
 * Usage:
 *   npm run turso:upload                                  # uploads ../kingsapp/db.sqlite3
 *   npm run turso:upload -- --file ../golden/anon/db.anon.sqlite3
 *   npm run turso:upload -- --force                       # replaces existing main_* tables in Turso
 */
import { createClient } from "@libsql/client/http";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { resolveFromWeb, tursoConfig } from "./env.mjs";

const BATCH_SIZE = 200;

const APP_SCHEMA_SQL = `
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

  CREATE TABLE IF NOT EXISTS app_login_attempt (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    attempted_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_app_login_attempt_time ON app_login_attempt(attempted_at);
  CREATE INDEX IF NOT EXISTS idx_app_login_attempt_user ON app_login_attempt(username, attempted_at);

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
`;

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

async function main() {
  const args = process.argv.slice(2);
  let fileArg = "../kingsapp/db.sqlite3";
  let force = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--file" && args[i + 1]) fileArg = args[++i];
    else if (args[i] === "--force") force = true;
  }

  const cfg = tursoConfig();
  if (!cfg || !cfg.authToken) {
    console.error("Missing TURSO_DATABASE_URL or TURSO_AUTH_TOKEN.");
    console.error("Set them in web/.env.local or your shell environment before running turso:upload.");
    process.exit(1);
  }

  const sourcePath = resolveFromWeb(fileArg);
  if (!fs.existsSync(sourcePath)) {
    console.error(`Source SQLite file not found: ${sourcePath}`);
    process.exit(1);
  }

  console.log(`Reading local SQLite (read-only): ${sourcePath}`);
  console.log(`Target Turso database: ${cfg.url}`);

  const localDb = new DatabaseSync(sourcePath, { readOnly: true });
  const remote = createClient({ url: cfg.url, authToken: cfg.authToken });

  try {
    const tables = localDb
      .prepare(
        `SELECT name, sql FROM sqlite_master
         WHERE type = 'table' AND name LIKE 'main_%' AND sql IS NOT NULL
         ORDER BY name ASC`
      )
      .all();

    if (tables.length === 0) {
      console.error("No main_* tables found in source database.");
      process.exit(1);
    }

    const indexes = localDb
      .prepare(
        `SELECT name, sql FROM sqlite_master
         WHERE type = 'index' AND tbl_name LIKE 'main_%' AND sql IS NOT NULL
         ORDER BY name ASC`
      )
      .all();

    // Safety guard: refuse to overwrite an already-populated Turso DB unless --force is given
    const existingRemoteTables = await remote.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'main_%'"
    );
    if (existingRemoteTables.rows.length > 0 && !force) {
      let existingRows = 0;
      for (const r of existingRemoteTables.rows) {
        const c = await remote.execute(`SELECT COUNT(*) AS c FROM ${quoteIdent(r.name)}`);
        existingRows += Number(c.rows[0]?.c ?? 0);
      }
      if (existingRows > 0) {
        console.error(
          `Target Turso database already contains ${existingRows} row(s) across ${existingRemoteTables.rows.length} main_* tables.`
        );
        console.error("Refusing to overwrite live data. Re-run with --force only if you intentionally want to replace all main_* tables.");
        process.exit(1);
      }
    }

    if (force && existingRemoteTables.rows.length > 0) {
      console.log("Dropping existing main_* tables on Turso (--force)...");
      const drops = existingRemoteTables.rows.map((r) => `DROP TABLE IF EXISTS ${quoteIdent(r.name)}`);
      await remote.migrate(drops);
    }

    // 1. Create all main_* tables
    console.log(`Creating ${tables.length} main_* tables...`);
    const createStmts = tables.map((t) =>
      t.sql.replace(/^CREATE TABLE\s+/i, "CREATE TABLE IF NOT EXISTS ")
    );
    await remote.migrate(createStmts);

    // 2. Copy all rows table by table in batches (with FK checks suspended per batch via migrate)
    const expectedCounts = [];
    for (const t of tables) {
      const tableName = t.name;
      const rows = localDb.prepare(`SELECT * FROM ${quoteIdent(tableName)}`).all();
      expectedCounts.push({ tableName, expected: rows.length });

      if (rows.length === 0) {
        console.log(`  ${tableName}: 0 rows`);
        continue;
      }

      const cols = Object.keys(rows[0]);
      const colList = cols.map(quoteIdent).join(", ");
      const placeholders = cols.map(() => "?").join(", ");
      const insertSql = `INSERT INTO ${quoteIdent(tableName)} (${colList}) VALUES (${placeholders})`;

      for (let i = 0; i < rows.length; i += BATCH_SIZE) {
        const chunk = rows.slice(i, i + BATCH_SIZE);
        const batch = chunk.map((row) => ({
          sql: insertSql,
          args: cols.map((c) => {
            const v = row[c];
            return v === undefined ? null : v;
          }),
        }));
        await remote.migrate(batch);
      }
      console.log(`  ${tableName}: uploaded ${rows.length} row(s)`);
    }

    // 3. Copy sqlite_sequence for main_* tables so AUTOINCREMENT continues from the exact next ID
    const hasSeq = localDb
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'")
      .get();
    if (hasSeq) {
      const seqRows = localDb
        .prepare("SELECT name, seq FROM sqlite_sequence WHERE name LIKE 'main_%'")
        .all();
      if (seqRows.length > 0) {
        const seqStmts = [
          "DELETE FROM sqlite_sequence WHERE name LIKE 'main_%'",
          ...seqRows.map((s) => ({
            sql: "INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)",
            args: [s.name, s.seq],
          })),
        ];
        try {
          await remote.migrate(seqStmts);
        } catch {
          // sqlite_sequence may not exist yet if no AUTOINCREMENT tables were populated
        }
      }
    }

    // 4. Recreate indexes and ensure app_* tables
    if (indexes.length > 0) {
      console.log(`Creating ${indexes.length} index(es)...`);
      const indexStmts = indexes.map((idx) =>
        idx.sql.replace(/^CREATE\s+(UNIQUE\s+)?INDEX\s+/i, "CREATE $1INDEX IF NOT EXISTS ")
      );
      await remote.migrate(indexStmts);
    }

    console.log("Ensuring app_* tables...");
    await remote.executeMultiple(APP_SCHEMA_SQL);

    // 5. Verify exact row counts for every table
    console.log("\nVerifying row counts:");
    let mismatches = 0;
    for (const { tableName, expected } of expectedCounts) {
      const res = await remote.execute(`SELECT COUNT(*) AS c FROM ${quoteIdent(tableName)}`);
      const actual = Number(res.rows[0]?.c ?? 0);
      const ok = actual === expected;
      if (!ok) mismatches++;
      console.log(`  ${ok ? "OK" : "MISMATCH"}  ${tableName}: ${actual}/${expected}`);
    }

    if (mismatches > 0) {
      console.error(`\nUpload verification failed with ${mismatches} table count mismatch(es).`);
      process.exit(1);
    }

    console.log("\nUpload complete and verified.");
    console.log("Next step: run `npm run owner:create` to create your client's login username and password on Turso.");
  } finally {
    localDb.close();
    remote.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
