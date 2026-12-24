import { test, expect } from "@playwright/test";
import { fixture, owner, chatA } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { chooseSettingsSection, openCurrentSettings, revealSidebar } from "./current-ui";
import {
  PUBLIC_WEBSITE_PAGES,
  PUBLIC_WEBSITE_FOOTER,
} from "../../src/lib/public-website-catalog.mjs";

test("requested: returning accounts never render the signed-out homepage", async ({ page }) => {
  await fixture(page, "dark", true);
  await page.addInitScript(() => {
    (window as unknown as { guestFlash: boolean }).guestFlash = false;
    new MutationObserver(() => {
      if (document.querySelector("#public-home-title"))
        (window as unknown as { guestFlash: boolean }).guestFlash = true;
    }).observe(document, { childList: true, subtree: true });
  });
  const response = await page.goto("/");
  expect(await response!.text()).not.toContain('id="public-home-title"');
  await waitForKovaHydration(page);
  await expect(page.getByRole("textbox", { name: "Message KovaGPT" })).toBeEnabled();
  expect(await page.evaluate(() => (window as unknown as { guestFlash: boolean }).guestFlash)).toBe(
    false,
  );
});

test("Settings opens over the current transcript and preserves the draft", async ({ page }) => {
  await fixture(page, "dark", true, true);
  await page.goto("/");
  await waitForKovaHydration(page);
  const transcript = page.locator("[data-chat-transcript]");
  await expect(transcript).toBeVisible();
  // Wide screens name the open chat for screen readers; phones use the top bar title.
  const pageHeading = page.locator("main").getByRole("heading", { level: 1 });
  await expect(pageHeading).toHaveCount(1);
  if ((page.viewportSize()?.width ?? 0) >= 1024)
    await expect(pageHeading).toHaveText("Conversation");
  else await expect(pageHeading).toHaveAttribute("data-kova-navigation-heading", "");
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  await input.fill("Keep this local draft");
  const url = page.url();
  const settings = await openCurrentSettings(page);
  await expect(settings).toHaveAttribute("role", "dialog");
  await expect(page).toHaveURL(url);
  await expect(transcript).toBeVisible();
  await settings.getByRole("button", { name: "Close settings", exact: true }).click();
  await expect(settings).toBeHidden();
  await expect(input).toHaveValue("Keep this local draft");
});

test("requested: every Settings section has room and Settings owns sidebar interaction", async ({
  page,
}, info) => {
  await fixture(page, "dark", true);
  await page.goto("/");
  const settings = await openCurrentSettings(page);
  const sidebarPreferences = () =>
    page.evaluate(() => [
      localStorage.getItem("kova-sidebar-open"),
      localStorage.getItem("kova-mobile-sidebar-open"),
    ]);
  const before = await sidebarPreferences();
  // The popup owns interaction while the desktop sidebar stays behind it.
  await expect
    .poll(() =>
      page
        .locator("#kova-primary-navigation")
        .evaluateAll((nodes) =>
          nodes.every((node) => node.closest('[aria-hidden="true"], [inert]') !== null),
        ),
    )
    .toBe(true);
  await page.keyboard.press("Control+Backslash");
  expect(await sidebarPreferences()).toEqual(before);
  await expect(settings).toHaveAttribute("data-settings-open", "true");
  await page.route("**/api/voice", (route) =>
    route.fulfill({
      json: {
        stt: true,
        conversation: false,
        voices: [{ id: "fixture-voice", label: "Fixture voice", available: true }],
        defaultVoiceId: "fixture-voice",
      },
    }),
  );
  for (const section of [
    "Profile",
    "Appearance",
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
  ]) {
    await chooseSettingsSection(page, section);
    const geometry = await settings.evaluate((node) => ({
      width: node.clientWidth,
      scroll: node.scrollWidth,
      overflow: Array.from(node.querySelectorAll("*"))
        .filter(
          (item) => item.getBoundingClientRect().right > node.getBoundingClientRect().right + 1,
        )
        .map((item) => ({
          tag: item.tagName,
          className: item.className,
          text: item.textContent?.slice(0, 70),
        }))
        .slice(-12),
    }));
    expect(geometry.scroll, `${section}: ${JSON.stringify(geometry)}`).toBeLessThanOrEqual(
      geometry.width + 1,
    );
    const panel = settings.getByRole("tabpanel").first();
    const panelOverflow = await panel.evaluate((node) => node.scrollWidth - node.clientWidth);
    expect(panelOverflow, `${section} horizontal overflow`).toBeLessThanOrEqual(1);
    if (section === "Live Voice") {
      await expect(settings.getByLabel("Reply voice")).toHaveValue("fixture-voice");
      await expect(settings.getByRole("status").filter({ hasText: "Dictation" })).toContainText(
        "Configured",
      );
      await page.screenshot({
        path: info.outputPath("settings-responses.png"),
        animations: "disabled",
      });
    }
  }
  await page.screenshot({
    path: info.outputPath("settings-subscriptions.png"),
    animations: "disabled",
  });
  await settings.getByRole("button", { name: "Close settings", exact: true }).click();
  await expect(settings).toBeHidden();
});

test("requested: account Upgrade shows plans before checkout", async ({ page }) => {
  await fixture(page, "dark", true);
  await page.goto("/");
  await waitForKovaHydration(page);
  const sidebar = await revealSidebar(page);
  await sidebar.getByRole("button", { name: "Account menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Upgrade plan", exact: true }).click();
  await expect(page).toHaveURL(/\/pricing$/);
  await page.getByRole("button", { name: "Upgrade to Plus", exact: true }).click();
  await expect(page).toHaveURL(/\/subscribe\?plan=plus_monthly$/);
  await expect(page.getByRole("heading", { name: "Opening checkout…", exact: true })).toBeVisible();
  await expect(page.locator(".kova-settings-dialog")).toHaveCount(0);
});

test("requested: Share confirms only a copied public view-only snapshot; Activity uses real chat content", async ({
  page,
}, info) => {
  await fixture(page, "dark", true, true);
  await page.addInitScript(
    ({ owner, chatA }) => {
      const key = `nova-gpt-conversations-v3:user:${owner}`;
      const chats = JSON.parse(localStorage.getItem(key)!);
      const chat = chats.find((item: { id: string }) => item.id === chatA);
      chat.messages[0].attachments = [
        { kind: "text_file", name: "Actual-input.txt", content: "Actual input" },
      ];
      chat.messages[1].content = "Here is the output.\n\n```js\nconst actual = true;\n```";
      localStorage.setItem(key, JSON.stringify(chats));
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: async () => {} },
      });
    },
    { owner, chatA },
  );
  const shares: unknown[] = [];
  await page.route("**/api/chat-share", async (route) => {
    shares.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        id: "share-fixture",
        path: `/share/${"a".repeat(64)}`,
        expiresAt: "2026-12-05T00:00:00Z",
      },
    });
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  const header = page.getByLabel("Conversation actions", { exact: true }).filter({ visible: true });
  await expect(header.getByRole("button")).toHaveCount(2);
  await expect(header.locator("xpath=ancestor::header")).toHaveCSS("border-bottom-width", "0px");
  const pane = page.locator(".spec400-conversation-pane");
  const dock = pane.locator(".spec400-composer-dock");
  await expect
    .poll(() => pane.evaluate((node) => getComputedStyle(node, "::before").backgroundImage))
    .toContain("linear-gradient");
  const fade = await dock.evaluate((node) => {
    const style = getComputedStyle(node, "::before");
    return {
      background: style.backgroundImage,
      pointerEvents: style.pointerEvents,
      height: style.height,
      enabled:
        matchMedia("(height > 500px) and (forced-colors: none)").matches &&
        !node.closest('[data-keyboard-open="true"]'),
    };
  });
  if (fade.enabled) {
    expect(fade.background).toContain("linear-gradient");
    expect(fade.height).toBe("12px");
    expect(fade.pointerEvents).toBe("none");
  } else {
    expect(fade.background).toBe("none");
  }
  // Measure both edges in one frame while mobile viewport changes settle.
  await expect
    .poll(() =>
      pane.evaluate((node) => {
        const transcript = node.querySelector("[data-chat-transcript]")!.getBoundingClientRect();
        const dock = node.querySelector(".spec400-composer-dock")!.getBoundingClientRect();
        const editor = node.querySelector(".spec400-composer-dock .spec400-chat-input")!;
        return {
          flush: Math.abs(transcript.bottom - dock.top) < 0.5,
          clear: editor.getBoundingClientRect().top >= dock.top,
        };
      }),
    )
    .toEqual({ flush: true, clear: true });
  await header.getByRole("button", { name: "Activity", exact: true }).click();
  const activity = page.locator(".kova-conversation-outputs");
  await expect(activity.getByRole("button", { name: "Outputs", exact: true })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  const inputs = activity.getByRole("region", { name: "Inputs", exact: true });
  const inputsToggle = inputs.getByRole("button", { name: "Inputs", exact: true });
  await expect(inputsToggle).toHaveAttribute("aria-expanded", "true");
  for (const name of ["Sources", "Progress"]) {
    await expect(activity.getByRole("button", { name, exact: true })).toHaveCount(0);
    await expect(activity.getByRole("region", { name, exact: true })).toHaveCount(0);
  }
  for (const name of ["Create an output", "Add source"]) {
    await expect(activity.getByRole("button", { name, exact: true })).toHaveCount(0);
  }
  await expect(inputs).toContainText("Actual-input.txt");
  const row = inputs.getByRole("button", { name: /Actual-input\.txt/ });
  await inputsToggle.click();
  await expect(inputsToggle).toHaveAttribute("aria-expanded", "false");
  await expect(row).toBeHidden();
  await inputsToggle.click();
  await expect(inputsToggle).toHaveAttribute("aria-expanded", "true");
  await expect(row).toBeVisible();
  await expect(activity.getByRole("region", { name: "Outputs", exact: true })).not.toContainText(
    "Actual-input.txt",
  );
  await expect(row).toHaveCSS("border-radius", "12px");
  const coarse = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
  await expect(row).toHaveCSS("min-height", coarse ? "44px" : "32px");
  await expect(activity.getByRole("region", { name: "Cloud browser", exact: true })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("chat-activity.png"), animations: "disabled" });
  await page.keyboard.press("Escape");
  await header.getByRole("button", { name: "Share chat", exact: true }).click();
  await expect(page.getByText("Public link copied", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Copy public link" })).toHaveCount(0);
  expect(shares).toHaveLength(1);
  expect(JSON.stringify(shares[0])).not.toContain("Actual input");
  await page.screenshot({ path: info.outputPath("chat-share.png"), animations: "disabled" });
});

for (const path of [
  "/company",
  "/overview",
  "/about",
  "/features/chat",
  "/help/billing",
  "/terms",
  "/privacy",
  "/refund",
]) {
  test(`requested: public articles and legal pages retain approved footer navigation: ${path}`, async ({
    page,
  }, info) => {
    await fixture(page, "dark", false);
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      path,
    ).toBe(true);
    // The approved footer removes the global directory and keeps its six
    // canonical link groups, with independently operable mobile accordions.
    const footer = page.getByRole("contentinfo");
    await expect(footer).toBeVisible();
    await expect(page.locator(".kova-footer-directory")).toHaveCount(0);
    await expect(footer.getByText("Explore all pages", { exact: true })).toHaveCount(0);
    const navigation = footer.getByRole("navigation", { name: "Footer navigation", exact: true });
    const groups = navigation.locator(":scope > div");
    await expect(groups).toHaveCount(PUBLIC_WEBSITE_FOOTER.length);
    for (const [index, expected] of PUBLIC_WEBSITE_FOOTER.entries()) {
      const group = groups.nth(index);
      const toggle = group.getByRole("button", { name: expected.label, exact: true });
      const collapsible = await toggle.isVisible();
      if (collapsible) {
        await toggle.click();
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
      }
      const links = group.getByRole("link");
      await expect(links).toHaveText(expected.links.map((item) => item.label));
      expect(
        await links.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href"))),
      ).toEqual(expected.links.map((item) => item.to));
      await expect(links.first()).toBeVisible();
      await expect(links.last()).toBeVisible();
      if (collapsible) {
        await toggle.click();
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await expect(links.first()).toBeHidden();
      }
    }
    if (path === "/company")
      await page.screenshot({
        path: info.outputPath("public-company.png"),
        animations: "disabled",
      });
    const legalToggle = navigation.getByRole("button", { name: "Security and legal", exact: true });
    if (await legalToggle.isVisible()) await legalToggle.click();
    await navigation.getByRole("link", { name: "Privacy", exact: true }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Privacy Policy", exact: true }),
    ).toBeVisible();
  });
}

test("requested: every published catalog route renders its actual content and shared footer", async ({
  request,
  page,
}) => {
  test.skip(page.viewportSize()!.width < 1024, "HTTP content is viewport-independent");
  test.setTimeout(90000);
  for (let index = 0; index < PUBLIC_WEBSITE_PAGES.length; index += 5) {
    await Promise.all(
      PUBLIC_WEBSITE_PAGES.slice(index, index + 5).map(async (item) => {
        const response = await request.get(item.path);
        expect(response.status(), item.path).toBe(200);
        const html = await response.text();
        expect(html, item.path).toContain('class="kova-public-footer"');
        expect(html, item.path).toContain('aria-label="Footer navigation"');
        expect(html, item.path).not.toContain('class="kova-footer-directory"');
        if (item.path === "/pricing") {
          expect(html, item.path).toContain("data-billing-page");
          expect(html, item.path).toContain("Upgrade your plan");
        }
        expect(html, item.path).toContain('id="main-content"');
      }),
    );
  }
});
