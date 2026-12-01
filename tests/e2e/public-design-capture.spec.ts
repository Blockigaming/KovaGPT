import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { waitForKovaHydration } from "./hydration";

test("reviewed public pages render in both themes with original branding", async ({ browser }) => {
  test.setTimeout(240_000);
  const evidence = "artifacts/public-design";
  await mkdir(evidence, { recursive: true });
  for (const theme of ["light", "dark"] as const) {
    for (const [width, height] of [[1440, 900], [390, 844]] as const) {
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width === 390,
        isMobile: width === 390,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        for (const route of ["/contact-support", "/help", "/status", "/privacy", "/terms", "/refund", "/legal"]) {
          await page.goto(route);
          await waitForKovaHydration(page);
          await page.evaluate(() => document.fonts.ready);
          await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
          const main = page.locator("main");
          await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
          if (route === "/help" && width === 390) {
            const heading = main.getByRole("heading", { level: 1 });
            await expect(heading).toHaveCSS("letter-spacing", "normal");
            await expect(heading).toHaveCSS("font-kerning", "normal");
            expect(await heading.evaluate((node) => getComputedStyle(node).fontFamily)).toContain("Kova DM Sans");
          }
          if ((route === "/refund" || route === "/legal") && width === 390) {
            const launch = page.locator(".kova-public-header .kova-public-launch");
            await expect(launch).toBeVisible();
            await expect(launch).toHaveCSS("height", "34px");
            await expect(launch).toHaveCSS("min-width", "112px");
            const bounds = await launch.boundingBox();
            expect(bounds).not.toBeNull();
            expect(bounds!.width).toBeGreaterThanOrEqual(112);
            expect(bounds!.height).toBeCloseTo(34, 0);
          }
          const logo = page.locator(".kova-public-header img[src='/kova-logo.png']").first();
          await expect(logo).toBeVisible();
          await expect.poll(() => logo.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
          const problems = await main.evaluate((root) => {
            const failures: string[] = [];
            if (document.documentElement.scrollWidth > innerWidth + 1) failures.push("document overflow");
            for (const node of root.querySelectorAll<HTMLElement>("h1,h2,h3,p,li,a,summary")) {
              if (!node.getClientRects().length) continue;
              const rect = node.getBoundingClientRect();
              if (rect.left < -1 || rect.right > innerWidth + 1) failures.push("outside viewport: " + node.textContent?.slice(0, 60));
              const style = getComputedStyle(node);
              if (["hidden", "clip"].includes(style.overflowY) && node.scrollHeight > node.clientHeight + 2) failures.push("clipped: " + node.textContent?.slice(0, 60));
            }
            return failures;
          });
          const name = `${evidence}/review-${route.slice(1)}-${theme}-${width}`;
          await page.screenshot({ path: name + ".png", fullPage: true });
          if (problems.length) console.warn(route, theme, width, problems);
        }
      } finally {
        await context.close();
      }
    }
  }
});