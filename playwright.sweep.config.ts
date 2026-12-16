import { defineConfig, devices } from "@playwright/test";

// Temporary verification sweep (runner branch only).
const requested = process.env.SWEEP_ENGINE ?? "chromium";
// "chrome" and "msedge" are the branded Chromium builds.
const channel = requested === "chrome" || requested === "msedge" ? requested : undefined;
const engine = (channel ? "chromium" : requested) as "chromium" | "firefox" | "webkit";
const motion = (process.env.SWEEP_MOTION ?? "reduce") as "reduce" | "no-preference";
const forcedColors = (process.env.SWEEP_FORCED ?? "none") as "active" | "none";
const contrast = (process.env.SWEEP_CONTRAST ?? "no-preference") as "more" | "no-preference";
// The device colour scheme follows the theme being checked (it matters for KovaGPT's System theme).
const colorScheme = (process.env.SWEEP_THEME ?? "dark") as "dark" | "light";
const deviceNames = (process.env.SWEEP_DEVICES ?? "").split(",").filter(Boolean);
const sizes: Record<string, { width: number; height: number; touch: boolean }> = {
  "320": { width: 320, height: 700, touch: true },
  "390": { width: 390, height: 844, touch: true },
  landscape: { width: 844, height: 390, touch: true },
  "768": { width: 768, height: 1024, touch: true },
  "1024": { width: 1024, height: 768, touch: true },
  "1440": { width: 1440, height: 900, touch: false },
  "2560": { width: 2560, height: 1440, touch: false },
  // More phone, foldable, tablet, laptop and monitor shapes.
  "280": { width: 280, height: 653, touch: true },
  "360": { width: 360, height: 780, touch: true },
  "430": { width: 430, height: 932, touch: true },
  "600": { width: 600, height: 960, touch: true },
  "834": { width: 834, height: 1194, touch: true },
  "1180": { width: 1180, height: 820, touch: true },
  "1280x720": { width: 1280, height: 720, touch: false },
  "1280x600": { width: 1280, height: 600, touch: false },
  "1366": { width: 1366, height: 768, touch: false },
  "1920": { width: 1920, height: 1080, touch: false },
  "3440": { width: 3440, height: 1440, touch: false },
  // Desktop browser zoom: 1440x900 at 200%, and 1280x1024 at 400% (WCAG reflow).
  zoom150: { width: 960, height: 600, touch: false },
  zoom200: { width: 720, height: 450, touch: false },
  zoom300: { width: 480, height: 300, touch: false },
  reflow: { width: 320, height: 256, touch: false },
};
const chosen = (process.env.SWEEP_SIZES ?? "390,1440").split(",");
// SWEEP_BASE points the read-only live check at a deployed site; no local server then.
const liveBase = process.env.SWEEP_BASE || undefined;

export default defineConfig({
  testDir: "./tests/sweep",
  timeout: 8 * 60_000,
  workers: Number(process.env.SWEEP_WORKERS ?? 3),
  retries: 0,
  reporter: [["list"]],
  outputDir: "test-results/sweep",
  use: {
    baseURL: liveBase ?? "http://127.0.0.1:4189",
    serviceWorkers: "block",
    contextOptions: { reducedMotion: motion, forcedColors, contrast, colorScheme },
    screenshot: "off",
    trace: "off",
  },
  webServer: liveBase
    ? undefined
    : {
        command: "node tests/sweep/preview.mjs",
        url: "http://127.0.0.1:4189/api/health",
        timeout: 30_000,
        reuseExistingServer: false,
      },
  projects: deviceNames.length
    ? deviceNames.map((name) => ({
        name: name.replace(/\s+/g, "-").toLowerCase(),
        use: {
          ...devices[name],
          ...(channel ? { channel } : {}),
          contextOptions: { reducedMotion: motion, forcedColors, contrast, colorScheme },
        },
      }))
    : chosen.map((size) => ({
        name: `${channel ?? engine}-${size}`,
        use: {
          browserName: engine,
          channel,
          viewport: { width: sizes[size].width, height: sizes[size].height },
          hasTouch: sizes[size].touch,
          isMobile: engine !== "firefox" && sizes[size].width < 768 && sizes[size].touch,
        },
      })),
});
