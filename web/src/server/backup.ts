import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SQLInputValue } from "node:sqlite";
import type { Db, DbMode } from "@/lib/db";

const PAGE_SIZE = 1000;

/**
 * Matches web/scripts/env.mjs SHOP_TABLES: all workshop data tables without session/login tokens.
 */
export const SHOP_TABLES_FILTER = `(tbl_name GLOB 'main_*' OR tbl_name IN ('app_sale_meta', 'app_sale_staff', 'app_sale_service', 'app_due_payment', 'app_due_meta', 'app_archived_entity', 'app_report_prefs', 'app_removed_sale', 'app_sheet_row', 'app_salary_period'))`;

const quoteIdent = (name: string) => `"${name.replaceAll('"', '""')}"`;

export interface DatabaseSummary {
  mode: DbMode;
  localFile: string | null;
  syncIntervalSec: number | null;
  canSyncNow: boolean;
  memoCount: number;
  saleCount: number;
  latestSaleDate: string | null;
}

export async function getDatabaseSummary(db: Db): Promise<DatabaseSummary> {
  const row = await db.get<{
    memos: number | null;
    sales: number | null;
    latest_date: string | null;
  }>(
    "SELECT COUNT(DISTINCT memo_id) AS memos, COUNT(*) AS sales, MAX(sale_date) AS latest_date FROM main_sale"
  );

  return {
    mode: db.mode,
    localFile: db.localPath ? path.basename(db.localPath) : null,
    syncIntervalSec: db.syncIntervalSec ?? null,
    canSyncNow: db.mode === "turso-replica" && typeof db.sync === "function",
    memoCount: Number(row?.memos ?? 0),
    saleCount: Number(row?.sales ?? 0),
    latestSaleDate: row?.latest_date ? String(row.latest_date) : null,
  };
}

export interface VerifiedBackupResult {
  buffer: Buffer;
  filename: string;
  memoCount: number;
  latestSaleDate: string | null;
}

function dhakaTimestamp(now: Date): string {
  return now
    .toLocaleString("sv-SE", { timeZone: "Asia/Dhaka" })
    .slice(0, 19)
    .replace(/[-:]/g, "")
    .replace(" ", "-");
}

/**
 * Builds a complete, standalone, integrity-checked .sqlite3 copy of every shop table.
 * Works identically on Vercel (Turso Cloud), Shop PC (Embedded Replica), and Local SQLite.
 */
export async function createVerifiedBackupBuffer(
  db: Db,
  now = new Date()
): Promise<VerifiedBackupResult> {
  const { DatabaseSync } = await import("node:sqlite");
  const schemaRows = await db.all<{ type: string; name: string; sql: string }>(
    `SELECT type, name, sql FROM sqlite_master
     WHERE sql IS NOT NULL AND ${SHOP_TABLES_FILTER}
     ORDER BY type DESC`
  );

  const tables = schemaRows.filter((s) => s.type === "table").map((s) => s.name);
  if (!tables.includes("main_sale")) {
    throw new Error("The active database has no shop data to back up yet.");
  }

  const stamp = dhakaTimestamp(now);
  const tmpFile = path.join(
    os.tmpdir(),
    `kac-backup-${stamp}-${Math.random().toString(36).slice(2, 8)}.sqlite3`
  );

  const out = new DatabaseSync(tmpFile, { enableForeignKeyConstraints: false });
  try {
    out.exec("BEGIN");
    out.exec(schemaRows.map((s) => s.sql).join(";\n"));
    out.exec(
      "CREATE TABLE IF NOT EXISTS django_session (session_key varchar(40) NOT NULL PRIMARY KEY, session_data text NOT NULL, expire_date datetime NOT NULL)"
    );

    for (const table of tables) {
      let lastRowid = -1;
      for (;;) {
        const rows = await db.all<Record<string, unknown>>(
          `SELECT rowid AS _kac_rowid, * FROM ${quoteIdent(table)} WHERE rowid > ? ORDER BY rowid LIMIT ${PAGE_SIZE}`,
          lastRowid
        );
        if (rows.length === 0) break;

        const colNames = Object.keys(rows[0]!).filter((k) => k !== "_kac_rowid");
        const insertStmt = out.prepare(
          `INSERT INTO ${quoteIdent(table)} (${colNames.map(quoteIdent).join(", ")}) VALUES (${colNames
            .map(() => "?")
            .join(", ")})`
        );

        for (const r of rows) {
          const vals = colNames.map((col) => {
            const v = r[col];
            if (v === undefined || v === null) return null;
            return v as SQLInputValue;
          });
          insertStmt.run(...vals);
        }

        const tail = Number(rows[rows.length - 1]!._kac_rowid);
        if (rows.length < PAGE_SIZE || !Number.isFinite(tail)) break;
        lastRowid = tail;
      }
    }

    const counters = await db.all<{ name: string; seq: number }>(
      "SELECT name, seq FROM sqlite_sequence"
    );
    const tableSet = new Set(tables);
    for (const counter of counters) {
      if (!tableSet.has(counter.name)) continue;
      const updated = out
        .prepare("UPDATE sqlite_sequence SET seq = ? WHERE name = ?")
        .run(counter.seq, counter.name);
      if (Number(updated.changes) === 0) {
        out
          .prepare("INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)")
          .run(counter.name, counter.seq);
      }
    }

    out.exec("COMMIT");

    const check = out.prepare("PRAGMA integrity_check").get() as
      | { integrity_check?: string }
      | undefined;
    if (check?.integrity_check !== "ok") {
      throw new Error(`Backup integrity check failed: ${check?.integrity_check ?? "unknown"}`);
    }

    const stats = out
      .prepare(
        "SELECT COUNT(DISTINCT memo_id) AS memos, MAX(sale_date) AS latest_date FROM main_sale"
      )
      .get() as { memos?: number; latest_date?: string | null } | undefined;

    out.close();

    const buffer = fs.readFileSync(tmpFile);
    return {
      buffer,
      filename: `kings-auto-backup-${stamp}.sqlite3`,
      memoCount: Number(stats?.memos ?? 0),
      latestSaleDate: stats?.latest_date ? String(stats.latest_date) : null,
    };
  } catch (err) {
    try {
      out.close();
    } catch {
      // already closed
    }
    throw err;
  } finally {
    try {
      fs.rmSync(tmpFile, { force: true });
    } catch {
      // ignore Windows transient lock cleanup
    }
  }
}
