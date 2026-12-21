import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabaseAt, openTursoDatabase, type Db } from "@/lib/db";
import { startStandIn } from "./turso-stand-in";

const GOLDEN_DB = path.resolve(process.cwd(), process.env.GOLDEN_DB ?? "../golden/anon/db.anon.sqlite3");

interface Copy {
  db: Db;
  file: string;
  /** What the app would have in its environment to use this copy. */
  env: Record<string, string>;
  close: () => Promise<void>;
}

/** A throwaway copy of the anonymized shop database, opened as the shop PC does, or as the website does (TEST_CLOUD). */
export async function copyOfAnonDb(): Promise<Copy> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kac-golden-"));
  const file = path.join(dir, "db.sqlite3");
  fs.copyFileSync(GOLDEN_DB, file);
  const server = process.env.TEST_CLOUD ? await startStandIn(file) : null;
  const db = server ? await openTursoDatabase(server.url) : await openDatabaseAt(file);
  return {
    db,
    file,
    env: server ? { TURSO_DATABASE_URL: server.url } : { DATABASE_PATH: file, TURSO_DATABASE_URL: "" },
    close: async () => {
      await db.close();
      await server?.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
