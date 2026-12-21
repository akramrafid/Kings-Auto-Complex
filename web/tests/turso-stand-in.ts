// Speaks Turso's HTTP protocol (Hrana 2, JSON) on top of node:sqlite, so the cloud code path can be
// tested on this PC. It is not Turso: it doesn't check tokens, limits or timeouts.
// Usage: startStandIn(file, port), or node tests/turso-stand-in.ts <file> <port>
import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

const SQLITE_BUSY = 5;
const OPTIONS = { timeout: 0, enableForeignKeyConstraints: false }; // Turso may not enforce them either

type Value = { type: string; value?: string | number; base64?: string };
type Statement = { sql?: string; sql_id?: number; args?: Value[] };
type Condition = { type: string; step?: number; cond?: Condition; conds?: Condition[] };
type Step = { stmt: Statement; condition?: Condition };
type Request = { type: string; stmt?: Statement; batch?: { steps: Step[] }; sql?: string; sql_id?: number };
type Stream = { db: DatabaseSync; sql: Map<number, string>; closed?: boolean };
type Outcomes = unknown[];

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const textOf = (stream: Stream, { sql, sql_id }: Statement): string => sql ?? stream.sql.get(sql_id ?? -1) ?? "";
const decode = (v: Value): SQLInputValue =>
  v.type === "null" ? null : v.type === "integer" ? BigInt(v.value!) : v.type === "blob" ? Buffer.from(v.base64!, "base64") : v.value!;
const encode = (v: unknown): Value => {
  if (v === null) return { type: "null" };
  if (typeof v === "bigint") return { type: "integer", value: String(v) };
  if (typeof v === "number") return { type: "float", value: v };
  if (typeof v === "string") return { type: "text", value: v };
  return { type: "blob", base64: Buffer.from(v as Uint8Array).toString("base64") };
};

/** Another connection may hold the write lock; wait for it without blocking this one-thread server. */
async function whenFree<T>(action: () => T): Promise<T> {
  for (let tries = 0; ; tries++) {
    try {
      return action();
    } catch (error) {
      if ((error as { errcode?: number }).errcode !== SQLITE_BUSY || tries > 200) throw error;
      await sleep(25);
    }
  }
}

function execute(stream: Stream, request: Statement) {
  const args = (request.args ?? []).map(decode);
  return whenFree(() => {
    const statement = stream.db.prepare(textOf(stream, request));
    statement.setReadBigInts(true);
    statement.setReturnArrays(true);
    const cols = statement.columns().map(({ name }) => ({ name }));
    if (cols.length) {
      const rows = statement.all(...args) as unknown as unknown[][];
      return { cols, rows: rows.map((row) => row.map(encode)), affected_row_count: 0 };
    }
    const { changes, lastInsertRowid } = statement.run(...args);
    return { cols, rows: [], affected_row_count: Number(changes), last_insert_rowid: String(lastInsertRowid) };
  });
}

function holds(condition: Condition | undefined, results: Outcomes, errors: Outcomes, db: DatabaseSync): boolean {
  if (!condition) return true;
  const inner = (c: Condition) => holds(c, results, errors, db);
  switch (condition.type) {
    case "ok": return results[condition.step!] !== null;
    case "error": return errors[condition.step!] !== null;
    case "not": return !inner(condition.cond!);
    case "and": return condition.conds!.every(inner);
    case "or": return condition.conds!.some(inner);
    case "is_autocommit": return !db.isTransaction;
    default: throw new Error(`Unknown condition ${condition.type}`);
  }
}

async function batch(stream: Stream, steps: Step[]) {
  const results: Outcomes = steps.map(() => null);
  const errors: Outcomes = steps.map(() => null);
  for (const [i, step] of steps.entries()) {
    if (!holds(step.condition, results, errors, stream.db)) continue;
    try {
      results[i] = await execute(stream, step.stmt);
    } catch (error) {
      errors[i] = { message: messageOf(error), code: "SQLITE_ERROR" };
    }
  }
  return { step_results: results, step_errors: errors };
}

async function handle(stream: Stream, request: Request) {
  const { type } = request;
  if (type === "execute") return { type, result: await execute(stream, request.stmt!) };
  if (type === "batch") return { type, result: await batch(stream, request.batch!.steps) };
  if (type === "sequence") await whenFree(() => stream.db.exec(textOf(stream, request)));
  else if (type === "store_sql") stream.sql.set(request.sql_id!, request.sql!);
  else if (type === "close_sql") stream.sql.delete(request.sql_id!);
  else if (type === "get_autocommit") return { type, is_autocommit: !stream.db.isTransaction };
  else if (type === "close") {
    stream.db.close(); // rolls back anything uncommitted
    stream.closed = true;
  } else throw new Error(`Unknown request ${type}`);
  return { type };
}

export interface StandIn {
  url: string;
  /** HTTP requests so far. Each one is a trip to the database's data centre on the real service. */
  trips: () => number;
  close: () => Promise<void>;
}

/** Starts serving `file`. Port 0 picks a free one. */
export async function startStandIn(file: string, port = 0): Promise<StandIn> {
  const streams = new Map<string, Stream>(); // baton -> open stream: one connection each, as on the real server
  let trips = 0;
  const server = http.createServer(async (request, response) => {
    if (request.url !== "/v2/pipeline") return response.end("ok");
    trips += 1;
    let body = "";
    for await (const chunk of request) body += chunk;
    const { baton, requests } = JSON.parse(body) as { baton?: string; requests: Request[] };
    const stream: Stream = streams.get(baton ?? "") ?? { db: new DatabaseSync(file, OPTIONS), sql: new Map() };
    streams.delete(baton ?? "");
    const results: Outcomes = [];
    for (const item of requests) {
      try {
        results.push({ type: "ok", response: await handle(stream, item) });
      } catch (error) {
        results.push({ type: "error", error: { message: messageOf(error), code: "SQLITE_ERROR" } });
      }
    }
    const next = stream.closed ? null : crypto.randomUUID();
    if (next) streams.set(next, stream);
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ baton: next, base_url: null, results }));
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    trips: () => trips,
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      for (const { db } of streams.values()) db.close();
      streams.clear();
    },
  };
}

if (process.argv[1] === import.meta.filename) {
  const [file, port] = process.argv.slice(2);
  await startStandIn(file!, Number(port));
  console.log("ready");
}
