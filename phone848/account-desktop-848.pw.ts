import { test, expect, type Locator } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { revealSidebar } from "./current-ui";
for (const theme of ["light", "dark"] as const) {
  test(
    "account menu with keyboard and mouse in " + theme,
    async ({ page }, info) => {
      await fixture(page, theme, true);
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await waitForKovaHydration(page);
      const settings = page.getByRole("menuitem", {
        name: "Settings",
        exact: true,
      });
      const visit = async (surface: Locator, kind: string) => {
        const trigger = surface.getByRole("button", {
          name: "Account menu",
          exact: true,
        });
        await expect(trigger).toBeVisible();
        for (const activation of ["click", "Enter", "Space", "ArrowDown"]) {
          if (activation === "click") await trigger.click();
          else {
            await trigger.focus();
            await trigger.press(activation);
          }
          await expect(settings).toBeVisible();
          await expect(trigger).toHaveAttribute("aria-expanded", "true");
          if (activation === "click")
            await page.screenshot({
              path: info.outputPath(kind + ".png"),
              animations: "disabled",
            });
          await page.keyboard.press("Escape");
          await expect(settings).toBeHidden();
          await expect(trigger).toHaveAttribute("aria-expanded", "false");
          await expect(trigger).toBeFocused();
        }
      };
      const side = await revealSidebar(page);
      await visit(side, "open");
      await side
        .getByRole("button", { name: "Collapse sidebar", exact: true })
        .click();
      const rail = page.locator("nav[data-kova-core-rail]");
      await expect(rail).toHaveAttribute("data-state", "open");
      await visit(rail, "collapsed");
    },
  );
}
