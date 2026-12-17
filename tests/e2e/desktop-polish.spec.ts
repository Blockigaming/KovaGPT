import { expect, test } from "@playwright/test";
import { installAuthenticatedFixture } from "./authenticated-fixture";
test.beforeEach(async ({ page }) => {
  await installAuthenticatedFixture(page);
});
import { waitForKovaHydration } from "./hydration";

const desktopProjects = new Set(["desktop-1280x800", "desktop-1440x900", "desktop-1728x1117"]);

test("collapsed sidebar leaves the layout and reopens from its external control", async ({
  page,
}, testInfo) => {
  test.skip(!desktopProjects.has(testInfo.project.name));
  await page.addInitScript(() => localStorage.setItem("kova-sidebar-open", "0"));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);

  const sidebar = page.locator(".kova-sidebar");
  await expect(sidebar).toHaveCSS("width", "0px");
  await expect(sidebar).toHaveAttribute("aria-hidden", "true");

  const openSidebar = page.getByRole("button", { name: "Expand sidebar" });
  await expect(openSidebar).toBeVisible();
  await openSidebar.focus();
  await openSidebar.press("Enter");

  const navigation = page.getByRole("navigation", { name: "Primary navigation" });
  await expect(navigation).toBeVisible();
  await expect(sidebar).toHaveCSS("width", "280px");
  const collapseSidebar = page.getByRole("button", { name: "Collapse sidebar" });
  await expect(collapseSidebar).toBeVisible();
  await expect(collapseSidebar).toBeFocused();
  await collapseSidebar.press("Enter");
  await expect(sidebar).toHaveCSS("width", "0px");
  await expect(openSidebar).toBeFocused();

  const composer = page.locator(".spec400-composer");
  await expect(composer).toBeVisible();
  const composerBox = await composer.boundingBox();
  expect(composerBox).not.toBeNull();
  expect(composerBox!.width).toBeLessThanOrEqual(768);
  const overflow = await page.evaluate(() => ({
    client: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(overflow.scroll).toBeLessThanOrEqual(overflow.client + 1);
});
// Each route gets an independent browser fixture and the normal test deadline.
const desktopWorkspaceRoutes = ["/projects", "/library", "/apps", "/scheduled-tasks", "/help"];
for (const route of desktopWorkspaceRoutes) {
  test(`desktop workspace ${route} remains overflow-free`, async ({ page }, testInfo) => {
    test.skip(!desktopProjects.has(testInfo.project.name));
    await page.goto(route, { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await expect(page.locator("body")).toBeVisible();
    const overflow = await page.evaluate(() => ({
      client: document.documentElement.clientWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    expect(overflow.scroll, `${route} should not overflow`).toBeLessThanOrEqual(
      overflow.client + 1,
    );
  });
}
