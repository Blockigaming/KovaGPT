import { test, expect } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { revealSidebar, openCurrentSettings, chooseSettingsSection } from "./current-ui";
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
      const drawer = await revealSidebar(page);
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
      const settings = await openCurrentSettings(page);
      await expect(settings).toBeVisible();
      // A visible dialog may still be transferring focus from the account menu.
      // Wait for the opening transition, then focus search through the actual control.
      await expect(settings).toHaveAttribute("data-settings-open", "true");
      await settings.evaluate(async (dialog) => {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await Promise.all(dialog.getAnimations().map((animation) => animation.finished));
      });
      const search = settings.getByPlaceholder("Search settings", { exact: true });
      await search.click();
      await expect(search).toBeFocused();
      await chooseSettingsSection(page, "General");
      await expect(
        settings.getByRole("switch", { name: "Live web search", exact: true }),
      ).toBeVisible();
      const back = settings.getByRole("button", { name: "Back to settings", exact: true });
      const compact = await usesCompactSettings(page);
      if (!compact) {
        const mode = await page.evaluate(() => ({
          coarse: matchMedia("(pointer: coarse)").matches,
        }));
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
