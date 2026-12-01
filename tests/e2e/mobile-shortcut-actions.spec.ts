import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { revealSidebar, openComposerAddMenu, dismissMobileSidebar } from "./current-ui";
import { waitForKovaHydration } from "./hydration";

test("navigation and composer retain desktop controls on narrow screens", async ({ page }) => {
  const viewport = page.viewportSize();
  test.skip(!viewport || viewport.width >= 1024);
  await fixture(page, "dark", true, false, "plus", { preserveStorageOnReload: true });
  await page.goto("/");
  await waitForKovaHydration(page);
  const drawer = await revealSidebar(page);
  const featureNames = () =>
    page.locator(".kova-sidebar-primary").evaluate((nav) => {
      const nodes = Array.from(nav.querySelectorAll("button, a, summary"));
      return nodes.map((node) => node.getAttribute("aria-label") || node.textContent?.trim());
    });
  const mobileFeatures = await featureNames();
  await expect(drawer.getByRole("navigation", { name: "Quick navigation" })).toHaveCount(0);
  await expect(drawer.locator(".kova-phone-destination")).toHaveCount(0);
  const background = await page
    .locator(".kova-chat-main")
    .evaluate((node) => getComputedStyle(node).backgroundColor);
  await expect(drawer).toHaveCSS("background-color", background);
  await dismissMobileSidebar(page);
  const menu = await openComposerAddMenu(page);
  await expect(menu.locator(".kova-composer-quick-menu > button")).toHaveCount(6);
  await expect(menu.getByRole("button", { name: "Camera", exact: true })).toHaveCount(0);
  await expect(menu.getByRole("button", { name: "Photos", exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.reload();
  await waitForKovaHydration(page);
  await revealSidebar(page);
  expect(await featureNames()).toEqual(mobileFeatures);
});
