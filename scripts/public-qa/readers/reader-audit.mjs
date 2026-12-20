import { test, expect } from "@playwright/test";
import guidepup from "@guidepup/guidepup";
import { routes, themes, profiles } from "../matrix.mjs";
import { restoreDisplay } from "../display.mjs";
import { verifySpeech } from "./speech.mjs";

const { KOVA_READER, ENGINE, KOVA_CHANNEL, PROFILE, KOVA_BUILD_SHA } = process.env;
const origin = "http://127.0.0.1:4189";
const reader = guidepup[KOVA_READER];
const [width, height] = profiles[PROFILE];
let started = false;
test.beforeAll(async () => {
  expect(process.platform).toBe(KOVA_READER === "nvda" ? "win32" : "linux");
  expect(reader.default()).toBe(true);
  await reader.start({ capture: "initial" });
  started = true;
});
test.afterAll(async () => {
  if (started) {
    await reader.stop();
    started = false;
  }
});

for (const [index, route] of routes.entries())
  for (const theme of themes)
    for (const motion of ["reduce", "no-preference"]) {
      test(
        [KOVA_READER, KOVA_CHANNEL || ENGINE, PROFILE, index + 1, route, theme, motion].join(" "),
        async ({ page, context, browserName }, info) => {
          const errors = [];
          page.on("pageerror", (err) => errors.push(err.message));
          await context.route("**/*", (r) => {
            const request = r.request();
            if (
              new URL(request.url()).origin !== origin ||
              !["GET", "HEAD"].includes(request.method())
            )
              return r.abort("blockedbyclient");
            return r.continue();
          });
          await context.addInitScript((t) => {
            if (location.protocol === "http:") localStorage.setItem("kova-theme-mode", t);
          }, theme);
          const path = route.split("#")[0];
          const evidence = {
            sha: KOVA_BUILD_SHA,
            reader: KOVA_READER,
            system: process.platform,
            route,
            theme,
            motion,
            profile: PROFILE,
            browser: KOVA_CHANNEL || ENGINE,
          };
          try {
            expect(browserName).toBe(ENGINE);
            await page.emulateMedia({ colorScheme: theme, reducedMotion: motion });
            const response = await page.goto(path, { waitUntil: "domcontentloaded" });
            expect(response?.ok()).toBe(true);
            await restoreDisplay(page, browserName, { width, height }, theme, motion);
            await expect(page.locator("html")).toHaveAttribute("data-kova-hydration", "ready", {
              timeout: 30000,
            });
            await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
            await expect(page.locator("#route-error-title,#not-found-title")).toHaveCount(0);
            await expect(page.locator("main").first()).toBeVisible();
            if (path === "/") await expect(page.locator("#public-home-title")).toBeVisible();
            const display = await page.evaluate(() => [
              innerWidth,
              innerHeight,
              matchMedia("(prefers-reduced-motion: reduce)").matches,
              matchMedia("(prefers-color-scheme: dark)").matches,
            ]);
            expect(display).toEqual([width, height, motion === "reduce", theme === "dark"]);
            const heading = page.getByRole("heading", { level: 1 }).first();
            await expect(heading).toBeVisible();
            evidence.heading = (await heading.innerText()).trim();
            await page.bringToFront();
            if (route.endsWith("#compare-plans")) {
              const toggle = page.locator("details.pricing-detailed-comparison > summary");
              await toggle.focus();
              await reader.press("Enter");
              await expect(page.locator(".pricing-detail-feature").first()).toBeVisible();
            }
            // Use the OS reader to traverse the document. A DOM snapshot cannot supply a pass.
            await reader.press("Control+Home", { capture: false });
            await reader.clearSpokenPhraseLog();
            await reader.nextHeading();
            evidence.headingSpeech = [...(await reader.spokenPhraseLog())];
            verifySpeech(evidence.headingSpeech, evidence.heading);
            await reader.press("Control+Home", { capture: false });
            await reader.clearSpokenPhraseLog();
            await reader.press("Tab");
            const focus = page.locator(":focus");
            await expect(focus).toBeVisible();
            evidence.focusSpeech = [...(await reader.spokenPhraseLog())];
            const line = (await focus.ariaSnapshot()).split("\n")[0];
            const match = line.match(/^- [\w-]+ "(.+?)"(?:$|:| \[)/u);
            expect(match, "Expected a named focused control, found " + line).toBeTruthy();
            evidence.focusName = match[1];
            await expect(focus).toHaveAccessibleName(evidence.focusName);
            verifySpeech(evidence.focusSpeech, evidence.focusName);
            expect(new URL(page.url()).pathname).toBe(path);
            expect(errors).toEqual([]);
          } finally {
            await info.attach("speech", {
              body: Buffer.from(JSON.stringify(evidence)),
              contentType: "application/json",
            });
          }
        },
      );
    }
