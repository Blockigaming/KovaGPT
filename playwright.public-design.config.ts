import { defineConfig } from "@playwright/test";

const devModuleDelay = process.env.KOVA_PUBLIC_DESIGN_DEV_MODULES === "1";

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
    // Settled interactions use the built application, which has no Vite HMR
    // overlay. Only the dedicated module-delay tests require the dev server.
    command: devModuleDelay
      ? "npm run dev -- --host 127.0.0.1 --port 4189 --strictPort"
      : "node scripts/azure/local-preview.mjs --duration-ms=1800000",
    url: "http://127.0.0.1:4189/terms",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
