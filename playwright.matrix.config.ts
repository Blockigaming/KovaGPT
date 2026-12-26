import { defineConfig } from "@playwright/test";
import base from "./playwright.support.config";
export default defineConfig({
  ...base,
  grep: /.*/,
  testMatch: [
    "support-focus.spec.ts",
    "image-navigation.pw.ts",
    "matrix*.pw.ts",
    "zz-media.pw.ts",
    "support-recovery.pw.ts",
  ],
  testIgnore: process.env.VITE_KOVA_AUDIO_PREVIEW === "true" ? [] : ["matrix-audio.pw.ts"],
  timeout: 120000,
  expect: { timeout: 16000 },
  projects: (["chrome", "msedge", "webkit"] as const).flatMap((channel) =>
    [
      [390, 844],
      [820, 1180],
      [1440, 900],
    ].map(([width, height]) => {
      const executablePath = process.env[channel.toUpperCase() + "_PATH"];
      return {
        name: channel + "-" + width,
        use: {
          browserName: channel === "webkit" ? ("webkit" as const) : ("chromium" as const),
          ...(channel === "webkit"
            ? {}
            : executablePath
              ? { launchOptions: { executablePath } }
              : { channel }),
          viewport: { width, height },
          hasTouch: width < 1024,
          isMobile: width < 1024,
        },
      };
    }),
  ),
});
