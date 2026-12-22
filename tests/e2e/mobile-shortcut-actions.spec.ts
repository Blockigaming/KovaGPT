import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { revealSidebar } from "./current-ui";
import { waitForKovaHydration } from "./hydration";

test("mobile sidebar uses one navigation list and retains access to other destinations", async ({
  page,
  hasTouch,
}) => {
  test.skip(!hasTouch || page.viewportSize()!.width >= 768);
  await fixture(page, "dark", true, false, "plus", { preserveStorageOnReload: true });
  await page.goto("/");
  await waitForKovaHydration(page);
  const drawer = await revealSidebar(page);
  await expect(drawer.getByRole("navigation", { name: "Quick navigation" })).toHaveCount(0);
  await expect(drawer.getByRole("link", { name: "Library", exact: true })).toHaveCount(1);
  await expect(drawer.getByRole("link", { name: "Projects", exact: true })).toHaveCount(1);
  await expect(drawer).toHaveCSS("border-top-right-radius", "0px");
  await expect(page.locator("button.kova-sidebar-scrim")).toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );
  await drawer.locator("summary").filter({ hasText: "More" }).click();
  await expect(drawer.getByRole("link", { name: "Memory", exact: true })).toBeVisible();
  await page.reload();
  await waitForKovaHydration(page);
  await revealSidebar(page);
  await expect(drawer.getByRole("navigation", { name: "Quick navigation" })).toHaveCount(0);
});
