import { test } from "@playwright/test";

test.use({ launchOptions: { firefoxUserPrefs: { "ui.systemUsesDarkTheme": 1 } } });

test("diag firefox pref dark", async ({ page }) => {
  await page.goto("/api/health");
  const r = await page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches);
  console.log(`[diag] ${test.info().project.name} | pref-dark | ${r}`);
  await page.emulateMedia({ colorScheme: "light" });
  const l = await page.evaluate(() => matchMedia("(prefers-color-scheme: light)").matches);
  console.log(`[diag] ${test.info().project.name} | pref-dark-then-page-light | ${l}`);
});
