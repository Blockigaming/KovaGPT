import { test, expect } from "@playwright/test";
import { fixture, owner, chatA, planUsageFixture } from "./actual-app-fixture";
import { resolveFixtureFunctionName } from "./server-function-fixture";
import { waitForKovaHydration } from "./hydration";
import { composerResourceTrigger, usesSidebarDrawer } from "./current-ui";
import { CHAT_USAGE_WINDOWS } from "../../src/lib/plan-usage-policy.mjs";

test("a signed-out visitor must choose login or signup", async ({ page }) => {
  await fixture(page, "dark", false);
  await page.goto("/");
  await waitForKovaHydration(page);
  await expect(
    page.getByRole("button", { name: "Continue with email", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Create an account", exact: true })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Message KovaGPT", exact: true })).toHaveCount(0);
});
test("Free has a blue Thinking toggle and Voice switches to Send in a quiet composer", async ({
  page,
}) => {
  await fixture(page, "dark", true);
  await page.goto("/");
  await waitForKovaHydration(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  await expect(input).toBeEnabled();
  await expect(input).toHaveCSS("font-family", /ui-sans-serif|system-ui|Arial|IBM Plex Sans/);

  const thinking = page.getByRole("button", { name: "Thinking", exact: true });
  await expect(thinking).toHaveAttribute("aria-pressed", "false");
  await thinking.click();
  await expect(thinking).toHaveAttribute("aria-pressed", "true");
  await expect(thinking).toHaveCSS("color", "rgb(59, 130, 246)");
  await expect(thinking.locator("svg")).toHaveCSS("color", "rgb(59, 130, 246)");
  await thinking.click();
  await expect(thinking).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("voice-button")).toBeVisible();
  await expect(page.getByTestId("send-button")).toBeHidden();
  await input.fill("A draft ready for review");
  await expect(page.getByTestId("send-button")).toBeVisible();
  await expect(page.getByTestId("voice-button")).toBeHidden();
  await expect(input).toHaveCSS("outline-style", "none");
  const files = await composerResourceTrigger(page, "Files");
  await expect(files).toBeVisible();
  await files.click();
  await expect(page.getByRole("dialog", { name: "Choose files", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await input.fill("");
  await expect(page.getByTestId("voice-button")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({
    path: `artifacts/ui-finish-${test.info().project.name}-composer.png`,
    fullPage: true,
  });
});
test("sidebar resizes, customizes, scrolls and matches account popup insets", async ({ page }) => {
  test.skip(await usesSidebarDrawer(page), "Desktop resize control");
  await fixture(page, "dark", true, false, "free", { preserveStorageOnReload: true });
  await page.goto("/");
  await waitForKovaHydration(page);
  const expand = page.getByRole("button", { name: "Expand sidebar", exact: true });
  if (await expand.isVisible()) await expand.click();
  const sidebar = page.locator("#kova-primary-navigation");
  const edge = page.getByRole("separator", { name: "Resize sidebar" });
  await edge.focus();
  await edge.press("ArrowRight");
  await expect(edge).toHaveAttribute("aria-valuenow", "290");
  // The ARIA value changes before the sidebar's width transition finishes.
  await expect(sidebar).toHaveCSS("width", "290px");
  await edge.hover({ position: { x: 4, y: 80 } });
  const box = await edge.boundingBox();
  await page.mouse.down();
  await page.mouse.move(box!.x + 64, box!.y + 80);
  await page.mouse.up();
  await expect(edge).toHaveAttribute("aria-valuenow", "350");
  await expect(sidebar).toHaveCSS("width", "350px");
  await sidebar.getByText("More", { exact: true }).click();
  await sidebar.getByRole("button", { name: "Customize sidebar", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Customize sidebar" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Search position").selectOption("navigation");
  await expect(dialog.getByRole("switch", { name: "Images", exact: true })).toHaveCount(0);
  await dialog.getByRole("switch", { name: "Projects", exact: true }).click();
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await expect(sidebar.getByRole("link", { name: "Images", exact: true })).toHaveCount(0);
  await expect(sidebar.getByRole("link", { name: "Projects", exact: true })).toHaveCount(0);
  await expect(sidebar.getByRole("button", { name: "Search chats", exact: true })).toBeVisible();
  await expect(sidebar.getByRole("link", { name: "Work", exact: true })).toHaveCount(0);
  const trigger = sidebar.getByRole("button", { name: "Account menu" });
  const a = await trigger.boundingBox();
  await trigger.click();
  const menu = page.locator(".kova-profile-menu");
  await expect(menu).toBeVisible();
  const b = await menu.boundingBox();
  // The account popup stays within the sidebar account row.
  const viewport = page.viewportSize()!;
  expect(b!.width).toBeGreaterThanOrEqual(Math.min(a!.width, viewport.width - 24) - 2);
  expect(b!.width).toBeLessThanOrEqual(a!.width + 1);
  expect(b!.x).toBeGreaterThanOrEqual(0);
  expect(b!.x + b!.width).toBeLessThanOrEqual(viewport.width + 1);
});
test("desktop profile Help opens beside the sidebar at the account menu height", async ({
  page,
}) => {
  test.skip(await usesSidebarDrawer(page), "Desktop submenu");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await fixture(page, "dark", true);
  await page.goto("/");
  await waitForKovaHydration(page);
  const expand = page.getByRole("button", { name: "Expand sidebar", exact: true });
  if (await expand.isVisible()) await expand.click();
  const sidebar = page.locator("#kova-primary-navigation");
  await sidebar.getByRole("button", { name: "Account menu", exact: true }).click();
  const account = page.locator(".kova-profile-menu");
  const help = account.getByRole("menuitem", { name: "Help", exact: true });
  await help.click();
  const submenu = page.getByRole("menu", { name: "Help", exact: true });
  await expect(submenu.getByRole("menuitem")).toHaveCount(8);
  await expect
    .poll(async () => {
      const parent = (await account.boundingBox())!;
      const flyout = (await submenu.boundingBox())!;
      return Math.abs(parent.height - flyout.height);
    })
    .toBeLessThanOrEqual(1);
  const parent = (await account.boundingBox())!;
  const flyout = (await submenu.boundingBox())!;
  const edge = (await sidebar.boundingBox())!;
  const button = (await help.boundingBox())!;
  const idealTop = button.y + (button.height - flyout.height) / 2;
  const clampedTop = Math.max(
    8,
    Math.min(idealTop, page.viewportSize()!.height - 8 - flyout.height),
  );
  expect(flyout.x).toBeGreaterThanOrEqual(Math.max(parent.x + parent.width, edge.x + edge.width));
  expect(Math.abs(clampedTop - flyout.y)).toBeLessThanOrEqual(2);
  await submenu.getByRole("menuitem", { name: "Release notes" }).click();
  await expect(page).toHaveURL(/\/changelog$/);
});

for (const tier of ["free", "plus", "pro"] as const)
  test(`${tier} settings display percentages from metered API cost`, async ({ page }) => {
    await fixture(page, "dark", true, false, tier);
    const windows = planUsageFixture(tier).windows.map((window) => ({
      ...window,
      regularUsed: Math.floor(window.regularLimit / 2),
      thinkingUsed: Math.floor(window.thinkingLimit / 5),
      ...(tier === "free" && window.id === "five_hour"
        ? { fixedWindow: true as const, costPercentUsed: 3 }
        : { costPercentUsed: 10 }),
    }));
    const usage = { tier, windows, images: 2, uploads: 1 };
    await page.route("**/_serverFn/**", (route) => {
      const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
      if (!resolveFixtureFunctionName(id)?.startsWith("getMyPlanUsage_")) return route.fallback();
      return route.fulfill({ json: { result: usage, context: {} } });
    });
    for (const section of ["usage", "billing"]) {
      await page.goto(`/settings/${section}`);
      await waitForKovaHydration(page);
      await expect(page.getByRole("progressbar")).toHaveCount(windows.length);
      for (const { id, costPercentUsed, fixedWindow } of windows) {
        const bar = page.getByRole("progressbar", {
          name: `${CHAT_USAGE_WINDOWS[id]} chat usage`,
          exact: true,
        });
        await expect(bar).toHaveAttribute("aria-valuemax", "100");
        await expect(bar).toHaveAttribute("aria-valuenow", String(costPercentUsed));
        if (id === "five_hour") {
          const row = page.locator(".kova-plan-usage-row").filter({ has: bar });
          await expect(
            row.getByText(fixedWindow ? /^Resets / : /^Next hourly refresh /),
          ).toBeVisible();
        }
      }
      await expect(page.locator(".kova-plan-usage")).not.toContainText(
        /Today’s images|Some chat usage data|Usage percentages are estimates/,
      );
    }
    await page.screenshot({
      path: `artifacts/ui-finish-${test.info().project.name}-${tier}-usage.png`,
      fullPage: true,
    });
  });
test("old Images links open chat and image creation stays in the composer", async ({ page }) => {
  await fixture(page, "dark", true, false, "plus");
  await page.goto("/images");
  await waitForKovaHydration(page);
  await expect.poll(() => new URL(page.url()).pathname).toBe("/");
  await expect(page.locator('a[href="/images"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  await page.getByRole("button", { name: "Create an image", exact: true }).click();
  const prompt = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  await prompt.fill("Paint a winter lake");
  await expect(prompt).toHaveValue("Paint a winter lake");
  await expect.poll(() => new URL(page.url()).pathname).toBe("/");
});
test("Share copies a real link and reports clipboard errors without false success", async ({
  page,
}) => {
  await fixture(page, "dark", true, true);
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async () => {
          throw new Error("Clipboard blocked");
        },
      },
    }),
  );
  const token = "a".repeat(64);
  let creates = 0;
  await page.route("**/api/chat-share", (route) => {
    if (route.request().method() === "POST") creates++;
    return route.fulfill({
      json: {
        id: "33333333-3333-4333-8333-333333333333",
        path: `/share/${token}`,
        expiresAt: "2026-12-01T00:00:00Z",
      },
    });
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  await page.getByRole("button", { name: "Share chat", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Copy public link" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Share link" })).toHaveValue(
    new URL(`/share/${token}`, page.url()).href,
  );
  await expect(dialog.getByRole("alert")).toHaveText(
    "Copy failed. Select the link below to copy it manually.",
  );
  await expect(
    page.getByRole("dialog", { name: "Public view-only link copied", exact: true }),
  ).toHaveCount(0);
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          (window as Window & { copiedShareLink?: string }).copiedShareLink = value;
        },
      },
    }),
  );
  await dialog.getByRole("button", { name: "Copy link", exact: true }).click();
  await expect(page.getByText("Public link copied", { exact: true })).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(
    await page.evaluate(() => (window as Window & { copiedShareLink?: string }).copiedShareLink),
  ).toBe(new URL(`/share/${token}`, page.url()).href);
  expect(creates).toBe(1);
});

for (const [tier, maxIndex, highest] of [
  ["plus", 4, "Max"],
  ["pro", 5, "Ultra"],
] as const)
  test(`${tier} exposes exactly its additional model levels`, async ({ page }) => {
    await fixture(page, "dark", true, false, tier);
    await page.goto("/");
    await waitForKovaHydration(page);
    await page.getByTestId("model-selector-trigger").click();
    const slider = page.getByRole("slider", { name: "Response effort", exact: true });
    await expect(slider).toHaveAttribute("max", String(maxIndex));
    await slider.press("End");
    await expect(slider).toHaveAttribute("aria-valuetext", highest);
    await expect(page.getByTestId("thinking-toggle")).toHaveCount(0);
  });
test("appearance changes save and survive a reload", async ({ page }) => {
  await fixture(page, "dark", true, false, "free", { preserveStorageOnReload: true });
  await page.goto("/settings/appearance");
  await waitForKovaHydration(page);
  await page.getByRole("combobox", { name: "Density", exact: true }).click();
  await page.getByRole("option", { name: "Compact", exact: true }).click();
  await page.getByRole("combobox", { name: "Theme", exact: true }).click();
  await page.getByRole("option", { name: "Light", exact: true }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.reload();
  await waitForKovaHydration(page);
  // Settings deep links are consumed when opening the modal. A full reload
  // restores the workspace, so reopen the section to inspect saved preferences.
  await expect(page.getByRole("dialog", { name: "Settings", exact: true })).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.goto("/settings/appearance");
  await waitForKovaHydration(page);
  await expect(page.getByRole("combobox", { name: "Density", exact: true })).toHaveText("Compact");
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.getByRole("button", { name: "Reset appearance", exact: true }).click();
  await expect(page.getByText("Appearance reset to defaults.", { exact: true })).toBeVisible();
});

test("the conversation checklist collects sources, outputs and real browser metadata", async ({
  page,
}) => {
  await fixture(page, "dark", true, true, "pro");
  await page.addInitScript(
    ({ owner, chatA }) => {
      const key = `nova-gpt-conversations-v3:user:${owner}`;
      const chats = JSON.parse(localStorage.getItem(key)!);
      const chat = chats.find((row: { id: string }) => row.id === chatA);
      chat.title = "YouTube research · example";
      chat.messages[0].content =
        "Use YouTube to plan a short video edit. Use my notes and draft two outputs.";
      chat.messages[0].attachments = [
        { kind: "text_file", name: "Video brief.txt", content: "Make a short editing tutorial." },
        {
          kind: "text_file",
          name: "Shot list.txt",
          content: "Opening shot, screen capture, final cut.",
        },
      ];
      chat.messages[1].content =
        "I prepared an editing checklist and a shot schedule.\n\n```kova-docx\n# Editing checklist\nTrim the opening and add captions.\n```\n\n```kova-xlsx\n# Shot schedule\n| Shot | Duration |\n| --- | --- |\n| Intro | 5 seconds |\n```";
      chat.messages[1].sources = [
        { title: "Example reference", url: "https://example.com/reference", domain: "example.com" },
      ];
      chat.messages[1].memorySources = {
        ownerId: owner,
        sources: [{ kind: "chat_memory", id: "11111111-1111-4111-8111-111111111111" }],
      };
      chat.messages[1].activities = [
        ["github_read", "Checked the project repository"],
        ["supabase_query", "Looked up the project record"],
        ["firecrawl_scrape", "Read the reference page"],
        ["library_search", "Found the editing template"],
        ["read_file", "Reviewed the video brief"],
      ].map(([tool, label]) => ({ tool, label, status: "done" }));
      localStorage.setItem(key, JSON.stringify(chats));
      const originalFetch = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (!url.endsWith("/api/chat")) return originalFetch(input, init);
        return new Response(
          new ReadableStream({
            start(controller) {
              const delta = {
                kind: "activity",
                tool: "browser_interact",
                label: "Browsing YouTube",
                status: "running",
                browser: {
                  sessionId: "d840146b-ab21-4a1a-8c68-9621ea1e11f2",
                  tabCount: 1,
                  observedAt: Date.now(),
                  url: "https://www.youtube.com/",
                  previewPath: "/api/browser/preview/d840146b-ab21-4a1a-8c68-9621ea1e11f2",
                },
              };
              const frame = `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: { content: "YouTube is open in Cloud Browser. This chat uses sample files and outputs." } }] })}\n\n`;
              controller.enqueue(new TextEncoder().encode(frame));
              init?.signal?.addEventListener(
                "abort",
                () => controller.error(new DOMException("Aborted", "AbortError")),
                { once: true },
              );
            },
          }),
          { status: 200, headers: { "Content-Type": "text/event-stream" } },
        );
      };
    },
    { owner, chatA },
  );
  const browserCommands: string[] = [];
  const frameImage = (await page.screenshot({ type: "jpeg" })).toString("base64");
  await page.route("**/api/browser/preview/d840146b-ab21-4a1a-8c68-9621ea1e11f2", (route) => {
    if (route.request().method() === "POST") {
      const action = route.request().postDataJSON();
      browserCommands.push(action.kind);
      return route.fulfill({
        json: {
          frame:
            action.kind === "release"
              ? null
              : {
                  id: "75361397-312d-4be8-8123-9f6de919b17a",
                  jpeg: frameImage,
                  width: action.width ?? 840,
                  height: action.height ?? 540,
                },
        },
      });
    }
    return route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240" viewBox="0 0 400 240">
        <rect width="400" height="240" fill="#0f0f0f"/>
        <rect x="16" y="17" width="35" height="24" rx="7" fill="#ff0033"/>
        <path fill="#fff" d="M30 23l12 6-12 6z"/>
        <text x="58" y="36" fill="#fff" font-family="sans-serif" font-size="22" font-weight="bold">YouTube</text>
        <rect x="172" y="17" width="211" height="24" rx="12" fill="#282828"/>
        <text x="185" y="33" fill="#aaa" font-family="sans-serif" font-size="12">Search</text>
        <rect x="16" y="61" width="171" height="83" rx="8" fill="#35476f"/>
        <rect x="202" y="61" width="181" height="83" rx="8" fill="#812c49"/>
        <path d="M85 83l31 19-31 20zM277 83l31 19-31 20z" fill="#fff"/>
        <text x="16" y="164" fill="#fff" font-family="sans-serif" font-size="14">Editing basics</text>
        <text x="202" y="164" fill="#fff" font-family="sans-serif" font-size="14">Short-form video tips</text>
        <path d="M16 188h171v37H16zM202 188h181v37H202z" fill="#272727"/>
      </svg>`,
    });
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  await page
    .getByRole("textbox", { name: "Message KovaGPT", exact: true })
    .fill("Open YouTube in Cloud Browser.");
  await page.getByTestId("send-button").click();
  await expect(
    page.getByText("YouTube is open in Cloud Browser. This chat uses sample files and outputs.", {
      exact: true,
    }),
  ).toBeVisible();
  const previewRequest = page.waitForRequest(
    "**/api/browser/preview/d840146b-ab21-4a1a-8c68-9621ea1e11f2",
  );
  await page.getByRole("button", { name: "Activity", exact: true }).click();
  expect((await previewRequest).headers()["x-kova-owner"]).toBe(owner);
  const panel = page.locator(".kova-conversation-outputs");
  const [outputs, inputs, sources] = ["Outputs", "Inputs", "Sources"].map((name) =>
    panel.getByRole("region", { name, exact: true }),
  );
  const sections = [
    {
      name: "Outputs",
      region: outputs,
      row: outputs.getByRole("button", { name: /Editing checklist/ }),
    },
    {
      name: "Inputs",
      region: inputs,
      row: inputs.getByRole("button", { name: /Video brief.txt/ }),
    },
    {
      name: "Sources",
      region: sources,
      row: sources.getByRole("button", { name: /Open browser activity/ }),
    },
  ];
  for (const { name, region, row } of sections) {
    const toggle = region.getByRole("button", { name, exact: true });
    const arrow = toggle.locator(".kova-activity-chevron");
    if (await page.evaluate(() => matchMedia("(hover: hover)").matches)) {
      await toggle.hover();
    }
    await expect(arrow).toHaveCSS("opacity", "1");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const controlledId = await toggle.getAttribute("aria-controls");
    await expect(region.locator(`[id="${controlledId}"]`)).toBeVisible();
    await arrow.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(row).toBeHidden();
    for (const other of sections.filter((entry) => entry.name !== name)) {
      await expect(other.row).toBeVisible();
    }
    await expect(arrow).toHaveCSS("opacity", "1");
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(row).toBeVisible();
  }
  for (const name of [
    "GitHub",
    "Supabase",
    "Firecrawl",
    "Library",
    "Files",
    "Web search",
    "Memory",
  ])
    await expect(panel.getByText(name, { exact: true })).toBeVisible();
  const browser = panel
    .getByRole("region", { name: "Sources", exact: true })
    .getByRole("group", { name: "Cloud browser", exact: true });
  await expect(browser).toContainText("Active");
  await expect(browser).toContainText("www.youtube.com");
  await expect(browser).toContainText("1 tab");
  await expect(panel.getByRole("button", { name: /Editing checklist/ })).toBeVisible();
  await expect(panel.getByRole("button", { name: /Shot schedule/ })).toBeVisible();
  await expect(inputs.getByText("Video brief.txt", { exact: true })).toBeVisible();
  await expect(inputs.getByText("Shot list.txt", { exact: true })).toBeVisible();
  await expect(sources.getByText("Shot list.txt", { exact: true })).toHaveCount(0);
  const preview = browser.getByRole("img", { name: "Current cloud browser preview" });
  await expect(preview).toBeVisible();
  await expect(preview).toHaveAttribute("src", /^blob:/);
  await expect
    .poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBe(400);
  if (await page.evaluate(() => matchMedia("(hover: hover)").matches)) {
    await panel.getByText("Browsing YouTube", { exact: true }).click();
    await sources.getByRole("button", { name: "Sources", exact: true }).hover();
  }
  await page.screenshot({
    path: `artifacts/ui-finish-${test.info().project.name}-checklist.png`,
    fullPage: true,
  });
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: viewport.width, height: 470 });
  const scrollBody = await panel.evaluateHandle((element) => {
    for (let parent: HTMLElement | null = element; parent; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflowY === "auto") return parent;
    }
    throw new Error("Activity has no scroll container");
  });
  await expect
    .poll(() => scrollBody.evaluate((body) => body.scrollHeight - body.clientHeight))
    .toBeGreaterThan(0);
  await scrollBody.evaluate((body) => (body.scrollTop = 0));
  await expect.poll(() => scrollBody.evaluate((body) => body.scrollTop)).toBe(0);
  const scrollBounds = await scrollBody.asElement().boundingBox();
  expect(scrollBounds).not.toBeNull();
  await page.mouse.move(
    scrollBounds!.x + scrollBounds!.width / 2,
    scrollBounds!.y + scrollBounds!.height / 2,
  );
  // Wrapped source rows change the distance to Memory on narrow screens.
  const memory = panel.getByText("Memory", { exact: true });
  const target = await memory.boundingBox();
  expect(target).not.toBeNull();
  const delta = target!.y + target!.height / 2 - (scrollBounds!.y + scrollBounds!.height / 2);
  await page.mouse.wheel(0, Math.max(1, Math.ceil(delta)));
  await expect.poll(() => scrollBody.evaluate((body) => body.scrollTop)).toBeGreaterThan(0);
  await expect(memory).toBeInViewport();
  await page.setViewportSize(viewport);
  const main = page.locator(".kova-chat-main");
  const shell = page.locator(".kova-assistant");
  const activity = page.getByRole("button", { name: "Activity", exact: true });
  const mainBefore = await main.boundingBox();
  expect(mainBefore).not.toBeNull();
  await browser.getByRole("button", { name: /Open browser activity/ }).click();
  const workspace = page.getByRole("dialog", { name: "Cloud browser", exact: true });
  await expect(workspace.getByRole("img", { name: "Current cloud browser preview" })).toBeVisible();

  // Desktop docks beside the reflowed conversation. Compact and expanded
  // surfaces cover the shell, not the old conversation-only overlay.
  async function expectWorkspaceLayout(fullScreen: boolean) {
    await expect
      .poll(async () => {
        const [bounds, conversation, app] = await Promise.all([
          workspace.boundingBox(),
          main.boundingBox(),
          shell.boundingBox(),
        ]);
        if (!bounds || !conversation || !app) return Number.POSITIVE_INFINITY;
        const left = fullScreen ? app.x : conversation.x + conversation.width + 1;
        return Math.max(
          Math.abs(bounds.x - left),
          Math.abs(bounds.x + bounds.width - app.x - app.width),
          Math.abs(bounds.y - app.y),
          Math.abs(bounds.y + bounds.height - app.y - app.height),
        );
      })
      .toBeLessThan(0.5);
    await expect
      .poll(() => main.evaluate((element: HTMLElement) => element.inert))
      .toBe(fullScreen);
  }

  const docked = viewport.width >= 1024;
  await expectWorkspaceLayout(!docked);
  if (docked) {
    const reflowed = (await main.boundingBox())!;
    expect(reflowed.width).toBeLessThan(mainBefore!.width);
    expect(reflowed.width).toBeGreaterThanOrEqual(Math.min(320, viewport.width * 0.4) - 0.5);
    await workspace.getByRole("button", { name: "Expand browser panel", exact: true }).click();
    await expectWorkspaceLayout(true);
    await workspace.getByRole("button", { name: "Restore browser panel", exact: true }).click();
    await expectWorkspaceLayout(false);
  } else {
    const bounds = (await workspace.boundingBox())!;
    expect(bounds.x).toBeCloseTo(0, 0);
    expect(bounds.y).toBeCloseTo(0, 0);
    expect(bounds.width).toBeCloseTo(viewport.width, 0);
    expect(bounds.height).toBeCloseTo(viewport.height, 0);
    await expect(workspace.getByRole("button", { name: "Expand browser panel" })).toBeHidden();
  }

  await workspace.getByRole("button", { name: "Take over", exact: true }).click();
  const screen = workspace.getByRole("img", { name: "Live browser page" });
  await expect(screen).toBeVisible();
  await expect(workspace.locator(".kova-browser-navigation")).toBeVisible();
  await expectWorkspaceLayout(!docked);
  const bounds = (await workspace.boundingBox())!;
  const picture = (await screen.boundingBox())!;
  const frameBounds = (await workspace.locator(".kova-cloud-browser-viewport").boundingBox())!;
  expect(picture.x).toBeCloseTo(frameBounds.x, 0);
  expect(picture.y).toBeCloseTo(frameBounds.y, 0);
  expect(picture.width).toBeCloseTo(frameBounds.width, 0);
  expect(picture.height).toBeCloseTo(frameBounds.height, 0);
  expect(picture.x).toBeCloseTo(bounds.x, 0);
  expect(picture.width).toBeCloseTo(bounds.width, 0);
  expect(picture.y).toBeGreaterThan(bounds.y);
  expect(picture.y + picture.height).toBeLessThanOrEqual(bounds.y + bounds.height + 0.5);
  await screen.click();
  await expect.poll(() => browserCommands).toContain("click");

  // Closing an activity panel preserves its owner-held browser; ending it
  // explicitly releases the session. Both paths restore the activity opener.
  await workspace.getByRole("button", { name: "Close browser workspace", exact: true }).click();
  await expect(workspace).toBeHidden();
  await expect(activity).toBeFocused();
  expect(browserCommands).not.toContain("release");
  await activity.click();
  await browser.getByRole("button", { name: /Open browser activity/ }).click();
  await expect(workspace.getByRole("img", { name: "Current cloud browser preview" })).toBeVisible();
  await workspace.getByRole("button", { name: "Take over", exact: true }).click();
  await expect(screen).toBeVisible();
  await expect.poll(() => browserCommands.filter((kind) => kind === "takeover").length).toBe(2);
  await workspace.getByRole("button", { name: "End browser session", exact: true }).click();
  await expect.poll(() => browserCommands.filter((kind) => kind === "release").length).toBe(1);
  await expect(workspace).toBeHidden();
  await expect(activity).toBeFocused();
});

test("text fields show visible focus indicators", async ({ page }) => {
  await fixture(page, "dark", true);
  const summary = {
    text: "I prefer concise answers.",
    version: "fixture-summary-v1",
    sourceId: "11111111-1111-4111-8111-111111111111",
  };
  await page.route("**/api/memory?accountSummary=1", (route) => route.fulfill({ json: summary }));
  const darkensOnFocus = async (
    field: import("@playwright/test").Locator,
    side: "top" | "bottom" = "top",
  ) => {
    await expect(field).toBeVisible();
    const borderColor = `border-${side}-color`;
    // Settings may focus its search on open, so measure the field unfocused first.
    const idle = await field.evaluate((node, property) => {
      (node as HTMLElement).blur();
      return getComputedStyle(node).getPropertyValue(property);
    }, borderColor);
    await field.focus();
    await expect(field).toBeFocused();
    await expect
      .poll(() =>
        field.evaluate(
          (node, property) => getComputedStyle(node).getPropertyValue(property),
          borderColor,
        ),
      )
      .not.toBe(idle);
  };
  await page.goto("/memory");
  await waitForKovaHydration(page);
  const editor = page.getByRole("textbox", { name: "Edit Kova's memory", exact: true });
  await expect(editor).toHaveValue(summary.text);
  await editor.focus();
  await expect(editor).toBeFocused();
  await expect(editor).toHaveCSS("outline-style", "solid");
  await expect(editor).toHaveCSS("outline-width", "2px");
  await expect(editor).not.toHaveCSS("outline-color", "rgba(0, 0, 0, 0)");

  // Help keeps shared Input coverage on phones, where Settings search is hidden.
  await page.goto("/help");
  await waitForKovaHydration(page);
  const helpSearch = page.getByRole("searchbox", { name: "Search help", exact: true });
  await darkensOnFocus(helpSearch, "bottom");
  await expect(helpSearch).toHaveCSS("border-bottom-style", "solid");
  expect(
    await helpSearch.evaluate((node) =>
      Number.parseFloat(getComputedStyle(node).borderBottomWidth),
    ),
  ).toBeGreaterThan(0);

  await page.goto("/?settings=responses");
  await waitForKovaHydration(page);
  const settings = page.getByRole("dialog").first();
  if (await settings.getByPlaceholder("Search settings", { exact: true }).isVisible())
    await darkensOnFocus(settings.getByPlaceholder("Search settings", { exact: true }));
  await darkensOnFocus(settings.locator("textarea").first());
});

for (const size of [
  // 734 by 343 is an iPhone 15 in landscape with browser bars: the phone layout centres the list.
  { width: 734, height: 343 },
  // 844 by 390 is wider than the phone layout, so the list sits under its field and must shrink.
  { width: 844, height: 390 },
]) {
  test(`searchable pickers fit a phone turned sideways at ${size.width}x${size.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await fixture(page, "dark", true);
    await page.goto("/help");
    await waitForKovaHydration(page);
    await page.locator("#support-topic").click();
    const list = page.getByRole("listbox", { name: "Suggestions" });
    await expect(list).toBeVisible();
    const box = await list.boundingBox();
    expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(size.height);
  });
}

test("the Features chapter row shows no scrollbar strip on narrow screens", async ({ page }) => {
  // The chapter arrows move this row, so a scrollbar under the chips only added a stray strip.
  await page.setViewportSize({ width: 500, height: 900 });
  await fixture(page, "dark", true);
  await page.goto("/features");
  await waitForKovaHydration(page);
  const row = page.getByRole("group", { name: "Choose a chapter" });
  await expect(row).toBeVisible();
  const [scrollWidth, clientWidth, gap] = await row.evaluate((node) => [
    node.scrollWidth,
    node.clientWidth,
    node.offsetHeight - node.clientHeight,
  ]);
  expect(scrollWidth).toBeGreaterThan(clientWidth);
  expect(gap).toBe(0);
  await page.getByRole("button", { name: "Next chapter" }).click();
  await page.getByRole("button", { name: "Next chapter" }).click();
  await page.getByRole("button", { name: "Next chapter" }).click();
  const last = row.getByRole("button", { name: "Keep going" });
  await expect(last).toHaveAttribute("aria-pressed", "true");
  const [rowBox, lastBox] = await Promise.all([row.boundingBox(), last.boundingBox()]);
  expect(lastBox!.x + lastBox!.width).toBeLessThanOrEqual(rowBox!.x + rowBox!.width + 1);
});

test("the page highlights band keeps the page background on wide screens", async ({ page }) => {
  // Past the 1280px content width the band used to show lighter side panels.
  await page.setViewportSize({ width: 1920, height: 1000 });
  await fixture(page, "dark", true);
  await page.goto("/policies/ad-policies");
  await waitForKovaHydration(page);
  const band = page.getByRole("region", { name: "Page highlights" });
  await expect(band).toBeVisible();
  const [bandColor, pageColor] = await band.evaluate((node) => {
    const solid = (element: Element) => getComputedStyle(element).backgroundColor;
    const body = solid(document.body);
    return [solid(node), body === "rgba(0, 0, 0, 0)" ? solid(document.documentElement) : body];
  });
  expect(bandColor).toBe(pageColor);
});

test("Sites stops saying Loading when the list can't load", async ({ page }) => {
  await fixture(page, "dark", true);
  await page.route("**/api/sites**", (route) =>
    route.fulfill({ status: 500, contentType: "application/json", body: "{}" }),
  );
  await page.goto("/sites");
  await waitForKovaHydration(page);
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(page.getByText("Your Sites could not be loaded.", { exact: true })).toBeVisible();
  await expect(page.getByText("Loading Sites…", { exact: true })).toHaveCount(0);
});

test("Library search and guided help use rounded, usable fields", async ({ page }) => {
  await fixture(page, "dark", true);
  await page.goto("/library");
  await waitForKovaHydration(page);
  const search = page.getByRole("textbox", { name: "Search Library", exact: true });
  await search.fill("A file to find");
  await expect(search).toHaveValue("A file to find");
  await expect(search).toHaveCSS("outline-style", "none");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto("/help");
  await waitForKovaHydration(page);
  // The support form's Topic picker fills its row and matches the Email field's height.
  const field = async (id: string) =>
    (await page.locator(`#${id}`).boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  const topic = await field("support-topic");
  const message = await field("support-message");
  const email = await field("support-email");
  expect(Math.abs(topic.x - message.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(topic.width - message.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(topic.height - email.height)).toBeLessThanOrEqual(1);
  await page.getByText("Find a fix for your setup", { exact: true }).click();
  await page.getByLabel("Help browser", { exact: true }).selectOption("safari-iphone");
  await page.getByLabel("Help connection", { exact: true }).selectOption("offline");
  await expect(page.getByRole("list", { name: "Troubleshooting steps" })).toContainText(
    "Reconnect before sending",
  );
});
