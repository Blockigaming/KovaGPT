import { expect, test, type Page, type TestInfo, type Locator } from "@playwright/test";
import { coreFixture, reviewProject } from "./core-app-fixture";
import {
  closeCurrentSettings,
  openResponseOptions,
  openCurrentSettings,
  chooseSettingsSection,
  revealSidebar,
  dismissMobileSidebar,
  usesSidebarDrawer,
} from "./current-ui";
import { waitForKovaHydration } from "./hydration";

async function openSidebar(page: Page) {
  return revealSidebar(page);
}

async function expectReadableFilter(tab: Locator) {
  await expect
    .poll(() =>
      tab.evaluate((element) => {
        const style = getComputedStyle(element);
        const context = document.createElement("canvas").getContext("2d")!;
        const luminance = (color: string) => {
          context.fillStyle = color;
          context.fillRect(0, 0, 1, 1);
          const rgba = context.getImageData(0, 0, 1, 1).data;
          const rgb = [...rgba].slice(0, 3).map((value) => {
            const channel = value / 255;
            return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
          });
          return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
        };
        const foreground = luminance(style.color),
          background = luminance(style.backgroundColor);
        return (
          (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05)
        );
      }),
    )
    .toBeGreaterThanOrEqual(4.5);
}

async function capture(page: Page, info: TestInfo, name: string) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
  if (!(await page.getByRole("dialog").count()) && name !== "task-filter-dark") {
    await page.evaluate(() => {
      document.querySelectorAll<HTMLElement>(".kova-app-content").forEach((element) => {
        element.scrollTop = 0;
      });
    });
  }
  await page.screenshot({ path: info.outputPath(`${name}.png`), animations: "disabled" });
}

test("sidebar search and all main destinations keep honest service states", async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  const confirmSidebarState = async () => {
    if (await usesSidebarDrawer(page)) {
      const drawer = page.getByRole("dialog", { name: "Primary navigation", exact: true });
      // Navigation can already dismiss the drawer before the destination mounts.
      if (await drawer.isVisible()) await dismissMobileSidebar(page);
      await expect(drawer).toBeHidden();
    } else {
      await expect(
        page.getByRole("navigation", { name: "Primary navigation", exact: true }),
      ).toBeVisible();
    }
  };
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await coreFixture(page, "light", "plus");
  // This case exercises Gmail. Give the separate bank status read its normal
  // empty response so its error toast does not cover the Gmail button on phones.
  await page.route("**/api/finances/manage", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { connections: [], configured: false, planEligible: true } })
      : route.fallback(),
  );
  await page.goto("/");
  await waitForKovaHydration(page);
  await openResponseOptions(page);
  await expect(page.getByRole("combobox", { name: "Format", exact: true })).toBeVisible();
  await closeCurrentSettings(page);
  const sidebar = await openSidebar(page);
  await sidebar.getByRole("button", { name: "Search chats", exact: true }).click();
  const results = page.getByRole("dialog", { name: "Search chats", exact: true });
  const search = results.getByRole("searchbox", { name: "Search chats", exact: true });
  await search.fill("Second");
  await expect(
    results.getByRole("button", { name: "Open chat Second review chat", exact: true }),
  ).toBeVisible();
  await expect(
    results.getByRole("button", { name: "Open chat Composer review chat", exact: true }),
  ).toHaveCount(0);
  await capture(page, info, "sidebar-search");
  await search.fill("");
  await page.keyboard.press("Escape");

  await openSidebar(page);
  await expect(page.getByRole("link", { name: "Images", exact: true })).toHaveCount(0);

  for (const [name, heading] of [
    ["Library", "Library"],
    ["Projects", "Projects"],
  ]) {
    const navigation = await openSidebar(page);
    await navigation.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/${name.toLowerCase()}$`));
    await confirmSidebarState();
    await expect(
      page.getByRole("main").getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible();
    if (name === "Library") {
      await page.getByPlaceholder("Search Library", { exact: true }).fill("Release notes");
      await page.getByRole("button", { name: /^Release notes(?:\s|$)/ }).click();
      const preview = page.getByRole("dialog", { name: "Release notes", exact: true });
      await expect(preview).toBeVisible();
      await expect(preview).toContainText(
        "Synthetic review content. No account records are included.",
      );
      await capture(page, info, "library-preview");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("button", { name: /^Release notes(?:\s|$)/ })).toBeFocused();
    }
  }
  const tasksNavigation = await openSidebar(page);
  await tasksNavigation.getByRole("link", { name: "Scheduled tasks", exact: true }).click();
  await expect(page).toHaveURL(/\/scheduled-tasks$/);
  await confirmSidebarState();
  await expect(page.getByRole("status", { name: "Scheduled Tasks Status" })).toContainText(
    "Scheduled execution is not available yet",
  );
  await expect(page.getByRole("button", { name: "New task", exact: true })).toHaveCount(0);
  await page.getByRole("textbox", { name: "Search scheduled tasks" }).fill("morning");
  await page.getByRole("tab", { name: /^paused\b/i }).click();
  await expect(page.getByRole("tab", { name: /^paused\b/i })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expectReadableFilter(page.getByRole("tab", { name: /^paused\b/i }));
  await capture(page, info, "tasks");

  const connectionsNavigation = await openSidebar(page);
  await connectionsNavigation.getByRole("link", { name: "Connections", exact: true }).click();
  await expect(page).toHaveURL(/\/apps$/);
  await confirmSidebarState();
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Connections", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Connections", exact: true }),
  ).toBeVisible();
  await page.getByPlaceholder("Search connections").fill("Gmail");
  await page.getByRole("link", { name: "Gmail", exact: true }).click();
  const plugin = page.getByRole("article", { name: "Gmail", exact: true });
  const permissions = plugin.getByRole("region", { name: "Permissions", exact: true });
  await expect(permissions).toBeVisible();
  await expect(
    permissions.getByRole("heading", { name: "Capabilities and permissions" }),
  ).toBeVisible();
  await expect(permissions.getByRole("heading", { name: "Read access" })).toBeVisible();
  await expect(plugin.getByRole("button", { name: "Settings", exact: true })).toBeEnabled();
  await expect(plugin.getByRole("button", { name: "Try in chat", exact: true })).toBeEnabled();
  await capture(page, info, "plugins-details");
  await plugin.getByRole("button", { name: "Back to Connections" }).click();
  await page.getByPlaceholder("Search connections").fill("");
  await capture(page, info, "plugins");

  await openSidebar(page);
  await page
    .locator("summary")
    .filter({ hasText: /^More$/ })
    .click();
  // Work remains a direct feature but is deliberately absent from sidebar and More.
  await expect(page.getByRole("link", { name: "Work", exact: true })).toHaveCount(0);
  await page.goto("/work");
  await waitForKovaHydration(page);
  await expect(page).toHaveURL(/\/work$/);
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Work", exact: true }),
  ).toBeVisible();
  await openSidebar(page);
  await expect(page.getByRole("link", { name: "Discover", exact: true })).toHaveCount(0);
  await page.goto("/discovery");
  await expect(page).toHaveURL(/\/$/u);
  await waitForKovaHydration(page);
  await expect(page.getByRole("heading", { name: "Search and discovery" })).toHaveCount(0);

  await openSidebar(page);
  await page.getByRole("button", { name: "Account menu", exact: true }).click();
  // Account controls follow the new seven-option menu, not the retired
  // standalone Subscriptions item. Billing remains reachable via Upgrade plan.
  const accountMenu = page.locator(".kova-profile-menu");
  await expect(accountMenu.getByText("Plus", { exact: true })).toBeVisible();
  for (const label of [
    "Upgrade plan",
    "Personalization",
    "Profile",
    "Settings",
    "Help",
    "Log out",
  ]) {
    await expect(accountMenu.getByRole("menuitem", { name: label, exact: true })).toBeVisible();
  }
  const help = accountMenu.getByRole("menuitem", { name: "Help", exact: true });
  // Read the item's role before activating it: a direct Help link closes the menu.
  const helpOpensSubmenu = (await help.getAttribute("aria-haspopup")) === "menu";
  await help.click();
  if (helpOpensSubmenu) {
    await page.getByRole("menuitem", { name: "Help center", exact: true }).click();
  }
  await expect(page).toHaveURL(/\/help$/);
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Help Center", level: 1, exact: true }),
  ).toBeVisible();
  const searchHelp = page.getByRole("searchbox", { name: "Search help", exact: true });
  await searchHelp.fill("cancel subscription");
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Search results", exact: true }),
  ).toBeVisible();
  await capture(page, info, "help-search");
  await page.getByLabel("Message", { exact: false }).fill("Synthetic review draft; do not submit.");
  await expect(page.getByLabel("Message", { exact: false })).toHaveValue(
    "Synthetic review draft; do not submit.",
  );
  expect(errors).toEqual([]);
});

test("dark task filter keeps a readable selected label", async ({ page }, info) => {
  await coreFixture(page, "dark", "plus");
  await page.goto("/scheduled-tasks");
  await waitForKovaHydration(page);
  const paused = page.getByRole("tab", { name: /^paused\b/i });
  await paused.click();
  await expect(paused).toHaveAttribute("aria-selected", "true");
  await expectReadableFilter(paused);
  await capture(page, info, "task-filter-dark");
});

test("project sections and account settings remain navigable and cancel safely", async ({
  page,
}, info) => {
  // This compound journey uses the same budget as the dedicated core review lane.
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await coreFixture(page, "dark");
  await page.goto(`/projects/${reviewProject.id}`);
  await waitForKovaHydration(page);
  await expect(
    page.getByRole("main").getByRole("heading", { name: reviewProject.name, exact: true }),
  ).toBeVisible();
  for (const name of ["Chats", "Context"]) {
    await page.getByRole("tab", { name, exact: true }).click();
    await expect(page.getByRole("tabpanel")).toBeVisible();
    await expect(page.getByRole("tab", { name, exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  }
  for (const name of [
    "Project files",
    "Project images",
    "Notes",
    "Project tasks",
    "Memory",
    "Members",
    "Collaboration",
    "Settings",
    "Activity",
  ]) {
    await page.getByRole("button", { name: "More project tools", exact: true }).click();
    await page.getByRole("menuitemradio", { name, exact: true }).click();
    await expect(page.getByRole("tabpanel")).toBeVisible();
  }
  await capture(page, info, "project-workspace");
  const workspace = page.locator(".kova-app-content");
  await openSidebar(page);
  await expect(workspace).toHaveAttribute("data-sidebar", "open");
  const settings = await openCurrentSettings(page);
  for (const name of [
    "General",
    "Personalization",
    "Memory",
    "Subscriptions",
    "Usage",
    "Email",
    "Appearance",
    "Notifications",
    "Keyboard shortcuts",
    "Location",
    "Parental controls",
    "Safety & security",
    "Storage",
    "Apps",
    "Family Center",
    "Data control",
  ]) {
    await chooseSettingsSection(page, name);
    await expect(settings.getByRole("tabpanel").first()).toBeVisible();
    if (name === "Subscriptions")
      await expect(settings.getByRole("button", { name: "Manage subscription" })).toBeDisabled();
  }
  await settings.getByRole("button", { name: "Schedule deletion", exact: true }).click();
  const deletion = page.getByRole("alertdialog", { name: "Schedule account deletion?" });
  await expect(deletion).toBeVisible();
  await expect(
    deletion.getByRole("button", { name: "Schedule deletion", exact: true }),
  ).toBeDisabled();
  await capture(page, info, "account-deletion-cancel");
  await deletion.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(deletion).toBeHidden();
  await capture(page, info, "settings-data");
  const back = settings.getByRole("button", { name: "Back to settings" });
  if (await back.isVisible()) await back.click();
  const searchSettings = settings.getByRole("textbox", { name: "Search settings", exact: true });
  if (await searchSettings.isVisible()) {
    await searchSettings.fill("subscription");
    const results = settings.getByRole("group", { name: "Matching settings" });
    await expect(results.getByRole("button", { name: "Subscriptions", exact: true })).toBeVisible();
    await expect(settings.getByRole("tab", { name: "General", exact: true })).toHaveCount(1);
    await searchSettings.fill("");
  } else {
    await settings.getByRole("button", { name: "Section", exact: true }).click();
    await page
      .getByRole("combobox", { name: "Search sections", exact: true })
      .fill("Subscriptions");
    await expect(page.getByRole("option", { name: "Subscriptions", exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: "Responses", exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
  }
  const drawer = await usesSidebarDrawer(page);
  await expect(workspace).toHaveAttribute("data-sidebar", drawer ? "closed" : "open");
  await page.getByRole("button", { name: "Close settings", exact: true }).click();
  await expect(settings).toBeHidden();
  await expect(workspace).toHaveAttribute("data-sidebar", "open");
  const sidebar = await openSidebar(page);
  await sidebar
    .getByRole("navigation", { name: "KovaGPT features", exact: true })
    .getByRole("button", { name: "New chat", exact: true })
    .click();
  await expect(page).toHaveURL(/\/$/u);
  await expect(settings).toBeHidden();
  expect(errors).toEqual([]);
});
