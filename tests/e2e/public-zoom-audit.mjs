import { exerciseSetting } from "../../scripts/public-qa/setting-controls.mjs";
import { inspectArtwork } from "../../scripts/public-qa/artwork.mjs";
import { artworkSummary } from "../../scripts/public-qa/coverage.mjs";
import { checkContrast } from "../../scripts/public-qa/zoom-contrast.mjs";
import { zoomClick } from "../../scripts/public-qa/zoom-pointer.mjs";
import { chromium, expect, test } from "@playwright/test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  routes,
  selected,
  themes,
  textSizes,
  nativeZoom,
} from "../../scripts/public-qa/matrix.mjs";

const config = selected();
const { width, height, motion, forced, profile } = config;
const theme = process.env.KOVA_NATIVE_ZOOM;
const origin = "http://127.0.0.1:4189";
if (
  !themes.includes(theme) ||
  config.browserName !== "chromium" ||
  config.touch ||
  config.zoom !== 100
) {
  throw Error("Expected a desktop Chromium profile and explicit theme");
}

// Use Chromium's tab zoom API in a disposable profile. The extension has no
// host permissions and can only see the tabs in this isolated browser.
let directory;
test.beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), "public-zoom-"));
  writeFileSync(
    join(directory, "manifest.json"),
    JSON.stringify({
      name: "Local browser zoom test",
      version: "1.0",
      manifest_version: 3,
      background: { service_worker: "worker.js" },
    }),
  );
  writeFileSync(join(directory, "worker.js"), "chrome.runtime.onInstalled.addListener(() => {});");
  writeFileSync(
    join(directory, "driver.html"),
    "<!doctype html><title>Local zoom controller</title>",
  );
});
test.afterAll(() => {
  if (directory) rmSync(directory, { recursive: true, force: true });
});

for (const [i, route] of routes.entries()) {
  test(
    ["Native zoom", profile, theme, motion, forced ? "forced" : "normal", i + 1, route].join(" "),
    async ({}, info) => {
      test.setTimeout(1200000);
      const context = await chromium.launchPersistentContext("", {
        channel: "chromium",
        headless: true,
        viewport: null,
        acceptDownloads: false,
        args: [
          "--disable-extensions-except=" + directory,
          "--load-extension=" + directory,
          "--window-size=" + width + "," + height,
        ],
      });
      const rows = [];
      try {
        const worker =
          context.serviceWorkers()[0] ??
          (await context.waitForEvent("serviceworker", { timeout: 15000 }));
        const extension = new URL(worker.url());
        expect(extension.protocol).toBe("chrome-extension:");
        const page = context.pages()[0] ?? (await context.newPage());
        const controller = await context.newPage();
        await controller.goto("chrome-extension://" + extension.host + "/driver.html");
        await page.bringToFront();
        const id = await controller.evaluate(async () => {
          const tabs = await chrome.tabs.query({ active: true });
          if (tabs.length !== 1) throw Error("Ambiguous active browser tab");
          return tabs[0].id;
        });
        await context.route("**/*", (r) => {
          const req = r.request();
          if (new URL(req.url()).origin !== origin || !["GET", "HEAD"].includes(req.method()))
            return r.abort("blockedbyclient");
          return r.continue();
        });
        // Resize the actual window once to account for browser chrome. No device
        // metrics override, synthetic device scale or CSS zoom during the sweep.
        const cdp = await context.newCDPSession(page);
        const { windowId, bounds } = await cdp.send("Browser.getWindowForTarget");
        const initial = await page.evaluate(() => [innerWidth, innerHeight]);
        if (initial[0] !== width || initial[1] !== height)
          await cdp.send("Browser.setWindowBounds", {
            windowId,
            bounds: {
              width: bounds.width + width - initial[0],
              height: bounds.height + height - initial[1],
            },
          });
        await cdp.detach();
        await expect
          .poll(() => page.evaluate(() => [innerWidth, innerHeight]))
          .toEqual([width, height]);
        await page.emulateMedia({
          colorScheme: theme,
          reducedMotion: motion === "reduced" ? "reduce" : "no-preference",
          forcedColors: forced ? "active" : "none",
        });
        const errors = [];
        page.on("pageerror", (err) => errors.push(err.message));
        await page.addInitScript((theme) => localStorage.setItem("kova-theme-mode", theme), theme);
        const path = route.split("#")[0];
        const response = await page.goto(origin + path, { waitUntil: "domcontentloaded" });
        expect(response?.ok()).toBe(true);
        await expect(page.locator("html")).toHaveAttribute("data-kova-hydration", "ready", {
          timeout: 30000,
        });
        await expect(page.locator("#route-error-title,#not-found-title")).toHaveCount(0);
        await expect(page.locator("main").first()).toBeVisible();
        if (path === "/")
          await expect(page.locator("#public-home-title")).toBeVisible({ timeout: 30000 });
        expect(new URL(page.url()).pathname).toBe(path);
        await expect
          .poll(() => page.evaluate(() => document.documentElement.classList.contains("dark")))
          .toBe(theme === "dark");
        expect(
          await page.evaluate(() => [
            matchMedia("(prefers-reduced-motion: reduce)").matches,
            matchMedia("(forced-colors: active)").matches,
          ]),
        ).toEqual([motion === "reduced", forced]);
        const comparison = page.locator("details.pricing-detailed-comparison > summary");
        if (route.includes("#compare-plans")) {
          await comparison.click();
          await expect(page.locator(".pricing-detail-feature").first()).toBeVisible();
        }
        const base = await page.evaluate(async () => {
          await document.fonts.ready;
          return {
            dpr: devicePixelRatio,
            font: parseFloat(getComputedStyle(document.documentElement).fontSize),
          };
        });
        for (const factor of nativeZoom) {
          const actual = await controller.evaluate(
            async ({ id, factor }) => {
              await chrome.tabs.setZoom(id, factor);
              return chrome.tabs.getZoom(id);
            },
            { id, factor },
          );
          expect(actual).toBeCloseTo(factor, 3);
          await expect
            .poll(() => page.evaluate(() => devicePixelRatio))
            .toBeCloseTo(base.dpr * factor, 2);
          await expect
            .poll(() =>
              page.evaluate(
                ({ width, height, factor }) =>
                  Math.max(
                    Math.abs(innerWidth - width / factor),
                    Math.abs(innerHeight - height / factor),
                  ),
                { width, height, factor },
              ),
            )
            .toBeLessThan(2);
          for (const percent of textSizes) {
            const size = (base.font * percent) / 100;
            const immediateFont = await page.evaluate(async (size) => {
              document.documentElement.style.setProperty("font-size", size + "px", "important");
              const immediate = parseFloat(getComputedStyle(document.documentElement).fontSize);
              await document.fonts.ready;
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              return immediate;
            }, size);
            if (motion === "reduced") expect(immediateFont).toBeCloseTo(size, 1);
            const measured = await page.evaluate(() => ({
              width: innerWidth,
              height: innerHeight,
              dpr: devicePixelRatio,
              scale: visualViewport.scale,
              font: parseFloat(getComputedStyle(document.documentElement).fontSize),
            }));
            expect(measured.font).toBeCloseTo(size, 1);
            expect(measured.scale).toBeCloseTo(1, 2);
            expect(Math.abs(measured.width - width / factor)).toBeLessThan(2);
            expect(Math.abs(measured.height - height / factor)).toBeLessThan(2);
            await expect
              .configure({ soft: true })
              .poll(
                () =>
                  page.evaluate(
                    () =>
                      document.documentElement.scrollWidth - document.documentElement.clientWidth,
                  ),
                { message: route + " zoom " + factor + " text " + percent, timeout: 2000 },
              )
              .toBeLessThanOrEqual(1);
            const contrast = [await checkContrast(page, "page")];
            const menu = page.locator('button[aria-controls="public-mobile-navigation"]');
            // A missing mobile toggle must not silently remove every menu check.
            if (path !== "/" && measured.width < 1024) await expect(menu).toBeVisible();
            const mobile = await menu.isVisible();
            if (mobile) {
              const drawer = page.locator("#public-mobile-navigation");
              await expect(menu).toHaveAttribute("aria-expanded", "false");
              await expect(drawer).toBeHidden();
              await zoomClick(menu);
              await expect(menu).toHaveAttribute("aria-expanded", "true");
              await expect(drawer).toBeVisible();
              contrast.push(await checkContrast(page, "open menu", "#public-mobile-navigation"));
              await page.keyboard.press("Escape");
              await expect(menu).toBeFocused();
              await expect(menu).toHaveAttribute("aria-expanded", "false");
              await expect(drawer).toBeHidden();
            }
            if (path === "/contact-support") {
              const box = page.getByRole("searchbox", { name: "Search support" });
              await zoomClick(box);
              await expect(box).toBeFocused();
              contrast.push(await checkContrast(page, "focused search", await box.elementHandle()));
              await box.fill("billing");
              await expect(page.locator(".kova-support-answer").first()).toBeVisible();
              contrast.push(await checkContrast(page, "search results"));
              await zoomClick(
                page.getByRole("button", { name: "Clear search", exact: true }).first(),
              );
              await expect(box).toHaveValue("");
              await expect(box).toBeFocused();
            }
            if (route.includes("#compare-plans")) {
              await comparison.press("Enter");
              await expect(page.locator(".pricing-detail-feature").first()).toBeHidden();
              contrast.push(await checkContrast(page, "collapsed comparison"));
              await comparison.press("Space");
              await expect(page.locator(".pricing-detail-feature").first()).toBeVisible();
            }
            const first = page
              .locator(
                'a[href]:visible:not([tabindex="-1"]),button:enabled:visible:not([tabindex="-1"]),input:enabled:visible:not([tabindex="-1"]),summary:visible:not([tabindex="-1"])',
              )
              .first();
            const header = page.locator(".kova-public-header");
            const headerTop = async () => header.evaluate((el) => el.getBoundingClientRect().top);
            await first.focus();
            await expect(first).toBeFocused();
            if (path !== "/") await expect(first).toHaveCSS("position", "fixed");
            await page.keyboard.press("Tab");
            await expect(first).not.toBeFocused();
            await expect
              .poll(() => page.evaluate(() => document.activeElement !== document.body))
              .toBe(true);
            const before = path === "/" ? null : await headerTop();
            await page.keyboard.press("Shift+Tab");
            await expect(first).toBeFocused();
            if (before !== null) expect(await headerTop()).toBeCloseTo(before, 1);
            contrast.push(await checkContrast(page, "keyboard focus", await first.elementHandle()));
            const artwork = await page.evaluate(inspectArtwork);
            const review = artworkSummary(artwork, route);
            const interaction = await exerciseSetting(page, route, {
              methods: ["mouse", "keyboard"],
              ...measured,
              theme,
              motion,
              mode: forced ? "forced" : "normal",
            });
            rows.push({
              factor,
              actual,
              interaction,
              percent,
              mobile,
              contrast,
              artwork,
              review,
              ...measured,
            });
          }
        }
        expect(rows).toHaveLength(nativeZoom.length * textSizes.length);
        expect(errors).toEqual([]);
      } finally {
        await info.attach("native-zoom", {
          body: JSON.stringify({ sha: process.env.KOVA_BUILD_SHA, route, theme, config, rows }),
          contentType: "application/json",
        });
        await context.close();
      }
    },
  );
}
