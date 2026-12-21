import fs from "node:fs";
import path from "node:path";

function loadEnvLocal(webDir) {
  const envPath = path.join(webDir, ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
}

/** The database the app uses: DATABASE_PATH from the environment or web/.env.local. */
export function databasePath() {
  const webDir = path.resolve(import.meta.dirname, "..");
  loadEnvLocal(webDir);

  const dbRel = process.env.DATABASE_PATH || "../data/db.work.sqlite3";
  const dbPath = path.isAbsolute(dbRel) ? dbRel : path.resolve(webDir, dbRel);
  if (!fs.existsSync(dbPath)) {
    console.error(`Database file not found: ${dbPath}`);
    process.exit(1);
  }
  return dbPath;
}
