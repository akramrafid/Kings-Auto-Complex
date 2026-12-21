#!/usr/bin/env node
// Saves a checked copy of the shop database in backups/: from Turso when the app runs online
// (TURSO_DATABASE_URL is set), otherwise from the local file. The old Django app can open either copy.
// To save somewhere else, such as a USB drive, name the folder: node scripts/backup.mjs E:\\shop
import { createClient } from "@libsql/client/http";
import { DatabaseSync, backup } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { databasePath, tursoConfig } from "./env.mjs";

const PAGE = 1000; // rows per request; Turso limits the size of one answer
const quote = (name) => `"${String(name).replaceAll('"', '""')}"`;

async function copyFromTurso(cloud, target) {
  const { rows: schema } = await cloud.execute(
    `SELECT type, name, sql FROM sqlite_master
     WHERE sql IS NOT NULL AND (tbl_name GLOB 'main_*' OR tbl_name GLOB 'app_*')
     ORDER BY type DESC` // tables before their indexes
  );
  // Sign-ins aren't worth keeping, and a backup shouldn't carry open sessions
  const tables = schema.filter((s) => s.type === "table" && !["app_session", "app_login_attempt"].includes(s.name)).map((s) => s.name);
  if (!tables.includes("main_sale")) throw new Error("The Turso database has no shop data yet.");
  const state = async () => {
    const { rows } = await cloud.execute(tables.map((t) => `SELECT COUNT(*) AS n, MAX(rowid) AS last FROM ${quote(t)}`).join(" UNION ALL "));
    return JSON.stringify(rows.map((r) => [Number(r.n), Number(r.last)]));
  };

  const db = new DatabaseSync(target, { enableForeignKeyConstraints: false });
  try {
    db.exec(schema.map((s) => s.sql).join(";\n"));
    // The one table of its own that the old Django app can't start without
    db.exec("CREATE TABLE django_session (session_key varchar(40) NOT NULL PRIMARY KEY, session_data text NOT NULL, expire_date datetime NOT NULL)");
    const before = await state();
    db.exec("BEGIN");
    for (const table of tables) {
      let last = -1;
      for (;;) {
        const { columns, rows } = await cloud.execute({
          sql: `SELECT rowid AS _rowid, * FROM ${quote(table)} WHERE rowid > ? ORDER BY rowid LIMIT ${PAGE}`,
          args: [last],
        });
        const names = columns.slice(1);
        const insert = db.prepare(`INSERT INTO ${quote(table)} (${names.map(quote)}) VALUES (${names.map(() => "?")})`);
        for (const row of rows) insert.run(...names.map((_, i) => row[i + 1]));
        if (rows.length < PAGE) break;
        last = rows.at(-1)[0];
      }
    }
    db.exec("COMMIT");
    if ((await state()) !== before) throw new Error("Something was saved while the backup ran. Please run it again.");
  } finally {
    db.close();
  }
}

const turso = tursoConfig();
const dir = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, "..", "..", "backups"));
fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Dhaka" }).slice(0, 19).replace(/[-:]/g, "").replace(" ", "-");
const target = path.join(dir, `${turso ? "online" : "db"}-${stamp}.sqlite3`);

try {
  if (turso) {
    const cloud = createClient(turso);
    await copyFromTurso(cloud, target).finally(() => cloud.close());
  } else {
    await backup(new DatabaseSync(databasePath(), { readOnly: true }), target);
  }
  const copy = new DatabaseSync(target, { readOnly: true });
  const { integrity_check: health } = copy.prepare("PRAGMA integrity_check").get();
  if (health !== "ok") throw new Error(`The copy failed its check: ${health}`);
  const { memos, last } = copy.prepare("SELECT COUNT(DISTINCT memo_id) AS memos, MAX(sale_date) AS last FROM main_sale").get();
  copy.close();
  console.log(`Backup of the ${turso ? "online" : "local"} database saved and checked: ${target}`);
  console.log(`It holds ${memos} memos; the latest sale is dated ${last}.`);
} catch (error) {
  fs.rmSync(target, { force: true }); // a half-made backup would look like a good one
  console.error(`No backup was made. ${error.message}`);
  process.exitCode = 1;
}
