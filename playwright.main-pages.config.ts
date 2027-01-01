import { defineConfig, type PlaywrightTestProject } from "@playwright/test";

// Every main app page in every combination: engine x device here, and
// theme x signed-in state inside the spec. CI runs one browser, device and
// theme per job. KOVA_MAIN_PAGES_TARGET=live reads the deployed site signed out.
// Every browser a GitHub machine can drive: the three engines, plus Google
// Chrome and Microsoft Edge as people install them (each the branded build
// of the Chromium engine).
const BROWSERS = ["chromium", "chrome", "msedge", "firefox", "webkit"] as const;
const engine = process.env.KOVA_MAIN_PAGES_ENGINE;
if (engine && !(BROWSERS as readonly string[]).includes(engine))
  throw new Error(`Unknown main pages engine: ${engine}`);
const target = process.env.KOVA_MAIN_PAGES_TARGET ?? "fixture";
if (!["fixture", "live"].includes(target)) throw new Error(`Unknown main pages target: ${target}`);
const liveUrl = process.env.KOVA_MAIN_PAGES_LIVE_URL ?? "https://kovagpt.com";
if (target === "live" && new URL(liveUrl).protocol !== "https:")
  throw new Error("KOVA_MAIN_PAGES_LIVE_URL must use HTTPS");

type Screen = { name: string; width: number; height: number; touch: boolean; zoom?: number };
// The three kinds of device agreed on (Dec 21): a desktop, a phone
// and a tablet, each at a common real size.
const screens: Screen[] = [
  { name: "desktop", width: 1440, height: 900, touch: false },
  { name: "mobile", width: 390, height: 844, touch: true },
  { name: "tablet", width: 768, height: 1024, touch: true },
];

// Test titles are "page | state | theme | contrast"; this matches the themes
// whose system color scheme is dark.
const DARK_THEME_TEST = /\| (?:dark|system-dark) \|/;

const engines = BROWSERS.filter((name) => !engine || name === engine);

export default defineConfig({
  testDir: "./tests/main-pages",
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  // Using every control mostly waits on the page, so those parts can run
  // more at once on one machine; the workflow says how many.
  workers: process.env.CI ? Number(process.env.KOVA_MAIN_PAGES_WORKERS ?? 3) : undefined,
  retries: 0,
  // A full fixture shard is long; the per-test deadline above stays strict.
  globalTimeout: 16_800_000,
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
          // The preview stops itself after this long, so it matches the 300-minute
          // fixture job; a shorter one left the last tests of a slow shard
          // without a server.
          command: "node scripts/azure/local-preview.mjs --duration-ms=18000000",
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
              // Chrome and Edge are the Chromium engine in their branded builds.
              browserName:
                browserName === "chrome" || browserName === "msedge" ? "chromium" : browserName,
              ...(browserName === "chrome" || browserName === "msedge"
                ? { channel: browserName }
                : {}),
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
