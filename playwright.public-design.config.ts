import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "public-design-capture.spec.ts",
  timeout: 180_000,
  workers: 1,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4189",
    trace: "retain-on-failure",
    actionTimeout: 20_000,
  },
  webServer: {
    // All evidence, including deliberately held route chunks, comes from the
    // same built application without development-server dependency reloads.
    command: "node scripts/azure/local-preview.mjs --duration-ms=1800000",
    url: "http://127.0.0.1:4189/terms",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
