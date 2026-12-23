#!/usr/bin/env node
import { createClient } from "@libsql/client/http";
import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import readline from "node:readline/promises";
import { Writable } from "node:stream";
import { databasePath, tursoConfig } from "./env.mjs";
import { stdin as input, stdout as output } from "node:process";

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

const CREATE_USER_TABLE = `
  CREATE TABLE IF NOT EXISTS app_user (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT 'Owner',
    allow_mobile_write INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`;

async function upsertInTurso(cfg, cleanUser, hash, displayName, allowMobileWrite) {
  const client = createClient({ url: cfg.url, authToken: cfg.authToken });
  try {
    await client.executeMultiple(CREATE_USER_TABLE);
    try {
      await client.execute(
        "ALTER TABLE app_user ADD COLUMN allow_mobile_write INTEGER NOT NULL DEFAULT 0"
      );
    } catch {
      // Column already exists
    }
    const existing = await client.execute({
      sql: "SELECT id FROM app_user WHERE username = ?",
      args: [cleanUser],
    });
    if (existing.rows.length > 0) {
      const id = Number(existing.rows[0].id);
      await client.execute({
        sql: "UPDATE app_user SET password_hash = ?, display_name = ?, allow_mobile_write = ?, updated_at = datetime('now') WHERE id = ?",
        args: [hash, displayName, allowMobileWrite ? 1 : 0, id],
      });
      const hasSessions = await client.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'app_session'"
      );
      if (hasSessions.rows.length > 0) {
        await client.execute({
          sql: "DELETE FROM app_session WHERE user_id = ?",
          args: [id],
        });
      }
      console.log(`Updated owner account "${cleanUser}" in Turso (${cfg.url})`);
    } else {
      await client.execute({
        sql: "INSERT INTO app_user (username, password_hash, display_name, allow_mobile_write) VALUES (?, ?, ?, ?)",
        args: [cleanUser, hash, displayName, allowMobileWrite ? 1 : 0],
      });
      console.log(`Created owner account "${cleanUser}" in Turso (${cfg.url})`);
    }
  } finally {
    client.close();
  }
}

function upsertInLocalSqlite(dbPath, cleanUser, hash, displayName, allowMobileWrite) {
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(CREATE_USER_TABLE);
    try {
      db.exec("ALTER TABLE app_user ADD COLUMN allow_mobile_write INTEGER NOT NULL DEFAULT 0");
    } catch {
      // Column already exists
    }
    const existing = db.prepare("SELECT id FROM app_user WHERE username = ?").get(cleanUser);
    if (existing) {
      db.prepare(
        "UPDATE app_user SET password_hash = ?, display_name = ?, allow_mobile_write = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(hash, displayName, allowMobileWrite ? 1 : 0, existing.id);
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'app_session'").get()) {
        db.prepare("DELETE FROM app_session WHERE user_id = ?").run(existing.id); // sign out every browser
      }
      console.log(`Updated owner account "${cleanUser}" in ${dbPath}`);
    } else {
      db.prepare(
        "INSERT INTO app_user (username, password_hash, display_name, allow_mobile_write) VALUES (?, ?, ?, ?)"
      ).run(cleanUser, hash, displayName, allowMobileWrite ? 1 : 0);
      console.log(`Created owner account "${cleanUser}" in ${dbPath}`);
    }
  } finally {
    db.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  let username = "";
  let password = ""; // always asked for: an argument would stay in the shell history
  let displayName = "Shop Owner";
  let forceLocal = false;
  let allowMobileWrite = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--username" && args[i + 1]) username = args[++i];
    else if (args[i] === "--name" && args[i + 1]) displayName = args[++i];
    else if (args[i] === "--local") forceLocal = true;
    else if (args[i] === "--mobile-write") allowMobileWrite = true;
  }

  const turso = forceLocal ? null : tursoConfig();
  const dbPath = turso ? null : databasePath();
  const minLength = turso ? 12 : 8; // anyone on the internet can reach the online login page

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
        const answer = rl.question(`Owner password (min ${minLength} characters, hidden as you type): `);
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

  if (password.length < minLength) {
    console.error(`Password must be at least ${minLength} characters.`);
    process.exit(1);
  }

  const cleanUser = username.trim().toLowerCase();
  const hash = hashPassword(password);

  if (turso) {
    await upsertInTurso(turso, cleanUser, hash, displayName, allowMobileWrite);
  } else {
    upsertInLocalSqlite(dbPath, cleanUser, hash, displayName, allowMobileWrite);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
