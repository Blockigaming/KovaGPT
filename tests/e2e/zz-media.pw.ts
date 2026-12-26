import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { REVIEW_PAGES } from "../../src/lib/review-page-content";

for (const theme of ["light", "dark"] as const) {
  for (const { slug } of REVIEW_PAGES.filter((item) => item.family === "media")) {
    for (const path of ["/review/" + slug, "/imagine/template/imagine-" + slug.slice(6)]) {
      test(path + " opens chat " + theme, async ({ page }) => {
        await fixture(page, theme, false);
        await page.goto(path);
        await waitForKovaHydration(page);
        await expect
          .poll(() => page.locator("html").evaluate((el) => el.classList.contains("dark")))
          .toBe(theme === "dark");
        await expect(page.locator('a[href="/images"]')).toHaveCount(0);
        const link = page.getByRole("link", { name: "Open chat", exact: true }).first();
        await expect(link).toHaveAttribute("href", "/");
        await link.click();
        await expect.poll(() => new URL(page.url()).pathname).toBe("/");
        await expect(
          page.getByRole("button", { name: "Continue with email", exact: true }),
        ).toBeVisible();
      });
    }
  }
}
