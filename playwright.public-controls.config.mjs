import { defineConfig } from "@playwright/test";
import { selected } from "./scripts/public-qa/matrix.mjs";
const { browserName } = selected();
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/public-control-audit.mjs",
  retries: 0,
  forbidOnly: true,
  fullyParallel: true,
  workers: 4,
  timeout: 45 * 60_000,
  use: {
    browserName,
    baseURL: "http://127.0.0.1:4189",
    trace: "off",
    screenshot: "only-on-failure",
    actionTimeout: 20000,
  },
  webServer: {
    command: "node scripts/azure/local-preview.mjs --duration-ms=18900000",
    url: "http://127.0.0.1:4189/terms",
    reuseExistingServer: false,
    timeout: 120000,
  },
});
