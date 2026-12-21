#!/usr/bin/env node
// Copies the shop database to backups/ with SQLite's own backup, then checks the copy.
import { DatabaseSync, backup } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { databasePath } from "./env.mjs";

const source = databasePath();
const dir = path.resolve(import.meta.dirname, "..", "..", "backups");
fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Dhaka" }).slice(0, 16).replace(/[-:]/g, "").replace(" ", "-");
const target = path.join(dir, `db-${stamp}.sqlite3`);
await backup(new DatabaseSync(source, { readOnly: true }), target);
const check = new DatabaseSync(target, { readOnly: true }).prepare("PRAGMA integrity_check").get();
if (check?.integrity_check !== "ok") {
  console.error(`The backup failed its check: ${target}`);
  process.exit(1);
}
console.log(`Backup saved and checked: ${target}`);
