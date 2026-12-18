import { test, type Page } from "@playwright/test";

async function probe(page: Page, label: string) {
  const r = await page.evaluate(() => ({
    dark: matchMedia("(prefers-color-scheme: dark)").matches,
    light: matchMedia("(prefers-color-scheme: light)").matches,
    forced: matchMedia("(forced-colors: active)").matches,
    more: matchMedia("(prefers-contrast: more)").matches,
    ua: navigator.userAgent,
  }));
  console.log(`[diag] ${test.info().project.name} | ${label} | ${JSON.stringify(r)}`);
}

test("diag page emulate dark only", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/api/health");
  await probe(page, "page-dark-only");
});

test("diag page emulate dark full set", async ({ page }) => {
  await page.emulateMedia({
    colorScheme: "dark",
    reducedMotion: "reduce",
    forcedColors: "none",
    contrast: "no-preference",
  });
  await page.goto("/api/health");
  await probe(page, "page-dark-full");
  await page.emulateMedia({ colorScheme: "dark" });
  await probe(page, "page-dark-full-reapplied");
});

test("diag page emulate dark without contrast", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce", forcedColors: "none" });
  await page.goto("/api/health");
  await probe(page, "page-dark-no-contrast");
});

test.describe(() => {
  test.use({ colorScheme: "dark" });
  test("diag context dark", async ({ page }) => {
    await page.goto("/api/health");
    await probe(page, "context-dark");
  });
  test("diag context dark plus page full set", async ({ page }) => {
    await page.emulateMedia({
      colorScheme: "dark",
      reducedMotion: "reduce",
      forcedColors: "none",
      contrast: "no-preference",
    });
    await page.goto("/api/health");
    await probe(page, "context-dark-page-full");
  });
});
