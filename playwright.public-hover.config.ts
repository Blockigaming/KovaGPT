import { defineConfig } from "@playwright/test";
import support from "./playwright.support.config";
import devices from "./playwright.support-devices.config";

// Reuse the support zoom sweep and the named devices, including landscape.
// Test Chrome and Edge as installed channels, separately from bundled Chromium.
const sweep = support.projects!.filter((p) => p.use?.browserName === "chromium");
const touch = devices.projects!.filter((p) => p.use?.hasTouch);
const profiles = [
  ...sweep,
  { name: "catalog", use: { viewport: { width: 1440, height: 920 }, trace: "off" as const } },
  ...touch,
  ...[767, 768, 1023, 1024, 1280, 1728].map((width) => ({
    name: "mouse-" + width,
    use: { viewport: { width, height: 900 } },
  })),
  {
    name: "forced-colors",
    use: {
      viewport: { width: 1440, height: 900 },
      forcedColors: "active" as const,
      contrast: "more" as const,
      reducedMotion: "reduce" as const,
    },
  },
];

// Assign each non-catalog profile a slice of the full connection draft matrix.
const interactiveProfiles = profiles.filter((profile) => profile.name !== "catalog");
const browsers = ["chromium", "firefox", "webkit", "chrome", "msedge"] as const;
export default defineConfig({
  ...support,
  testMatch: ["public-hover.pw.ts", "connections.pw.ts"],
  grep: /public hover|Connection controls|Connection catalog/,
  timeout: 120_000,
  projects: browsers.flatMap((browser) =>
    profiles.map((profile) => {
      const { name, use } = profile;
      return {
        grep:
          name === "catalog"
            ? /entire catalog|Connection catalog/
            : /public hover and support|Connection controls/,
        metadata: {
          connectionIndex: interactiveProfiles.indexOf(profile),
          connectionTotal: interactiveProfiles.length,
        },
        name: browser + "-" + name?.replace(/^chromium-/, ""),
        use: {
          ...use,
          browserName:
            browser === "chrome" || browser === "msedge" ? ("chromium" as const) : browser,
          channel: browser === "chrome" || browser === "msedge" ? browser : undefined,
          // Headless Firefox can report no pointer and skip the actual hover rules.
          ...(browser === "firefox" && !(use && "hasTouch" in use && use.hasTouch)
            ? {
                launchOptions: {
                  firefoxUserPrefs: {
                    "ui.primaryPointerCapabilities": 6,
                    "ui.allPointerCapabilities": 6,
                  },
                },
              }
            : {}),
          // Firefox supports the touch viewport, but not Playwright's isMobile flag.
          ...(browser === "firefox" ? { isMobile: false } : {}),
        },
      };
    }),
  ),
});
