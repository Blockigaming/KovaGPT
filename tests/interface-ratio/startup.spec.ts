import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { chatA, chatB, fixture, owner } from "../e2e/actual-app-fixture";
import { dismissMobileSidebar, openComposerAddMenu, revealSidebar } from "../e2e/current-ui";
import { waitForKovaHydration } from "../e2e/hydration";
import { functionNames } from "../e2e/server-function-fixture";

async function frame(shell: Locator) {
  const header = shell.locator(".kova-topbar:visible");
  await expect(header).toHaveCount(1);
  return {
    header: (await header.boundingBox())!,
    heading: (await shell.locator(".kova-greeting h1").boundingBox())!,
    composer: (await shell.locator(".spec400-composer").boundingBox())!,
  };
}

type HomeFrame = Awaited<ReturnType<typeof frame>>;

const appShell = (page: Page) =>
  page.evaluate(() => document.documentElement.dataset.kovaSurface === "app");

test("an in-flight analytics batch does not disrupt a narrow phone reload", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone-320", "narrow phone reload");
  await fixture(page, "dark", true, false, "plus", { preserveStorageOnReload: true });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const analyticsId = [...functionNames].find(([, name]) =>
    name.startsWith("submitOperationalEvents_"),
  )?.[0];
  expect(analyticsId).toBeDefined();
  let releaseBatch!: () => void;
  const holdBatch = new Promise<void>((resolve) => (releaseBatch = resolve));
  const analyticsRoute = `**/_serverFn/${analyticsId}`;
  await page.route(analyticsRoute, async (route) => {
    await holdBatch;
    await route.fallback();
  });
  await page.addInitScript((path) => {
    const originalFetch = window.fetch;
    window.fetch = (input, init) => {
      if (typeof input === "string" && new URL(input, location.href).pathname === path) {
        sessionStorage.setItem("analytics-keepalive", String(init?.keepalive === true));
      }
      return originalFetch(input, init);
    };
  }, `/_serverFn/${analyticsId}`);
  const historyResponse = () =>
    page.waitForResponse((response) => new URL(response.url()).pathname === "/api/chat/history");
  try {
    // Leave the analytics batch pending, but finish the fixture's initial
    // history response before tearing down the old document in WebKit.
    const [history] = await Promise.all([
      historyResponse(),
      page.waitForRequest(analyticsRoute),
      page.goto("/"),
    ]);
    expect(await history.finished()).toBeNull();
    // Inspect the original request before a new document can replace its marker.
    expect(await page.evaluate(() => sessionStorage.getItem("analytics-keepalive"))).toBe("true");
    const [reloadedHistory] = await Promise.all([
      historyResponse(),
      page.reload({ waitUntil: "load" }),
    ]);
    releaseBatch();
    expect(await reloadedHistory.finished()).toBeNull();
    await expect(page.getByRole("textbox", { name: "Message KovaGPT", exact: true })).toBeEnabled();
    expect(await page.evaluate(() => sessionStorage.getItem("analytics-keepalive"))).toBe("true");
    expect(errors).toEqual([]);
  } finally {
    releaseBatch();
  }
});

function checkOpeningLayout(
  first: HomeFrame,
  { width, height }: { width: number; height: number },
  appShell: boolean,
) {
  if (width >= 768) return;
  expect(first.composer.width).toBeCloseTo(width - 24, 0);
  void appShell;
  expect(height - first.composer.y - first.composer.height).toBeLessThanOrEqual(24);
  // The greeting sits at the middle height of the screen.
  const center = first.heading.y + first.heading.height / 2;
  // Normalize browser bounding-box floating-point noise to a thousandth of a CSS pixel.
  const centerOffset = Math.round(Math.abs(center - height / 2) * 1000) / 1000;
  expect(centerOffset).toBeLessThanOrEqual(8);
}

function compare(first: HomeFrame, next: HomeFrame, phase: string) {
  for (const surface of ["header", "composer"] as const)
    for (const edge of ["x", "y", "width", "height"] as const)
      expect(
        Math.abs(first[surface][edge] - next[surface][edge]),
        `${surface} ${edge} during ${phase}`,
      ).toBeLessThanOrEqual(2);
  expect(
    Math.abs(
      first.heading.y + first.heading.height / 2 - (next.heading.y + next.heading.height / 2),
    ),
    `greeting position during ${phase}`,
  ).toBeLessThanOrEqual(2);
}

for (const theme of ["dark", "light"] as const) {
  test(`${theme}: the server paints the phone frame without changing larger viewports`, async ({
    page,
  }, info) => {
    await fixture(page, theme, true, false, "plus");
    const pending = page.locator("[data-kova-home-startup]");
    const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
    await page.route("**/*", (route) =>
      route.request().resourceType() === "script" ? route.abort() : route.fallback(),
    );
    await page.goto("/", { waitUntil: "load" });
    await expect(page.locator("html")).toHaveAttribute("data-kova-hydration", "pending");
    await expect(input).toHaveCount(0);
    if (/^(phone|landscape)-/.test(info.project.name)) {
      await expect(pending).toBeVisible();
      await expect(pending).toHaveAttribute("inert", "");
      await page.evaluate(() => document.fonts.ready);
      checkOpeningLayout(await frame(pending), page.viewportSize()!, await appShell(page));
    } else {
      await expect(pending).toBeHidden();
      await expect(
        page.locator("dialog[data-kova-entry-pending][data-kova-auth-pending]"),
      ).toBeVisible();
    }
  });

  // Use a fresh browser profile for successful loading. A previously aborted
  // module request can persist through reload in WebKit.
  for (const tier of ["free", "plus"] as const) {
    test(`${theme} ${tier}: the home frame stays in place through account readiness and reload`, async ({
      page,
    }, info) => {
      await fixture(page, theme, true, false, tier, { preserveStorageOnReload: true });
      const viewport = page.viewportSize()!;
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const pending = page.locator("[data-kova-home-startup]");
      const ready = page.locator(".kova-assistant[data-ui='modern']:not([data-kova-home-startup])");
      const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
      const entryDialog = page.locator("dialog[data-kova-entry-pending]");
      const phone = /^(phone|landscape)-/.test(info.project.name);
      const capture = tier === "plus" && ["desktop-1440", "phone-390"].includes(info.project.name);

      for (const visit of ["first interactive load", "reload"]) {
        let release!: () => void;
        const account = new Promise<void>((resolve) => (release = resolve));
        const holdAccount = async (route: Route) => {
          await account;
          await route.fallback();
        };
        await page.route("**/auth/v1/user", holdAccount);
        let first: HomeFrame | undefined;
        try {
          // On Firefox a reload can defer DOMContentLoaded until the intercepted
          // account lookup finishes. Check the new document's hydrated shell first.
          if (visit === "reload") await page.reload({ waitUntil: "commit" });
          else await page.goto("/", { waitUntil: "commit" });
          await waitForKovaHydration(page);
          await expect(entryDialog).toHaveAttribute("open", "");
          await expect(input).toHaveCount(0);
          await expect(pending).toHaveCount(1);
          await expect(pending.locator(".spec400-composer")).toHaveCount(1);
          await expect(pending.locator(".kova-home-greeting-text")).toHaveText("Loading KovaGPT…");
          await expect(pending.getByText("Recent chats", { exact: true })).toHaveCount(0);
          await expect(entryDialog).toHaveCSS("outline-style", "none");
          if (phone) {
            await expect(pending).toBeVisible();
            await expect(entryDialog).toHaveCSS("outline-style", "none");
            await page.evaluate(() => document.fonts.ready);
            first = await frame(pending);
            checkOpeningLayout(first, viewport, await appShell(page));
          } else {
            const desktop = pending;
            await expect(desktop).toBeVisible();
            await expect(desktop.locator(".kova-greeting")).toBeVisible();
            await expect(desktop.locator(".spec400-composer")).toBeVisible();
            await expect(desktop.locator("[data-chat-transcript-loading]")).toHaveCount(0);
            await expect(desktop).toHaveAttribute("inert", "");
            const sidebar = desktop.locator(".kova-startup-sidebar");
            if (viewport.width >= 1024) {
              await expect(sidebar).toBeVisible();
              if (info.project.name === "desktop-1440") {
                const recentWork = desktop.locator("[data-kova-recent-work-loading]");
                await expect(recentWork).toBeVisible();
                await expect(recentWork.locator("button")).toHaveCount(4);
                await expect(recentWork.locator("button").first()).toBeDisabled();
                await expect(recentWork.locator("button").first()).toHaveCSS(
                  "border-top-width",
                  "1px",
                );
                await expect(desktop.locator(".kova-startup-resource-tray")).toBeVisible();
                const composer = (await desktop.locator(".spec400-composer").boundingBox())!;
                const prompt = (await desktop.locator(".kova-startup-prompt").boundingBox())!;
                expect(prompt.y - composer.y).toBeLessThanOrEqual(24);
              }
              await expect(sidebar.getByText("New chat", { exact: true })).toBeVisible();
              await expect(sidebar.getByText("Connections", { exact: true })).toBeVisible();
              await expect(sidebar.locator(".kova-loading-bar")).toHaveCount(5);
              const side = (await sidebar.boundingBox())!;
              const main = (await desktop.locator(".kova-startup-workspace").boundingBox())!;
              expect(side.width).toBeCloseTo(280, 0);
              expect(main.x).toBeGreaterThanOrEqual(side.x + side.width - 1);
              expect(main.width).toBeGreaterThan(side.width);
              expect(main.x + main.width).toBeLessThanOrEqual(viewport.width + 1);
            } else {
              await expect(sidebar).toBeHidden();
            }
          }
          if (capture && visit === "first interactive load")
            await page.screenshot({ path: info.outputPath("before-interactive.png") });
        } finally {
          release();
          if (!page.isClosed()) await page.unroute("**/auth/v1/user", holdAccount);
        }

        await page.waitForLoadState("domcontentloaded");
        await expect(input).toBeEnabled();
        await expect(pending).toHaveCount(0);
        await page.evaluate(() => document.fonts.ready);
        if (phone) await expect(input).toBeFocused();
        else await expect(input).not.toBeFocused();
        if (first) {
          const startupFrame = first;
          await expect(async () => compare(startupFrame, await frame(ready), visit)).toPass({
            timeout: 5_000,
          });
        }
        if (capture && visit === "first interactive load")
          await page.screenshot({ path: info.outputPath("ready.png") });
        await input.fill("Draft typed after startup");
        await expect(input).toHaveValue("Draft typed after startup");
        await input.fill("");
      }
      expect(errors).toEqual([]);
    });
  }
}

test("dark: recommendations and tools open from a clear phone chat", async ({ page }, info) => {
  test.skip(
    info.project.name === "desktop-1440" || info.project.name === "tablet-768",
    "phone layout",
  );
  await fixture(page, "dark", true, false, "plus");
  const timestamp = Date.now();
  const records = [chatA, chatB].map((id, index) => ({
    id,
    revision: 1,
    sync_version: index + 1,
    mutation_id: crypto.randomUUID(),
    archived: false,
    deleted_at: null,
    payload: {
      id,
      title: index ? "Second review chat" : "Composer review chat",
      mode: "instant",
      createdAt: timestamp,
      updatedAt: timestamp + index,
      messages: [
        { id: "prompt-a", role: "user", content: "Draft a release checklist." },
        { id: "answer-a", role: "assistant", content: "Review the draft before publishing." },
      ],
    },
  }));
  await page.route("**/api/chat/history**", (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const cursor = Number(new URL(route.request().url()).searchParams.get("cursor") ?? 0);
    const next = records.find((record) => record.sync_version > cursor);
    const nextCursor = next?.sync_version ?? cursor;
    return route.fulfill({
      json: {
        ownerId: owner,
        epoch: "44444444-4444-4444-8444-444444444444",
        records: next ? [next] : [],
        nextCursor,
        currentVersion: records.length,
        hasMore: nextCursor < records.length,
      },
    });
  });
  await page.goto("/", { waitUntil: "load" });
  await waitForKovaHydration(page);
  const shell = page.locator(".kova-assistant[data-ui='modern']:not([data-kova-home-startup])");
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  await expect(input).toBeEnabled();
  const homeRecommendations = shell.locator(".kova-empty-chat .spec400-recent-work");
  await expect(homeRecommendations).toBeAttached();
  await expect(homeRecommendations).toBeHidden();
  await expect(shell.locator(".kova-sidebar")).toHaveAttribute("data-state", "closed");
  await page.evaluate(() => document.fonts.ready);
  const opening = await frame(shell);
  checkOpeningLayout(opening, page.viewportSize()!, await appShell(page));
  const capture = info.project.name === "phone-390" && !process.env.KOVA_MOBILE_STATE_ENGINE;
  const menu = await openComposerAddMenu(page);
  const actions = [
    "Add photos & files",
    "Add from Library",
    "Create an image",
    "Create document",
    "Create presentation",
    "Create spreadsheet",
    "Web search",
    "Work in a project",
    "Drawing",
  ];
  await expect(menu.getByRole("button")).toHaveCount(actions.length);
  for (const name of actions)
    await expect(menu.getByRole("button", { name, exact: true })).toBeVisible();
  await menu.getByRole("button", { name: "Work in a project", exact: true }).click();
  const projectPicker = page.getByRole("dialog", { name: "Choose project", exact: true });
  await expect(projectPicker.getByRole("searchbox", { name: "Search projects" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(projectPicker).toBeHidden();
  await expect(page.getByRole("button", { name: "Attach", exact: true })).toBeFocused();
  await openComposerAddMenu(page);
  if (capture)
    await page.screenshot({ path: info.outputPath("composer-menu.png"), animations: "disabled" });
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  const resources = shell.getByRole("group", { name: "Chat resources", exact: true });
  await expect(resources).toBeVisible();
  for (const [name, label] of [
    ["Choose project", "Choose project"],
    ["Files", "Choose files"],
  ]) {
    const trigger = resources.getByRole("button", { name, exact: true });
    await trigger.click();
    const picker = page.getByRole("dialog", { name: label, exact: true });
    await expect(picker).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(picker).toBeHidden();
    await expect(trigger).toBeFocused();
  }

  const drawer = await revealSidebar(page);
  const recent = drawer.getByRole("region", { name: "Continue working", exact: true });
  await expect(recent).toHaveCount(0);
  if (capture)
    await page.screenshot({ path: info.outputPath("navigation.png"), animations: "disabled" });
  await dismissMobileSidebar(page);
  compare(opening, await frame(shell), "closing the drawer");
  await revealSidebar(page);
  await drawer
    .getByRole("region", { name: "Chats", exact: true })
    .getByRole("button", { name: "Open chat Composer review chat", exact: true })
    .click();
  await expect(page.locator("#message-answer-a")).toBeVisible();
  await expect(drawer).toBeHidden();
  await expect(input).not.toBeFocused();
  if (capture)
    await page.screenshot({ path: info.outputPath("conversation.png"), animations: "disabled" });
});

test.describe("mobile website first paint", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/141.0.0.0 Mobile Safari/537.36",
  });

  for (const theme of ["light", "dark"] as const) {
    test(`${theme}: the first composer outline matches the ready website`, async ({
      page,
    }, info) => {
      test.skip(!info.project.name.startsWith("phone-"), "phone website");
      await fixture(page, theme, true, false, "plus", { preserveStorageOnReload: true });
      const startup = page.locator("[data-kova-home-startup]");
      const ready = page.locator(".kova-assistant[data-ui='modern']:not([data-kova-home-startup])");
      const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
      let release!: () => void;
      const scripts = new Promise<void>((resolve) => (release = resolve));
      const holdScripts = async (route: Route) => {
        if (route.request().resourceType() === "script") await scripts;
        await route.fallback();
      };
      await page.route("**/*", holdScripts);
      let outline: HomeFrame;
      try {
        await page.goto("/", { waitUntil: "commit" });
        await expect(page.locator("html")).toHaveAttribute("data-kova-hydration", "pending");
        await expect(page.locator("html")).toHaveAttribute("data-kova-surface", "web");
        await expect(startup).toBeVisible();
        outline = await frame(startup);
        checkOpeningLayout(outline, page.viewportSize()!, false);
        await expect(input).toHaveCount(0);
      } finally {
        release();
      }
      await waitForKovaHydration(page);
      await expect(input).toBeEnabled();
      await page.evaluate(() => document.fonts.ready);
      await expect(async () => compare(outline, await frame(ready), "website hydration")).toPass();
    });
  }
});
