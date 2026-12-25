import { defineConfig } from "@playwright/test";
import named from "./playwright.composer.config";
import core from "./playwright.config";

const engine = process.env.ENGINE || "chromium";
const browserName =
  engine === "msedge" || engine === "chrome" ? "chromium" : engine;
if (!["chromium", "webkit", "firefox"].includes(browserName))
  throw Error("Unexpected browser");
const browser = {
  browserName,
  ...(engine === browserName ? {} : { channel: engine }),
};
const phones = core.projects!.filter((p) => p.name!.startsWith("phone-"));
if (phones.length !== 6) throw Error("Missing mobile profile");
const phoneProject = (name: string) => {
  const use = phones.find((p) => p.name === name)!.use!;
  return { ...use, isMobile: browserName !== "firefox", ...browser };
};
export default defineConfig({
  ...named,
  testMatch: ["composer-actual-app.spec.ts", "sidebar-settings-848.pw.ts"],
  retries: 0,
  workers: 2,
  outputDir: "test-results/sidebar-" + engine + "/captures",
  reporter: [
    ["list"],
    ["json", { outputFile: "test-results/sidebar-" + engine + "/result.json" }],
  ],
  webServer: {
    ...named.webServer,
    command: "node scripts/azure/local-preview.mjs --duration-ms=600000",
  },
  projects: [
    ...core
      .projects!.filter((p) => p.name!.startsWith("tablet-"))
      .map((p) => ({
        name: p.name!,
        use: { ...p.use, ...browser },
        testMatch: "account-tablet-848.pw.ts",
      })),
    {
      name: "account-desktop",
      use: { viewport: { width: 1440, height: 900 }, ...browser },
      testMatch: "account-desktop-848.pw.ts",
    },
    // The earlier width rule and the 360 px cap agree at 430. Also run both
    // themes below on the untouched composer profile and all core phone sizes.
    // The corrected case on the follow-up uses the original named 390px profile.
    {
      name: "phone",
      use:
        process.env.FLOW === "touch"
          ? {
              ...named.projects!.find((p) => p.name === "phone")!.use,
              ...browser,
            }
          : phoneProject("phone-430x932"),
      testMatch: "composer-actual-app.spec.ts",
      grep: /requested polish: phone sidebar leaves a chat preview and settings has touch navigation$/,
    },
    // Also exercise the exact existing composer config (390x844, touch, no mobile emulation).
    // Validate this and every width against the current product contract, including 320px.
    {
      name: "phone-composer-390",
      use: {
        ...named.projects!.find((p) => p.name === "phone")!.use,
        ...browser,
      },
      testMatch: "sidebar-settings-848.pw.ts",
    },
    ...phones.map((p) => ({
      name: p.name!,
      use: phoneProject(p.name!),
      testMatch: "sidebar-settings-848.pw.ts",
    })),
  ],
});
