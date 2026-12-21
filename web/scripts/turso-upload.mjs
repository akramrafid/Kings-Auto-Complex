#!/usr/bin/env node
/**
 * Uploads a local SQLite database (default: ../kingsapp/db.sqlite3) into a Turso cloud database.
 * Opens the local SQLite file read-only so the source database is never modified.
 *
 * Usage:
 *   npm run turso:upload                                  # uploads ../kingsapp/db.sqlite3
 *   npm run turso:upload -- --file ../golden/anon/db.anon.sqlite3
 *   npm run turso:upload -- --file ../backups/online-<date>.sqlite3 --force    # restores a backup: replaces all shop data in Turso
 */
import { createClient } from "@libsql/client/http";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { resolveFromWeb, SHOP_TABLES, tursoConfig } from "./env.mjs";

const BATCH_SIZE = 200;
let halfway = false; // the data on Turso is incomplete from the first change until the final check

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
         WHERE type = 'table' AND ${SHOP_TABLES} AND sql IS NOT NULL
         ORDER BY name ASC`
      )
      .all();

    if (tables.length === 0) {
      console.error("No shop data found in the source database.");
      process.exit(1);
    }

    // An out-of-date copy uploads just as happily, so say how far this one goes
    const { memos, last } = localDb.prepare("SELECT COUNT(DISTINCT memo_id) AS memos, MAX(sale_date) AS last FROM main_sale").get();
    console.log(`It holds ${memos} memos; the latest sale is dated ${last}.`);

    const indexes = localDb
      .prepare(
        `SELECT name, sql FROM sqlite_master
         WHERE type = 'index' AND ${SHOP_TABLES} AND sql IS NOT NULL
         ORDER BY name ASC`
      )
      .all();

    // Safety guard: refuse to overwrite an already-populated Turso DB unless --force is given
    const existingRemoteTables = await remote.execute(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND ${SHOP_TABLES}`
    );
    if (existingRemoteTables.rows.length > 0 && !force) {
      let existingRows = 0;
      for (const r of existingRemoteTables.rows) {
        const c = await remote.execute(`SELECT COUNT(*) AS c FROM ${quoteIdent(r.name)}`);
        existingRows += Number(c.rows[0]?.c ?? 0);
      }
      if (existingRows > 0) {
        console.error(
          `The Turso database already holds ${existingRows} row(s) in ${existingRemoteTables.rows.length} tables.`
        );
        console.error("Nothing was changed. Everything entered online would be lost: run backup.bat first, then add --force to replace it.");
        process.exit(1);
      }
    }

    halfway = true;
    if (force && existingRemoteTables.rows.length > 0) {
      console.log("Removing the shop data that is on Turso now (--force)...");
      await remote.migrate(
        existingRemoteTables.rows.map(({ name }) =>
          // The app creates its own tables only when it starts, so a running website still needs them
          name.startsWith("app_") ? `DELETE FROM ${quoteIdent(name)}` : `DROP TABLE ${quoteIdent(name)}`
        )
      );
    }

    // 1. Create the tables
    console.log(`Creating ${tables.length} tables...`);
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

    // 3. Copy sqlite_sequence so AUTOINCREMENT continues from the exact next ID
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

    // 4. Recreate indexes
    if (indexes.length > 0) {
      console.log(`Creating ${indexes.length} index(es)...`);
      const indexStmts = indexes.map((idx) =>
        idx.sql.replace(/^CREATE\s+(UNIQUE\s+)?INDEX\s+/i, "CREATE $1INDEX IF NOT EXISTS ")
      );
      await remote.migrate(indexStmts);
    }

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

    if (mismatches > 0) throw new Error(`${mismatches} table(s) don't have the same number of rows.`);
    halfway = false;

    console.log("\nUpload complete and verified.");
    console.log("Next step: run `npm run owner:create` to create your client's login username and password on Turso.");
  } finally {
    localDb.close();
    remote.close();
  }
}

main().catch((err) => {
  console.error(err);
  if (halfway) {
    console.error("\nThe upload stopped halfway, so the data on Turso is incomplete. The file on this PC is unchanged.");
    console.error('Run the same command again with --force, until it says "Upload complete and verified".');
  }
  process.exit(1);
});
