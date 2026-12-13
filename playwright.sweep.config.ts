import { defineConfig, devices } from "@playwright/test";

// Temporary verification sweep (runner branch only).
const requested = process.env.SWEEP_ENGINE ?? "chromium";
// "chrome" and "msedge" are the branded Chromium builds.
const channel = requested === "chrome" || requested === "msedge" ? requested : undefined;
const engine = (channel ? "chromium" : requested) as "chromium" | "firefox" | "webkit";
const motion = (process.env.SWEEP_MOTION ?? "reduce") as "reduce" | "no-preference";
const forcedColors = (process.env.SWEEP_FORCED ?? "none") as "active" | "none";
const deviceNames = (process.env.SWEEP_DEVICES ?? "").split(",").filter(Boolean);
const sizes: Record<string, { width: number; height: number; touch: boolean }> = {
  "320": { width: 320, height: 700, touch: true },
  "390": { width: 390, height: 844, touch: true },
  landscape: { width: 844, height: 390, touch: true },
  "768": { width: 768, height: 1024, touch: true },
  "1024": { width: 1024, height: 768, touch: true },
  "1440": { width: 1440, height: 900, touch: false },
  "2560": { width: 2560, height: 1440, touch: false },
  // Desktop browser zoom: 1440x900 at 200%, and 1280x1024 at 400% (WCAG reflow).
  zoom200: { width: 720, height: 450, touch: false },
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
    contextOptions: { reducedMotion: motion, forcedColors },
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
          contextOptions: { reducedMotion: motion, forcedColors },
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
