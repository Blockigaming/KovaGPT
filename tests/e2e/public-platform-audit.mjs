import { exerciseSetting } from "../../scripts/public-qa/setting-controls.mjs";
import { exerciseChoices } from "../../scripts/public-qa/platform-choices.mjs";
import { inspectFrame } from "../../scripts/public-qa/render.mjs";
import { inspectArtwork } from "../../scripts/public-qa/artwork.mjs";
import { mediaEvidence } from "../../scripts/public-qa/browser-media.mjs";
import { artworkSummary, verifyBrand } from "../../scripts/public-qa/coverage.mjs";
import { expect, test, devices } from "@playwright/test";
import { configuration, routes, themes } from "../../scripts/public-qa/matrix.mjs";
import { restoreDisplay, reloadDocument } from "../../scripts/public-qa/display.mjs";

const { KOVA_PLATFORM, KOVA_CHANNEL, TARGET, MODE } = process.env;
const engine = MODE.split("_")[0];
const origin = "http://127.0.0.1:4189";
if (!KOVA_PLATFORM || KOVA_PLATFORM !== process.platform)
  throw Error("Wrong platform for native tests");

for (const [i, route] of routes.entries())
  for (const theme of themes)
    for (const motion of ["standard", "reduced"]) {
      const config = configuration(engine + "_" + motion, TARGET, 100);
      const { width, height, touch, iphone, dpr } = config;
      const reducedMotion = motion === "standard" ? "no-preference" : "reduce";
      const title = [
        KOVA_PLATFORM,
        KOVA_CHANNEL || engine,
        TARGET,
        i + 1,
        route,
        theme,
        motion,
      ].join(" ");
      test(title, async ({ browser, browserName }, info) => {
        test.setTimeout(540000);
        expect(browserName).toBe(config.browserName);
        expect(browser.browserType().name()).toBe(browserName);
        const context = await browser.newContext({
          ...(iphone ? devices["iPhone 13"] : {}),
          baseURL: origin,
          viewport: { width, height },
          screen: { width, height },
          colorScheme: theme,
          reducedMotion,
          ...(browserName === "firefox" ? {} : { isMobile: touch }),
          deviceScaleFactor: dpr,
          hasTouch: touch,
          serviceWorkers: "block",
          acceptDownloads: route === "/overview",
        });
        try {
          await context.route("**/*", (r) => {
            const req = r.request(),
              url = new URL(req.url());
            if (url.origin !== origin || !["GET", "HEAD"].includes(req.method()))
              return r.abort("blockedbyclient");
            return r.continue();
          });
          await context.addInitScript((t) => {
            if (location.protocol === "http:") localStorage.setItem("kova-theme-mode", t);
          }, theme);
          const page = await context.newPage();
          const errors = [];
          let brands;
          page.on("pageerror", (err) => errors.push(err.message));
          const path = route.split("#")[0];
          const verify = async () => {
            await restoreDisplay(page, browserName, { width, height }, theme, reducedMotion);
            await expect(page.locator("html")).toHaveAttribute("data-kova-hydration", "ready", {
              timeout: 30000,
            });
            await expect(page.locator("#route-error-title,#not-found-title")).toHaveCount(0);
            await expect(page.locator("main").first()).toBeVisible();
            if (path === "/")
              await expect(page.locator("#public-home-title")).toBeVisible({ timeout: 30000 });
            expect(new URL(page.url()).pathname).toBe(path);
            await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
            const display = await page.evaluate(() => ({
              dark: matchMedia("(prefers-color-scheme: dark)").matches,
              reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
              dpr: devicePixelRatio,
              width: innerWidth,
              height: innerHeight,
              screen: [screen.width, screen.height],
              agent: navigator.userAgent,
              brands: navigator.userAgentData?.brands,
            }));
            verifyBrand(KOVA_CHANNEL || "engine", display.brands);
            brands = display.brands;
            expect(display.dpr).toBeCloseTo(dpr, 2);
            expect(display).toMatchObject({
              dark: theme === "dark",
              reduced: motion === "reduced",
              width,
              height,
              screen: [width, height],
            });
            if (KOVA_CHANNEL === "msedge") expect(display.agent).toMatch(/Edg\//);
            if (KOVA_CHANNEL === "chrome") expect(display.agent).toMatch(/Chrome\//);
            if (iphone) expect(display.agent).toContain("iPhone");
          };
          const response = await page.goto(path, {
            waitUntil: "domcontentloaded",
            timeout: 60000,
          });
          expect(response?.ok()).toBe(true);
          await verify();
          if (path === "/contact-support") {
            const reloaded = await reloadDocument(page, browserName, 60000);
            expect(reloaded?.ok()).toBe(true);
            await verify();
            const box = page.getByRole("searchbox", { name: "Search support" });
            await (touch ? box.tap() : box.click());
            await expect(box).toBeFocused();
            await box.fill("billing");
            await expect(page.locator(".kova-support-answer").first()).toBeVisible();
            const clear = page.getByRole("button", { name: "Clear search", exact: true }).first();
            await (touch ? clear.tap() : clear.click());
            await expect(box).toHaveValue("");
            await expect(box).toBeFocused();
          }
          if (route.includes("#compare-plans")) {
            const summary = page.locator("details.pricing-detailed-comparison > summary");
            await (touch ? summary.tap() : summary.click());
            await expect(page.locator(".pricing-detail-feature").first()).toBeVisible();
          }
          const menu = page.locator('button[aria-controls="public-mobile-navigation"]');
          if (await menu.isVisible()) {
            await (touch ? menu.tap() : menu.click());
            await expect(menu).toHaveAttribute("aria-expanded", "true");
            await page.keyboard.press("Escape");
            await expect(menu).toBeFocused();
            await expect(menu).toHaveAttribute("aria-expanded", "false");
          }
          await page.evaluate(() => document.fonts.ready.then(() => true));
          const base = await page.evaluate(() =>
            parseFloat(getComputedStyle(document.documentElement).fontSize),
          );
          const frames = [];
          for (const pct of [100, 125, 150, 200]) {
            const size = (base * pct) / 100;
            await page.evaluate(
              (s) => document.documentElement.style.setProperty("font-size", s + "px", "important"),
              size,
            );
            await expect
              .poll(() =>
                page.evaluate(() =>
                  parseFloat(getComputedStyle(document.documentElement).fontSize),
                ),
              )
              .toBeCloseTo(size, 1);
            await expect
              .poll(() =>
                page.evaluate(
                  () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
                ),
              )
              .toBeLessThanOrEqual(1);
            for (const mode of browserName === "chromium"
              ? ["normal", "more", "forced"]
              : ["normal", "more"]) {
              const contrast = mode === "more" ? "more" : "no-preference";
              const forcedColors = mode === "forced" ? "active" : "none";
              await page.emulateMedia({
                contrast,
                ...(browserName === "chromium" ? { forcedColors } : {}),
              });
              const metrics = await page.evaluate(() => ({
                more: matchMedia("(prefers-contrast: more)").matches,
                forced: matchMedia("(forced-colors: active)").matches,
                reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
                dark: matchMedia("(prefers-color-scheme: dark)").matches,
                size: parseFloat(getComputedStyle(document.documentElement).fontSize),
                overflow:
                  document.documentElement.scrollWidth - document.documentElement.clientWidth,
              }));
              expect(metrics.more).toBe(mode === "more");
              expect(metrics.forced).toBe(mode === "forced");
              expect(metrics.reduced).toBe(motion === "reduced");
              expect(metrics.dark).toBe(theme === "dark");
              expect(metrics.size).toBeCloseTo(size, 1);
              expect(metrics.overflow).toBeLessThanOrEqual(1);
              const image = await page.screenshot({
                animations: "disabled",
                scale: "css",
                type: "png",
              });
              const interaction = await exerciseSetting(page, route, {
                methods: touch ? ["touch", "mouse", "keyboard"] : ["mouse", "keyboard"],
                font: size,
                width,
                height,
                dpr,
                theme,
                motion,
                mode,
              });
              frames.push({
                percent: pct,
                mode,
                interaction,
                ...(await inspectFrame(image, width, height)),
              });
            }
            await page.emulateMedia({
              contrast: "no-preference",
              ...(browserName === "chromium" ? { forcedColors: "none" } : {}),
            });
          }
          await info.attach("platform-frames", {
            body: Buffer.from(
              JSON.stringify({ sha: process.env.KOVA_BUILD_SHA, title, base, frames, brands }),
            ),
            contentType: "application/json",
          });
          // Start at the first enabled Tab stop regardless of form or menu focus.
          const before = await page.evaluateHandle(() => document.activeElement);
          await page.keyboard.press("Tab");
          await expect
            .poll(() =>
              page.evaluate(
                (prev) =>
                  document.activeElement !== prev && document.activeElement !== document.body,
                before,
              ),
            )
            .toBe(true);
          await before.dispose();
          await page.keyboard.press("Shift+Tab");
          expect((await page.locator("main").first().ariaSnapshot()).trim().length).toBeGreaterThan(
            0,
          );
          await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
          await page.evaluate(() => document.fonts.ready.then(() => true));
          const selections = await exerciseChoices(
            page,
            route,
            touch ? ["touch", "mouse", "keyboard"] : ["mouse", "keyboard"],
          );
          const review = artworkSummary(selections.images, route);
          await info.attach("platform-choices", {
            body: Buffer.from(
              JSON.stringify({ sha: process.env.KOVA_BUILD_SHA, title, ...selections, review }),
            ),
            contentType: "application/json",
          });
          if (route === "/overview") {
            const results = [];
            for (const method of touch ? ["touch", "mouse", "keyboard"] : ["mouse", "keyboard"]) {
              const evidence = await mediaEvidence(page, (el) =>
                method === "keyboard"
                  ? el.press("Enter")
                  : method === "touch"
                    ? el.tap()
                    : el.click(),
              );
              expect(evidence.replay.reduced).toBe(motion === "reduced");
              results.push({ method, ...evidence });
            }
            await info.attach("overview-media", {
              body: Buffer.from(
                JSON.stringify({ sha: process.env.KOVA_BUILD_SHA, title, results }),
              ),
              contentType: "application/json",
            });
          }
          if (route === "/features") {
            const layouts = [];
            // The final single-column width is wider than any phone profile.
            for (const viewport of [
              { width, height },
              { width: 767, height: 940 },
              { width: 768, height: 940 },
            ]) {
              if (layouts.length) await page.setViewportSize(viewport);
              await restoreDisplay(page, browserName, viewport, theme, reducedMotion);
              await page.evaluate(() => document.fonts.ready.then(() => true));
              expect(
                await page.evaluate(() => ({ width: innerWidth, height: innerHeight })),
              ).toEqual(viewport);
              const images = await page.evaluate(inspectArtwork);
              const review = artworkSummary(images, route);
              layouts.push({ viewport, images, review });
            }
            await info.attach("features-artwork", {
              body: Buffer.from(
                JSON.stringify({ sha: process.env.KOVA_BUILD_SHA, title, layouts }),
              ),
              contentType: "application/json",
            });
          }
          expect(errors).toEqual([]);
        } finally {
          await context.close();
        }
      });
    }
