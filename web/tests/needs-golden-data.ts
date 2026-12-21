import fs from "node:fs";

/** Runs once before the tests, so a missing folder gives one clear message instead of dozens of odd ones. */
export default function setup(): void {
  if (!fs.existsSync("../golden/anon/db.anon.sqlite3")) {
    throw new Error("The test data isn't in Git, because its amounts are the shop's own. Copy the golden folder from the development PC (see golden/README.md).");
  }
}
