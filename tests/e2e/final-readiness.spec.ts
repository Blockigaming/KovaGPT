import { expect, test } from "@playwright/test";
import { installAuthenticatedFixture } from "./authenticated-fixture";
test.beforeEach(async ({ page }) => {
  await installAuthenticatedFixture(page);
});

import { waitForKovaHydration } from "./hydration";
import { openCurrentSettings } from "./current-ui";

const projects = new Set(["phone-390x844", "desktop-1440x900"]);

test.beforeEach(({ page: _page }, testInfo) => test.skip(!projects.has(testInfo.project.name)));

test("production responses include compatible security headers", async ({ request }) => {
  const response = await request.get("/");
  expect(response.ok()).toBeTruthy();
  const headers = response.headers();
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("SAMEORIGIN");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["permissions-policy"]).toContain("geolocation=(self)");
});

test("keyboard users can dismiss menus and dialogs with focus restoration", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const width = page.viewportSize()!.width;

  if (width < 1024) {
    const menu = page.getByRole("button", { name: "Open menu" });
    await menu.focus();
    await page.keyboard.press("Enter");
    const navigation = page.getByRole("dialog", { name: "Primary navigation" });
    await expect(navigation).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(navigation).toBeHidden();
    await expect(menu).toBeFocused();
    await menu.press("Enter");
  }

  const settings = await openCurrentSettings(page);
  await expect(settings).toHaveAttribute("role", "dialog");
  await expect(page).toHaveURL(/\/$/);
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
  if (width < 1024) {
    const navigation = page.getByRole("dialog", { name: "Primary navigation" });
    await expect(navigation).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(navigation).toBeHidden();
    await expect(page.getByRole("button", { name: "Open menu", exact: true })).toBeFocused();
  } else {
    await expect(page.getByRole("button", { name: "Account menu", exact: true })).toBeFocused();
  }
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  const draft = "Keep this unsent draft while expanding and collapsing.";
  await input.fill(draft);
  const expand = page.getByRole("button", { name: "Expand input", exact: true });
  const collapse = page.getByRole("button", { name: "Collapse input", exact: true });
  await expand.focus();
  await expand.press("Enter");
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
  await expect(collapse).toBeFocused();
  await expect(input).toHaveValue(draft);
  await expect(page.getByRole("dialog", { name: "Expand input", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await expect(expand).toBeFocused();
  await expand.press("Enter");
  await input.focus();
  await input.press("Escape");
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await expect(expand).toBeFocused();
  await expect(input).toHaveValue(draft);
});

test("keyboard focus is visibly distinguishable on primary controls", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const target =
    page.viewportSize()!.width < 1024
      ? page.getByRole("button", { name: "Open menu" })
      : page.getByRole("button", { name: "New chat" }).first();
  await target.focus();
  const focusStyle = await target.evaluate((element) => {
    const style = getComputedStyle(element);
    return { outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth };
  });
  expect(focusStyle.outlineStyle).not.toBe("none");
  expect(Number.parseFloat(focusStyle.outlineWidth)).toBeGreaterThanOrEqual(2);
});
