import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.inline-content.config";

const batch = process.env.BATCH ?? "local";
const engine = process.env.ENGINE!;
const browserName =
  engine === "msedge" || engine === "chrome" ? "chromium" : engine;
if (!["chromium", "firefox", "webkit"].includes(browserName))
  throw new Error("Unknown engine");
const channel = engine === browserName ? {} : { channel: engine };
const portable = [
  "iPhone SE",
  "iPhone 13",
  "iPhone 15 Pro Max",
  "iPad Mini",
  "iPad Pro 11",
  "Pixel 7",
  "Galaxy Tab S9",
];
const projects = portable
  .flatMap((n) => [n, n + " landscape"])
  .map((name) => {
    const profile = devices[name];
    if (!profile) throw new Error("No such device: " + name);
    return {
      name,
      use: {
        ...profile,
        browserName,
        ...channel,
        isMobile: browserName !== "firefox",
        hasTouch: true,
      },
    };
  });
for (const width of [1280, 1440, 1728]) {
  projects.push({
    name: "desktop-" + width,
    use: {
      browserName,
      ...channel,
      viewport: { width, height: 900 },
      deviceScaleFactor: width === 1440 ? 2 : 1,
      hasTouch: false,
      isMobile: false,
    },
  });
}
export default defineConfig({
  ...base,
  testMatch: "inline-study-presentation.spec.ts",
  grep: /a saved generated image survives reload/,
  projects,
  retries: 0,
  timeout: 180_000,
  reporter: [
    ["list"],
    ["json", { outputFile: "test-results/extra-" + batch + "/results.json" }],
  ],
  outputDir: "test-results/extra-" + batch + "/captures",
  use: {
    ...base.use,
    actionTimeout: 15000,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
});
