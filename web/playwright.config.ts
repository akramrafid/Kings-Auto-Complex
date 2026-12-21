import { defineConfig } from "@playwright/test";
import { LOGIN_STATE } from "./e2e/helpers";

const PORT = 3100; // not 3000, so a running shop app is never touched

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
  webServer: {
    command: `node e2e/prepare.mjs && npx next start --hostname 127.0.0.1 --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/login`,
    env: { DATABASE_PATH: "../data/scratch/e2e.sqlite3", TURSO_DATABASE_URL: "" },
  },
  projects: [
    { name: "login", testMatch: "login.spec.ts" },
    // Each file in order, because its tests add to the same totals
    { name: "journeys", testMatch: "journeys-*.spec.ts", dependencies: ["login"], use: { storageState: LOGIN_STATE } },
    // Last, so the pages have job cards, items and cars to show
    { name: "pages", testMatch: "pages.spec.ts", dependencies: ["journeys"], fullyParallel: true, use: { storageState: LOGIN_STATE } },
  ],
});
