import { expect, test } from "@playwright/test";
import { coreFixture } from "./core-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { revealSidebar } from "./current-ui";

for (const theme of ["dark", "light"] as const) {
  test(`${theme}: owner Settings polish review captures real application screens`, async ({
    page,
  }, info) => {
    test.skip(!["desktop-1440x900", "phone-390x844"].includes(info.project.name));
    test.setTimeout(120_000);
    await coreFixture(page, theme, "pro");
    await page.route("**/api/work/browser?scope=permissions&**", (route) =>
      route.fulfill({
        json: {
          rules: { sites: [{ origin: "https://example.com", access: "ask" }] },
          readiness: {
            available: true,
            origins: ["https://example.com"],
            siteRulesEnforced: true,
            publicWeb: true,
            chatAvailable: true,
          },
        },
      }),
    );
    const capture = async (name: string) => {
      await page.screenshot({
        path: info.outputPath(`${theme}-${name}.png`),
        animations: "disabled",
      });
    };
    const open = async (section: string) => {
      await page.goto(`/settings/${section}`);
      await waitForKovaHydration(page);
      const content = page.locator(".kova-settings-content");
      await expect(content).toBeVisible();
      return content;
    };

    if (info.project.name === "desktop-1440x900") {
      await page.goto("/");
      await waitForKovaHydration(page);
      const sidebar = await revealSidebar(page);
      await sidebar.getByRole("button", { name: "New chat", exact: true }).click();
      const cards = page.locator(".kova-desktop-recent-work button");
      await expect(cards).toHaveCount(2);
      const heights = await cards.evaluateAll((nodes) =>
        nodes.map((node) => node.getBoundingClientRect().height),
      );
      expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
      await capture("continue-working");
    }

    if (info.project.name === "phone-390x844") {
      await page.goto("/");
      await waitForKovaHydration(page);
      await capture("mobile-approval-home");
      const drawer = await revealSidebar(page);
      await expect(drawer).toHaveCSS("border-top-right-radius", "0px");
      const sidebarColor = await drawer.evaluate((node) => getComputedStyle(node).backgroundColor);
      await expect(drawer.locator(".kova-sidebar-header")).toHaveCSS(
        "background-color",
        sidebarColor,
      );
      await expect(drawer.locator(".kova-sidebar-footer")).toHaveCSS(
        "background-color",
        sidebarColor,
      );
      await capture("mobile-approval-sidebar");
      await drawer.getByRole("button", { name: "Close sidebar", exact: true }).click();

      const content = await open("general");
      const settings = page.locator(".kova-settings-dialog");
      const settingsColor = await settings.evaluate(
        (node) => getComputedStyle(node).backgroundColor,
      );
      await expect(page.locator("html")).toHaveCSS("background-color", settingsColor);
      const length = content.getByRole("combobox", { name: "Preferred response length" });
      await expect(length).toHaveCSS("border-top-width", "1px");
      await expect(length.locator("svg").last()).toBeVisible();
      await capture("mobile-approval-general");
      await length.click();
      const options = page.getByRole("listbox");
      await expect(options).toBeVisible();
      await expect(options).toHaveCSS("border-top-width", "0px");
      await capture("mobile-approval-response-length");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Back to settings", exact: true }).click();
      await capture("mobile-approval-settings-navigation");

      const email = await open("email");
      const address = email.getByLabel("New email address");
      await address.fill("preview@example.invalid");
      await page.evaluate(() => {
        const viewport = window.visualViewport!;
        Object.defineProperty(viewport, "height", { configurable: true, value: 520 });
        viewport.dispatchEvent(new Event("resize"));
      });
      await expect(page.locator("html")).toHaveAttribute("data-kova-keyboard", "");
      await expect(settings).toHaveCSS("height", "520px");
      await expect(page.locator("html")).toHaveCSS("background-color", settingsColor);
      await capture("mobile-approval-email-keyboard");
    }

    const privacy = await open("privacy");
    await expect(privacy.getByText("No previous account export was found.")).toBeVisible();
    await expect(privacy.getByText("Export status unavailable")).toHaveCount(0);
    await capture("data-controls");
    const back = page.getByRole("button", { name: "Back to settings", exact: true });
    if (await back.isVisible()) await back.click();
    const navigation = page.getByRole("complementary", { name: "Settings navigation" });
    const active = navigation.getByRole("tab", { name: "Data controls", exact: true });
    await expect(active).toHaveAttribute("aria-selected", "true");
    await expect(active).not.toHaveCSS("box-shadow", "none");
    await expect(navigation.getByRole("tab", { name: "About", exact: true })).toHaveCount(0);
    if (info.project.name === "desktop-1440x900") {
      await navigation.getByRole("tab", { name: "Appearance", exact: true }).hover();
      await expect(active).not.toHaveCSS("box-shadow", "none");
    }
    await capture("settings-selection");
    const search = navigation.getByPlaceholder("Search settings");
    await search.fill("pri");
    const results = navigation.getByRole("group", { name: "Matching settings" });
    await expect(results).toBeVisible();
    await expect(results.locator("mark").first()).toBeVisible();
    await expect(navigation.getByRole("tab")).toHaveCount(21);
    await capture("settings-search");
    await results.getByRole("button", { name: "Data controls", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Data controls", exact: true })).toBeVisible();

    const browser = await open("cloud-browser");
    const rule = browser.getByLabel("Rule", { exact: true });
    await expect(rule).toBeEnabled();
    await rule.scrollIntoViewIfNeeded();
    expect((await rule.boundingBox())!.width).toBeGreaterThanOrEqual(100);
    await capture("cloud-browser-rule");

    const billing = await open("billing");
    for (const name of ["Overview", "Plans", "Invoices"]) {
      const tab = billing.getByRole("tab", { name, exact: true });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await expect(tab).toHaveCSS("border-top-left-radius", "9999px");
      await capture(`subscriptions-${name.toLowerCase()}`);
    }

    const connections = await open("connections");
    const logos = connections.locator(".spec400-plugin-logo img");
    await expect(logos.first()).toBeVisible();
    await expect
      .poll(() => logos.first().evaluate((node: HTMLImageElement) => node.naturalWidth))
      .toBeGreaterThan(0);
    await capture("connection-logos");
  });
}
