import { test, expect } from "@playwright/test";

for (const theme of ["dark", "light"] as const) {
  test(`Computer Control ${theme} permissions and layout at normal and increased contrast`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
    await page.goto("/computer-control");
    const guide = page.locator("main.computer-guide");
    const form = guide.locator(".cc-product");
    await expect(guide.getByRole("heading", { level: 1 })).toHaveText("Computer Control");
    await expect(guide.locator(".cc-silk")).toHaveCSS("animation-name", "none");
    await expect(guide.getByRole("status")).not.toBeEmpty();
    for (const contrast of ["no-preference", "more"] as const) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce", contrast });
      for (const zoom of [1, 1.25, 2]) {
        await guide.evaluate((el, z) => {
          el.style.zoom = String(z);
        }, zoom);
        await expect(guide.locator(".cc-cinema")).toBeVisible();
        for (const selector of [
          ".cc-heading",
          ".cc-launch",
          ".try",
          ".cc-work",
          ".cc-faq",
          "#cc-start",
        ]) {
          const area = guide.locator(selector);
          expect(
            await area.evaluate((el) => el.scrollWidth - el.clientWidth),
            selector + " zoom " + zoom,
          ).toBeLessThanOrEqual(1);
        }
      }
      await guide.evaluate((el) => el.style.removeProperty("zoom"));
      await form.getByRole("textbox", { name: "App name" }).fill("Google Chrome");
      await form.getByRole("button", { name: "Preview opening this app" }).click();
      await expect(form.getByText("Open Google Chrome?", { exact: true })).toBeVisible();
      await form.getByRole("button", { name: "Don’t allow" }).click();
      await expect(form.getByText("Launch declined")).toBeVisible();
      await form.getByRole("button", { name: "Try another" }).click();
    }
    await expect(guide.locator("[data-kova-computer-task]")).toHaveCount(0);
  });
}
