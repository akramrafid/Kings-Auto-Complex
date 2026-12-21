#!/usr/bin/env node
import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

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

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

async function main() {
  const webDir = path.resolve(import.meta.dirname, "..");
  loadEnvLocal(webDir);

  const dbRel = process.env.DATABASE_PATH || "../data/db.work.sqlite3";
  const dbPath = path.isAbsolute(dbRel) ? dbRel : path.resolve(webDir, dbRel);

  if (!fs.existsSync(dbPath)) {
    console.error(`Database file not found: ${dbPath}`);
    process.exit(1);
  }

  const args = process.argv.slice(2);
  let username = "";
  let password = "";
  let displayName = "Shop Owner";

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--username" && args[i + 1]) username = args[++i];
    else if (args[i] === "--password" && args[i + 1]) password = args[++i];
    else if (args[i] === "--name" && args[i + 1]) displayName = args[++i];
  }

  if (!username || !password) {
    const rl = readline.createInterface({ input, output });
    try {
      if (!username) {
        username = (await rl.question("Owner username (default: admin): ")).trim() || "admin";
      }
      if (!password) {
        password = (await rl.question("Owner password (min 6 chars): ")).trim();
      }
      const nameAnswer = (await rl.question("Display name (default: Shop Owner): ")).trim();
      if (nameAnswer) displayName = nameAnswer;
    } finally {
      rl.close();
    }
  }

  if (password.length < 6) {
    console.error("Password must be at least 6 characters.");
    process.exit(1);
  }

  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_user (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT 'Owner',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const cleanUser = username.trim().toLowerCase();
  const hash = hashPassword(password);
  const existing = db.prepare("SELECT id FROM app_user WHERE username = ?").get(cleanUser);
  if (existing) {
    db.prepare(
      "UPDATE app_user SET password_hash = ?, display_name = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(hash, displayName, existing.id);
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'app_session'").get()) {
      db.prepare("DELETE FROM app_session WHERE user_id = ?").run(existing.id); // sign out every browser
    }
    console.log(`Updated owner account "${cleanUser}" in ${dbPath}`);
  } else {
    db.prepare(
      "INSERT INTO app_user (username, password_hash, display_name) VALUES (?, ?, ?)"
    ).run(cleanUser, hash, displayName);
    console.log(`Created owner account "${cleanUser}" in ${dbPath}`);
  }
  db.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
