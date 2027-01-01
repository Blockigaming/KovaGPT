import { expect, test } from "@playwright/test";
import { coreFixture } from "./core-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { revealSidebar } from "./current-ui";

for (const theme of ["dark", "light"] as const) {
  test(`${theme}: owner Settings polish review captures real application screens`, async ({
    page,
  }, info) => {
    test.skip(!["desktop-1440x900", "phone-390x844"].includes(info.project.name));
    test.setTimeout(90_000);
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

    // Exercise the connected-only directory with both verified and absent accounts.
    await page.route("**/api/integrations/accounts", (route) =>
      route.fulfill({ json: { configuredProviders: [], accounts: [] } }),
    );
    let googleConnected = false;
    await page.route("**/api/google/status", (route) => {
      const status = {
        connected: googleConnected,
        configured: true,
        state: googleConnected ? "connected" : "disconnected",
        has: {
          gmail: googleConnected,
          gmailWrite: false,
          calendar: false,
          calendarWrite: false,
          drive: false,
        },
      };
      const id = "77777777-7777-4777-8777-777777777777";
      return route.fulfill({
        json: {
          ...status,
          accounts: googleConnected ? [{ ...status, id, connectionRevision: 1 }] : [],
          selectionRevision: 1,
          selectedConnectionId: googleConnected ? id : null,
          writeAccess: { gmail: false, calendar: false },
        },
      });
    });
    const empty = await open("connections");
    await expect(empty.getByText("No verified connected connections.")).toBeVisible();
    await expect(empty.locator(".spec400-plugin-logo")).toHaveCount(0);
    googleConnected = true;
    const connections = await open("connections");
    const logos = connections.locator(".spec400-plugin-logo img");
    await expect(logos).toHaveCount(1);
    await expect(connections.getByText("Gmail", { exact: true })).toBeVisible();
    await expect(connections.getByText("Verified & Connected", { exact: true })).toBeVisible();
    await expect(logos.first()).toBeVisible();
    await expect
      .poll(() => logos.first().evaluate((node: HTMLImageElement) => node.naturalWidth))
      .toBeGreaterThan(0);
    await capture("connection-logos");
  });
}
