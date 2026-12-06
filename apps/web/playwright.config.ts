import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  outputDir: process.env.CNTXT_PLAYWRIGHT_OUTPUT_DIR ?? "/tmp/cntxt-playwright-results",
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  timeout: 180_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: process.env.CNTXT_TEST_WEB_URL ?? "http://web",
    headless: true,
    actionTimeout: 10_000,
    navigationTimeout: 15_000
  }
});
