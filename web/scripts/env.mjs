import fs from "node:fs";
import path from "node:path";

/** The database the app uses: DATABASE_PATH from the environment or web/.env.local. */
export function databasePath() {
  const webDir = path.resolve(import.meta.dirname, "..");
  const envFile = path.join(webDir, ".env.local");
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile); // doesn't replace variables already set

  const dbRel = process.env.DATABASE_PATH || "../data/db.work.sqlite3";
  const dbPath = path.isAbsolute(dbRel) ? dbRel : path.resolve(webDir, dbRel);
  if (!fs.existsSync(dbPath)) {
    console.error(`Database file not found: ${dbPath}`);
    process.exit(1);
  }
  return dbPath;
}
