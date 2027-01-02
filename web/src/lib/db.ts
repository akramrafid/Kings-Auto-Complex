import { createClient, type Client, type InStatement, type InValue, type ResultSet, type Row, type Transaction } from "@libsql/client/http";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export type SqlValue = string | number | bigint | Uint8Array | null;

export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

export interface Statement {
  sql: string;
  args: SqlValue[];
}

export interface DbExecutor {
  get<T = Record<string, unknown>>(sql: string, ...args: SqlValue[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...args: SqlValue[]): Promise<T[]>;
  run(sql: string, ...args: SqlValue[]): Promise<RunResult>;
  /** Many writes in one round trip. Online, one by one can outlast the 5 seconds Turso gives a transaction. */
  batch(statements: Statement[]): Promise<RunResult[]>;
  /** Many independent SELECT queries in a single network round trip (1 HTTP call on Turso). */
  batchRead(statements: Statement[]): Promise<Array<Array<Record<string, unknown>>>>;
  exec(sql: string): Promise<void>;
}

export type DbMode = "local" | "turso" | "turso-replica";

export interface Db extends DbExecutor {
  readonly isRemote: boolean;
  readonly mode: DbMode;
  readonly localPath?: string;
  readonly syncIntervalSec?: number;
  /** Pulls latest frames from Turso Cloud into the local SQLite replica (no-op in other modes). */
  sync?(): Promise<{ ok: true; syncedAt: string } | { ok: false; error: string }>;
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const globalForDb = globalThis as unknown as {
  __kacDb?: Db;
  __kacDbKey?: string;
  __kacInitPromise?: Promise<Db>;
};

const APP_SCHEMA_VERSION = "v14-removal-otp";

const PERF_INDEXES_SQL = `
  CREATE INDEX IF NOT EXISTS idx_kac_sale_date ON main_sale(sale_date, payment_status, sale_total);
  CREATE INDEX IF NOT EXISTS idx_kac_sale_memo ON main_sale(memo_id DESC);
  CREATE INDEX IF NOT EXISTS idx_kac_cost_date ON main_cost(cost_date, cost_amount);
  CREATE INDEX IF NOT EXISTS idx_kac_salary_date ON main_salary(salary_date, total);
  CREATE INDEX IF NOT EXISTS idx_kac_dues_rec_date ON main_dues(due_received_date, due_received);
`;

const APP_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS app_user (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT 'Owner',
    allow_mobile_write INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS app_session (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    read_only INTEGER NOT NULL DEFAULT 0,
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
    discount_amount TEXT NOT NULL DEFAULT '0',
    paid_date TEXT NOT NULL,
    note TEXT,
    payment_method TEXT NOT NULL DEFAULT 'cash',
    account_holder TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_app_due_payment_date ON app_due_payment(paid_date);
  CREATE INDEX IF NOT EXISTS idx_app_due_payment_due ON app_due_payment(due_id);

  CREATE TABLE IF NOT EXISTS app_due_meta (
    due_id INTEGER PRIMARY KEY REFERENCES main_dues(due_id) ON DELETE CASCADE,
    reference_name TEXT NOT NULL CHECK (reference_name IN ('Rafsun', 'Hamid', 'Ikti', 'Karim')),
    bill_image TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_app_due_meta_ref ON app_due_meta(reference_name);

  CREATE TABLE IF NOT EXISTS app_sale_meta (
    sale_id INTEGER PRIMARY KEY REFERENCES main_sale(sale_id) ON DELETE CASCADE,
    gross_total TEXT NOT NULL,
    discount_percent TEXT NOT NULL DEFAULT '0',
    discount_amount TEXT NOT NULL DEFAULT '0',
    account_holder TEXT
  );

  CREATE TABLE IF NOT EXISTS app_sale_staff (
    sale_id INTEGER NOT NULL REFERENCES main_sale(sale_id) ON DELETE CASCADE,
    stuff_id INTEGER NOT NULL REFERENCES main_stuff(stuff_id) ON DELETE CASCADE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (sale_id, stuff_id)
  );

  CREATE INDEX IF NOT EXISTS idx_app_sale_staff_stuff ON app_sale_staff(stuff_id);

  CREATE TABLE IF NOT EXISTS app_sale_service (
    sale_id INTEGER NOT NULL REFERENCES main_sale(sale_id) ON DELETE CASCADE,
    service_id INTEGER NOT NULL REFERENCES main_service(service_id) ON DELETE CASCADE,
    service_charge TEXT NOT NULL DEFAULT '0',
    sort_order INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (sale_id, service_id)
  );

  CREATE INDEX IF NOT EXISTS idx_app_sale_service_svc ON app_sale_service(service_id);

  CREATE TABLE IF NOT EXISTS app_report_prefs (
    pref_key TEXT PRIMARY KEY,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS app_open_counter (
    memo_id INTEGER PRIMARY KEY,
    sale_date TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- The open sale and expense sheets, shared by every device. rev is new on every change and never reused.
  CREATE TABLE IF NOT EXISTS app_sheet_row (
    rev INTEGER PRIMARY KEY AUTOINCREMENT,
    sheet TEXT NOT NULL CHECK (sheet IN ('sales', 'expenses')),
    row_key TEXT NOT NULL,
    live_id INTEGER,
    data TEXT NOT NULL,
    UNIQUE (sheet, row_key)
  );

  -- The payroll period a salary payment was made for. Payments from before this was kept have no row.
  CREATE TABLE IF NOT EXISTS app_salary_period (
    salary_id INTEGER PRIMARY KEY REFERENCES main_salary(salary_id) ON DELETE CASCADE,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS app_removed_sale (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL DEFAULT 'counter' CHECK (source IN ('counter', 'ledger')),
    memo_id INTEGER,
    sale_id INTEGER,
    sale_date TEXT NOT NULL,
    removed_date TEXT NOT NULL,
    removed_time TEXT NOT NULL,
    removed_at TEXT NOT NULL,
    removed_by TEXT NOT NULL DEFAULT 'Owner',
    reason TEXT NOT NULL,
    customer_mobile TEXT NOT NULL DEFAULT '',
    car_name TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '',
    car_reg TEXT NOT NULL DEFAULT '',
    service_names TEXT NOT NULL DEFAULT '',
    staff_names TEXT NOT NULL DEFAULT '',
    gross_total TEXT NOT NULL DEFAULT '0.00',
    discount_percent TEXT NOT NULL DEFAULT '0.00',
    discount_amount TEXT,
    amount_paid TEXT NOT NULL DEFAULT '0.00',
    payment_status TEXT NOT NULL DEFAULT 'unpaid',
    due_reference TEXT,
    account_holder TEXT,
    due_collected TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_app_removed_sale_date ON app_removed_sale(removed_date DESC, id DESC);

  CREATE TABLE IF NOT EXISTS app_removal_otp (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    target_hash TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    reason TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_app_removal_otp_user ON app_removal_otp(username, created_at DESC);
`;

function toPlainRow<T>(columns: string[], row: Row): T {
  const obj: Record<string, unknown> = {};
  for (let i = 0; i < columns.length; i++) {
    obj[columns[i]!] = row[i];
  }
  return obj as T;
}

function toRunResult(res: ResultSet): RunResult {
  return { changes: res.rowsAffected, lastInsertRowid: Number(res.lastInsertRowid ?? 0) };
}

function makeLibSqlExecutor(
  runner: Pick<Client | Transaction, "execute" | "batch" | "executeMultiple">,
  isClient = false
): DbExecutor {
  return {
    async get<T = Record<string, unknown>>(sql: string, ...args: SqlValue[]): Promise<T | undefined> {
      const res = await runner.execute({ sql, args: args as InValue[] });
      const first = res.rows[0];
      return first ? toPlainRow<T>(res.columns, first) : undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, ...args: SqlValue[]): Promise<T[]> {
      const res = await runner.execute({ sql, args: args as InValue[] });
      return res.rows.map((r) => toPlainRow<T>(res.columns, r));
    },
    async run(sql: string, ...args: SqlValue[]): Promise<RunResult> {
      return toRunResult(await runner.execute({ sql, args: args as InValue[] }));
    },
    async batch(statements: Statement[]): Promise<RunResult[]> {
      return (await runner.batch(statements as InStatement[])).map(toRunResult);
    },
    async batchRead(statements: Statement[]): Promise<Array<Array<Record<string, unknown>>>> {
      if (statements.length === 0) return [];
      const sets = isClient
        ? await (runner as Client).batch(statements as InStatement[], "read")
        : await runner.batch(statements as InStatement[]);
      return sets.map((res) => res.rows.map((r) => toPlainRow<Record<string, unknown>>(res.columns, r)));
    },
    async exec(sql: string): Promise<void> {
      await runner.executeMultiple(sql);
    },
  };
}

class LibSqlDb implements Db {
  readonly isRemote: boolean;
  readonly mode: "turso" | "turso-replica";
  readonly localPath?: string;
  readonly syncIntervalSec?: number;
  private readonly client: Client;
  private readonly execOps: DbExecutor;

  constructor(
    client: Client,
    options: { mode: "turso" | "turso-replica"; localPath?: string; syncIntervalSec?: number }
  ) {
    this.client = client;
    this.mode = options.mode;
    // In replica mode, reads hit local SQLite while writes replicate through Turso Cloud
    this.isRemote = true;
    this.localPath = options.localPath;
    this.syncIntervalSec = options.syncIntervalSec;
    this.execOps = makeLibSqlExecutor(this.client, true);
  }

  async sync(): Promise<{ ok: true; syncedAt: string } | { ok: false; error: string }> {
    if (this.mode !== "turso-replica") {
      return { ok: true, syncedAt: new Date().toISOString() };
    }
    try {
      await this.client.sync();
      return { ok: true, syncedAt: new Date().toISOString() };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Could not sync local replica with Turso.",
      };
    }
  }

  get<T = Record<string, unknown>>(sql: string, ...args: SqlValue[]): Promise<T | undefined> {
    return this.execOps.get<T>(sql, ...args);
  }

  all<T = Record<string, unknown>>(sql: string, ...args: SqlValue[]): Promise<T[]> {
    return this.execOps.all<T>(sql, ...args);
  }

  run(sql: string, ...args: SqlValue[]): Promise<RunResult> {
    return this.execOps.run(sql, ...args);
  }

  batch(statements: Statement[]): Promise<RunResult[]> {
    return this.execOps.batch(statements);
  }

  batchRead(statements: Statement[]): Promise<Array<Array<Record<string, unknown>>>> {
    return this.execOps.batchRead(statements);
  }

  exec(sql: string): Promise<void> {
    return this.execOps.exec(sql);
  }

  async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    const tx = await this.client.transaction("write");
    const txExec = makeLibSqlExecutor(tx);
    try {
      const result = await fn(txExec);
      await tx.commit();
      return result;
    } catch (err) {
      try {
        await tx.rollback();
      } catch {
        // ignore rollback error when stream is already aborted
      }
      throw err;
    } finally {
      tx.close();
    }
  }

  async close(): Promise<void> {
    if (globalForDb.__kacDb === this) {
      globalForDb.__kacDb = undefined;
      globalForDb.__kacDbKey = undefined;
      globalForDb.__kacInitPromise = undefined;
    }
    this.client.close();
  }
}

class LocalSqliteDb implements Db {
  readonly isRemote = false;
  readonly mode: DbMode = "local";
  readonly localPath?: string;
  private readonly raw: DatabaseSync;
  private readonly rawExec: DbExecutor;
  private txTail: Promise<void> = Promise.resolve();

  constructor(raw: DatabaseSync, localPath?: string) {
    this.raw = raw;
    this.localPath = localPath;
    this.rawExec = {
      get: async <T = Record<string, unknown>>(sql: string, ...args: SqlValue[]): Promise<T | undefined> =>
        this.raw.prepare(sql).get(...(args as SQLInputValue[])) as T | undefined,
      all: async <T = Record<string, unknown>>(sql: string, ...args: SqlValue[]): Promise<T[]> =>
        this.raw.prepare(sql).all(...(args as SQLInputValue[])) as T[],
      run: async (sql: string, ...args: SqlValue[]): Promise<RunResult> => {
        const info = this.raw.prepare(sql).run(...(args as SQLInputValue[]));
        return {
          changes: Number(info.changes),
          lastInsertRowid: Number(info.lastInsertRowid),
        };
      },
      batch: async (statements: Statement[]): Promise<RunResult[]> =>
        statements.map(({ sql, args }) => {
          const info = this.raw.prepare(sql).run(...(args as SQLInputValue[]));
          return {
            changes: Number(info.changes),
            lastInsertRowid: Number(info.lastInsertRowid),
          };
        }),
      batchRead: async (statements: Statement[]): Promise<Array<Array<Record<string, unknown>>>> =>
        statements.map(
          ({ sql, args }) =>
            this.raw.prepare(sql).all(...(args as SQLInputValue[])) as Array<Record<string, unknown>>
        ),
      exec: async (sql: string): Promise<void> => {
        this.raw.exec(sql);
      },
    };
  }

  private async waitForIdle(): Promise<void> {
    // Re-check in a loop in case another transaction queued while awaiting
    while (true) {
      const current = this.txTail;
      await current;
      if (this.txTail === current) break;
    }
  }

  async get<T = Record<string, unknown>>(sql: string, ...args: SqlValue[]): Promise<T | undefined> {
    await this.waitForIdle();
    return this.rawExec.get<T>(sql, ...args);
  }

  async all<T = Record<string, unknown>>(sql: string, ...args: SqlValue[]): Promise<T[]> {
    await this.waitForIdle();
    return this.rawExec.all<T>(sql, ...args);
  }

  async run(sql: string, ...args: SqlValue[]): Promise<RunResult> {
    await this.waitForIdle();
    return this.rawExec.run(sql, ...args);
  }

  batch(statements: Statement[]): Promise<RunResult[]> {
    return this.transaction((tx) => tx.batch(statements));
  }

  async batchRead(statements: Statement[]): Promise<Array<Array<Record<string, unknown>>>> {
    if (statements.length === 0) return [];
    await this.waitForIdle();
    return this.rawExec.batchRead(statements);
  }

  async exec(sql: string): Promise<void> {
    await this.waitForIdle();
    return this.rawExec.exec(sql);
  }

  async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    // Serialize concurrent async transactions on the same local SQLite handle,
    // and pass rawExec so external queries wait on txTail without interleaving.
    let release!: () => void;
    const prev = this.txTail;
    this.txTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      this.raw.exec("BEGIN IMMEDIATE");
      try {
        const result = await fn(this.rawExec);
        this.raw.exec("COMMIT");
        return result;
      } catch (err) {
        try {
          this.raw.exec("ROLLBACK");
        } catch {
          // already rolled back
        }
        throw err;
      }
    } finally {
      release();
    }
  }

  async close(): Promise<void> {
    if (globalForDb.__kacDb === this) {
      globalForDb.__kacDb = undefined;
      globalForDb.__kacDbKey = undefined;
      globalForDb.__kacInitPromise = undefined;
    }
    this.raw.close();
  }
}

function resolveFilePath(configured: string): string {
  if (path.isAbsolute(configured)) {
    return configured;
  }

  const candidateFromCwd = path.resolve(/*turbopackIgnore: true*/ process.cwd(), configured);
  if (fs.existsSync(/*turbopackIgnore: true*/ candidateFromCwd)) {
    return candidateFromCwd;
  }

  // Fallback when invoked from repo root rather than web/
  const candidateFromWeb = path.resolve(/*turbopackIgnore: true*/ process.cwd(), "web", configured);
  if (
    fs.existsSync(/*turbopackIgnore: true*/ candidateFromWeb) ||
    fs.existsSync(/*turbopackIgnore: true*/ path.dirname(candidateFromWeb))
  ) {
    return candidateFromWeb;
  }

  return candidateFromCwd;
}

function resolveDatabasePath(): string {
  const configured = process.env.DATABASE_PATH?.trim() || "../data/db.work.sqlite3";
  return resolveFilePath(configured);
}

export function resolveReplicaPath(rawPath: string): string {
  const configured = rawPath.trim();
  if (path.isAbsolute(configured)) return configured;
  // Prefer resolving relative to web/ if invoked from repo root (when web/package.json exists)
  const webRoot = path.resolve(/*turbopackIgnore: true*/ process.cwd(), "web");
  if (
    !fs.existsSync(/*turbopackIgnore: true*/ path.resolve(/*turbopackIgnore: true*/ process.cwd(), "next.config.ts")) &&
    fs.existsSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ webRoot, "next.config.ts"))
  ) {
    return path.resolve(/*turbopackIgnore: true*/ webRoot, configured);
  }
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), configured);
}

export function parseSyncIntervalSec(raw: string | undefined): number {
  const parsed = Number(raw?.trim() ?? "");
  if (!Number.isFinite(parsed) || parsed < 5) return 15;
  return Math.min(3600, Math.floor(parsed));
}

export function resolveConfiguredDbMode(env: Record<string, string | undefined> = process.env): {
  mode: DbMode;
  tursoUrl: string;
  replicaPath: string;
  syncIntervalSec: number;
} {
  const tursoUrl = env.TURSO_DATABASE_URL?.trim() ?? "";
  const isVercel = env.VERCEL === "1";
  const replicaRaw = !isVercel ? (env.TURSO_LOCAL_REPLICA_PATH?.trim() ?? "") : "";
  const isCloudTurso = /^libsql:\/\//i.test(tursoUrl) || /^https:\/\//i.test(tursoUrl);
  const syncIntervalSec = parseSyncIntervalSec(env.TURSO_SYNC_INTERVAL_SEC);

  if (tursoUrl && replicaRaw && isCloudTurso) {
    return {
      mode: "turso-replica",
      tursoUrl,
      replicaPath: resolveReplicaPath(replicaRaw),
      syncIntervalSec,
    };
  }
  if (tursoUrl) {
    return { mode: "turso", tursoUrl, replicaPath: "", syncIntervalSec };
  }
  return { mode: "local", tursoUrl: "", replicaPath: "", syncIntervalSec };
}

/**
 * Ensures additive app-owned tables exist without modifying any Django main_* table.
 */
export async function ensureAppSchema(db: Db): Promise<void> {
  if (!db.isRemote) {
    // Local file pragmas: DELETE keeps everything in one file so copying db.sqlite3 is a complete backup.
    await db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = DELETE;
      PRAGMA busy_timeout = 5000;
    `);
  }
  await db.exec(APP_SCHEMA_SQL);
  try {
    await db.exec(
      "ALTER TABLE app_due_payment ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'cash';"
    );
  } catch {
    // Column already exists
  }
  try {
    await db.exec(
      "ALTER TABLE app_session ADD COLUMN read_only INTEGER NOT NULL DEFAULT 0;"
    );
  } catch {
    // Column already exists
  }
  try {
    await db.exec(
      "ALTER TABLE app_user ADD COLUMN allow_mobile_write INTEGER NOT NULL DEFAULT 0;"
    );
  } catch {
    // Column already exists
  }
  try {
    await db.exec("ALTER TABLE app_sale_meta ADD COLUMN account_holder TEXT;");
  } catch {
    // Column already exists
  }
  try {
    await db.exec("ALTER TABLE app_removed_sale ADD COLUMN account_holder TEXT;");
  } catch {
    // Column already exists
  }
  try {
    await db.exec("ALTER TABLE app_due_payment ADD COLUMN account_holder TEXT;");
  } catch {
    // Column already exists
  }
  try {
    await db.exec(
      "ALTER TABLE app_due_payment ADD COLUMN discount_amount TEXT NOT NULL DEFAULT '0';"
    );
  } catch {
    // Column already exists
  }
  try {
    await db.exec("ALTER TABLE app_removed_sale ADD COLUMN discount_amount TEXT;");
  } catch {
    // Column already exists
  }
  try {
    await db.exec("ALTER TABLE app_removed_sale ADD COLUMN due_collected TEXT;");
  } catch {
    // Column already exists
  }
  try {
    await db.exec(PERF_INDEXES_SQL);
  } catch {
    // Skip if opened against a bare database without legacy main_* tables
  }
}

/**
 * Opens a local SQLite file (used for local shop PC mode and Vitest/Playwright tests).
 */
export async function openDatabaseAt(dbPath: string): Promise<Db> {
  const { DatabaseSync: NodeDatabaseSync } = await import("node:sqlite");
  const raw = new NodeDatabaseSync(dbPath);
  const db = new LocalSqliteDb(raw, dbPath);
  await ensureAppSchema(db);
  return db;
}

/**
 * Opens a remote Turso / libSQL database over HTTPS (Vercel & pure cloud mode).
 */
export async function openTursoDatabase(url: string, authToken?: string): Promise<Db> {
  const client = createClient({
    url,
    authToken: authToken || undefined,
  });
  const db = new LibSqlDb(client, { mode: "turso" });
  await ensureAppSchema(db);
  return db;
}

/**
 * Opens a Turso Embedded Replica on the local Shop PC:
 * reads run against a real local SQLite file on disk (~1ms) while writes sync live with Turso Cloud.
 */
export async function openTursoReplicaDatabase(
  replicaPath: string,
  syncUrl: string,
  authToken?: string,
  syncIntervalSec = 15
): Promise<Db> {
  const standalonePath = process.env.DATABASE_PATH?.trim()
    ? resolveFilePath(process.env.DATABASE_PATH.trim())
    : "";
  if (
    standalonePath &&
    path.resolve(replicaPath).toLowerCase() === path.resolve(standalonePath).toLowerCase()
  ) {
    throw new Error(
      `TURSO_LOCAL_REPLICA_PATH ("${replicaPath}") must be a dedicated file separate from DATABASE_PATH (e.g. ../data/turso-replica.sqlite3).`
    );
  }

  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(replicaPath), { recursive: true });
  const existedBefore = fs.existsSync(/*turbopackIgnore: true*/ replicaPath);
  const { createClient: createNativeClient } = await import("@libsql/client");
  const fileUrl = `file:${replicaPath.replace(/\\/g, "/")}`;
  const safeInterval = parseSyncIntervalSec(String(syncIntervalSec));
  const client = createNativeClient({
    url: fileUrl,
    syncUrl,
    authToken: authToken || undefined,
    syncInterval: safeInterval,
    readYourWrites: true,
    timeout: 5000,
  });

  const db = new LibSqlDb(client, {
    mode: "turso-replica",
    localPath: replicaPath,
    syncIntervalSec: safeInterval,
  });

  let synced = false;
  try {
    await client.sync();
    synced = true;
  } catch (err) {
    if (!existedBefore) {
      client.close();
      throw new Error(
        `Could not download initial local replica from Turso (${err instanceof Error ? err.message : "network error"}). Check internet and TURSO_AUTH_TOKEN.`
      );
    }
    // Existing synced replica on disk: allow read-capable startup even if internet is briefly down
    console.warn("[db] Turso replica initial sync failed; serving from existing local replica until online:", err);
  }

  if (synced) {
    await ensureAppSchema(db);
  }
  return db;
}

export async function getDb(): Promise<Db> {
  const cfg = resolveConfiguredDbMode();
  const tursoToken = process.env.TURSO_AUTH_TOKEN?.trim();
  const baseKey =
    cfg.mode === "turso-replica"
      ? `turso-replica:${cfg.replicaPath}:${cfg.tursoUrl}:${cfg.syncIntervalSec}:${tursoToken ? "auth" : "noauth"}`
      : cfg.mode === "turso"
        ? `turso:${cfg.tursoUrl}:${tursoToken ? "auth" : "noauth"}`
        : `file:${resolveDatabasePath()}`;
  const dbKey = `${baseKey}#${APP_SCHEMA_VERSION}`;

  if (globalForDb.__kacDb && globalForDb.__kacDbKey === dbKey) {
    return globalForDb.__kacDb;
  }

  if (globalForDb.__kacInitPromise && globalForDb.__kacDbKey === dbKey) {
    return globalForDb.__kacInitPromise;
  }

  if (globalForDb.__kacDb) {
    const old = globalForDb.__kacDb;
    globalForDb.__kacDb = undefined;
    try {
      await old.close();
    } catch {
      // ignore close error on hot reload
    }
  }

  globalForDb.__kacDbKey = dbKey;
  const initPromise = (async () => {
    if (cfg.mode === "turso-replica") {
      const db = await openTursoReplicaDatabase(
        cfg.replicaPath,
        cfg.tursoUrl,
        tursoToken,
        cfg.syncIntervalSec
      );
      globalForDb.__kacDb = db;
      return db;
    }

    if (cfg.mode === "turso") {
      const db = await openTursoDatabase(cfg.tursoUrl, tursoToken);
      globalForDb.__kacDb = db;
      return db;
    }

    const dbPath = resolveDatabasePath();
    if (!fs.existsSync(/*turbopackIgnore: true*/ dbPath)) {
      throw new Error(
        `SQLite database not found at "${dbPath}". Set TURSO_DATABASE_URL (cloud) or DATABASE_PATH (local) in environment variables.`
      );
    }
    const db = await openDatabaseAt(dbPath);
    globalForDb.__kacDb = db;
    return db;
  })();

  globalForDb.__kacInitPromise = initPromise;
  try {
    return await initPromise;
  } catch (err) {
    if (globalForDb.__kacInitPromise === initPromise) {
      globalForDb.__kacInitPromise = undefined;
      globalForDb.__kacDbKey = undefined;
    }
    throw err;
  }
}

export async function runTransaction<T>(db: Db, fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
  return db.transaction(fn);
}
