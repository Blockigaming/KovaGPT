import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { revealSidebar } from "./current-ui";
import { waitForKovaHydration } from "./hydration";

test("mobile drawer uses shared navigation without a duplicate shortcut bar", async ({
  page,
  hasTouch,
}) => {
  test.skip(!hasTouch || page.viewportSize()!.width >= 768);
  await fixture(page, "dark", true, false, "plus", { preserveStorageOnReload: true });
  await page.goto("/");
  await waitForKovaHydration(page);
  const drawer = await revealSidebar(page);
  await expect(drawer.getByRole("navigation", { name: "Quick navigation" })).toHaveCount(0);
  await expect(drawer.getByRole("button", { name: "New chat", exact: true })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Account menu" })).toBeVisible();
  await expect(drawer).toHaveCSS("border-top-right-radius", "0px");
  await expect(drawer).toHaveCSS("border-bottom-right-radius", "0px");
  const color = await drawer.evaluate((node) => getComputedStyle(node).backgroundColor);
  await expect(drawer.locator(".kova-sidebar-header")).toHaveCSS("background-color", color);
  await expect(drawer.locator(".kova-sidebar-footer")).toHaveCSS("background-color", color);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", color);
});
