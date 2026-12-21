// Gives the browser tests a fresh copy of the anonymized database, with owners made by the real script.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const database = process.env.DATABASE_PATH;
fs.mkdirSync(path.dirname(database), { recursive: true });
fs.copyFileSync("../golden/anon/db.anon.sqlite3", database);

for (const username of ["e2e", "e2e-password"]) {
  const answers = ["e2e-only-password", "Test Owner"];
  const script = spawn(process.execPath, ["--no-warnings", "scripts/create-owner.mjs", "--local", "--username", username], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  script.stdout.on("data", (text) => {
    if (String(text).endsWith(": ")) script.stdin.write(`${answers.shift()}\n`);
  });
  const code = await new Promise((resolve) => script.on("exit", resolve));
  if (code) process.exit(code);
}
