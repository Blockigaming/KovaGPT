import { defineConfig } from "@playwright/test";
import actual from "./playwright.rounded.config";
export default defineConfig({
  ...actual,
  timeout: 110000,
  workers: 1,
  webServer: {
    ...actual.webServer,
    command: "node scripts/azure/local-preview.mjs --duration-ms=1500000",
  },
  testMatch: "workspace-approval.spec.ts",
  outputDir: "test-results/workspace",
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 }, hasTouch: true } },
    { name: "narrow", use: { viewport: { width: 320, height: 740 }, hasTouch: true } },
    { name: "landscape", use: { viewport: { width: 844, height: 390 }, hasTouch: true } },
    {
      name: "high-contrast",
      use: { viewport: { width: 1280, height: 800 }, forcedColors: "active", contrast: "more" },
    },
    { name: "zoom-200", use: { viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 } },
  ].map((project) => ({
    ...project,
    use: {
      ...project.use,
      // Gecko can reset the emulated pixel ratio on navigation to the authenticated app.
      ...(project.name === "zoom-200" && process.env.KOVA_WORKSPACE_BROWSER === "firefox"
        ? { launchOptions: { firefoxUserPrefs: { "layout.css.devPixelsPerPx": "2.0" } } }
        : {}),
      browserName: (process.env.KOVA_WORKSPACE_BROWSER ?? "chromium") as
        "chromium" | "webkit" | "firefox",
    },
  })),
});
