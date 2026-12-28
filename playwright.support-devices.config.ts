import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.support.config";

const portable = [
  "iPhone SE",
  "iPhone SE (3rd gen)",
  "iPhone 13",
  "iPhone 15 Pro Max",
  "Pixel 7",
  "iPad Mini",
  "iPad Pro 11",
  "Galaxy Tab S9",
];
const profiles = [
  ...portable.flatMap((name) => [name, name + " landscape"]),
  "Desktop Chrome",
  "Desktop Firefox",
  "Desktop Safari",
  "Desktop Chrome HiDPI",
];
export default defineConfig({
  ...base,
  testMatch: [
    "support-recovery.pw.ts",
    "image-navigation.pw.ts",
    "ui-finish.spec.ts",
    "scheduled-task-editor.spec.ts",
  ],
  grep: /Support search survives|Search stays visible after topic changes|Images navigation, palette|Image feature and prompt handoffs|old Images links|Custom scheduled task edit/,
  timeout: 120000,
  expect: { timeout: 16000 },
  projects: profiles.map((name) => ({
    name,
    use: {
      ...devices[name],
      browserName: devices[name].defaultBrowserType,
      reducedMotion: "reduce" as const,
      contrast:
        name.endsWith("landscape") || name === "Desktop Firefox"
          ? ("more" as const)
          : ("no-preference" as const),
      ...(name === "Desktop Chrome HiDPI" ? { forcedColors: "active" as const } : {}),
    },
  })),
});
