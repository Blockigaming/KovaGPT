import { defineConfig } from "@playwright/test";
import { profiles } from "../matrix.mjs";

const { PROFILE, KOVA_READER, ENGINE, KOVA_CHANNEL } = process.env;
const [width, height] = profiles[PROFILE] ?? [];
if (
  !width ||
  !["nvda/firefox/", "nvda/chromium/chrome", "nvda/chromium/msedge", "orca/firefox/"].includes(
    [KOVA_READER, ENGINE, KOVA_CHANNEL].join("/"),
  )
)
  throw Error("Unknown screen reader, browser or screen size");

export default defineConfig({
  testDir: ".",
  testMatch: "reader-audit.mjs",
  retries: 0,
  workers: 1,
  fullyParallel: false,
  forbidOnly: true,
  timeout: 600000,
  use: {
    browserName: ENGINE,
    headless: false,
    ...(KOVA_CHANNEL
      ? { channel: KOVA_CHANNEL, launchOptions: { args: ["--force-renderer-accessibility"] } }
      : {}),
    viewport: { width, height },
    screen: { width, height },
    baseURL: "http://127.0.0.1:4189",
    serviceWorkers: "block",
    acceptDownloads: false,
    screenshot: "only-on-failure",
    actionTimeout: 15000,
  },
  webServer: {
    command: "node scripts/azure/local-preview.mjs --duration-ms=18900000",
    cwd: process.cwd(),
    url: "http://127.0.0.1:4189/terms",
    timeout: 120000,
    reuseExistingServer: false,
  },
});
