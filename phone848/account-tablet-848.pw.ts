import { test, expect, type Locator } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { revealSidebar } from "./current-ui";
for (const theme of ["light", "dark"] as const) {
  test("tablet account menu in " + theme, async ({ page, hasTouch }, info) => {
    expect(hasTouch).toBe(true);
    await fixture(page, theme, true);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    const sidebar = await revealSidebar(page);
    const settings = page.getByRole("menuitem", {
      name: "Settings",
      exact: true,
    });
    const visit = async (surface: Locator, label: string) => {
      const account = surface.getByRole("button", {
        name: "Account menu",
        exact: true,
      });
      if (process.env.FLOW === "touch") await account.tap();
      else await account.click();
      await expect(settings).toBeVisible();
      await expect(account).toHaveAttribute("aria-expanded", "true");
      await page.screenshot({
        path: info.outputPath(label + ".png"),
        animations: "disabled",
      });
      await expect(settings).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(settings).toBeHidden();
      await expect(account).toHaveAttribute("aria-expanded", "false");
      await expect(account).toBeFocused();
    };
    await visit(sidebar, "open");
    if (page.viewportSize()!.width >= 1024) {
      await sidebar
        .getByRole("button", { name: "Collapse sidebar", exact: true })
        .tap();
      const rail = page.locator("nav[data-kova-core-rail]");
      await expect(rail).toHaveAttribute("data-state", "open");
      await visit(rail, "rail");
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}
