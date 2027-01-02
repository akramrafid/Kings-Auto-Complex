import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  openTursoReplicaDatabase,
  parseSyncIntervalSec,
  resolveConfiguredDbMode,
  type Db,
} from "@/lib/db";
import { createVerifiedBackupBuffer, getDatabaseSummary } from "@/server/backup";
import { copyOfAnonDb } from "./anon-db";

let db: Db;
let file: string;
let close: () => Promise<void>;

beforeEach(async () => {
  ({ db, file, close } = await copyOfAnonDb());
  vi.stubEnv("TURSO_DATABASE_URL", "");
  vi.stubEnv("TURSO_LOCAL_REPLICA_PATH", "");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await close();
});

describe("hybrid Turso + local SQLite replica and verified backups", () => {
  it("selects turso-replica on Shop PC, pure turso on Vercel, and local when offline", () => {
    const pcHybrid = resolveConfiguredDbMode({
      TURSO_DATABASE_URL: "libsql://demo.turso.io",
      TURSO_LOCAL_REPLICA_PATH: "../data/turso-replica.sqlite3",
      TURSO_SYNC_INTERVAL_SEC: "20",
    });
    expect(pcHybrid.mode).toBe("turso-replica");
    expect(pcHybrid.syncIntervalSec).toBe(20);
    expect(pcHybrid.replicaPath.toLowerCase()).toMatch(/turso-replica\.sqlite3$/);

    // Vercel serverless always stays on pure HTTP Turso even if TURSO_LOCAL_REPLICA_PATH is present
    const vercelMode = resolveConfiguredDbMode({
      VERCEL: "1",
      TURSO_DATABASE_URL: "libsql://demo.turso.io",
      TURSO_LOCAL_REPLICA_PATH: "../data/turso-replica.sqlite3",
    });
    expect(vercelMode.mode).toBe("turso");

    // Local HTTP test stand-in never accidentally triggers embedded replica
    const standInMode = resolveConfiguredDbMode({
      TURSO_DATABASE_URL: "http://127.0.0.1:3102",
      TURSO_LOCAL_REPLICA_PATH: "../data/turso-replica.sqlite3",
    });
    expect(standInMode.mode).toBe("turso");

    // No Turso URL -> standalone offline SQLite
    const offlineMode = resolveConfiguredDbMode({
      DATABASE_PATH: "../data/db.work.sqlite3",
    });
    expect(offlineMode.mode).toBe("local");

    expect(parseSyncIntervalSec("2")).toBe(15);
    expect(parseSyncIntervalSec("30")).toBe(30);
    expect(parseSyncIntervalSec("99999")).toBe(3600);
  });

  it("refuses opening an embedded replica on top of DATABASE_PATH", async () => {
    vi.stubEnv("DATABASE_PATH", file);
    await expect(
      openTursoReplicaDatabase(file, "libsql://demo.turso.io", "token")
    ).rejects.toThrow(/dedicated file separate from DATABASE_PATH/);
  });

  it("produces an integrity-checked standalone SQLite backup excluding auth/session tables", async () => {
    const summary = await getDatabaseSummary(db);
    expect(summary.memoCount).toBeGreaterThan(100);
    expect(summary.saleCount).toBeGreaterThan(100);
    expect(summary.latestSaleDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const backup = await createVerifiedBackupBuffer(db, new Date("2027-01-02T15:30:00.000Z"));
    expect(backup.filename).toMatch(/^kings-auto-backup-20270102-\d{6}\.sqlite3$/);
    expect(backup.memoCount).toBe(summary.memoCount);
    expect(backup.latestSaleDate).toBe(summary.latestSaleDate);
    expect(backup.buffer.subarray(0, 16).toString("utf8")).toBe("SQLite format 3\0");

    // Verify the downloaded buffer opens cleanly in node:sqlite and strips auth tables
    const tmp = path.join(os.tmpdir(), `kac-verify-backup-${Date.now()}.sqlite3`);
    fs.writeFileSync(tmp, backup.buffer);
    const copy = new DatabaseSync(tmp, { readOnly: true });
    try {
      const health = copy.prepare("PRAGMA integrity_check").get() as { integrity_check: string };
      expect(health.integrity_check).toBe("ok");

      const tables = (
        copy
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
          .all() as Array<{ name: string }>
      ).map((r) => r.name);

      expect(tables).toContain("main_sale");
      expect(tables).toContain("django_session");
      expect(tables).not.toContain("app_user");
      expect(tables).not.toContain("app_session");
      expect(tables).not.toContain("app_login_attempt");
      expect(tables).not.toContain("app_removal_otp");
    } finally {
      copy.close();
      fs.rmSync(tmp, { force: true });
    }
  });
});
