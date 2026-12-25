import { defineConfig } from "@playwright/test";
import { selected } from "./scripts/public-qa/matrix.mjs";
const { browserName } = selected();
const platform = process.env.KOVA_PLATFORM;
const fullChrome = process.env.KOVA_FULL_CHROME === "true";
const fullEdge = process.env.KOVA_FULL_EDGE === "true";
if (fullChrome && fullEdge) throw Error("Choose one branded browser");
if (
  (fullChrome || fullEdge) &&
  (platform || browserName !== "chromium" || process.env.KOVA_NATIVE_ZOOM)
)
  throw Error("Branded control sweep requires the full Chromium suite");
const channel = fullEdge ? "msedge" : fullChrome ? "chrome" : process.env.KOVA_CHANNEL;
if (
  !fullChrome &&
  !fullEdge &&
  channel &&
  (!platform || browserName !== "chromium" || !["chrome", "msedge"].includes(channel))
)
  throw Error("Invalid native browser selection");
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: process.env.KOVA_NATIVE_ZOOM
    ? "**/public-zoom-audit.mjs"
    : platform
      ? "**/public-platform-audit.mjs"
      : "**/public-control-audit.mjs",
  retries: 0,
  forbidOnly: true,
  fullyParallel: true,
  workers: 4,
  timeout: 45 * 60_000,
  use: {
    browserName,
    ...(channel ? { channel } : {}),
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
