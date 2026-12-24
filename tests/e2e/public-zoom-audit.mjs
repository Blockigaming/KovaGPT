import { exerciseSetting } from "../../scripts/public-qa/setting-controls.mjs";
import { inspectArtwork } from "../../scripts/public-qa/artwork.mjs";
import { focusZoomWindow, workerDisplay } from "../../scripts/public-qa/branded-zoom.mjs";
import { artworkSummary, verifyBrand } from "../../scripts/public-qa/coverage.mjs";
import { checkContrast } from "../../scripts/public-qa/zoom-contrast.mjs";
import { zoomClick as nativeZoomClick } from "../../scripts/public-qa/zoom-pointer.mjs";
import { chromium, expect, test } from "@playwright/test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { routes, textSizes } from "../../scripts/public-qa/matrix.mjs";
import { launchFirefoxZoom } from "../../scripts/public-qa/firefox-zoom.mjs";
import { zoomPlan, layoutScale, verifyZoomDesktop } from "../../scripts/public-qa/zoom-plan.mjs";

const { config, mode, factors } = zoomPlan();
const { width, height, motion, forced, profile, browserName } = config;
const channel = process.env.KOVA_ZOOM_CHANNEL;
const theme = process.env.KOVA_NATIVE_ZOOM;
const origin = "http://127.0.0.1:4189";

// Use Chromium's tab zoom API in a disposable profile. The extension has no
// host permissions and can only see the tabs in this isolated browser.
let directory;
test.beforeAll(() => {
  if (browserName !== "chromium" || channel) return;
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

async function sizeWindow(context, page) {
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
}

async function launchBrandedZoom(index) {
  const display = workerDisplay(index);
  const context = await chromium.launchPersistentContext("", {
    channel,
    env: { ...process.env, DISPLAY: display },
    headless: false,
    viewport: null,
    acceptDownloads: false,
    args: ["--window-size=" + width + "," + height, "--no-first-run", "--no-default-browser-check"],
  });
  try {
    const [page, ...extra] = context.pages();
    for (const other of extra) await other.close();
    await page.goto("about:blank");
    const setZoom = await focusZoomWindow(page, display);
    await sizeWindow(context, page);
    return { context, page, setZoom, close: () => context.close() };
  } catch (error) {
    await context.close();
    throw error;
  }
}

async function launchChromiumZoom() {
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
    await sizeWindow(context, page);
    const setZoom = (factor) =>
      controller.evaluate(
        async ({ id, factor }) => {
          await chrome.tabs.setZoom(id, factor);
          return chrome.tabs.getZoom(id);
        },
        { id, factor },
      );

    return { context, page, setZoom, close: () => context.close() };
  } catch (error) {
    await context.close();
    throw error;
  }
}
for (const [i, route] of routes.entries()) {
  test(
    ["Native zoom", channel ?? browserName, profile, theme, motion, mode, i + 1, route].join(" "),
    async ({}, info) => {
      test.setTimeout(1200000);
      const { context, page, setZoom, close } = channel
        ? await launchBrandedZoom(info.parallelIndex)
        : browserName === "firefox"
          ? await launchFirefoxZoom(config, factors)
          : await launchChromiumZoom();
      const rows = [];
      let brands, host;
      try {
        expect(context.browser().browserType().name()).toBe(browserName);
        await context.route("**/*", (r) => {
          const req = r.request();
          if (new URL(req.url()).origin !== origin || !["GET", "HEAD"].includes(req.method()))
            return r.abort("blockedbyclient");
          return r.continue();
        });
        await expect
          .poll(() => page.evaluate(() => [innerWidth, innerHeight]))
          .toEqual([width, height]);
        const media = {
          colorScheme: theme,
          reducedMotion: motion === "reduced" ? "reduce" : "no-preference",
          contrast: mode === "more" ? "more" : "no-preference",
          ...(browserName === "chromium" ? { forcedColors: forced ? "active" : "none" } : {}),
        };
        await page.emulateMedia(media);
        const errors = [];
        page.on("pageerror", (err) => errors.push(err.message));
        await page.addInitScript((theme) => localStorage.setItem("kova-theme-mode", theme), theme);
        const path = route.split("#")[0];
        const response = await page.goto(origin + path, { waitUntil: "domcontentloaded" });
        expect(response?.ok()).toBe(true);
        if (channel) {
          brands = await page.evaluate(() => navigator.userAgentData?.brands);
          verifyBrand(channel, brands);
        }
        if (browserName === "firefox") await page.emulateMedia(media);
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
        const initialDpr = await page.evaluate(() => devicePixelRatio);
        const zoomClick = (locator) => nativeZoomClick(locator, initialDpr);
        const comparison = page.locator("details.pricing-detailed-comparison > summary");
        if (route.includes("#compare-plans")) {
          await zoomClick(comparison);
          await expect(page.locator(".pricing-detail-feature").first()).toBeVisible();
        }
        const base = await page.evaluate(async () => {
          await document.fonts.ready;
          return {
            dpr: devicePixelRatio,
            font: parseFloat(getComputedStyle(document.documentElement).fontSize),
          };
        });
        if (process.env.KOVA_ZOOM_SYSTEM) {
          host = {
            system: process.platform,
            runner: process.env.RUNNER_OS,
            platform: await page.evaluate(() => navigator.platform),
            initialDpr,
          };
        }
        verifyZoomDesktop(host, process.env, base.dpr);
        for (const factor of factors) {
          const actual = await setZoom(factor);
          if (browserName === "firefox") await page.emulateMedia(media);
          const scale = layoutScale(browserName, factor, base.dpr);
          expect(actual).toBeCloseTo(factor, 3);
          await expect
            .poll(() => page.evaluate(() => devicePixelRatio))
            .toBeCloseTo(base.dpr * scale, 2);
          await expect
            .poll(() =>
              page.evaluate(
                ({ width, height, scale }) =>
                  Math.max(
                    Math.abs(innerWidth - width / scale),
                    Math.abs(innerHeight - height / scale),
                  ),
                { width, height, scale },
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
            expect(Math.abs(measured.width - width / scale)).toBeLessThan(2);
            expect(Math.abs(measured.height - height / scale)).toBeLessThan(2);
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
            const header = page.locator(
              path === "/" ? ".public-website-header" : ".kova-public-header",
            );
            const headerTop = async () =>
              header.evaluate(
                (el) =>
                  el.getBoundingClientRect().top +
                  (getComputedStyle(el).position === "sticky" ? 0 : scrollY),
              );
            await first.focus();
            await expect(first).toBeFocused();
            await expect(first).toHaveAttribute("href", "#main-content");
            await expect(first).toHaveCSS("position", "fixed");
            await page.keyboard.press("Tab");
            await expect(first).not.toBeFocused();
            await expect
              .poll(() => page.evaluate(() => document.activeElement !== document.body))
              .toBe(true);
            const before = await headerTop();
            await page.keyboard.press("Shift+Tab");
            await expect(first).toBeFocused();
            expect(await headerTop()).toBeCloseTo(before, 1);
            contrast.push(await checkContrast(page, "keyboard focus", await first.elementHandle()));
            const artwork = await page.evaluate(inspectArtwork);
            const review = artworkSummary(artwork, route);
            const interaction = await exerciseSetting(
              page,
              route,
              {
                methods: ["mouse", "keyboard"],
                ...measured,
                theme,
                motion,
                mode,
              },
              zoomClick,
            );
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
        expect(rows).toHaveLength(factors.length * textSizes.length);
        expect(errors).toEqual([]);
      } finally {
        await info.attach("native-zoom", {
          body: JSON.stringify({
            sha: process.env.KOVA_BUILD_SHA,
            channel,
            brands,
            host,
            route,
            theme,
            config,
            mode,
            rows,
          }),
          contentType: "application/json",
        });
        await close();
      }
    },
  );
}
