import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { waitForKovaHydration } from "./hydration";

// One entry for each of the owner's 25 design approvals; pricing has two states.
const pages = [
  ["001", "/contact-support"],
  ["002", "/help"],
  ["003", "/status"],
  ["004", "/privacy"],
  ["005", "/terms"],
  ["006", "/refund"],
  ["007", "/legal"],
  ["008", "/"],
  ["009", "/about"],
  ["010", "/overview"],
  ["011", "/features"],
  ["012", "/pricing"],
  ["013", "/pricing"],
  ["014", "/download"],
  ["015", "/getting-started"],
  ["016", "/use-cases"],
  ["017", "/changelog"],
  ["018", "/resources/faq"],
  ["019", "/resources/supported-countries"],
  ["020", "/resources/supported-languages"],
  ["021", "/contact"],
  ["022", "/academy"],
  ["023", "/features/chat"],
  ["024", "/modes"],
  ["025", "/features/search"],
] as const;
const viewports = [
  ["desktop", 1440, 900],
  ["tablet-landscape", 1024, 768],
  ["tablet", 768, 1024],
  ["mobile", 390, 844],
  ["small-mobile", 320, 700],
] as const;

for (const [id, path] of pages) {
  test(`public page ${id} preserves normal responsive sizing`, async ({ browser, baseURL }) => {
    test.setTimeout(180_000);
    const directory = `artifacts/public-page-sizing/${id}`;
    await mkdir(directory, { recursive: true });
    for (const [device, width, height] of viewports) {
      for (const theme of ["light", "dark"] as const) {
        const context = await browser.newContext({
          baseURL,
          viewport: { width, height },
          deviceScaleFactor: 1,
          isMobile: width < 768,
          hasTouch: width < 1200,
          colorScheme: theme,
          reducedMotion: "reduce",
        });
        try {
          const page = await context.newPage();
          await page.addInitScript(
            (value) => localStorage.setItem("kova-theme-mode", value),
            theme,
          );
          const response = await page.goto(path);
          expect(response?.ok(), path).toBe(true);
          await waitForKovaHydration(page);
          // Hydration can finish while the account gate still displays the chat skeleton.
          if (path === "/") {
            await expect(page.locator("[data-kova-account-entry] #public-home-title")).toBeVisible({
              timeout: 30_000,
            });
            await expect(page.locator("[data-kova-home-startup]")).toHaveCount(0);
          }
          await expect(page).toHaveURL((url) => url.pathname === path);
          await expect(page.locator("#route-error-title, #not-found-title")).toHaveCount(0);
          await expect(page.locator("main#main-content h1")).toBeVisible();
          await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
          if (path === "/pricing") {
            const comparison = page.locator("details.pricing-detailed-comparison");
            await expect(comparison).toBeVisible();
            await expect(comparison).toHaveJSProperty("open", false);
            if (id === "013") {
              await comparison.locator("summary").click();
              await expect(comparison).toHaveJSProperty("open", true);
              await expect(comparison.getByPlaceholder("Find a feature")).toBeVisible();
            }
          }
          await page.evaluate(() => document.fonts.ready);
          // Bring deferred artwork into view before recording the entire document.
          for (const image of await page.locator("img:visible").all()) {
            if ((await image.getAttribute("loading")) === "lazy") {
              await image.scrollIntoViewIfNeeded();
              // Chromium can finish scrolling before it selects a lazy image's source.
              // Wait for the browser's own request, keeping real lazy loading under test.
              await expect(image).toHaveJSProperty("complete", true, { timeout: 15_000 });
            }
            await image.evaluate(async (img: HTMLImageElement) => {
              await img.decode();
              if (!img.currentSrc || !img.naturalWidth || !img.naturalHeight)
                throw new Error("Missing decoded image pixels for " + img.src);
            });
          }
          const geometry = await page.evaluate(() => {
            const main = document.querySelector("main, [role=main]");
            const measure = (node: Element) => {
              const style = getComputedStyle(node);
              const rect = node.getBoundingClientRect();
              return {
                zoom: Number(style.getPropertyValue("zoom") || 1),
                width: rect.width,
                left: rect.left,
                right: rect.right,
                scale: style.getPropertyValue("scale") || "none",
              };
            };
            return {
              viewport: innerWidth,
              clientWidth: document.documentElement.clientWidth,
              documentWidth: document.documentElement.scrollWidth,
              visualScale: visualViewport?.scale ?? 1,
              root: measure(document.documentElement),
              body: measure(document.body),
              main: main ? measure(main) : null,
            };
          });
          expect(geometry.viewport).toBe(width);
          expect(geometry.visualScale).toBeCloseTo(1, 3);
          expect(geometry.documentWidth).toBeLessThanOrEqual(width + 1);
          for (const element of [geometry.root, geometry.body, geometry.main].filter(
            (value): value is NonNullable<typeof value> => value !== null,
          )) {
            expect(element.zoom).toBe(1);
            expect(["none", "1", "1 1"]).toContain(element.scale);
            expect(element.width).toBeLessThanOrEqual(width + 1);
            expect(element.left).toBeGreaterThanOrEqual(-1);
            expect(element.right).toBeLessThanOrEqual(width + 1);
          }
          if (id === "025") {
            const search = page.locator("main.public-search-article");
            await expect(search.getByRole("heading", { level: 1 })).toBeVisible();
            await expect(search.locator("aside, .public-phone-outline")).toHaveCount(0);
            const alignment = await search.evaluate((main) => {
              const center = (el: Element) => {
                const { left, right } = el.getBoundingClientRect();
                return (left + right) / 2;
              };
              const blocks = [
                ...main.querySelectorAll(
                  "h1, .public-article-lede, .public-try-composer, .public-article-body section, .public-directory-links",
                ),
              ];
              return {
                centered: blocks.every((el) => Math.abs(center(el) - innerWidth / 2) <= 1),
                centeredText: [
                  ...main.querySelectorAll(
                    "h1, .public-article-lede, .public-article-body section h2, .public-article-body section p",
                  ),
                ].every(
                  (el) =>
                    getComputedStyle(el).textAlign === "center" &&
                    Math.abs(center(el) - innerWidth / 2) <= 1,
                ),
                promptFont: getComputedStyle(main.querySelector("textarea")!).fontSize,
                borderless: [
                  ...main.querySelectorAll(".public-article-body section, .public-try-composer"),
                ].every((el) => getComputedStyle(el).borderTopWidth === "0px"),
              };
            });
            expect(alignment).toEqual({
              centered: true,
              centeredText: true,
              promptFont: "16px",
              borderless: true,
            });
          }
          // Playwright captures a sticky header at the current scroll offset. Restore the
          // top after the real interaction without hiding or restyling any controls.
          await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: "instant" }));
          await expect.poll(() => page.evaluate(() => [scrollX, scrollY])).toEqual([0, 0]);
          await page.screenshot({ path: `${directory}/${device}-${theme}.png`, fullPage: true });
        } finally {
          await context.close();
        }
      }
    }
  });
}
