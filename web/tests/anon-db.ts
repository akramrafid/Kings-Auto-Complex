import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabaseAt, type Db } from "@/lib/db";

const GOLDEN_DB = path.resolve(process.cwd(), process.env.GOLDEN_DB ?? "../golden/anon/db.anon.sqlite3");

/** A throwaway copy of the anonymized shop database, opened the way the app opens it. */
export async function copyOfAnonDb(): Promise<{ db: Db; file: string; close: () => Promise<void> }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kac-golden-"));
  const file = path.join(dir, "db.sqlite3");
  fs.copyFileSync(GOLDEN_DB, file);
  const db = await openDatabaseAt(file);
  return {
    db,
    file,
    close: async () => {
      await db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
