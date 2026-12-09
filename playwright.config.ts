import { defineConfig, devices } from "@playwright/test";

// End-to-end tests run against their own database (rentos_test), reset and seeded before the run,
// with "today" pinned to the sample data's date.
const TEST_DB = process.env.E2E_DATABASE_URL ?? "postgresql://rentos:rentos@localhost:5433/rentos_test";
const PORT = 3200;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  globalSetup: "./tests/e2e/global-setup.ts",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /mobile.spec.ts/ },
    { name: "phone", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: {
    command: `node node_modules/next/dist/bin/next dev -p ${PORT}`,
    port: PORT,
    reuseExistingServer: false,
    timeout: 180_000,
    env: { DATABASE_URL: TEST_DB, RENTOS_TODAY: "2026-12-09", NEXT_DIST_DIR: ".next-e2e" },
  },
});
