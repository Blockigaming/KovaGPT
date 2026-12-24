import { traverse, snapshotName, leaveMedia } from "./traverse.mjs";
import { test, expect } from "@playwright/test";
import guidepup from "@guidepup/guidepup";
import { routes, themes, profiles } from "../matrix.mjs";
import { restoreDisplay } from "../display.mjs";
import { verifyReaderSkip, verifySpeech } from "./speech.mjs";
import {
  readerSettings,
  applyReaderDisplay,
  sampleReaderDisplay,
  verifyReaderDisplay,
} from "./display.mjs";

const { KOVA_READER, ENGINE, KOVA_CHANNEL, PROFILE, KOVA_BUILD_SHA } = process.env;
const { text, contrast } = readerSettings();
const origin = "http://127.0.0.1:4189";
const reader = guidepup[KOVA_READER];
const [width, height] = profiles[PROFILE];
let started = false;
async function readControl(scope, key, evidence, prefix, first) {
  await reader.clearSpokenPhraseLog();
  await reader.press(key);
  const focus = scope.locator(":focus");
  await expect(focus).toBeVisible();
  if (first)
    await expect
      .poll(() => focus.evaluate((element, original) => element === original, first))
      .toBe(key === "Shift+Tab");
  const speech = [...(await reader.spokenPhraseLog())];
  evidence[prefix + "Speech"] = speech;
  const name = snapshotName(await focus.ariaSnapshot());
  evidence[prefix + "Name"] = name;
  await expect(focus).toHaveAccessibleName(name);
  verifySpeech(speech, name);
}

async function skipNavigation(page, evidence, first) {
  const link = page.locator('a.sr-only[href="#main-content"]');
  const main = page.locator("main#main-content");
  await expect(link).toBeFocused();
  const skip = { before: page.url() };
  evidence.skip = skip;
  // Test the original pricing state before traversal opens closed disclosures.
  await reader.press("Enter", { capture: false });
  await expect(main).toBeFocused();
  await expect(page).toHaveURL(new URL("#main-content", skip.before).href);
  skip.after = page.url();
  skip.landmark = await page.evaluate(() => {
    const el = document.activeElement;
    return el.localName + "#" + el.id;
  });
  await readControl(main, "Tab", skip, "content");
  skip.insideMain = await page.evaluate(() =>
    document.activeElement.matches("main#main-content :focus"),
  );
  skip.comparison = await page.locator("details.pricing-detailed-comparison[open]").isVisible();
  // Restore the starting point without navigating back or submitting a form.
  // Require real reader keys and fresh speech again before full traversal.
  await link.focus();
  await readControl(page, "Tab", skip, "resumeNext", first);
  await readControl(page, "Shift+Tab", skip, "resume", first);
  verifyReaderSkip(evidence);
}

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
        [
          KOVA_READER,
          KOVA_CHANNEL || ENGINE,
          PROFILE,
          index + 1,
          route,
          theme,
          motion,
          text,
          contrast,
        ].join(" "),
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
            text,
            contrast,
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
            evidence.baseFont = await applyReaderDisplay(page, browserName, evidence);
            const sample = async () => {
              const display = await page.evaluate(sampleReaderDisplay);
              verifyReaderDisplay(evidence, display);
              return display;
            };
            evidence.beforeHeading = await sample();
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
            await readControl(page, "Tab", evidence, "focus");
            const first = await page.locator(":focus").elementHandle();
            try {
              await readControl(page, "Tab", evidence, "next", first);
              expect(evidence.nextName).not.toBe(evidence.focusName);
              await readControl(page, "Shift+Tab", evidence, "reverse", first);
              expect(evidence.reverseName).toBe(evidence.focusName);
              await skipNavigation(page, evidence, first);
            } finally {
              await first.dispose();
            }
            // Reverse Tab returned to the first control. Continue with real reader keys.
            evidence.beforeTraversal = await sample();
            let speech = evidence.skip.resumeSpeech;
            await traverse(
              page,
              evidence,
              async (index, next) => {
                let stop;
                if (
                  await page.evaluate(() =>
                    document.activeElement.matches(
                      "audio[controls],video[controls],input[type=date],input[type=time],input[type=datetime-local]",
                    ),
                  )
                ) {
                  const media = page.locator(":focus");
                  await expect(media).toBeVisible();
                  const name = await media.getAttribute("aria-label");
                  expect(name).toBeTruthy();
                  await expect(media).toHaveAccessibleName(name);
                  const host = await media.elementHandle();
                  try {
                    const { parts, next: after } = await leaveMedia(host, async () => {
                      await reader.clearSpokenPhraseLog();
                      await reader.press("Tab");
                      return [...(await reader.spokenPhraseLog())];
                    });
                    const announced = [...speech, ...parts.flat()];
                    verifySpeech(announced, name);
                    speech = after;
                    return { name, speech: announced, mediaControls: parts };
                  } finally {
                    await host.dispose();
                  }
                }
                if (index >= 0) {
                  const focused = page.locator(":focus");
                  await expect(focused).toBeVisible();
                  const name = snapshotName(await focused.ariaSnapshot());
                  await expect(focused).toHaveAccessibleName(name);
                  stop = { name, speech };
                  verifySpeech(speech, name);
                }
                if (next) {
                  const previous = await page.locator(":focus").elementHandle();
                  try {
                    await reader.clearSpokenPhraseLog();
                    await reader.press("Tab");
                    await expect
                      .poll(() => previous.evaluate((el) => el !== document.activeElement))
                      .toBe(true);
                    speech = [...(await reader.spokenPhraseLog())];
                  } finally {
                    await previous.dispose();
                  }
                }
                return stop;
              },
              () => reader.press("Enter"),
            );
            evidence.afterTraversal = await sample();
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
