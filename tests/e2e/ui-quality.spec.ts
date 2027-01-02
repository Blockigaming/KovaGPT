import { expect, test, type Page } from "@playwright/test";

import { installAuthenticatedFixture } from "./authenticated-fixture";
import { captureCandidateVisual } from "./candidate-visual-evidence";
import { waitForKovaHydration } from "./hydration";
import { revealSidebar, usesSidebarDrawer } from "./current-ui";
import { waitForCommittedChat } from "./chat-history-commit";

const projects = new Set(["phone-320x700", "phone-390x844", "tablet-1024x768", "desktop-1440x900"]);

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(!projects.has(testInfo.project.name));
  if (!testInfo.title.startsWith("guest core shell visual baseline"))
    await installAuthenticatedFixture(page, {
      preserveStorageOnReload: testInfo.title.startsWith("rich conversation rhythm"),
    });
});

async function expectEmptyWorkspaceLandmarks(page: Page) {
  await expect(page.getByRole("main")).toHaveCount(1);
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.locator("#chat-greeting")).toBeVisible();
  await expect(page.locator("#chat-greeting")).not.toHaveText("");
  // The mobile page title is a separate navigation destination heading.
  const navigationTitle = page.locator("[data-kova-navigation-heading]");
  await expect(navigationTitle).toHaveAttribute("role", "heading");
  await expect(navigationTitle).toHaveAttribute("aria-level", "1");
  await expect(navigationTitle).toHaveText("KovaGPT");
  if (await usesSidebarDrawer(page)) await expect(navigationTitle).toBeVisible();
  else await expect(navigationTitle).toBeHidden();
}

async function focusComposerByKeyboard(page: Page) {
  const composer = page.locator(".spec400-composer");
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  await input.click();
  await expect(composer).toHaveAttribute("data-focus-origin", "pointer");
  await expect(composer).toHaveCSS("outline-style", "none");
  await page.keyboard.press("Tab");
  await expect(composer).toHaveAttribute("data-focus-origin", "keyboard");
  await page.keyboard.press("Shift+Tab");
  await expect(input).toBeFocused();
}

test("empty workspace remains contained and composer focus is deliberate", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const composer = page.locator(".spec400-composer");
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  const sidebarBrand = page.locator(".kova-sidebar-header .kova-sidebar-brand");
  await expect(sidebarBrand).toHaveText("KovaGPT");
  await expect(sidebarBrand.locator("img")).toHaveCount(1);
  const ownerAsset = await page.request.get("/kova-logo.png");
  expect(ownerAsset.ok()).toBe(true);
  expect(ownerAsset.headers()["content-type"]).toContain("image/png");
  expect((await ownerAsset.body()).byteLength).toBeGreaterThan(0);
  await expectEmptyWorkspaceLandmarks(page);
  await expect(composer).toBeVisible();
  const send = page.getByRole("button", { name: "Send message", exact: true, includeHidden: true });
  await expect(send).toBeHidden();
  await expect(send).toBeDisabled();
  await expect(page.getByRole("button", { name: "Voice", exact: true })).toBeVisible();
  const coarseComposer = await page.evaluate(() => matchMedia("(width < 1024px)").matches);
  await expect(composer).toHaveCSS("outline-style", "none");

  await focusComposerByKeyboard(page);
  await input.fill("A focused prompt");
  await expect(page.getByRole("button", { name: "Send message", exact: true })).toBeEnabled();
  const focused = await composer.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      radius: Number.parseFloat(style.borderRadius),
      radiusToken: Number.parseFloat(
        style.getPropertyValue("--chat-composer-corner") ||
          style.getPropertyValue("--kova-radius-composer"),
      ),
      borderColor: style.borderColor,
      color: style.color,
      outlineColor: style.outlineColor,
      outlineOffset: Number.parseFloat(style.outlineOffset),
      outlineStyle: style.outlineStyle,
      outlineWidth: Number.parseFloat(style.outlineWidth),
    };
  });
  expect(focused.radius).toBe(focused.radiusToken);
  expect(focused.radius).toBeGreaterThanOrEqual(16);
  expect(focused.borderColor).not.toBe("rgba(0, 0, 0, 0)");
  expect(focused.outlineStyle).toBe("none");
  expect(focused.outlineWidth).toBe(0);
  expect(focused.outlineColor).not.toBe("rgba(0, 0, 0, 0)");
  await expect(input).toHaveCSS("outline-style", "none");

  {
    const metrics = await composer.evaluate((element) => {
      const bounds = (selector: string) => {
        const box = element.querySelector(selector)?.getBoundingClientRect();
        return box ? { width: box.width, height: box.height, y: box.y, bottom: box.bottom } : null;
      };
      const shell = element.getBoundingClientRect();
      return {
        width: shell.width,
        height: shell.height,
        axisWidth: element.parentElement!.getBoundingClientRect().width,
        composerWidth: Number.parseFloat(
          getComputedStyle(element).getPropertyValue("--kova-composer-width"),
        ),
        input: bounds(".spec400-composer-input"),
        modeOnOwnRow:
          getComputedStyle(element.querySelector(".spec400-composer-toolbar")!).display === "grid",
        coarse: matchMedia("(width < 1024px) and (any-pointer: coarse)").matches,
        // The compact phone frame applies in the native app shell and on phone-width web.
        phone:
          document.documentElement.dataset.kovaSurface === "app"
            ? matchMedia(
                "(width < 768px), (width < 1024px) and (height <= 500px) and (pointer: coarse)",
              ).matches
            : matchMedia("(width < 768px)").matches,
        attach: bounds('[aria-label="Attach"]'),
        send: bounds('[aria-label="Send message"]'),
      };
    });
    expect(metrics.width).toBeCloseTo(metrics.axisWidth, 1);
    expect(metrics.width).toBeLessThanOrEqual(metrics.composerWidth);
    if (page.viewportSize()!.width >= 1024) expect(metrics.width).toBeGreaterThanOrEqual(640);
    if (metrics.phone) {
      // A short prompt fits in the compact phone frame with 44 px actions.
      expect(metrics.height).toBeCloseTo(metrics.modeOnOwnRow ? 148 : 96, 0);
      expect(metrics.input!.height).toBeCloseTo(32, 0);
    } else expect(metrics.height).toBeGreaterThanOrEqual(coarseComposer ? 136 : 148);
    expect(metrics.input!.height).toBeGreaterThanOrEqual(26);
    const control = coarseComposer ? 44 : 36;
    expect(metrics.attach!.width).toBe(control);
    expect(metrics.attach!.height).toBe(control);
    expect(metrics.send!.width).toBe(control);
    expect(metrics.send!.height).toBe(control);
    expect(metrics.attach!.y + control / 2).toBeCloseTo(metrics.send!.y + control / 2, 1);
    expect(metrics.input!.bottom).toBeLessThanOrEqual(metrics.attach!.y);
  }

  if (!coarseComposer) {
    const attach = page.getByRole("button", { name: "Attach", exact: true });
    await attach.click();
    const menu = page.getByRole("dialog", { name: "Attach files and tools", exact: true });
    await expect(menu).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Start with Write something", exact: true }),
    ).toHaveCount(0);
    // Allowance loading can change the menu height after its entrance animation.
    // Check its anchor gap and viewport containment together after loading settles,
    // instead of remeasuring separate geometry snapshots across a re-position.
    await expect(menu.getByText(/Checking (today’s|your plan’s) upload allowance…/)).toBeHidden();
    await expect
      .poll(async () => {
        const [menuBox, anchorBox, side] = await Promise.all([
          menu.boundingBox(),
          page.locator(".spec400-composer").boundingBox(),
          menu.getAttribute("data-side"),
        ]);
        const viewport = page.viewportSize();
        if (!menuBox || !anchorBox || !viewport) return false;
        const hasGap =
          side === "top"
            ? menuBox.y + menuBox.height <= anchorBox.y - 4
            : side === "bottom" && menuBox.y >= anchorBox.y + anchorBox.height + 4;
        return (
          hasGap &&
          menuBox.x >= 7 &&
          menuBox.x + menuBox.width <= viewport.width - 7 &&
          menuBox.y >= 7 &&
          menuBox.y + menuBox.height <= viewport.height - 7
        );
      })
      .toBe(true);
    const fileAction = menu.getByRole("button", { name: /^Add photos & files/ });
    await expect(fileAction).toBeVisible();
    // The SDK entrance scales the entire menu. Measure the target after that
    // native animation has settled, preserving the 36px fine-pointer minimum.
    await expect
      .poll(async () => (await fileAction.boundingBox())?.height ?? 0)
      .toBeGreaterThanOrEqual(36);
    // The allowance request can add Retry above Library after the menu opens.
    // Settle that real state before checking keyboard order; otherwise Home
    // correctly focuses Library while this live locator changes underneath it.
    await expect(menu.getByText(/Checking (today’s|your plan’s) upload allowance…/)).toBeHidden();
    const menuControls = menu
      .locator("button:not(:disabled),a[href],summary")
      .filter({ visible: true });
    await page.keyboard.press("Home");
    await expect(menuControls.first()).toBeFocused();
    await page.keyboard.press("End");
    await expect(menuControls.last()).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(menuControls.first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(attach).toBeFocused();
  }

  await expect(page.locator(".spec400-starter-actions")).toHaveCount(0);
  await expect(page.locator(".kova-home-eyebrow")).toHaveCount(0);
  await input.clear();
  await expect(
    page.getByRole("button", { name: "Start with Write something", exact: true }),
  ).toHaveCount(0);
  await input.fill("My own draft");
  await expect(input).toHaveValue("My own draft");
  await expect(page.locator(".kova-user-message")).toHaveCount(0);
  const overflow = await page.evaluate(() => ({
    client: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(overflow.scroll).toBeLessThanOrEqual(overflow.client + 1);
});

for (const theme of ["light", "dark"] as const) {
  test(`composer focus contract remains visible in ${theme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript((selectedTheme) => {
      localStorage.setItem("kova-theme-mode", selectedTheme);
    }, theme);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);

    const input = page.getByRole("textbox", { name: "Message KovaGPT" }).first();
    const composer = page
      .locator(".spec400-composer")
      .filter({ has: page.getByRole("textbox", { name: "Message KovaGPT", exact: true }) });
    await expect(input).toBeEnabled();
    const before = await composer.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.outlineStyle, Number.parseFloat(style.outlineWidth)] as const;
    });
    expect(before).toEqual(["none", 0]);

    await focusComposerByKeyboard(page);
    await expect(input).toBeFocused();
    const after = await composer.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        color: style.outlineColor,
        style: style.outlineStyle,
        width: Number.parseFloat(style.outlineWidth),
      };
    });
    expect(after.style).toBe("none");
    expect(after.width).toBe(0);
    expect(after.color).not.toBe("rgba(0, 0, 0, 0)");
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`guest core shell visual baseline in ${theme} mode`, async ({ page }, testInfo) => {
    test.skip(!new Set(["phone-390x844", "desktop-1440x900"]).has(testInfo.project.name));
    // Keep the visual fixture independent of production provider configuration.
    await page.route("**/auth/v1/settings", (route) =>
      route.fulfill({ json: { external: { google: false, github: false, email: true } } }),
    );
    const hydrationErrors: string[] = [];
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        /(?:Minified React error #418|hydration failed|didn't match)/i.test(message.text())
      ) {
        hydrationErrors.push(message.text());
      }
    });
    page.on("pageerror", (error) => {
      if (/(?:Minified React error #418|hydration failed|didn't match)/i.test(error.message)) {
        hydrationErrors.push(error.message);
      }
    });

    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.addInitScript((selectedTheme) => {
      localStorage.setItem("kova-theme-mode", selectedTheme);
      localStorage.setItem("kova-sidebar-open", "1");
    }, theme);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Question what’s next");
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: "Continue with email", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Create an account", exact: true })).toHaveCount(
      0,
    );
    await expect(page.getByRole("textbox", { name: "Message KovaGPT", exact: true })).toHaveCount(
      0,
    );
    await expect(page.getByTestId("model-selector-trigger")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(hydrationErrors).toEqual([]);
    await page.evaluate(() => document.fonts.ready);
    const heroImage = page.locator(".public-classroom img");
    await expect(heroImage).toHaveJSProperty("complete", true);
    expect(
      await heroImage.evaluate((node) => (node as HTMLImageElement).naturalWidth),
    ).toBeGreaterThan(0);
    await page.locator(".public-website img").evaluateAll(async (images) => {
      await Promise.all(images.map((image) => (image as HTMLImageElement).decode()));
    });
    await expect(page.locator("#public-google-status")).toContainText("unavailable");
    await expect(page.locator("#public-github-status")).toContainText("unavailable on this site");
    const enterpriseSignIn = page.getByRole("link", { name: "Sign in with Enterprise SSO" });
    await expect(enterpriseSignIn).toHaveAttribute("href", "/enterprise-sso");
    // The account entry link follows the theme's foreground, including the phone override.
    const expectedColor =
      theme === "dark"
        ? "rgb(255, 255, 255)"
        : testInfo.project.name === "phone-390x844"
          ? "rgb(17, 17, 17)"
          : "rgb(13, 13, 13)";
    await expect(enterpriseSignIn).toHaveCSS("color", expectedColor);
    await expect(page).toHaveScreenshot(`account-entry-${theme}.png`, {
      animations: "disabled",
      caret: "hide",
      maxDiffPixelRatio: 0.005,
      scale: "css",
    });
    await captureCandidateVisual(page, testInfo, `account-entry-${theme}`);
    await expect(page.locator('[data-testid="model-selector-trigger"]:visible')).toHaveCount(0);
  });
}

test("mobile greeting and composer actions fit the viewport", async ({ page }) => {
  test.skip(page.viewportSize()!.width >= 1024);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await expect(page.locator("#chat-greeting")).toBeVisible();
  await expect(page.locator("#chat-greeting")).not.toHaveText("");

  const composer = page.locator(".spec400-composer");
  const box = await composer.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);

  for (const action of [
    page.getByRole("button", { name: "Open menu" }),
    page.getByRole("button", { name: "Attach", exact: true }),
    page.getByRole("button", { name: "Type with voice", exact: true }),
    page.getByRole("button", { name: "Voice", exact: true }),
  ]) {
    const actionBox = await action.first().boundingBox();
    expect(actionBox).not.toBeNull();
    expect(actionBox!.width).toBeGreaterThanOrEqual(44);
    expect(actionBox!.height).toBeGreaterThanOrEqual(44);
  }

  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  await expect(
    page.getByRole("button", { name: "Send message", includeHidden: true }),
  ).toBeHidden();
  await input.fill("Review a draft target");
  const send = page.getByRole("button", { name: "Send message", exact: true });
  await expect(send).toBeEnabled();
  const sendBox = (await send.boundingBox())!;
  expect(sendBox.width).toBe(44);
  expect(sendBox.height).toBe(44);
  await expect(page.getByRole("button", { name: "Voice", exact: true })).toBeHidden();
  await input.clear();

  await page.getByRole("button", { name: "Attach", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Attach files and tools", exact: true });
  await expect(sheet).toBeVisible();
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
  await expect(sheet.getByRole("button")).toHaveCount(actions.length);
  for (const name of actions)
    await expect(sheet.getByRole("button", { name, exact: true })).toBeVisible();
  await expect(sheet.locator("summary")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("button", { name: "Attach", exact: true })).toBeFocused();
});

test("unknown routes return home with a dismissible notice", async ({ page }) => {
  const missing = await page.goto("/definitely-not-a-real-kova-route");
  await waitForKovaHydration(page);
  expect(missing?.status()).toBe(404);
  await expect(page).toHaveURL("/");
  await expectEmptyWorkspaceLandmarks(page);
  const notice = page.locator("[data-sonner-toast]").filter({
    hasText: "Sorry, this page doesn’t exist!",
  });
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "Close toast" }).click();
  await expect(notice).toBeHidden();
  await page.reload();
  await waitForKovaHydration(page);
  await expect(notice).toHaveCount(0);
});
test("rich conversation rhythm and actions remain stable at every core viewport", async ({
  page,
}) => {
  const richResponse =
    "## Result\n\nReadable copy with a [source](https://example.com).\n\n| Metric | Value |\n|---|---:|\n| Stability | 100 |\n\n```ts\nconst longValue = 'abcdefghijklmnopqrstuvwxyz0123456789abcdefghijklmnopqrstuvwxyz';\n```";
  let chatRequests = 0;
  let titleRequests = 0;
  await page.route("**/api/chat", async (route) => {
    chatRequests += 1;
    expect(route.request().postDataJSON().messages.at(-1)?.content).toBe(
      "Explain the result clearly.",
    );
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: richResponse } }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  await page.route("**/api/title", async (route) => {
    titleRequests += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ title: "Workspace quality review" }),
    });
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT" });
  await input.fill("Explain the result clearly.");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator(".kova-user-message")).toBeVisible();
  await expect(page.locator(".kova-assistant-message")).toBeVisible();
  const prompt = page.locator(".kova-user-message");
  const promptBox = (await prompt.boundingBox())!;
  const promptColumn = (await prompt
    .locator(
      "xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' kova-message-reading-column ')][1]",
    )
    .boundingBox())!;
  // A short prompt should occupy only its content and sit at the end of the
  // reading column, leaving the assistant's reply a distinct visual turn.
  expect(promptBox.width).toBeLessThan(promptColumn.width);
  expect(promptBox.x + promptBox.width).toBeCloseTo(promptColumn.x + promptColumn.width, 0);
  const promptContrasts = await prompt.evaluate((element) => {
    const root = element.ownerDocument.documentElement;
    const wasDark = root.classList.contains("dark");
    const luminance = (color: string) => {
      const channels = color
        .match(/[\d.]+/g)!
        .slice(0, 3)
        .map(Number)
        .map((value) => {
          const channel = value / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    };
    try {
      return [false, true].map((dark) => {
        root.classList.toggle("dark", dark);
        const style = getComputedStyle(element);
        const values = [luminance(style.color), luminance(style.backgroundColor)];
        return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
      });
    } finally {
      root.classList.toggle("dark", wasDark);
    }
  });
  for (const contrast of promptContrasts) expect(contrast).toBeGreaterThanOrEqual(4.5);
  await expect(page.locator(".kova-assistant-message")).toContainText("Stability");
  await expect(page.locator(".kova-assistant-message table")).toBeVisible();
  await expect(page.locator(".kova-assistant-message pre code")).toBeVisible();
  await expect(
    page.locator(".kova-assistant-message").getByRole("link", { name: "source" }),
  ).toBeVisible();
  await expect.poll(() => chatRequests).toBe(1);
  await expect.poll(() => titleRequests).toBe(1);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  const assistant = await page.locator(".kova-assistant-message").boundingBox();
  expect(assistant).not.toBeNull();
  expect(assistant!.width).toBeLessThanOrEqual(Math.min(page.viewportSize()!.width, 820));

  const userMessage = page.getByRole("article", { name: "Your message", exact: true }).last();
  const touchActions = await page.evaluate(
    () => matchMedia("(width < 1024px), (pointer: coarse) and (hover: none)").matches,
  );
  await expect(userMessage.getByRole("button")).toHaveCount(touchActions ? 2 : 1);
  const editAction = userMessage.getByRole("button", { name: "Edit message", exact: true });
  if (touchActions) {
    await expect(editAction).toBeVisible();
    const target = (await editAction.boundingBox())!;
    expect(target.width + 0.01).toBeGreaterThanOrEqual(44);
    expect(target.height + 0.01).toBeGreaterThanOrEqual(44);
  } else {
    await expect(editAction).toBeHidden();
  }
  await expect(
    userMessage.getByRole("button", { name: "Copy prompt", exact: true }),
  ).toBeAttached();
  const copiedPrompts: string[] = [];
  await page.exposeFunction("capturePromptCopy", (value: string) => copiedPrompts.push(value));
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (value: string) =>
          (
            window as unknown as { capturePromptCopy: (value: string) => Promise<void> }
          ).capturePromptCopy(value),
      },
    });
  });
  await userMessage.locator(".kova-user-message-group").hover();
  await userMessage.getByRole("button", { name: "Copy prompt", exact: true }).click();
  await expect(
    userMessage.getByRole("button", { name: "Copied prompt", exact: true }),
  ).toBeVisible();
  expect(copiedPrompts).toEqual([await userMessage.locator(".kova-user-message").innerText()]);
  await expect(userMessage.getByRole("button", { name: "Copy prompt", exact: true })).toBeVisible();
  if (page.viewportSize()!.width < 1024) {
    for (const label of ["Copy prompt"]) {
      const promptAction = page.getByRole("button", { name: label, exact: true });
      await expect(promptAction).toBeVisible();
      const promptActionBox = (await promptAction.boundingBox())!;
      expect(promptActionBox.width + 0.01).toBeGreaterThanOrEqual(44);
      expect(promptActionBox.height + 0.01).toBeGreaterThanOrEqual(44);
    }
    await expect(page.getByRole("button", { name: "Open code result", exact: true })).toHaveCount(
      0,
    );
  }
  const action = page
    .getByRole("toolbar", { name: "Response actions", exact: true })
    .getByRole("button", { name: "Copy response", exact: true });
  await expect(action).toBeVisible();
  const box = await action.boundingBox();
  expect(box).not.toBeNull();
  const coarseResponseActions = await page.evaluate(
    () => matchMedia("(width < 1024px), (pointer: coarse)").matches,
  );
  // Compact response targets retain their full height; only subpixel rounding is tolerated.
  expect(box!.width).toBeCloseTo(coarseResponseActions ? 36 : 28, 2);
  expect(box!.height).toBeCloseTo(coarseResponseActions ? 44 : 28, 2);
  const savedRow = page.locator(".kova-chat-row");
  await revealSidebar(page);
  await expect(savedRow).toHaveCount(1);
  await expect(savedRow).toContainText("Workspace quality review");
  // A returning account retains this local conversation across navigation.
  // Unscoped guest and legacy stores must remain empty.
  await waitForCommittedChat(page, "Stability", "Workspace quality review");
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await revealSidebar(page);
  await expect(savedRow).toHaveCount(1);
  await page
    .getByRole("button", { name: "Open chat Workspace quality review", exact: true })
    .click();
  await expect(page.locator(".kova-assistant-message")).toContainText("Stability");
  const guestStorage = await page.evaluate(() => ({
    conversations: JSON.parse(localStorage.getItem("nova-gpt-conversations-v3:guest") ?? "[]"),
    pendingActive: localStorage.getItem("nova-gpt-pending-active:v2:guest"),
    legacy: ["nova-gpt-conversations-v2", "kovagpt:archived", "nova-gpt-pending-active"].map(
      (key) => localStorage.getItem(key),
    ),
    containsPriorContent: Array.from({ length: localStorage.length }, (_, index) =>
      localStorage.getItem(localStorage.key(index) ?? ""),
    ).some((value) => value?.includes("Stability") || value?.includes("Workspace quality review")),
  }));
  expect(guestStorage.conversations).toEqual([]);
  expect(guestStorage.pendingActive).toBeNull();
  expect(guestStorage.legacy).toEqual([null, null, null]);
  expect(guestStorage.containsPriorContent).toBe(false);
  expect(chatRequests).toBe(1);
  expect(titleRequests).toBe(1);
});

test("a streamed response composes interactive study, simulation, diagram, and chart blocks", async ({
  page,
}) => {
  // This flow also cold-loads the PDF exporter and its dedicated rendering worker.
  test.setTimeout(60_000);
  const fence = (language: string, value: object) =>
    ["```" + language, JSON.stringify(value), "```"].join("\n");
  const interactive = (value: object) => fence("kova-interactive", { version: 1, ...value });
  const range = { min: 1, max: 10, step: 1, value: 5 };
  const response = [
    "Explore the examples below.",
    interactive({
      type: "simulation",
      id: "area",
      title: "Explore rectangle area",
      model: "rectangle",
      inputs: { width: range, height: range },
    }),
    interactive({
      type: "quiz",
      id: "math",
      title: "Quick practice",
      cards: [{ kind: "number", front: "What is two plus two?", answer: 4, back: "Four." }],
    }),
    fence("kova-chart", {
      type: "heatmap",
      title: "Sample scores",
      xKey: "group",
      keys: ["score"],
      data: [{ group: "Sample A", score: 12 }],
    }),
    interactive({
      type: "diagram",
      id: "flow",
      title: "Process flow",
      nodes: [
        { id: "start", label: "Start", x: 10, y: 10 },
        { id: "finish", label: "Finish", x: 80, y: 70 },
      ],
      edges: [{ from: "start", to: "finish", label: "Next" }],
    }),
    interactive({
      type: "files",
      id: "notes",
      title: "Example notes",
      files: [{ name: "notes.txt", content: "Example file content." }],
    }),
    fence("kova-ui", {
      version: 1,
      type: "document",
      title: "Example document",
      content: "# Example\n\nA short draft.",
    }),
    "The examples use sample data.",
  ].join("\n\n");
  await page.route("**/api/chat", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: response } }] })}\n\ndata: [DONE]\n\n`,
    }),
  );
  await page.route("**/api/title", (route) =>
    route.fulfill({ json: { title: "Interactive response examples" } }),
  );
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await page.getByRole("textbox", { name: "Message KovaGPT" }).fill("Show interactive examples.");
  await page.getByRole("button", { name: "Send message" }).click();

  const conversation = page.locator("#conversation-pane");
  await expect(page.getByRole("button", { name: "Close Canvas", exact: true })).toBeVisible();
  const conversationTab = page.getByRole("tab", { name: "Conversation", exact: true });
  if (await conversationTab.isVisible()) await conversationTab.click();

  const simulation = conversation.getByRole("region", { name: "Explore rectangle area" });
  await expect(simulation.getByText("Area = 25", { exact: true })).toBeVisible();
  await simulation.getByRole("slider", { name: "Width" }).press("ArrowRight");
  await expect(simulation.getByText("Area = 30", { exact: true })).toBeVisible();
  await simulation.getByRole("button", { name: "Reset" }).click();
  await expect(simulation.getByText("Area = 25", { exact: true })).toBeVisible();

  const quiz = page.getByRole("region", { name: "Quick practice" });
  await quiz.getByRole("spinbutton", { name: "Your answer" }).fill("4");
  await quiz.getByRole("button", { name: "Check answer" }).click();
  await expect(quiz.getByText("Correct", { exact: true })).toBeVisible();
  await quiz.getByRole("button", { name: "See score" }).click();
  await expect(quiz.getByText("1 of 1 correct", { exact: true })).toBeVisible();

  await expect(page.getByRole("table", { name: "Sample scores heatmap" })).toBeVisible();
  await page.getByText("Diagram text", { exact: true }).click();
  await expect(page.getByText("Start → Finish (Next)", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Preview notes.txt" }).click();
  await expect(page.getByText("Example file content.", { exact: true })).toBeVisible();
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download notes.txt" }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe("notes.txt");
  expect(await download.failure()).toBeNull();
  const draft = conversation.getByRole("region", { name: "Example document workspace" });
  await draft.getByRole("button", { name: "Preview PDF", exact: true }).click();
  await expect(draft.getByText("Page 1 of 1", { exact: true })).toBeVisible({ timeout: 40_000 });
  await expect(draft.getByRole("img", { name: "Example document, page 1" })).toBeVisible();
  await expect(page.getByText("The examples use sample data.", { exact: true })).toBeVisible();
});

test("a missing chart closing fence renders the chart and preserves prose; code boxes have only Copy", async ({
  page,
}) => {
  const fence = "\x60\x60\x60";
  const chart = {
    type: "diverging-bar",
    title: "Sample comparison",
    xKey: "topic",
    keys: ["Alpha", "Beta"],
    colors: ["#3b82f6", "#ef4444"],
    data: [
      { topic: "One", Alpha: -2, Beta: 3 },
      { topic: "Two", Alpha: 1, Beta: -1 },
    ],
  };
  const response = [
    fence + "python",
    'print("Example")',
    fence,
    "",
    fence + "essay",
    "A short essay keeps its words readable and gives the reader one Copy action.",
    fence,
    "",
    fence + "kova-chart",
    JSON.stringify(chart),
    "**How to read it:** The values are illustrative.",
  ].join("\n");
  await page.route("**/api/chat", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body:
        "data: " +
        JSON.stringify({ choices: [{ delta: { content: response } }] }) +
        "\n\ndata: [DONE]\n\n",
    }),
  );
  await page.route("**/api/title", (route) =>
    route.fulfill({ json: { title: "Chart regression" } }),
  );
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await page.getByRole("textbox", { name: "Message KovaGPT" }).fill("Show a sample chart.");
  await page.getByRole("button", { name: "Send message" }).click();
  const figure = page.getByRole("figure", { name: "Interactive chart: Sample comparison" });
  await expect(figure.getByRole("img", { name: "Diverging bar chart" })).toBeVisible();
  await expect(figure.locator(".recharts-bar-rectangle").first()).toBeVisible();
  await expect(figure.getByRole("button")).toHaveCount(0);
  await expect(figure.getByRole("combobox")).toHaveCount(0);
  // Preserve the requested rounded box using the active theme's muted fill.
  // Removing its border must not make the entire chart surface transparent.
  const expectedSurface = await figure.evaluate((element) => {
    const probe = document.createElement("span");
    probe.hidden = true;
    probe.style.backgroundColor = "var(--muted)";
    element.append(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  });
  expect(expectedSurface).not.toBe("rgba(0, 0, 0, 0)");
  await expect(figure).toHaveCSS("background-color", expectedSurface);
  await expect(figure).toHaveCSS("border-radius", "16px");
  await expect(figure).toHaveCSS("border-top-width", "0px");
  await expect(figure).toHaveCSS("box-shadow", "none");
  await expect(page.getByText("How to read it:", { exact: true })).toBeVisible();
  await expect(page.locator("code.language-kova-chart")).toHaveCount(0);
  const block = page.locator('.kova-response-output[data-output-kind="code"]').first();
  await expect(block.getByRole("button", { name: "Copy code" })).toBeVisible();
  await expect(block.getByRole("button")).toHaveCount(1);
  const essay = page.locator('.kova-response-output[data-output-kind="text"]').filter({
    hasText: "A short essay keeps its words readable",
  });
  await expect(essay.getByRole("button", { name: "Copy text", exact: true })).toBeVisible();
  await expect(essay.getByRole("button")).toHaveCount(1);
});

test("extended charts use the full plot width without a side legend", async ({
  page,
}, testInfo) => {
  const manyKeys = Array.from({ length: 9 }, (_, index) => `Series ${index + 1}`);
  const charts = [
    {
      type: "dot",
      title: "No legend",
      keys: ["value"],
      data: [
        { name: "First", value: 1 },
        { name: "Second", value: 3 },
      ],
    },
    {
      type: "grouped-bar",
      title: "Many series",
      keys: manyKeys,
      data: [
        { name: "First", ...Object.fromEntries(manyKeys.map((key, index) => [key, index + 1])) },
      ],
    },
  ];
  const response = charts
    .map((chart) => ["```kova-chart", JSON.stringify(chart), "```"].join("\n"))
    .join("\n\n");
  await page.route("**/api/chat", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: response } }] })}\n\ndata: [DONE]\n\n`,
    }),
  );
  await page.route("**/api/title", (route) =>
    route.fulfill({ json: { title: "Chart layout regression" } }),
  );
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await page.getByRole("textbox", { name: "Message KovaGPT" }).fill("Show chart layouts.");
  await page.getByRole("button", { name: "Send message" }).click();

  for (const title of ["No legend", "Many series"]) {
    const figure = page.getByRole("figure", { name: `Interactive chart: ${title}` });
    const plot = figure.getByRole("img", {
      name: title === "No legend" ? "Dot chart" : "Grouped bar chart",
      exact: true,
    });
    await expect(plot).toBeVisible();
    // These charts have no side legend: an empty 120px track would squeeze the plot.
    await expect
      .poll(() =>
        plot.evaluate((element) =>
          Math.abs(
            element.parentElement!.getBoundingClientRect().width -
              element.getBoundingClientRect().width,
          ),
        ),
      )
      .toBeLessThan(1);
    if (testInfo.project.name === "desktop-1440x900")
      expect((await figure.boundingBox())!.width).toBeGreaterThanOrEqual(600);
    const legend = figure.getByRole("list", { name: "Chart legend" });
    if (title === "No legend") await expect(legend).toHaveCount(0);
    else {
      await expect(legend.getByRole("listitem")).toHaveCount(9);
      const plotBounds = (await plot.boundingBox())!;
      const legendBounds = (await legend.boundingBox())!;
      expect(legendBounds.y).toBeGreaterThanOrEqual(plotBounds.y + plotBounds.height);
    }
  }
});
