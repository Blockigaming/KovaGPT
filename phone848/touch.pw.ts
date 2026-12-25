import { test, expect } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { usesCompactSettings } from "./settings-layout-fixture";

for (const theme of ["light", "dark"] as const) {
  test(
    "phone drawer, chat preview and touch settings in " + theme,
    async ({ page, hasTouch }, info) => {
      expect(hasTouch).toBe(true);
      await fixture(page, theme, true);
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await waitForKovaHydration(page);
      const { width, height } = page.viewportSize()!;
      expect(await page.evaluate(() => innerWidth)).toBe(width);
      const inputMode = () =>
        page.evaluate(() => ({
          width: innerWidth,
          height: innerHeight,
          touch: navigator.maxTouchPoints,
          coarse: matchMedia("(pointer: coarse)").matches,
          fine: matchMedia("(pointer: fine)").matches,
        }));
      console.log("before interaction", await inputMode());
      await page.getByRole("button", { name: "Open menu", exact: true }).tap();
      const drawer = page.getByRole("dialog", { name: "Primary navigation", exact: true });
      await expect(drawer).toBeVisible();
      // Same width as mobile-shell-ui-truth.spec.ts. Also check actual exposed chat.
      const target = Math.min(width * 0.86, 360);
      await expect.poll(async () => (await drawer.boundingBox())?.width).toBeCloseTo(target, 0);
      await expect.poll(async () => (await drawer.boundingBox())?.x).toBeCloseTo(0, 0);
      const box = (await drawer.boundingBox())!;
      expect(box.width).toBeGreaterThan(260);
      const preview = width - box.x - box.width;
      expect(preview).toBeCloseTo(width - target, 0);
      const main = (await page.locator(".kova-chat-main").boundingBox())!;
      expect(main.x).toBe(0);
      expect(main.width).toBe(width);
      console.log({ theme, width, height, drawer: box.width, preview });
      await page.screenshot({ path: info.outputPath("drawer.png"), animations: "disabled" });
      await drawer.getByRole("button", { name: "Account menu", exact: true }).tap();
      const settings = page.locator(".kova-settings-dialog");
      const item = page.getByRole("menuitem", { name: "Settings", exact: true });
      await expect(settings.or(item).filter({ visible: true }).first()).toBeVisible();
      if (!(await settings.isVisible())) await item.tap();
      await expect(settings).toBeVisible();
      console.log("settings", await inputMode());
      const search = settings.getByPlaceholder("Search settings", { exact: true });
      const home = settings.getByRole("button", { name: "Back to settings", exact: true });
      await expect(search.or(home).filter({ visible: true }).first()).toBeVisible();
      if (!(await search.isVisible())) await home.tap();
      await search.fill("General");
      await settings
        .getByRole("group", { name: "Matching settings" })
        .getByRole("button", { name: "General", exact: true })
        .tap();
      console.log("after navigation", await inputMode());
      await expect(
        settings.getByRole("switch", { name: "Live web search", exact: true }),
      ).toBeVisible();
      const back = settings.getByRole("button", { name: "Back to settings", exact: true });
      const compact = await usesCompactSettings(page);
      if (!compact) {
        const mode = await inputMode();
        expect(width).toBe(844);
        expect(mode.coarse).toBe(false);
        await expect(back).toBeHidden();
        await expect(
          settings.getByRole("complementary", { name: "Settings navigation" }),
        ).toBeVisible();
        await expect(settings.getByRole("tab", { name: "General", exact: true })).toHaveAttribute(
          "aria-selected",
          "true",
        );
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page.screenshot({
          path: info.outputPath("settings-wide.png"),
          animations: "disabled",
        });
        await page.setViewportSize({ width: height, height: width });
        await expect.poll(() => usesCompactSettings(page)).toBe(true);
      }
      await expect(back).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({ path: info.outputPath("settings.png"), animations: "disabled" });
      await back.tap();
      await expect(
        settings.getByRole("complementary", { name: "Settings navigation" }),
      ).toBeVisible();
      await expect(settings.getByPlaceholder("Search settings", { exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    },
  );
}
