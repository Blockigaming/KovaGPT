import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: ["support-focus.spec.ts", "ui-finish.spec.ts", "scheduled-task-editor.spec.ts"],
  grep: /Support search and Library images|old Images links|Custom scheduled task edit/,
  workers: 2,
  timeout: 60000,
  expect: { timeout: 10000 },
  webServer: {
    command: "node scripts/azure/local-preview.mjs --duration-ms=1800000",
    url: "http://127.0.0.1:4189",
    timeout: 120000,
  },
  use: {
    baseURL: "http://127.0.0.1:4189",
    // The authenticated fixture routes API calls through Playwright. A worker
    // claiming a WebKit tab mid-test can bypass those routes on navigation.
    serviceWorkers: "block",
    trace: "retain-on-failure",
  },
  projects: (["chromium", "webkit", "firefox"] as const).flatMap((browserName) =>
    [320, 390, 430, 768, 820, 1024, 1440]
      .flatMap((width) =>
        (width === 1440 ? [0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4] : [1, 2]).map(
          (zoom) => ({
            name: browserName + "-" + width + "-" + zoom,
            use: {
              browserName,
              viewport: { width: Math.round(width / zoom), height: Math.round(900 / zoom) },
              deviceScaleFactor: zoom,
              hasTouch: width <= 1024,
              isMobile: browserName !== "firefox" && width <= 1024,
              contrast: zoom === 2 ? ("more" as const) : ("no-preference" as const),
            },
          }),
        ),
      )
      .filter((p) => p.use.viewport.width >= 320),
  ),
});
