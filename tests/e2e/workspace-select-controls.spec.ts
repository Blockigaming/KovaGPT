import { expect, test, type Locator, type Page } from "@playwright/test";
import { coreFixture, reviewItems } from "./core-app-fixture";
import { waitForKovaHydration } from "./hydration";

async function boundedPopup(page: Page) {
  const popup = page.getByRole("listbox");
  await expect(popup).toBeVisible();
  const geometry = await popup.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      width: innerWidth,
      height: innerHeight,
      radius: parseFloat(getComputedStyle(element).borderTopLeftRadius),
    };
  });
  expect(geometry.left).toBeGreaterThanOrEqual(0);
  expect(geometry.right).toBeLessThanOrEqual(geometry.width + 1);
  expect(geometry.top).toBeGreaterThanOrEqual(0);
  expect(geometry.bottom).toBeLessThanOrEqual(geometry.height + 1);
  expect(geometry.radius).toBeGreaterThan(0);
  return popup;
}

async function choose(page: Page, control: Locator, option: string) {
  await control.click();
  const popup = await boundedPopup(page);
  const item = popup.getByRole("option", { name: option, exact: true });
  // Settle viewport scroll controls before click calculates a stable pointer target.
  await item.scrollIntoViewIfNeeded();
  await item.click();
  await expect(popup).toHaveCount(0);
  await expect(control).toContainText(option);
}

async function dismissWithKeyboard(page: Page, control: Locator) {
  await control.focus();
  await control.press("ArrowDown");
  await boundedPopup(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(control).toBeFocused();
}

test("Library keeps long sort labels readable on narrow phones", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await coreFixture(page, "light", "free", { preserveStorageOnReload: true });
  await page.goto("/library");
  await waitForKovaHydration(page);

  const sort = page.getByRole("combobox", { name: "Sort Library", exact: true });
  await expect(sort).toContainText("Date saved, newest first");
  const value = sort.locator(":scope > span").first();
  await value.evaluate((element) => {
    element.textContent = "Nach Speicherdatum sortiert, neueste Einträge zuerst";
  });

  await expect
    .poll(() =>
      value.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const text = document.createRange();
        text.selectNodeContents(element);
        const lines = Array.from(text.getClientRects());
        return (
          lines.length > 1 &&
          lines.every(
            (line) =>
              line.left >= bounds.left - 1 &&
              line.right <= bounds.right + 1 &&
              line.bottom <= bounds.bottom + 1,
          )
        );
      }),
    )
    .toBe(true);
});

for (const theme of ["light", "dark"] as const) {
  test(`Library menus keep filters, sorting and nested focus in ${theme}`, async ({
    page,
  }, info) => {
    // This journey also repeats search and filtering after resizing to tablet width.
    test.setTimeout(60_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await coreFixture(page, theme, "free", { preserveStorageOnReload: true });
    // Date filtering must change the actual inventory, not only the picker label.
    // Relative fixture dates keep the assertions independent of the CI calendar.
    const now = Date.now();
    const datedItems = reviewItems.map((item, index) => ({
      ...item,
      created_at: new Date(now - (index === 0 ? 2 : 45) * 86_400_000).toISOString(),
    }));
    await page.route("**/api/library/items", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const data = route.request().postDataJSON();
      if (data?.operation !== "list") return route.fallback();
      return route.fulfill({
        json: {
          items: datedItems.filter((item) =>
            item.title.toLowerCase().includes(String(data.query ?? "").toLowerCase()),
          ),
          cursor: null,
          hasMore: false,
        },
      });
    });
    await page.goto("/library");
    await waitForKovaHydration(page);
    const sort = page.getByRole("combobox", { name: "Sort Library", exact: true });
    await expect(sort).toContainText("Date saved, newest first");
    await dismissWithKeyboard(page, sort);
    await choose(page, sort, "Name");

    const filters = page.getByRole("button", { name: /^Filters/ });
    await filters.click();
    const panel = page.locator(".spec400-library-filter-panel");
    const source = panel.getByRole("combobox", { name: "Source", exact: true });
    const date = panel.getByRole("combobox", { name: "Date saved", exact: true });
    await dismissWithKeyboard(page, source);
    await expect(panel).toBeVisible();
    await choose(page, source, "Manual");
    const datedRows = page.locator(".kova-file-row");
    await choose(page, date, "Last 7 days");
    await expect(datedRows).toHaveCount(1);
    await expect(datedRows.first()).toContainText("Release notes");
    await choose(page, date, "Last 30 days");
    await expect(datedRows).toHaveCount(1);
    await expect(datedRows.first()).toContainText("Release notes");
    await choose(page, date, "Last 90 days");
    await expect(datedRows).toHaveCount(2);
    await source.click();
    await boundedPopup(page);
    await page.screenshot({
      path: info.outputPath(`library-source-menu-${theme}.png`),
      animations: "disabled",
    });
    await page.keyboard.press("Escape");
    await expect(source).toBeFocused();
    await expect(panel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(filters).toBeFocused();

    const rows = page.locator(".kova-file-row");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("Long filename that wraps naturally");
    await expect(page.getByRole("button", { name: "Source: manual", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Last 90 days", exact: true })).toBeVisible();
    await page.reload();
    await waitForKovaHydration(page);
    await expect(sort).toContainText("Name");
    await expect(rows).toHaveCount(2);
    await filters.click();
    await expect(source).toContainText("Manual");
    await expect(date).toContainText("Last 90 days");
    await choose(page, source, "All sources");
    await choose(page, date, "Any time");
    await page.keyboard.press("Escape");
    await expect(rows).toHaveCount(4);

    const search = page.getByPlaceholder("Search Library", { exact: true });
    const list = page.getByRole("button", { name: "List view", exact: true });
    const grid = page.getByRole("button", { name: "Grid view", exact: true });
    const cards = page.locator(".kova-file-card");
    const verifyLibraryView = async () => {
      await search.fill("Release notes");
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toContainText("Release notes");
      await grid.click();
      await expect(grid).toHaveAttribute("aria-pressed", "true");
      await expect(cards).toHaveCount(1);
      await expect(cards.first()).toContainText("Release notes");
      await list.click();
      await expect(list).toHaveAttribute("aria-pressed", "true");
      await expect(rows).toHaveCount(1);
      await search.clear();
      await expect(rows).toHaveCount(4);
    };
    await verifyLibraryView();
    if (page.viewportSize()!.width < 1024) {
      await page.setViewportSize({ width: 1024, height: 768 });
      await verifyLibraryView();
      await choose(page, sort, "Size");
      await expect(sort).toContainText("Size");
      await filters.click();
      await choose(page, source, "Manual");
      await choose(page, date, "Last 90 days");
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
      await expect(filters).toBeFocused();
      await expect(rows).toHaveCount(2);
    }
    expect(errors).toEqual([]);
  });

  test(`Settings menus keep response and workspace preferences in ${theme}`, async ({
    page,
  }, info) => {
    // Two hydrated page loads surround the keyboard, menu, focus and persistence checks.
    test.setTimeout(60_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await coreFixture(page, theme, "free", { preserveStorageOnReload: true });
    await page.goto("/settings/responses", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    const settings = page.locator(".kova-settings-dialog");
    const format = settings.getByRole("combobox", { name: "Format", exact: true });
    const tone = settings.getByRole("combobox", { name: "Tone", exact: true });
    const ratio = settings.getByRole("combobox", { name: "Default image ratio", exact: true });
    await expect(ratio).toContainText("Square (1:1)");
    await choose(page, ratio, "Widescreen (16:9)");
    await expect(format).toContainText("Automatic");
    await dismissWithKeyboard(page, format);
    await format.press("ArrowDown");
    await boundedPopup(page);
    await page.keyboard.press("Home");
    await expect(page.getByRole("option", { name: "Automatic", exact: true })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("option", { name: "Plain text", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(format).toContainText("Plain text");
    await expect(format).toBeFocused();
    await choose(page, tone, "Formal");

    for (const [label, option] of [
      ["Project defaults", "Detailed instructions"],
      ["Work defaults", "Manual steps"],
      ["Prompt defaults", "Coding"],
      ["Research defaults", "Primary sources"],
      ["Artifact defaults", "Split view"],
    ]) {
      const control = settings.getByRole("combobox", { name: label, exact: true });
      await choose(page, control, option);
      const minimumHeight = await page.evaluate(() =>
        matchMedia("(pointer: coarse)").matches ? 44 : 36,
      );
      const bounds = await control.boundingBox();
      expect(bounds!.height).toBeGreaterThanOrEqual(minimumHeight);
      expect(bounds!.height).toBeLessThanOrEqual(48);
      const radius = await control.evaluate((el) => parseFloat(getComputedStyle(el).borderRadius));
      expect(radius).toBeGreaterThanOrEqual(bounds!.height / 2);
    }
    const artifact = settings.getByRole("combobox", { name: "Artifact defaults", exact: true });
    if (page.viewportSize()!.width >= 1440) {
      const navigation = settings.getByRole("complementary", {
        name: "Settings navigation",
        exact: true,
      });
      await expect(navigation.getByRole("tab", { name: "General", exact: true })).toBeInViewport({
        ratio: 1,
      });
      const subscriptions = navigation.getByRole("tab", {
        name: "Subscriptions",
        exact: true,
      });
      // The expanded 22-destination sidebar scrolls independently. A tab
      // below its fold should become fully reachable, not remain in view
      // while an unrelated Settings control is being edited.
      await subscriptions.scrollIntoViewIfNeeded();
      await expect(subscriptions).toBeInViewport({ ratio: 0.99 });
    }
    await artifact.click();
    await boundedPopup(page);
    await page.screenshot({
      path: info.outputPath(`settings-workspace-menu-${theme}.png`),
      animations: "disabled",
    });
    await page.keyboard.press("Escape");
    await expect(artifact).toBeFocused();
    await page.goto("/settings/responses", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await expect(format).toContainText("Plain text");
    await expect(tone).toContainText("Formal");
    await expect(ratio).toContainText("Widescreen (16:9)");
    await expect(artifact).toContainText("Split view");
    await expect(
      settings.getByRole("combobox", { name: "Project defaults", exact: true }),
    ).toContainText("Detailed instructions");
    if (page.viewportSize()!.width >= 1440) {
      await page.setViewportSize({ width: 1440, height: 420 });
      await artifact.scrollIntoViewIfNeeded();
      const navigation = settings.getByRole("complementary", {
        name: "Settings navigation",
        exact: true,
      });
      await expect(
        navigation.getByRole("textbox", { name: "Search settings", exact: true }),
      ).toBeInViewport({ ratio: 1 });
      const billing = navigation.getByRole("tab", { name: "Subscriptions", exact: true });
      await billing.scrollIntoViewIfNeeded();
      await expect(billing).toBeInViewport({ ratio: 1 });
      const origin = page.url();
      await billing.click();
      await expect(page).toHaveURL(/\/$/);
      await expect(
        settings.getByRole("heading", { name: "Subscriptions", exact: true }),
      ).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
}
