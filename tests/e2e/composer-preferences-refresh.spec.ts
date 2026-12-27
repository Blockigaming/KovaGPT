import { test, expect } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { coreFixture } from "./core-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { chooseSettingsSection, expectsSeparateModeRow } from "./current-ui";

for (const [tier, choices] of [
  ["free", ["Lite", "Medium"]],
  ["plus", ["Lite", "Medium", "High", "Extra High", "Max"]],
  ["pro", ["Lite", "Medium", "High", "Extra High", "Max", "Ultra"]],
] as const) {
  test(`${tier} composer presents exactly its models and keeps the writing surface quiet`, async ({
    page,
  }, info) => {
    await coreFixture(page, "dark", tier);
    await page.goto("/");
    await waitForKovaHydration(page);
    const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
    await input.click();
    await expect(input).toHaveCSS("outline-style", "none");
    const composer = page.locator(".spec400-composer");
    const conversation = await composer.evaluate(
      (node) => node.closest('[data-composer-surface="conversation"]') !== null,
    );
    const height = expect.poll(async () => (await composer.boundingBox())!.height);
    if (conversation) {
      const singleRow = await page.evaluate(
        () => matchMedia("(min-width: 1024px) and (pointer: fine)").matches,
      );
      await height.toBeLessThanOrEqual(
        singleRow ? 62 : (await expectsSeparateModeRow(composer)) ? 144 : 100,
      );
    } else {
      const phone = await page.evaluate(
        () =>
          matchMedia(
            "(width < 768px), (width < 1024px) and (height <= 500px) and (pointer: coarse)",
          ).matches,
      );
      await height.toBeGreaterThanOrEqual(phone ? 92 : 128);
    }
    if (tier === "free") {
      await expect(composer.getByTestId("model-selector-trigger")).toHaveCount(0);
      await expect(composer.getByTestId("consumer-model-trigger")).toHaveCount(0);
      const thinking = composer.getByTestId("thinking-toggle");
      for (const active of [true, false]) {
        await thinking.click();
        await expect(thinking).toHaveAttribute("aria-pressed", String(active));
        await expect(thinking).toBeFocused();
        if (active) {
          await expect(thinking).toHaveCSS("color", "rgb(59, 130, 246)");
          await expect(thinking.locator("svg")).toHaveCSS("color", "rgb(59, 130, 246)");
        }
      }
    } else {
      const picker = composer.getByTestId("model-selector-trigger");
      await expect(composer.getByTestId("thinking-toggle")).toHaveCount(0);
      await expect(composer.getByTestId("consumer-model-trigger")).toHaveCount(0);
      await expect(picker).toContainText("Lite");
      await picker.click();
      const menu = page.getByRole("dialog", { name: "Select model", exact: true });
      await expect(menu).toBeVisible();
      await menu.getByRole("button", { name: "Select model", exact: true }).click();
      await expect(menu.locator('[data-testid^="consumer-model-kova-"]')).toHaveCount(8);
      await expect(menu.getByTestId("consumer-model-kova-xenon-6.2")).toBeVisible();
      await menu.getByRole("button", { name: "Back to response effort" }).click();
      const slider = menu.getByRole("slider", { name: "Response effort", exact: true });
      await expect(slider).toHaveAttribute("max", String(choices.length - 1));
      for (const [index, label] of choices.entries()) {
        if (index > 0) await slider.press("ArrowRight");
        await expect(slider).toHaveAttribute("aria-valuetext", label);
        await expect(picker).toContainText(label);
      }
      await slider.press("Escape");
      await expect(menu).toBeHidden();
      await expect(picker).toBeFocused();
    }
    await input.fill("A local draft, never sent");
    await expect(composer.getByRole("button", { name: "Send message", exact: true })).toBeVisible();
    await expect(composer.getByTestId("voice-button")).toBeHidden();
    await input.fill("");
    await expect(composer.getByTestId("voice-button")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: info.outputPath(`${tier}-composer.png`) });
  });
}

test("appearance controls change the application and persist after reload", async ({
  page,
}, info) => {
  // Five settings, a reload and a reset: this walk took 22-28 seconds on CI before it
  // started hitting the default 30-second limit on busy runners.
  test.setTimeout(60_000);
  await coreFixture(page, "dark", "free", { preserveStorageOnReload: true });
  await page.goto("/settings/appearance");
  await waitForKovaHydration(page);
  const select = async (label: string, option: string) => {
    await page.getByRole("combobox", { name: label, exact: true }).click();
    await page.getByRole("option", { name: option, exact: true }).click();
  };
  await select("Theme", "Light");
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await select("Density", "Compact");
  await expect(page.locator("html")).toHaveAttribute("data-kova-density", "compact");
  await select("Text size", "Large");
  await select("Reading width", "Wide");
  await select("Motion", "Reduced");
  await expect(page.locator("html")).toHaveAttribute("data-kova-motion", "reduced");
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.style.getPropertyValue("--kova-reading-size")),
    )
    .toBe("18px");
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.style.getPropertyValue("--kova-reading-width")),
    )
    .toBe("900px");
  await page.goto("/settings/appearance");
  await waitForKovaHydration(page);
  for (const [label, value] of [
    ["Theme", "Light"],
    ["Density", "Compact"],
    ["Text size", "Large"],
    ["Reading width", "Wide"],
    ["Motion", "Reduced"],
  ])
    await expect(page.getByRole("combobox", { name: label, exact: true })).toContainText(value);
  await page.getByRole("button", { name: "Reset appearance", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Theme", exact: true })).toContainText("Dark");
  await expect(page.getByRole("status").filter({ hasText: "Appearance reset" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("settings-appearance.png") });
});

test("Library search uses the same quiet field treatment and filters real rows", async ({
  page,
}, info) => {
  await coreFixture(page, "dark", "free");
  await page.goto("/library");
  await waitForKovaHydration(page);
  const search = page.getByRole("textbox", { name: "Search Library", exact: true });
  await search.fill("Release notes");
  await expect(search).toHaveCSS("outline-style", "none");
  await expect(
    page.getByRole("button", { name: "Release notes", exact: false }).first(),
  ).toBeVisible();
  await expect(
    page.getByText("Long filename that wraps naturally on a small phone screen", { exact: true }),
  ).toBeHidden();
  await page.screenshot({ path: info.outputPath("library-search.png") });
});

test("every primary settings destination opens its own working section", async ({ page }) => {
  await coreFixture(page, "dark", "free", { preserveStorageOnReload: true });
  await page.goto("/settings/appearance");
  await waitForKovaHydration(page);
  for (const label of [
    "Profile",
    "General",
    "Personalization",
    "Security and login",
    "Storage",
    "Notifications",
    "Connections",
    "Cloud Browser",
    "Data controls",
    "Live Voice",
    "Usage",
    "Subscriptions",
    "Appearance",
  ]) {
    await chooseSettingsSection(page, label);
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page
        .locator(".kova-settings-content-header")
        .getByRole("heading", { level: 2, name: label, exact: true }),
    ).toBeVisible();
  }
});

test("settings edits reach a chat that is already open in another tab", async ({
  page,
  context,
}) => {
  await page.clock.install();
  await coreFixture(page, "dark", "free", { preserveStorageOnReload: true });
  await page.goto("/settings/appearance");
  await waitForKovaHydration(page);
  const chat = await context.newPage();
  await coreFixture(chat, "dark", "free", { preserveStorageOnReload: true });
  await chat.goto("/");
  await waitForKovaHydration(chat);
  await chat.evaluate(() => {
    const observedWindow = window as Window & { __kovaObservedSettingsWrites: number };
    observedWindow.__kovaObservedSettingsWrites = 0;
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if (this === localStorage && key.startsWith("nova-gpt-settings-v1:"))
        observedWindow.__kovaObservedSettingsWrites += 1;
      return original.call(this, key, value);
    };
  });
  await page.getByRole("combobox", { name: "Theme", exact: true }).click();
  await page.getByRole("option", { name: "Light", exact: true }).click();
  await expect(chat.locator("html")).not.toHaveClass(/dark/);
  await page.getByRole("combobox", { name: "Text size", exact: true }).click();
  await page.getByRole("option", { name: "Large", exact: true }).click();
  await expect
    .poll(() =>
      chat.evaluate(() => document.documentElement.style.getPropertyValue("--kova-reading-size")),
    )
    .toBe("18px");
  await page.clock.runFor(1_000);
  await expect(page.getByRole("combobox", { name: "Text size", exact: true })).toContainText(
    "Large",
  );
  await expect
    .poll(() =>
      chat.evaluate(() => document.documentElement.style.getPropertyValue("--kova-reading-size")),
    )
    .toBe("18px");
  expect(
    await chat.evaluate(
      () =>
        (window as Window & { __kovaObservedSettingsWrites: number }).__kovaObservedSettingsWrites,
    ),
  ).toBe(0);
  await chat.close();
});

test("empty home composer matches the two-row writing layout", async ({ page }, info) => {
  await fixture(page, "dark", true, false, "free");
  await page.goto("/");
  await waitForKovaHydration(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  await expect(input).toBeEditable();
  await expect(page.locator("[data-kova-home-startup]")).toHaveCount(0);
  const workspace = page.locator(".kova-assistant[data-sidebar-ready]");
  const composer = workspace.locator(".spec400-composer");
  await expect(workspace.locator(".spec400-chat-input")).toHaveAttribute(
    "data-composer-surface",
    "empty",
  );
  await expect(composer.getByTestId("model-selector-trigger")).toHaveCount(0);
  await expect(composer.getByTestId("consumer-model-trigger")).toHaveCount(0);
  await expect(composer.getByTestId("thinking-toggle")).toHaveAttribute("aria-pressed", "false");
  await input.click();
  await expect(input).toHaveCSS("outline-style", "none");
  await page.screenshot({ path: info.outputPath("home-composer.png") });
});
