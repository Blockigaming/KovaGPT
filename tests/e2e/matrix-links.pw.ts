import { test, expect } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";
for (const theme of ["light", "dark"] as const)
  test(
    theme + " old Images links open chat and image creation stays in the composer",
    async ({ page }) => {
      await fixture(page, theme, true, false, "plus");
      await page.goto("/images");
      await waitForKovaHydration(page);
      await expect
        .poll(() => page.locator("html").evaluate((el) => el.classList.contains("dark")))
        .toBe(theme === "dark");
      await expect.poll(() => new URL(page.url()).pathname).toBe("/");
      await expect(page.locator('a[href="/images"]')).toHaveCount(0);
      await page.getByRole("button", { name: "Attach", exact: true }).click();
      await page.getByRole("button", { name: "Create an image", exact: true }).click();
      const prompt = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
      await prompt.fill("Paint a winter lake");
      await expect(prompt).toHaveValue("Paint a winter lake");
      await expect.poll(() => new URL(page.url()).pathname).toBe("/");
    },
  );
