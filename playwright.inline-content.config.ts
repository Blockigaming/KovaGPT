import { defineConfig } from "@playwright/test";

// Real Node build and real application styles. Account/provider traffic is
// isolated by the existing fixtures and credential-free preview runner.
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: [
    "route-loading-continuity.spec.ts",
    "activity-feed.spec.ts",
    "inline-study-presentation.spec.ts",
    "drawing-library.spec.ts",
    "chart-workbench.spec.ts",
    "connections-loading-continuity.spec.ts",
    "browser-file-preview-handoff.spec.ts",
    "workspace-item-actions.spec.ts",
  ],
  timeout: 45000,
  expect: { timeout: 10000 },
  workers: 2,
  retries: 0,
  reporter: [["list"], ["json", { outputFile: "test-results/inline-content/results.json" }]],
  outputDir: "test-results/inline-content/browser",
  webServer: {
    command: "node scripts/azure/local-preview.mjs --duration-ms=1800000",
    url: "http://127.0.0.1:4189/api/health",
    reuseExistingServer: false,
    timeout: 30000,
  },
  use: {
    baseURL: "http://127.0.0.1:4189",
    serviceWorkers: "block",
    reducedMotion: "reduce",
    launchOptions: process.env.KOVA_TEST_CHROMIUM_PATH
      ? { executablePath: process.env.KOVA_TEST_CHROMIUM_PATH }
      : {},
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: {
        browserName:
          process.env.KOVA_QUIZ_ENGINE === "webkit"
            ? "webkit"
            : process.env.KOVA_QUIZ_ENGINE === "firefox"
              ? "firefox"
              : "chromium",
        viewport: { width: 1440, height: 900 },
      },
    },
    { name: "tablet", use: { viewport: { width: 768, height: 1024 }, hasTouch: true } },
    {
      name: "phone",
      use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
  ],
});
