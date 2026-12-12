import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { revealSidebar } from "./current-ui";
import { waitForKovaHydration } from "./hydration";

test("phone sidebar shares the desktop destinations without a duplicate navigation strip", async ({
  page,
  hasTouch,
}) => {
  test.skip(!hasTouch || page.viewportSize()!.width >= 768);
  await fixture(page, "dark", true, false, "plus", { preserveStorageOnReload: true });
  await page.goto("/");
  await waitForKovaHydration(page);
  const drawer = await revealSidebar(page);
  await expect(drawer).toHaveCSS("border-radius", "0px");
  await expect(drawer.getByRole("navigation", { name: "Quick navigation" })).toHaveCount(0);
  await expect(page.locator(".kova-sidebar-scrim")).toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );
  const destinations = drawer.getByRole("navigation", { name: "KovaGPT features" });
  for (const name of ["Library", "Projects", "Scheduled tasks", "Connections"]) {
    await expect(destinations.getByRole("link", { name, exact: true })).toHaveCount(1);
  }
  await destinations.getByText("More", { exact: true }).click();
  await expect(destinations.getByRole("link", { name: "Memory", exact: true })).toBeVisible();
  await destinations.getByRole("link", { name: "Library", exact: true }).click();
  await expect(page).toHaveURL(/\/library$/);
  await expect(drawer).toHaveAttribute("data-state", "closed");
});

test("phone dialogs and the composer menu remain centered within the viewport", async ({
  page,
  hasTouch,
}) => {
  test.skip(!hasTouch || page.viewportSize()!.width >= 768);
  await fixture(page, "dark", true);
  await page.goto("/");
  await waitForKovaHydration(page);
  const centered = async (locator: ReturnType<typeof page.getByRole>, vertical = true) => {
    await expect(locator).toBeVisible();
    await expect
      .poll(async () => {
        const box = await locator.boundingBox();
        const viewport = page.viewportSize()!;
        if (!box) return Infinity;
        return Math.max(
          Math.abs(box.x + box.width / 2 - viewport.width / 2),
          vertical ? Math.abs(box.y + box.height / 2 - viewport.height / 2) : 0,
        );
      })
      .toBeLessThanOrEqual(2);
  };
  await page.getByRole("button", { name: "Start temporary chat", exact: true }).click();
  const temporary = page.getByRole("dialog", { name: "Start a temporary chat" });
  await centered(temporary);
  await temporary.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  const attach = page.getByRole("dialog", { name: "Attach files and tools" });
  await centered(attach, false);
  await expect(attach.getByText("Set a goal", { exact: true })).toHaveCount(0);
});
