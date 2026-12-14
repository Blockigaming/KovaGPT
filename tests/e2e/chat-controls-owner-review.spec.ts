import { test, expect } from "@playwright/test";
import { coreFixture } from "./core-app-fixture";
import { owner, chatA } from "./actual-app-fixture";
import { resolveFixtureFunctionName } from "./server-function-fixture";
import { waitForKovaHydration } from "./hydration";
import {
  confirmChatDeletionIfDrawer,
  expectResponseMoreActions,
  revealSidebar,
  usesSidebarDrawer,
} from "./current-ui";

for (const theme of ["light", "dark"] as const) {
  test(`desktop sidebar header hover and spacing in ${theme}`, async ({ page }) => {
    test.skip(page.viewportSize()!.width < 1024, "Desktop header geometry");
    test.skip(
      !(await page.evaluate(() => matchMedia("(hover: hover)").matches)),
      "A hover-capable pointer is required",
    );
    await coreFixture(page, theme);
    await page.goto("/");
    await waitForKovaHydration(page);
    const sidebar = await revealSidebar(page);
    const header = sidebar.locator(".kova-sidebar-header-actions");
    const search = header.getByRole("button", { name: "Search chats", exact: true });
    const collapse = header.getByRole("button", { name: "Collapse sidebar", exact: true });
    await expect(search).toBeVisible();
    await expect(collapse).toBeVisible();
    await expect(header).toHaveCSS("column-gap", "0px");
    const bounds = await header.evaluate((element) => {
      const buttons = [...element.querySelectorAll("button")].filter(
        (button) => button.getBoundingClientRect().width > 0,
      );
      return buttons.map((button) => ({
        button: button.getBoundingClientRect().toJSON(),
        glyph: button.querySelector("svg")!.getBoundingClientRect().toJSON(),
      }));
    });
    expect(bounds).toHaveLength(2);
    for (const { button, glyph } of bounds) {
      expect(button.width).toBeGreaterThanOrEqual(32);
      expect(button.height).toBeGreaterThanOrEqual(32);
      expect(Math.abs(button.x + button.width / 2 - glyph.x - glyph.width / 2)).toBeLessThan(1);
      expect(Math.abs(button.y + button.height / 2 - glyph.y - glyph.height / 2)).toBeLessThan(1);
    }
    const gap = bounds[0].button.x + bounds[0].button.width - bounds[1].button.x;
    expect(Math.abs(gap)).toBeLessThan(1);
    for (const control of [search, collapse]) {
      await control.hover();
      await expect(control).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      expect(
        await control.evaluate((button) => {
          const rect = button.getBoundingClientRect();
          return button.contains(
            document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
          );
        }),
      ).toBe(true);
    }
    await search.click();
    await expect(page.getByRole("dialog", { name: "Search chats", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await collapse.click();
    await expect(page.locator("#kova-primary-navigation")).toHaveAttribute("data-state", "closed");
  });
}

test("response is unboxed with five ordered actions, public sharing, and a bookmark that saves and removes", async ({
  page,
}) => {
  await coreFixture(page, "dark");
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as unknown as { copiedValue: string }).copiedValue = text;
        },
      },
    }),
  );
  const shares: unknown[] = [];
  const bookmarkId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  let savedBookmark: string | null = null;
  let saved = 0;
  let removed = 0;
  await page.route("**/api/chat-share", async (route) => {
    shares.push(route.request().postDataJSON());
    await route.fulfill({ json: { id: "share-fixture", path: "/share/" + "a".repeat(64) } });
  });
  await page.route("**/_serverFn/**", async (route) => {
    const name =
      resolveFixtureFunctionName(new URL(route.request().url()).pathname.split("/").at(-1)!) ?? "";
    if (name.startsWith("findResponseBookmark_"))
      return route.fulfill({ json: { result: savedBookmark, context: {} } });
    if (name.startsWith("saveToLibrary_")) {
      saved++;
      savedBookmark = bookmarkId;
      return route.fulfill({ json: { result: { id: bookmarkId }, context: {} } });
    }
    if (name.startsWith("deleteLibraryItem_")) {
      removed++;
      savedBookmark = null;
      return route.fulfill({ json: { result: { ok: true }, context: {} } });
    }
    return route.fallback();
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  const answer = page.getByRole("article", { name: "KovaGPT response", exact: true }).first();
  await expect(answer).toBeVisible();
  const toolbar = answer.getByRole("toolbar", { name: "Response actions" });
  await expect(toolbar.getByRole("button")).toHaveCount(5);
  expect(
    await toolbar
      .getByRole("button")
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("aria-label"))),
  ).toEqual(["Copy response", "Read aloud", "Share response", "Save to Library", "More actions"]);
  await expect(answer.locator(".kova-assistant-message")).toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );
  await expect(answer.locator(".kova-assistant-message")).toHaveCSS("border-radius", "0px");
  await expect(toolbar).toHaveCSS("border-top-width", "1px");
  await toolbar.getByRole("button", { name: "Share response", exact: true }).click();
  await expect(page.getByText("Public view-only link copied", { exact: true })).toBeVisible();
  expect(shares).toHaveLength(1);
  expect((shares[0] as { messages: { role: string }[] }).messages.map((m) => m.role)).toEqual([
    "assistant",
  ]);
  expect(
    await page.evaluate(() => (window as unknown as { copiedValue: string }).copiedValue),
  ).toMatch(/\/share\/a{64}$/);
  await toolbar.getByRole("button", { name: "Share response", exact: true }).click();
  expect(shares).toHaveLength(1);
  await toolbar.getByRole("button", { name: "Save to Library", exact: true }).click();
  const remove = toolbar.getByRole("button", { name: "Remove from Library", exact: true });
  await expect(remove).toHaveAttribute("aria-pressed", "true");
  await remove.click();
  await expect(
    toolbar.getByRole("button", { name: "Save to Library", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  expect({ saved, removed, savedBookmark }).toEqual({ saved: 1, removed: 1, savedBookmark: null });
  const more = toolbar.getByRole("button", { name: "More actions", exact: true });
  const actionsMenu = await expectResponseMoreActions(page, more);
  await page.keyboard.press("Escape");
  await expect(actionsMenu).toBeHidden();
  await expect(more).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Prepare or manage Work", exact: true }),
  ).toHaveCount(0);
  await page.screenshot({
    path: test.info().outputPath("response-controls.png"),
    animations: "disabled",
  });
});

test("free gift offer opens a popup and selected Plus redirects directly to hosted checkout", async ({
  page,
}) => {
  await coreFixture(page, "dark");
  let creates = 0;
  await page
    .context()
    .route("https://checkout.stripe.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<h1>Checkout fixture</h1>" }),
    );
  await page.route("**/_serverFn/**", async (route) => {
    const name =
      resolveFixtureFunctionName(new URL(route.request().url()).pathname.split("/").at(-1)!) ?? "";
    if (name.startsWith("createCheckoutSession_")) {
      creates++;
      return route.fulfill({
        json: { result: { url: "https://checkout.stripe.com/c/pay/cs_test_fixture" }, context: {} },
      });
    }
    return route.fallback();
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  const sidebar = await revealSidebar(page);
  await sidebar.getByRole("button", { name: "New chat", exact: true }).click();
  const offer = page
    .getByRole("button", { name: "Free offer: 50% off your first month", exact: true })
    .filter({ visible: true });
  await expect(offer).toBeVisible();
  await expect(offer).toHaveCSS("display", /^(inline-)?flex$/);
  await expect(offer).toHaveCSS("color", "rgb(56, 189, 248)");
  // Read both boxes in one frame: opening the returning sidebar can move the header.
  const { iconBox, labelBox } = await offer.evaluate((node) => ({
    iconBox: node.querySelector("svg")!.getBoundingClientRect().toJSON(),
    labelBox: node.querySelector("span")!.getBoundingClientRect().toJSON(),
  }));
  const compact = await page.evaluate(() => matchMedia("(max-width: 599px)").matches);
  if (compact) {
    await expect(offer.getByText("Free offer", { exact: true })).toBeHidden();
    const box = (await offer.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  } else {
    await expect(offer.getByText("Free offer", { exact: true })).toBeVisible();
    expect(iconBox.x + iconBox.width).toBeLessThanOrEqual(labelBox.x);
    expect(
      Math.abs(iconBox.y + iconBox.height / 2 - labelBox.y - labelBox.height / 2),
    ).toBeLessThan(2);
  }
  await offer.click();
  const dialog = page.getByRole("dialog", {
    name: "50% off your first month of Plus",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Get 50% off Plus", exact: true }).click();
  await expect(page).toHaveURL("https://checkout.stripe.com/c/pay/cs_test_fixture");
  expect(creates).toBe(1);
});

test("chat deletion has a five second Undo window and never writes a Trash copy", async ({
  page,
}) => {
  await coreFixture(page, "dark");
  // The fixture's history response must be intact before mutation begins.
  // A generic /api/* 503 handler would silently prevent writable chat history.
  const historyResponse = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/chat/history",
  );
  await page.goto("/");
  await waitForKovaHydration(page);
  expect((await historyResponse).status()).toBe(200);
  const open = page
    .getByRole("button", { name: /^(Open menu|Expand sidebar|Open sidebar)$/ })
    .filter({ visible: true })
    .first();
  if (await open.isVisible()) await open.click();
  const options = page
    .getByRole("button", { name: "Options for Composer review chat", exact: true })
    .filter({ visible: true });
  await options.click();
  if (!(await usesSidebarDrawer(page))) {
    const menu = await page.getByRole("menu").boundingBox();
    const sidebar = await page.locator("#kova-primary-navigation").boundingBox();
    expect(menu!.x).toBeGreaterThanOrEqual(sidebar!.x + sidebar!.width);
  }
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await confirmChatDeletionIfDrawer(page);
  await expect(page.getByText("Chat deleted", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  // Sonner keeps the dismissed toast mounted briefly for its exit animation.
  // Wait for it to leave before asserting the second deletion toast.
  await expect(page.getByText("Chat deleted", { exact: true })).toHaveCount(0);
  await expect(
    page
      .getByRole("button", { name: "Open chat Composer review chat", exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  await options.click();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await confirmChatDeletionIfDrawer(page);
  await expect(page.getByText("Chat deleted", { exact: true })).toBeVisible();
  await expect
    .poll(
      () =>
        page.evaluate(
          ({ owner, chatA }) =>
            JSON.parse(
              localStorage.getItem(`nova-gpt-conversations-v3:user:${owner}`) || "[]",
            ).some((c: { id: string }) => c.id === chatA),
          { owner, chatA },
        ),
      { timeout: 10000 },
    )
    .toBe(false);
  expect(
    await page.evaluate(({ owner }) => localStorage.getItem(`kova-chat-trash-v1:user:${owner}`), {
      owner,
    }),
  ).toBeNull();
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveCount(0);
});

test("activity shows only populated sections and recorded browser sessions", async ({ page }) => {
  await coreFixture(page, "dark", "free", {
    preserveStorageOnReload: true,
    savedMessages: [
      { id: "prompt-a", role: "user", content: "Draft a release checklist." },
      {
        id: "answer-a",
        role: "assistant",
        content: "Here is the release checklist.",
        activities: [
          { tool: "browser_interact", label: "Opened the review page", status: "done" },
          { tool: "file_search", label: "Read the supplied notes", status: "done" },
        ],
      },
    ],
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  const desktop = page.viewportSize()!.width >= 1024;
  const sidebar = await revealSidebar(page);
  await sidebar
    .getByRole("button", { name: "Open chat Composer review chat", exact: true })
    .press("Enter");
  await expect(page.getByText("Here is the release checklist.", { exact: true })).toBeVisible();
  const activity = page.getByRole("button", { name: "Activity", exact: true }).filter({
    visible: true,
  });
  const panel = page.locator(".kova-conversation-outputs");
  await expect(panel).toBeHidden();
  await activity.click();
  await expect(panel).toHaveCSS("border-top-width", "0px");
  await expect(panel.getByRole("region", { name: "Outputs", exact: true })).toHaveCount(0);
  await expect(panel.getByRole("region", { name: "Inputs", exact: true })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Sources", exact: true })).toBeVisible();
  const browser = panel
    .getByRole("region", { name: "Sources", exact: true })
    .getByRole("group", { name: "Cloud browser", exact: true });
  await expect(
    browser.getByRole("button", { name: "Open browser activity", exact: true }),
  ).toContainText("Recorded");
  await expect(panel.getByRole("button", { name: "Progress", exact: true })).toBeVisible();
  await expect(
    panel.getByRole("listitem").filter({ hasText: "Read the supplied notes" }),
  ).toHaveAttribute("data-status", "done");
  if (!desktop) {
    const sheet = page.getByRole("dialog", { name: "Activity", exact: true });
    await expect(sheet).toBeVisible();
    await expect
      .poll(async () => {
        const rect = (await sheet.boundingBox())!;
        return rect.y + rect.height;
      })
      .toBeLessThanOrEqual(page.viewportSize()!.height + 1);
    const bounds = (await sheet.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(Math.abs(bounds.x + bounds.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(2);
    expect(Math.abs(bounds.y + bounds.height / 2 - viewport.height / 2)).toBeLessThanOrEqual(2);
    expect(bounds.width).toBeLessThan(viewport.width);
    await expect(sheet.getByRole("button", { name: "Close", exact: true })).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath("touch-activity.png"),
      animations: "disabled",
    });
    await sheet.getByRole("button", { name: "Close", exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Activity", exact: true }).filter({ visible: true }),
    ).toBeFocused();
    const title = page.locator("[data-kova-navigation-heading]").filter({ visible: true });
    await expect(title).toHaveText("Composer review chat");
    await expect(title).toHaveCSS("text-overflow", "ellipsis");
    const titleBox = (await title.boundingBox())!;
    const header = page.locator(".kova-topbar-inner:visible");
    const menuBox = (await header.getByRole("button", { name: "Open menu" }).boundingBox())!;
    const shareBox = (await header.getByRole("button", { name: "Share chat" }).boundingBox())!;
    expect(titleBox.width).toBeGreaterThanOrEqual(60);
    expect(titleBox.x).toBeGreaterThanOrEqual(menuBox.x + menuBox.width);
    expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(shareBox.x);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      page.viewportSize()!.width + 1,
    );
  } else {
    await expect(page.getByTestId("mobile-bottom-sheet")).toHaveCount(0);
  }
});

test("tablet Activity keeps plugin search and dismissal inside the keyboard viewport", async ({
  page,
}) => {
  const viewport = page.viewportSize()!;
  test.skip(
    viewport.width < 768 || viewport.width >= 1024 || viewport.height <= 500,
    "Tablet Activity keyboard viewport",
  );
  await coreFixture(page, "dark");
  await page.goto("/");
  await waitForKovaHydration(page);
  const activity = page.getByRole("button", { name: "Activity", exact: true }).filter({
    visible: true,
  });
  await activity.click();
  const dialog = page.getByRole("dialog", { name: "Activity", exact: true });
  await dialog.getByRole("button", { name: "Add source", exact: true }).click();
  await dialog.getByRole("button", { name: "Connect plugins", exact: true }).click();
  const search = dialog.getByRole("searchbox", { name: "Search plugins", exact: true });
  await search.focus();
  const visible = { height: 420, top: 40 };
  await page.evaluate(({ height, top }) => {
    const visual = window.visualViewport!;
    Object.defineProperties(visual, {
      height: { configurable: true, value: height },
      offsetTop: { configurable: true, value: top },
    });
    visual.dispatchEvent(new Event("resize"));
    visual.dispatchEvent(new Event("scroll"));
  }, visible);
  await expect(page.locator("html")).toHaveAttribute("data-kova-keyboard");
  await expect(search).toBeFocused();
  await expect(async () => {
    const bounds = (await dialog.boundingBox())!;
    expect(bounds.y).toBeGreaterThanOrEqual(visible.top + 16);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(visible.top + visible.height - 16);
    expect(
      Math.abs(bounds.y + bounds.height / 2 - visible.top - visible.height / 2),
    ).toBeLessThanOrEqual(2);
    const searchBounds = (await search.boundingBox())!;
    expect(searchBounds.y).toBeGreaterThanOrEqual(bounds.y);
    expect(searchBounds.y + searchBounds.height).toBeLessThanOrEqual(bounds.y + bounds.height);
  }).toPass();
  await search.fill("Drive");
  await expect(search).toHaveValue("Drive");
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  await expect(async () => {
    const bounds = (await close.boundingBox())!;
    expect(bounds.y).toBeGreaterThanOrEqual(visible.top);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(visible.top + visible.height);
  }).toPass();
  await close.click();
  await expect(dialog).toBeHidden();
  await expect(activity).toBeFocused();
});

test("tablet project dialog keeps its title and dismissal inside the keyboard viewport", async ({
  page,
}) => {
  const viewport = page.viewportSize()!;
  test.skip(
    viewport.width < 768 || viewport.width >= 1024 || viewport.height <= 500,
    "Tablet project keyboard viewport",
  );
  await coreFixture(page, "dark");
  await page.goto("/");
  await waitForKovaHydration(page);
  await revealSidebar(page);
  await page.getByRole("button", { name: "Options for Composer review chat", exact: true }).click();
  await page.getByRole("menuitem", { name: "Move to project", exact: true }).click();
  const project = page.getByRole("menuitem", { name: "Review project", exact: true });
  await project.scrollIntoViewIfNeeded();
  await project.click();
  const dialog = page.getByRole("dialog", { name: "Move to project", exact: true });
  const title = dialog.getByRole("textbox", { name: "Chat title", exact: true });
  await title.focus();
  const visible = { height: 420, top: 40 };
  await page.evaluate(({ height, top }) => {
    const visual = window.visualViewport!;
    Object.defineProperties(visual, {
      height: { configurable: true, value: height },
      offsetTop: { configurable: true, value: top },
    });
    visual.dispatchEvent(new Event("resize"));
    visual.dispatchEvent(new Event("scroll"));
  }, visible);
  await expect(page.locator("html")).toHaveAttribute("data-kova-keyboard");
  await expect(title).toBeFocused();
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  await expect(async () => {
    const bounds = (await dialog.boundingBox())!;
    expect(bounds.y).toBeGreaterThanOrEqual(visible.top + 16);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(visible.top + visible.height - 16);
    expect(
      Math.abs(bounds.y + bounds.height / 2 - visible.top - visible.height / 2),
    ).toBeLessThanOrEqual(2);
    for (const control of [title, close]) {
      const controlBounds = (await control.boundingBox())!;
      expect(controlBounds.y).toBeGreaterThanOrEqual(bounds.y);
      expect(controlBounds.y + controlBounds.height).toBeLessThanOrEqual(bounds.y + bounds.height);
    }
  }).toPass();
  await title.fill("Tablet project title");
  await expect(title).toHaveValue("Tablet project title");
  await close.click();
  await expect(dialog).toBeHidden();
});

test("Activity marks the running chat step blue and clears it when the stream ends", async ({
  page,
}) => {
  await coreFixture(page, "dark");
  await page.addInitScript(() => {
    const fetchOriginal = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : input;
      if (new URL(url, window.location.href).pathname !== "/api/chat") {
        return fetchOriginal(input, init);
      }
      const encode = new TextEncoder();
      const activity = { kind: "activity", activity_id: "find-notes", tool: "file_search" };
      const frame = (delta: object) =>
        encode.encode(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`);
      return Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(frame({ ...activity, label: "Finding notes", status: "running" }));
              window.addEventListener(
                "finish-fixture-activity",
                () => {
                  controller.enqueue(frame({ ...activity, label: "Found notes", status: "done" }));
                  controller.enqueue(frame({ content: "The notes are ready." }));
                  controller.enqueue(encode.encode("data: [DONE]\n\n"));
                  controller.close();
                },
                { once: true },
              );
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        ),
      );
    };
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  await page.getByRole("textbox", { name: "Message KovaGPT", exact: true }).fill("Find my notes");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await page.getByRole("button", { name: "Activity", exact: true }).click();
  const progress = page
    .locator(".kova-conversation-outputs")
    .getByRole("region", { name: "Progress" });
  const running = progress.getByRole("listitem").filter({ hasText: "Finding notes" });
  await expect(running).toHaveAttribute("data-status", "running");
  expect(await running.evaluate((node) => getComputedStyle(node, "::before").backgroundColor)).toBe(
    "rgb(124, 196, 255)",
  );
  await page.evaluate(() => window.dispatchEvent(new Event("finish-fixture-activity")));
  await expect(progress.getByRole("listitem").filter({ hasText: "Found notes" })).toHaveAttribute(
    "data-status",
    "done",
  );
  await expect(progress.locator('[data-status="running"]')).toHaveCount(0);
});

test("transient history failures retry quietly without a reconnect banner", async ({ page }) => {
  await coreFixture(page, "dark");
  let reads = 0;
  await page.route("**/api/chat/history**", (route) => {
    reads++;
    return route.fulfill({ status: 503, json: { error: "temporarily unavailable" } });
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  await expect(page.getByRole("article", { name: "KovaGPT response", exact: true })).toBeVisible();
  await expect.poll(() => reads, { timeout: 15000 }).toBeGreaterThan(1);
  await expect(
    page.getByText("Chats are saved on this device. Reconnecting to your account…", {
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sync now", exact: true })).toHaveCount(0);
});

test("browser handoff reopens the same leased session and explicitly ends it", async ({ page }) => {
  await coreFixture(page, "dark");
  const controls: { path: string; kind: string }[] = [];
  await page.route("**/api/browser/preview/*", async (route) => {
    const kind =
      route.request().method() === "POST" ? route.request().postDataJSON().kind : "preview";
    controls.push({ path: new URL(route.request().url()).pathname, kind });
    if (kind === "release") return route.fulfill({ status: 204 });
    return route.fulfill({
      json: {
        frame: {
          id: "00000000-0000-4000-8000-000000000003",
          width: 800,
          height: 600,
          jpeg: "",
          sleeping: true,
        },
      },
    });
  });
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    let uses = 0;
    window.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : input;
      if (new URL(url, window.location.href).pathname !== "/api/chat") return original(input, init);
      const expired = ++uses > 1;
      const expiresAt = Date.now() + (expired ? -180_000 : 180_000);
      const sessionId = `00000000-0000-4000-8000-00000000000${uses}`;
      const frame = (delta: object) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;
      return Promise.resolve(
        new Response(
          frame({
            kind: "activity",
            activity_id: sessionId,
            tool: "browser_interact",
            label: "Opened example.com",
            status: expired ? "done" : "running",
            browser: {
              sessionId,
              observedAt: expiresAt - 300_000,
              expiresAt,
              hostname: "example.com",
              previewPath: `/api/browser/preview/${sessionId}`,
              requiresSignIn: true,
              url: "https://example.com/login?device_code=private",
              tabCount: 1,
            },
          }) +
            frame({ content: "The site requests sign-in." }) +
            "data: [DONE]\n\n",
          { headers: { "Content-Type": "text/event-stream" } },
        ),
      );
    };
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  const composer = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  await composer.fill("Open the site in Cloud Browser.");
  await page.getByRole("button", { name: "Send message", exact: true }).click();

  const active = page.getByRole("article", { name: "KovaGPT response", exact: true }).last();
  await expect(active.getByRole("button", { name: "Take control" })).toBeVisible();
  await expect(active.getByRole("link")).toHaveCount(0);
  const panel = page.getByRole("dialog", { name: "Cloud browser" });
  const takeControl = active.getByRole("button", { name: "Take control" });
  await takeControl.click();
  await expect(panel.getByText("Computer is sleeping")).toBeVisible();
  await panel.getByRole("button", { name: "Close browser workspace" }).click();
  await expect(panel).toBeHidden();
  await takeControl.click();
  await expect(panel.getByText("Computer is sleeping")).toBeVisible();
  expect(controls.map(({ kind }) => kind)).toEqual(["takeover", "takeover"]);
  expect(new Set(controls.map(({ path }) => path)).size).toBe(1);
  await panel.getByRole("button", { name: "End browser session" }).click();
  await expect.poll(() => controls.at(-1)?.kind).toBe("release");

  await composer.fill("Open it again.");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  const expired = page.getByRole("article", { name: "KovaGPT response", exact: true }).last();
  await expect(expired.getByText(/Cloud Browser session has ended/)).toBeVisible();
  await expect(expired.getByRole("button", { name: "Take control" })).toHaveCount(0);
  await expect(expired.getByRole("link")).toHaveCount(0);
});
