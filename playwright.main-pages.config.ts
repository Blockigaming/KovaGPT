import { defineConfig, type PlaywrightTestProject } from "@playwright/test";

// Every main app page in every combination: engine x screen x zoom here, and
// theme x contrast x signed-in state inside the spec. CI runs one engine and one
// shard per job. KOVA_MAIN_PAGES_TARGET=live reads the deployed site signed out.
const engine = process.env.KOVA_MAIN_PAGES_ENGINE;
if (engine && !["chromium", "firefox", "webkit"].includes(engine))
  throw new Error(`Unknown main pages engine: ${engine}`);
const target = process.env.KOVA_MAIN_PAGES_TARGET ?? "fixture";
if (!["fixture", "live"].includes(target)) throw new Error(`Unknown main pages target: ${target}`);
const liveUrl = process.env.KOVA_MAIN_PAGES_LIVE_URL ?? "https://kovagpt.com";
if (target === "live" && new URL(liveUrl).protocol !== "https:")
  throw new Error("KOVA_MAIN_PAGES_LIVE_URL must use HTTPS");

type Screen = { name: string; width: number; height: number; touch: boolean; zoom?: number };
// Real device sizes, from the smallest phone to an ultrawide monitor.
const screens: Screen[] = [
  { name: "phone-320", width: 320, height: 568, touch: true },
  { name: "phone-360", width: 360, height: 740, touch: true },
  { name: "phone-390", width: 390, height: 844, touch: true },
  { name: "phone-430", width: 430, height: 932, touch: true },
  { name: "phone-landscape", width: 844, height: 390, touch: true },
  { name: "tablet-768", width: 768, height: 1024, touch: true },
  { name: "tablet-1024", width: 1024, height: 768, touch: true },
  { name: "laptop-1280", width: 1280, height: 800, touch: false },
  { name: "desktop-1440", width: 1440, height: 900, touch: false },
  { name: "desktop-1920", width: 1920, height: 1080, touch: false },
  { name: "wide-2560", width: 2560, height: 1440, touch: false },
  { name: "short-desktop", width: 1440, height: 390, touch: false },
  // Browser zoom on a 1280x800 window: the page gets fewer CSS pixels at a
  // higher pixel ratio, exactly as Ctrl/Cmd + does.
  ...[125, 150, 200, 300, 400].map((percent) => ({
    name: `zoom-${percent}`,
    width: Math.round((1280 * 100) / percent),
    height: Math.round((800 * 100) / percent),
    touch: false,
    zoom: percent / 100,
  })),
];

// Test titles are "page | state | theme | contrast"; this matches the themes
// whose system color scheme is dark.
const DARK_THEME_TEST = /\| (?:dark|system-dark) \|/;

const engines = (["chromium", "firefox", "webkit"] as const).filter(
  (name) => !engine || name === engine,
);

export default defineConfig({
  testDir: "./tests/main-pages",
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: process.env.CI ? 3 : undefined,
  retries: 0,
  // A full fixture shard is long; the per-test deadline above stays strict.
  globalTimeout: 5_400_000,
  outputDir: `test-results/main-pages/${target}-${engine ?? "all"}/results`,
  reporter: [
    ["list"],
    [
      "json",
      {
        outputFile: `test-results/main-pages/${target}-${engine ?? "all"}-${process.env.KOVA_MAIN_PAGES_SHARD ?? "all"}.json`,
      },
    ],
  ],
  use: {
    baseURL: target === "live" ? liveUrl : "http://127.0.0.1:4189",
    serviceWorkers: "block",
    // A control that never shows up fails its test in seconds, not at the
    // three-minute deadline.
    actionTimeout: 15_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer:
    target === "live"
      ? undefined
      : {
          // The preview stops itself after this long, so it matches the 180-minute
          // fixture job; a shorter one left the last tests of a slow shard
          // without a server.
          command: "node scripts/azure/local-preview.mjs --duration-ms=10800000",
          url: "http://127.0.0.1:4189/api/health",
          timeout: 20_000,
          reuseExistingServer: false,
        },
  projects: engines.flatMap((browserName) =>
    screens.flatMap((screen) =>
      // Firefox drops an emulated color scheme each time a page loads, so its
      // dark-theme tests run in a Firefox whose own system setting is dark.
      (browserName === "firefox" ? [false, true] : [null]).map(
        (darkSystem) =>
          ({
            name: `${browserName}-${screen.name}${darkSystem ? "-dark-system" : ""}`,
            ...(darkSystem === null
              ? {}
              : darkSystem
                ? { grep: DARK_THEME_TEST }
                : { grepInvert: DARK_THEME_TEST }),
            use: {
              browserName,
              viewport: { width: screen.width, height: screen.height },
              // Playwright's own options have no screen size, so it goes to the
              // browser context directly; window.screen then matches the device.
              contextOptions: { screen: { width: screen.width, height: screen.height } },
              deviceScaleFactor: screen.zoom ?? 1,
              hasTouch: screen.touch,
              // Firefox has no mobile emulation; it still gets touch and the size.
              isMobile: screen.touch && browserName !== "firefox" && screen.width < 1024,
              ...(darkSystem === null
                ? {}
                : {
                    launchOptions: {
                      firefoxUserPrefs: {
                        "ui.systemUsesDarkTheme": darkSystem ? 1 : 0,
                        // Touch alone leaves Firefox reporting a mouse, so phones
                        // and tablets also say their main pointer is a finger
                        // (coarse, no hover), as Firefox on a phone does.
                        ...(screen.touch
                          ? { "ui.primaryPointerCapabilities": 1, "ui.allPointerCapabilities": 1 }
                          : {}),
                      },
                    },
                  }),
            },
            metadata: { screen: screen.name, zoom: screen.zoom ?? 1, touch: screen.touch },
          }) satisfies PlaywrightTestProject,
      ),
    ),
  ),
});
