import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: "tests/needs-golden-data.ts",
    testTimeout: 30_000, // the golden tests make thousands of calls
    // Every test runs twice: on a local file, as on the shop PC, and over Turso's protocol, as on the website
    projects: [
      { extends: true, test: { name: "shop PC" } },
      { extends: true, test: { name: "website", env: { TEST_CLOUD: "1" } } },
    ],
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
});
