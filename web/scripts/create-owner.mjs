#!/usr/bin/env node
import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import readline from "node:readline/promises";
import { Writable } from "node:stream";
import { databasePath } from "./env.mjs";
import { stdin as input, stdout as output } from "node:process";

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

async function main() {
  const dbPath = databasePath();

  const args = process.argv.slice(2);
  let username = "";
  let password = ""; // always asked for: an argument would stay in the shell history
  let displayName = "Shop Owner";

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--username" && args[i + 1]) username = args[++i];
    else if (args[i] === "--name" && args[i + 1]) displayName = args[++i];
  }

  if (!username || !password) {
    let hidden = false;
    const screen = new Writable({
      write(chunk, _encoding, done) {
        if (!hidden) output.write(chunk);
        done();
      },
    });
    const rl = readline.createInterface({ input, output: screen, terminal: input.isTTY });
    try {
      if (!username) {
        username = (await rl.question("Owner username (default: admin): ")).trim() || "admin";
      }
      if (!password) {
        const answer = rl.question("Owner password (min 8 characters, hidden as you type): ");
        hidden = true;
        password = await answer;
        hidden = false;
        output.write("\n");
      }
      const nameAnswer = (await rl.question("Display name (default: Shop Owner): ")).trim();
      if (nameAnswer) displayName = nameAnswer;
    } finally {
      rl.close();
    }
  }

  if (password.length < 8) {
    console.error("Password must be at least 8 characters.");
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
