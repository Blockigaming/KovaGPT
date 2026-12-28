import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { revealSidebar } from "./current-ui";
import { waitForKovaHydration } from "./hydration";

export async function verifyPhoneSettings(
  page: Page,
  info: TestInfo,
  hasTouch: boolean,
  theme: "light" | "dark",
) {
  const { width, height } = page.viewportSize()!;
  test.skip(!hasTouch || width >= 1024 || Math.min(width, height) >= 768, "Phone touch layouts");
  await fixture(page, theme, true);
  await page.goto("/");
  await waitForKovaHydration(page);
  await expect(page.locator(".kova-assistant[data-sidebar-ready]")).toHaveAttribute(
    "data-sidebar-ready",
    "true",
  );
  await expect(page.locator("#kova-primary-navigation")).toHaveAttribute("data-state", "closed");
  await page
    .getByRole("button", { name: /^(Open menu|Open sidebar|Expand sidebar|Toggle sidebar)$/ })
    .filter({ visible: true })
    .first()
    .tap();
  await expect(page.locator("#kova-primary-navigation")).toHaveAttribute("data-state", "open");
  const sidebar = await revealSidebar(page);
  await expect.poll(async () => (await sidebar.boundingBox())?.x).toBeCloseTo(0, 0);
  // Match the phone drawer contract even at 320px, where a 260px drawer
  // and 64px of exposed chat cannot both fit.
  await expect
    .poll(async () => (await sidebar.boundingBox())?.width)
    .toBeCloseTo(Math.min(width * 0.86, 360), 0);
  const box = (await sidebar.boundingBox())!;
  expect(box.width).toBeGreaterThan(260);
  if (width >= 360 + 64) expect(box.width).toBeLessThanOrEqual(width - 64);
  await expect(page.locator(".kova-chat-main")).toBeVisible();
  await page.screenshot({ path: info.outputPath("polish-sidebar.png"), animations: "disabled" });

  await sidebar.getByRole("button", { name: "Account menu", exact: true }).tap();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).tap();
  const settings = page.locator(".kova-settings-dialog");
  await expect(settings).toBeVisible();
  await settings.getByPlaceholder("Search settings", { exact: true }).fill("General");
  await settings
    .getByRole("group", { name: "Matching settings" })
    .getByRole("button", { name: "General", exact: true })
    .tap();
  await expect(settings.getByRole("tabpanel").first()).toBeVisible();
  const search = settings.getByRole("switch", { name: "Live web search", exact: true });
  const back = settings.getByRole("button", { name: "Back to settings", exact: true });
  await expect(search).toBeVisible();
  await expect(back).toBeVisible();
  await page.screenshot({ path: info.outputPath("polish-settings.png"), animations: "disabled" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await back.tap();
  const general = settings.getByRole("tab", { name: "General", exact: true });
  await expect(general).toBeVisible();
  await expect(back).toBeHidden();
  await general.tap();
  await expect(search).toBeVisible();
  await expect(back).toBeVisible();
}
