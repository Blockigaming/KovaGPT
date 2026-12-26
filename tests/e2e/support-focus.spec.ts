import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

for (const theme of ["light", "dark"] as const) {
  test("Support search and Library images " + theme, async ({ page }, info) => {
    await fixture(page, theme, true, false, "plus");
    await page.goto("/contact-support");
    await waitForKovaHydration(page);
    await expect
      .poll(() => page.locator("html").evaluate((el) => el.classList.contains("dark")))
      .toBe(theme === "dark");
    const input = page.getByLabel("Search support", { exact: true });
    const check = async () => {
      await expect(input).toBeFocused();
      await expect(input).toBeInViewport();
      const field = page.locator(".kova-support-search-field");
      await expect(field).toHaveCSS("outline-style", "solid");
      // WebKit snaps a 2 CSS pixel outline to whole device pixels at fractional zoom.
      const { width, scale } = await field.evaluate((element) => ({
        width: parseFloat(getComputedStyle(element).outlineWidth),
        scale: window.devicePixelRatio,
      }));
      expect(Math.round(width * scale)).toBeGreaterThanOrEqual(Math.max(1, Math.floor(2 * scale)));
      expect(Math.round(width * scale)).toBeLessThanOrEqual(Math.ceil(2 * scale));
    };
    await input.hover();
    if (info.project.use.hasTouch) await input.tap();
    else await input.click();
    await check();
    await input.fill("billing");
    await check();
    const result = page.locator(".kova-support-answer summary").first();
    await result.click();
    await expect(page.locator(".kova-support-answer[open]").first()).toBeVisible();
    await result.click();
    await input.fill("zzznomatch843");
    await expect(page.getByText("No matching answers")).toBeVisible();
    await page.getByLabel("Clear search", { exact: true }).click();
    await expect(input).toHaveValue("");
    await check();
    await input.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await check();
    if ((page.viewportSize()?.width ?? 1024) >= 768) {
      await page.locator(".kova-support-popular button").first().click();
      await check();
      await expect(input).not.toHaveValue("");
    } else {
      await expect(page.locator(".kova-support-popular")).toBeHidden();
    }
    await page.goto("/library");
    await waitForKovaHydration(page);
    await expect
      .poll(() => page.locator("html").evaluate((el) => el.classList.contains("dark")))
      .toBe(theme === "dark");
    for (const name of ["Images", "All"]) {
      const button = page.getByRole("button", { name, exact: true });
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
    }
    await expect(page.locator('a[href="/images"]')).toHaveCount(0);
  });
}
