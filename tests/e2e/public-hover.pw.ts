import { expect, test, type Locator, type Page } from "@playwright/test";
import { waitForKovaHydration } from "./hydration";
import { loopbackPreviewHeaders } from "../helpers/loopback-preview-headers.mjs";

const clear = "rgba(0, 0, 0, 0)";
const popular = ["What is KovaGPT?", "How do I start a new chat?", "How do I contact support?"];

async function checkTitle(title: Locator, hover: boolean) {
  await expect(title).toBeVisible();
  if (hover) {
    await title.hover();
    await expect(title).toHaveCSS("cursor", "pointer");
  }
  await expect(title).toHaveCSS("background-color", clear);
  await expect(title).toHaveCSS("box-shadow", "none");
}

async function checkHeader(page: Page, hover: boolean, forced: boolean) {
  const desktop = page.locator(".kova-public-desktop-links");
  if (await page.evaluate(() => matchMedia("(min-width: 64rem)").matches)) {
    const links = desktop.locator(":scope > a");
    await expect(links).toHaveCount(7);
    for (const link of await links.all()) {
      await expect(link).toBeVisible();
      if (hover) await link.hover();
      const styles = () =>
        link.evaluate((el) => {
          const pill = getComputedStyle(el, "::before");
          return {
            target: el.getBoundingClientRect().height,
            background: getComputedStyle(el).backgroundColor,
            fill: pill.backgroundColor,
            radius: parseFloat(pill.borderRadius),
            top: parseFloat(pill.top),
            bottom: parseFloat(pill.bottom),
          };
        });
      if (hover && !forced) await expect.poll(async () => (await styles()).fill).not.toBe(clear);
      const shape = await styles();
      expect(shape.target).toBeGreaterThanOrEqual(44);
      expect(shape.background).toBe(clear);
      expect([shape.top, shape.bottom]).toEqual([6, 6]);
      expect(shape.radius).toBeGreaterThanOrEqual(shape.target / 2);
    }
    await page.mouse.move(0, 0);
  } else {
    await expect(desktop).toBeHidden();
    const toggle = page.getByRole("button", { name: "Open navigation", exact: true });
    await toggle.click();
    const menu = page.locator("#public-mobile-navigation");
    await expect(menu).toBeVisible();
    const links = menu.locator("a:not(.kova-public-launch-menu)");
    await expect(links).toHaveCount(7);
    for (const link of await links.all()) {
      if (hover) await link.hover();
      const radius = await link.evaluate((el) =>
        parseFloat(getComputedStyle(el).borderTopLeftRadius),
      );
      expect(radius).toBeGreaterThan(0);
    }
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(toggle).toBeFocused();
  }
}

for (const theme of ["light", "dark"] as const) {
  test("public hover and support interactions in " + theme, async ({ page }, info) => {
    await page.addInitScript((mode) => localStorage.setItem("kova-theme-mode", mode), theme);
    await page.route("**/*", async (route) => {
      const request = route.request();
      if (new URL(request.url()).origin !== info.project.use.baseURL) return route.abort();
      if (request.resourceType() !== "document") return route.continue();
      const response = await route.fetch({ maxRetries: 1 });
      return route.fulfill({
        response,
        headers: loopbackPreviewHeaders(request.url(), response.headers()),
      });
    });
    const open = async (path: string, referer?: string) => {
      const response = await page.goto(path, { referer, waitUntil: "domcontentloaded" });
      expect(response?.ok(), path).toBe(true);
      await waitForKovaHydration(page);
      await expect(page.locator(".kova-public-header")).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.classList.contains("dark")))
        .toBe(theme === "dark");
    };
    await open("/contact-support");
    const hover = await page.evaluate(
      () => matchMedia("(hover: hover) and (pointer: fine)").matches,
    );
    const forced = await page.evaluate(() => matchMedia("(forced-colors: active)").matches);
    const press = async (target: Locator) =>
      info.project.use.hasTouch ? target.tap() : target.click();
    await checkHeader(page, hover, forced);
    const shortcuts = page.locator(".kova-support-popular button");
    const first = page.locator(".kova-support-answer").first();
    const title = first.locator("summary");
    const search = page.getByRole("searchbox", { name: "Search support" });
    if ((page.viewportSize()?.width ?? 0) >= 768) {
      await expect(shortcuts).toHaveText(popular);
      for (const [index, name] of popular.entries()) {
        const shortcut = shortcuts.nth(index);
        if (hover) {
          await shortcut.hover();
          if (!forced) await expect(shortcut).not.toHaveCSS("background-color", clear);
          await expect(shortcut).toHaveCSS("text-decoration-line", "none");
        }
        await press(shortcut);
        await expect(search).toHaveValue(name);
        await expect(first).toHaveAttribute("open", "");
        await expect(title).toContainText(name);
        await checkTitle(title, hover);
        await press(page.getByRole("button", { name: "Clear search" }));
      }
    } else await expect(shortcuts.first()).toBeHidden();

    const topics = page.locator(".kova-support-topic");
    await expect(topics).toHaveCount(9);
    for (const topic of await topics.all()) {
      await press(topic);
      await expect(first).not.toHaveAttribute("open", "");
      await checkTitle(title, hover);
      await press(title);
      await expect(first).toHaveAttribute("open", "");
      await checkTitle(title, hover);
      await title.press("Enter");
      await expect(first).not.toHaveAttribute("open", "");
      await press(page.getByRole("button", { name: "All topics" }));
    }
    // Visit each route with its own header hover rules and a selected marketing link.
    for (const path of ["/help", "/status", "/privacy", "/terms", "/refund", "/business"]) {
      await test.step(path, async () => {
        await open(path);
        await checkHeader(page, hover, forced);
      });
    }
    // Simulate search referrals without depending on a live search index.
    if (page.viewportSize()?.width === 1440) {
      for (const host of [
        "www.google.com",
        "www.bing.com",
        "search.yahoo.com",
        "duckduckgo.com",
        "search.brave.com",
        "www.ecosia.org",
      ]) {
        const origin = "https://" + host + "/";
        await open("/contact-support", origin);
        await expect(shortcuts).toHaveText(popular);
        if (hover) await shortcuts.first().hover();
        await expect(shortcuts.first()).toHaveCSS("text-decoration-line", "none");
        await shortcuts.first().click();
        await checkTitle(title, hover);
      }
    }
  });
}
