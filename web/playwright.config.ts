import { defineConfig } from "@playwright/test";
import { LOGIN_STATE } from "./e2e/helpers";

const PORT = 3100; // not 3000, so a running shop app is never touched
const TURSO_PORT = 3102;
const DATABASE_PATH = "../data/scratch/e2e.sqlite3";
const online = process.env.E2E_ONLINE === "1"; // the same journeys over Turso's protocol, as on the website

const prepare = "node e2e/prepare.mjs";
const start = `npx next start --hostname 127.0.0.1 --port ${PORT}`;
const url = `http://127.0.0.1:${PORT}/login`;
const turso = `http://127.0.0.1:${TURSO_PORT}`;

export default defineConfig({
  testDir: "./e2e",
  outputDir: "../data/scratch/e2e-results",
  reporter: "list",
  workers: 4,
  timeout: 30_000,
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: "msedge", // part of Windows, so there is no browser to download
    viewport: { width: 1366, height: 768 },
    locale: "en-GB",
    trace: "retain-on-failure",
    actionTimeout: 5_000,
  },
  webServer: online
    ? [
        { command: `${prepare} && node tests/turso-stand-in.ts ${DATABASE_PATH} ${TURSO_PORT}`, url: turso, env: { DATABASE_PATH } },
        { command: start, url, env: { TURSO_DATABASE_URL: turso, TURSO_LOCAL_REPLICA_PATH: "" } },
      ]
    : { command: `${prepare} && ${start}`, url, env: { DATABASE_PATH, TURSO_DATABASE_URL: "", TURSO_LOCAL_REPLICA_PATH: "" } },
  projects: [
    { name: "login", testMatch: "login.spec.ts" },
    // One after another, because the tests add to the same totals and type on the same open sheet
    { name: "journeys", testMatch: "journeys-*.spec.ts", workers: 1, dependencies: ["login"], use: { storageState: LOGIN_STATE } },
    // Last, so the pages have job cards, items and cars to show
    { name: "pages", testMatch: "pages.spec.ts", dependencies: ["journeys"], fullyParallel: true, use: { storageState: LOGIN_STATE } },
  ],
});
