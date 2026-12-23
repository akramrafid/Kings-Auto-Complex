// Gives the browser tests a fresh copy of the anonymized database, with owners made by the real script.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const database = process.env.DATABASE_PATH;
fs.mkdirSync(path.dirname(database), { recursive: true });
const data = "../golden/anon/db.anon.sqlite3";
if (!fs.existsSync(data)) {
  console.error("The test data isn't in Git, because its amounts are the shop's own. Copy the golden folder from the development PC (see golden/README.md).");
  process.exit(1);
}
fs.copyFileSync(data, database);

const accounts = [
  { username: "e2e", name: "Test Owner", mobileWrite: false },
  { username: "e2e-password", name: "Test Owner", mobileWrite: false },
  { username: "e2e-mobile-admin", name: "Rafsun", mobileWrite: true },
];

for (const acc of accounts) {
  const answers = ["e2e-only-password", acc.name];
  const args = ["--no-warnings", "scripts/create-owner.mjs", "--local", "--username", acc.username];
  if (acc.mobileWrite) args.push("--mobile-write");
  const script = spawn(process.execPath, args, {
    stdio: ["pipe", "pipe", "inherit"],
  });
  script.stdout.on("data", (text) => {
    if (String(text).endsWith(": ")) script.stdin.write(`${answers.shift()}\n`);
  });
  const code = await new Promise((resolve) => script.on("exit", resolve));
  if (code) process.exit(code);
}
