import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { revealSidebar } from "./current-ui";

test("sidebar and rail stay square while menus remain rounded and usable", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop-1440x900");
  await fixture(page, "dark", true, true);
  await page.goto("/");
  await waitForKovaHydration(page);
  const sidebar = page.getByRole("navigation", { name: "Primary navigation", exact: true });
  const corners = ["top-left", "top-right", "bottom-left", "bottom-right"];
  for (const corner of corners) {
    await expect(sidebar).toHaveCSS(`border-${corner}-radius`, "0px");
  }
  await expect(sidebar).toHaveCSS("background-color", "rgb(41, 41, 41)");
  await expect(sidebar.locator(".kova-sidebar-header")).toHaveCSS(
    "background-color",
    "rgb(41, 41, 41)",
  );
  const search = sidebar.getByRole("button", { name: "Search chats", exact: true });
  const collapse = sidebar.getByRole("button", { name: "Collapse sidebar", exact: true });
  await expect(search).toBeVisible();
  await expect(collapse).toBeVisible();
  for (const control of [search, collapse]) {
    await expect(control).toHaveCSS("width", "32px");
    await expect(control).toHaveCSS("height", "32px");
    const buttonBox = (await control.boundingBox())!;
    const iconBox = (await control.locator("svg").boundingBox())!;
    expect(
      Math.abs(buttonBox.x + buttonBox.width / 2 - (iconBox.x + iconBox.width / 2)),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(buttonBox.y + buttonBox.height / 2 - (iconBox.y + iconBox.height / 2)),
    ).toBeLessThanOrEqual(1);
    await page.mouse.move(0, 0);
    const idle = await control.evaluate((element) => getComputedStyle(element).backgroundColor);
    await control.hover();
    await expect
      .poll(() => control.evaluate((element) => getComputedStyle(element).backgroundColor))
      .not.toBe(idle);
  }
  const searchBox = (await search.boundingBox())!;
  const collapseBox = (await collapse.boundingBox())!;
  expect(Math.abs(collapseBox.x - (searchBox.x + searchBox.width))).toBeLessThanOrEqual(1);
  await page.mouse.move(0, 0);
  const chat = page.getByRole("button", { name: "Open chat Composer review chat", exact: true });
  const row = sidebar.locator(".kova-chat-row").filter({ has: chat });
  const pin = row.getByRole("button", { name: "Pin Composer review chat", exact: true });
  const options = sidebar.getByRole("button", { name: "Options for Composer review chat" });
  await expect(chat).toHaveAttribute("aria-current", "page");
  await expect(chat).not.toHaveAttribute("title", /.+/);
  await expect(pin).toHaveCSS("opacity", "0");
  await expect(options).toHaveCSS("opacity", "0");
  await page.keyboard.press("Tab");
  await chat.focus();
  await expect(chat).toBeFocused();
  await expect(chat).toHaveCSS("outline-style", "none");
  await expect(row).toHaveCSS("outline-style", "solid");
  await chat.hover();
  await expect(pin).toHaveCSS("opacity", "1");
  await expect(options).toHaveCSS("opacity", "1");
  await options.click();
  const chatMenu = page.locator(".kova-sidebar-chat-menu");
  for (const corner of corners) {
    expect(
      await chatMenu.evaluate(
        (element, property) =>
          Number.parseFloat(getComputedStyle(element).getPropertyValue(property)),
        `border-${corner}-radius`,
      ),
    ).toBeGreaterThan(0);
  }
  await expect(chatMenu).toHaveCSS("border-top-width", "0px");
  await expect
    .poll(async () => {
      const rowBox = (await row.boundingBox())!;
      const menuBox = (await chatMenu.boundingBox())!;
      return Math.abs(rowBox.y + rowBox.height / 2 - (menuBox.y + menuBox.height / 2));
    })
    .toBeLessThanOrEqual(2);
  await expect
    .poll(async () => {
      const trigger = await options.boundingBox();
      const menu = await chatMenu.boundingBox();
      if (!trigger || !menu) return Infinity;
      return Math.abs(menu.x - trigger.x - trigger.width - 3);
    })
    .toBeLessThanOrEqual(1);
  await chatMenu.getByRole("menuitem", { name: "Rename", exact: true }).click();
  const rename = page.getByRole("dialog", { name: "Rename chat" });
  await expect(rename).toBeVisible();
  await rename.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(rename).toBeHidden();

  await sidebar.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  const rail = page.getByRole("navigation", { name: "Collapsed navigation", exact: true });
  await expect(rail).toHaveCSS("background-color", "rgb(41, 41, 41)");
  for (const corner of corners) {
    await expect(rail).toHaveCSS(`border-${corner}-radius`, "0px");
  }
  await rail.getByRole("button", { name: "Account menu", exact: true }).click();
  const accountMenu = page.locator(".kova-profile-menu");
  await expect(accountMenu).toBeVisible();
  for (const corner of corners) {
    expect(
      await accountMenu.evaluate(
        (element, property) =>
          Number.parseFloat(getComputedStyle(element).getPropertyValue(property)),
        `border-${corner}-radius`,
      ),
    ).toBeGreaterThan(0);
  }
  await expect(accountMenu).toHaveCSS("border-top-width", "0px");
  await page.keyboard.press("Escape");
  await rail.getByRole("button", { name: "Expand sidebar", exact: true }).click();
  await expect(sidebar).toBeVisible();
});

test("sidebar keeps separate desktop and phone preferences across Library and reload", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop-1440x900");
  await fixture(page, "dark", true, false, "free", { preserveStorageOnReload: true });
  await page.goto("/");
  await waitForKovaHydration(page);
  const desktop = page.getByRole("navigation", { name: "Primary navigation", exact: true });
  await desktop.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  const rail = page.getByRole("navigation", { name: "Collapsed navigation", exact: true });
  await expect(rail).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open menu", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Primary navigation", exact: true });
  await drawer.getByRole("link", { name: "Library", exact: true }).click();
  await expect(page).toHaveURL(/\/library$/);
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("main")).not.toHaveAttribute("inert", "");
  await page.reload();
  await waitForKovaHydration(page);
  await expect(drawer).toBeHidden();
  await revealSidebar(page);
  await expect(drawer).toBeVisible();

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(rail).toBeVisible();
  await expect(page.getByRole("main")).not.toHaveAttribute("inert", "");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(drawer).toBeHidden();
  await revealSidebar(page);
  await expect(drawer).toBeVisible();
  await drawer.getByRole("button", { name: "Close sidebar", exact: true }).click();
  await expect(drawer).toBeHidden();
  await expect(page.locator("#library-title")).toBeVisible();
});

test("desktop Settings width is editable and closing returns focus to the originating page", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop-1440x900");
  await fixture(page, "dark", true, false, "free", { preserveStorageOnReload: true });
  await page.goto("/library?return-check=1");
  await waitForKovaHydration(page);
  const previousUrl = page.url();
  const account = page.getByRole("button", { name: "Account menu", exact: true });
  await account.click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  await expect(page).toHaveURL(previousUrl);
  const settings = page.locator('.kova-settings-dialog[role="dialog"]');
  const navigation = settings.getByRole("complementary", { name: "Settings navigation" });
  await expect(navigation.getByRole("tab", { name: "General", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await navigation.getByRole("tab", { name: "Appearance", exact: true }).click();
  const width = settings.getByRole("slider", { name: "Settings sidebar width" });
  await expect(width).toHaveAttribute("aria-valuenow", "280");
  await expect(navigation).toHaveCSS("width", "280px");
  const thumb = (await width.boundingBox())!;
  const track = (await settings
    .locator('[data-slot="slider"]')
    .filter({ has: page.getByRole("slider", { name: "Settings sidebar width" }) })
    .boundingBox())!;
  await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width + 1, thumb.y + thumb.height / 2, { steps: 8 });
  await expect(width).toHaveAttribute("aria-valuenow", "440");
  await expect(navigation).toHaveCSS("width", "280px");
  await page.mouse.up();
  await expect(navigation).toHaveCSS("width", "440px");
  await width.press("Home");
  await expect(width).toHaveAttribute("aria-valuenow", "200");
  await expect(navigation).toHaveCSS("width", "200px");
  const pane = settings.locator(".kova-settings-content");
  await pane.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect.poll(() => pane.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await navigation.getByRole("tab", { name: "Profile", exact: true }).click();
  await expect(settings.getByRole("heading", { name: "Profile", exact: true })).toBeVisible();
  await expect.poll(() => pane.evaluate((element) => element.scrollTop)).toBe(0);
  await settings.getByRole("button", { name: "Close settings", exact: true }).click();
  await expect(settings).toBeHidden();
  await expect(page).toHaveURL(previousUrl);
  await expect(account).toBeFocused();
});

test("appearance sliders stay reachable on a narrow phone", async ({ page }, info) => {
  test.skip(!["phone-320x700", "phone-390x844"].includes(info.project.name));
  await fixture(page, "dark");
  await page.goto("/settings/appearance");
  await waitForKovaHydration(page);
  const width = page.getByRole("slider", { name: "Settings sidebar width" });
  const size = page.getByRole("slider", { name: "Interface size" });
  await expect(width).toHaveCount(0);
  await expect(size).toBeInViewport({ ratio: 0.95 });
  await size.press("End");
  await expect(size).toHaveAttribute("aria-valuenow", "125");
  const density = page.getByRole("combobox", { name: "Density", exact: true });
  await expect(density).toHaveText("Comfortable");
  await expect
    .poll(() =>
      density
        .locator(":scope > span")
        .first()
        .evaluate((value) => {
          const text = document.createRange();
          text.selectNodeContents(value);
          return text.getClientRects().length === 1 && value.scrollWidth <= value.clientWidth + 1;
        }),
    )
    .toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width + 1,
  );
});

test("the chat options menu stays beside its own button without covering it", async ({ page }) => {
  await fixture(page, "light", true, true, "free", { accountHistory: true });
  await page.goto("/");
  await waitForKovaHydration(page);
  await revealSidebar(page);
  const trigger = page.getByRole("button", {
    name: "Options for Composer review chat",
    exact: true,
  });
  const selected = page.locator(".kova-chat-row.is-active").filter({ has: trigger });
  await expect(selected).toBeVisible();
  const selectionColor = await selected.evaluate((row) => getComputedStyle(row).backgroundColor);
  expect(selectionColor).not.toBe("rgba(0, 0, 0, 0)");
  if (page.viewportSize()!.width >= 1024) await trigger.hover();
  await trigger.click();
  const menu = page.locator(".kova-sidebar-chat-menu");
  await expect(menu.getByRole("menuitem", { name: "Rename", exact: true })).toBeVisible();
  await expect
    .poll(async () => {
      const t = await trigger.boundingBox();
      const m = await menu.boundingBox();
      if (!t || !m) return Infinity;
      const side = await menu.getAttribute("data-side");
      const gap =
        side === "top"
          ? t.y - m.y - m.height
          : side === "bottom"
            ? m.y - t.y - t.height
            : side === "left"
              ? t.x - m.x - m.width
              : m.x - t.x - t.width;
      return Math.abs(gap - 3);
    })
    .toBeLessThanOrEqual(1);
  await expect(menu).toBeInViewport({ ratio: 0.99 });
  await expect(menu).not.toHaveCSS("box-shadow", "none");
  await expect(selected).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(trigger).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(selected).toHaveCSS("background-color", selectionColor);

  // Opening another chat’s actions must not select it, shrink its title, or
  // leave independent hover backgrounds on its title and three-dot button.
  await revealSidebar(page);
  const other = page.getByRole("button", { name: "Options for Second review chat", exact: true });
  const row = page.locator(".kova-chat-row").filter({ has: other });
  const title = row.locator(".kova-chat-row-main");
  if (page.viewportSize()!.width >= 1024) await other.hover();
  await other.click();
  await expect(menu.getByRole("menuitem", { name: "Rename", exact: true })).toBeVisible();
  await expect(other).toHaveAttribute("aria-expanded", "true");
  await expect(title).not.toHaveAttribute("aria-current", "page");
  await expect(title).toHaveCSS("transform", "none");
  for (const part of [row, title, other, selected]) {
    await expect(part).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  }
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(selected).toHaveCSS("background-color", selectionColor);
});
