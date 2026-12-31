import { expect, test, type Page } from "@playwright/test";
import { waitForKovaHydration } from "./hydration";
import { readFileSync } from "node:fs";
import { coreFixture } from "./core-app-fixture";
import {
  expectsSeparateModeRow,
  openResponseOptions,
  revealSidebar,
  dismissMobileSidebar,
  openCurrentSettings,
  chooseSettingsSection,
} from "./current-ui";
import { fixture, functionNames, owner, chatA } from "./actual-app-fixture";

async function geometry(page: Page) {
  const composer = page.locator(".spec400-composer");
  const coarseLayout = await page.evaluate(() => matchMedia("(width < 1024px)").matches);
  const targetSize = coarseLayout ? 44 : 36;
  const send = composer.getByTestId("send-button");
  const voice = composer.getByTestId("voice-button");
  const hasDraft = (await composer.getAttribute("data-has-draft")) === "true";
  const primary = hasDraft ? send : voice;
  await expect(primary).toBeVisible();
  await expect(hasDraft ? voice : send).toBeHidden();
  for (const button of [
    composer.getByRole("button", { name: "Attach", exact: true }),
    composer.getByRole("button", { name: "Type with voice", exact: true }),
    primary,
  ]) {
    await expect(button).toBeVisible();
    await expect.poll(async () => (await button.boundingBox())?.width).toBe(targetSize);
    await expect.poll(async () => (await button.boundingBox())?.height).toBe(targetSize);
  }
  const conversation = await composer.evaluate(
    (node) => node.closest('[data-composer-surface="conversation"]') !== null,
  );
  const appShell = await page.evaluate(
    () => document.documentElement.dataset.kovaSurface === "app",
  );
  // The app uses a single corner radius across its phone composer states.
  const phone = await page.evaluate(() =>
    document.documentElement.dataset.kovaSurface === "app"
      ? matchMedia("(width < 768px), (width < 1024px) and (height <= 500px) and (pointer: coarse)")
          .matches
      : matchMedia("(width < 768px)").matches,
  );
  await expect(composer).toHaveCSS(
    "border-radius",
    phone ? (appShell ? "24px" : conversation ? "26px" : "21px") : "34px",
  );
  const singleRow =
    conversation && (await page.evaluate(() => matchMedia("(min-width: 1024px)").matches));
  await expect(composer).toHaveCSS("display", singleRow ? "grid" : "flex");
  const height = expect.poll(async () => (await composer.boundingBox())!.height);
  const modeOnOwnRow = await expectsSeparateModeRow(composer);
  if (conversation) await height.toBeLessThanOrEqual(singleRow ? 62 : modeOnOwnRow ? 144 : 100);
  else await height.toBeGreaterThanOrEqual(phone ? 88 : 128);
  await expect
    .poll(() =>
      composer.evaluate((node, oneRow) => {
        const input = node.querySelector("textarea")!.getBoundingClientRect();
        const attach = node.querySelector('[aria-label="Attach"]')!.getBoundingClientRect();
        return oneRow ? attach.right <= input.left + 1 : input.bottom <= attach.top + 1;
      }, singleRow),
    )
    .toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

async function expectPreviewComposerControls(page: Page) {
  const composer = page.locator(".spec400-chat-input[data-composer-surface='empty']");
  const thinking = composer.getByTestId("thinking-toggle");
  const project = composer.getByRole("button", { name: "Choose project", exact: true });
  const files = composer.getByRole("button", { name: "Files", exact: true });
  const controls = [
    composer.getByRole("textbox", { name: "Message KovaGPT" }),
    thinking,
    project,
    files,
    composer.getByRole("button", { name: "Attach", exact: true }),
    composer.getByRole("button", { name: "Type with voice", exact: true }),
    composer.getByTestId("send-button"),
  ];
  if (page.viewportSize()!.width >= 1024)
    controls.push(composer.getByRole("button", { name: "Open desktop app", exact: true }));
  for (const control of controls) {
    await expect(control).toBeVisible();
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  const pressed = await thinking.getAttribute("aria-pressed");
  await thinking.click();
  await expect(thinking).toHaveAttribute("aria-pressed", pressed === "true" ? "false" : "true");
  await thinking.click();
  await expect(thinking).toHaveAttribute("aria-pressed", pressed!);
  await files.click();
  const filesMenu = page.getByRole("dialog", { name: "Choose files", exact: true });
  await expect(filesMenu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(filesMenu).toBeHidden();
  await project.click();
  const projectMenu = page.getByRole("dialog", { name: "Choose project", exact: true });
  await expect(projectMenu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(projectMenu).toBeHidden();
}

test("signed-in Add menu uses one scroll region in a short desktop viewport", async ({
  page,
}, info) => {
  test.skip(page.viewportSize()!.width < 768, "Desktop Popover regression; phones use a sheet.");
  await page.setViewportSize({ width: 1180, height: 757 });
  await fixture(page, "dark", true);
  await page.goto("/");
  await waitForKovaHydration(page);
  const trigger = page.getByRole("button", { name: "Attach", exact: true });
  const menu = page.getByRole("dialog", { name: "Attach files and tools", exact: true });
  const input = page.getByRole("textbox", { name: "Message KovaGPT" });
  await input.fill("Keep this draft");
  const coarsePointer = await page.evaluate(
    () => matchMedia("(width < 1024px) and (any-pointer: coarse)").matches,
  );
  const attachmentActions = [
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

  async function expectViewportBounds() {
    const box = await menu.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(7);
    expect(box!.y + box!.height).toBeLessThanOrEqual(750);
  }

  for (let opening = 0; opening < 2; opening++) {
    await trigger.click();
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAttribute("data-side", /^(top|bottom)$/);
    await page.keyboard.press("Home");
    await expect(menu.getByRole("button", { name: /^Add photos & files/ })).toBeFocused();
    await page.keyboard.press("End");
    // The removed goal must not reappear or interrupt keyboard traversal.
    await expect(menu.getByRole("button", { name: /set a goal/i })).toHaveCount(0);
    await expect(menu.getByRole("button", { name: "Drawing", exact: true })).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(menu.getByRole("button", { name: /^Work in a project/ })).toBeFocused();
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowDown");
    await expect(menu.getByRole("button", { name: /^Add photos & files/ })).toBeFocused();
    await expectViewportBounds();
    await expect
      .poll(() =>
        menu.evaluate((element) =>
          element.getAnimations().every((animation) => animation.playState !== "running"),
        ),
      )
      .toBe(true);
    await expectViewportBounds();
    expect(
      await menu.evaluate((element) =>
        [element, ...element.querySelectorAll<HTMLElement>("*")]
          .filter(
            (node) =>
              /^(auto|scroll)$/.test(getComputedStyle(node).overflowY) &&
              node.scrollHeight > node.clientHeight + 1,
          )
          .map((node) => node === element),
      ),
    ).not.toContain(false);
    for (const name of attachmentActions) {
      const action = menu.getByRole("button", { name: new RegExp(`^${name}`) });
      await action.evaluate((element) =>
        element.scrollIntoView({ block: "center", inline: "nearest" }),
      );
      await expect(action).toBeInViewport({ ratio: 1 });
      if (coarsePointer) expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    if (opening === 0)
      await page.screenshot({
        path: info.outputPath("signed-in-add-menu-initial.png"),
        animations: "disabled",
      });

    const controls = menu
      .locator("button:not(:disabled),a[href],summary")
      .filter({ visible: true });
    await page.keyboard.press("End");
    await expect(controls.last()).toBeFocused();
    await expect(controls.last()).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Home");
    for (let index = 0; index < (await controls.count()); index++) {
      await expect(controls.nth(index)).toBeFocused();
      await expect(controls.nth(index)).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("ArrowDown");
    }
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(input).toHaveValue("Keep this draft");
  }
});

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: empty composer, menus, files and focus`, async ({ page }, info) => {
    await fixture(page, theme);
    await page.goto("/");
    await waitForKovaHydration(page);
    const input = page.getByRole("textbox", { name: "Message KovaGPT" });
    await expect(input).toBeEnabled();
    await geometry(page);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: info.outputPath(`home-empty-${theme}.png`),
      fullPage: true,
      animations: "disabled",
    });
    await input.click();
    await expect(page.locator(".spec400-composer")).toHaveCSS("outline-style", "none");
    await page.getByRole("button", { name: "Expand input", exact: true }).focus();
    await page.keyboard.press("Shift+Tab");
    await expect(input).toBeFocused();
    await expect(page.locator(".spec400-composer")).toHaveCSS("outline-style", "none");
    await input.fill("Plan a thoughtful product launch");
    await input.press("Shift+Enter");
    await input.pressSequentially("Keep the next steps clear.");
    await expect(input).toHaveValue("Plan a thoughtful product launch\nKeep the next steps clear.");
    await page.screenshot({
      path: info.outputPath(`home-${theme}.png`),
      fullPage: true,
      animations: "disabled",
    });
    await page.getByRole("button", { name: "Attach", exact: true }).click();
    const menu = page.getByRole("dialog", {
      name: /^(Attach files and tools|Attach to your message|Attach)$/,
    });
    await expect(menu).toBeVisible();
    await expect(menu.locator(".kova-composer-quick-menu > button")).toHaveCount(9);
    await page.screenshot({
      path: info.outputPath(`add-menu-${theme}.png`),
      fullPage: true,
      animations: "disabled",
    });
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await page.getByLabel("Choose files", { exact: true }).setInputFiles({
      name: "Draft notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "Synthetic draft attachment.\n\nProject launch notes\n\n1. Review the launch checklist.\n2. Confirm the schedule and responsibilities.\n3. Record feedback before publishing.\n\nKeep the next steps clear and practical.",
      ),
    });
    await expect(page.getByLabel("Remove Draft notes.txt", { exact: true })).toBeVisible();
    const preview = page.getByRole("button", { name: "Inspect Draft notes.txt", exact: true });
    await preview.click();
    const settings = page.getByRole("dialog", { name: "Draft notes.txt", exact: true });
    await expect(settings).toBeVisible();
    await expect(settings).toContainText("Synthetic draft attachment.");
    const desktop = page.viewportSize()!.width >= 1024;
    await expect(settings).toHaveAttribute("data-attachment-preview", desktop ? "docked" : "full");
    await expect(settings).toHaveCSS("border-radius", "0px");
    if (desktop) await expectPreviewComposerControls(page);
    await expect(settings.locator(".kova-reference-continuous-text")).toBeVisible();
    await settings.getByLabel("File options").click();
    await expect(settings.getByRole("button", { name: "Copy text" })).toBeVisible();
    await settings.getByRole("button", { name: "File info" }).click();
    await expect(settings.getByText(/bytes/)).toBeVisible();
    await settings.getByRole("button", { name: "Zoom in", exact: true }).click();
    await expect(settings.getByRole("button", { name: "Reset zoom" })).toHaveText("125%");
    await settings.getByRole("button", { name: "Reset zoom" }).click();
    await settings.getByLabel("File options").click();
    await expect(settings.getByRole("button", { name: "Download file" })).toBeVisible();
    await expect(settings.getByRole("button", { name: "Share", exact: true })).toBeVisible();
    if (desktop) {
      const divider = page.getByRole("separator", {
        name: "Resize conversation and attachment preview",
      });
      await divider.focus();
      const oldWidth = (await settings.boundingBox())!.width;
      await divider.press("ArrowRight");
      await expect.poll(async () => (await settings.boundingBox())!.width).toBeLessThan(oldWidth);
      await settings.getByRole("button", { name: "Expand preview" }).click();
      await expect(page.locator("#conversation-pane")).toBeHidden();
      await settings.getByRole("button", { name: "Exit full view" }).click();
      await expect(page.locator("#conversation-pane")).toBeVisible();
    }
    await page.screenshot({
      path: info.outputPath(`home-file-preview-${theme}.png`),
      animations: "disabled",
    });
    await page.keyboard.press("Escape");
    await expect(preview).toBeFocused();
    await expect(input).toHaveValue(/Plan a thoughtful product launch/);
    if (!desktop) await expectPreviewComposerControls(page);
  });

  test(`${theme}: home image preview clears the toolbar and reaches the top`, async ({
    page,
  }, info) => {
    await fixture(page, theme, true);
    await page.goto("/");
    await waitForKovaHydration(page);
    const desktop = page.viewportSize()!.width >= 1024;
    const toolbar = page.locator(
      desktop ? ".kova-desktop-topbar" : ".kova-topbar:not(.kova-desktop-topbar)",
    );
    const offer = toolbar.getByRole("button", { name: /Free offer/ });
    const temporary = toolbar.getByRole("button", { name: "Start temporary chat", exact: true });
    await expect(offer).toBeVisible();
    await expect(temporary).toBeVisible();
    const input = page.getByRole("textbox", { name: "Message KovaGPT" });
    await input.fill("Keep this image draft");
    await page.getByLabel("Choose files", { exact: true }).setInputFiles({
      name: "Classroom.webp",
      mimeType: "image/webp",
      buffer: readFileSync("public/images/classroom-hero-restored-768.webp"),
    });
    const thumbnail = page.getByRole("button", { name: "Inspect Classroom.webp" });
    const preview = page.getByRole("dialog", { name: "Classroom.webp", exact: true });
    await expect(preview.or(thumbnail).first()).toBeVisible();
    if (!(await preview.isVisible())) await thumbnail.click();
    await expect(preview).toBeVisible();
    await expect(preview).toHaveAttribute("data-attachment-preview", "full");
    await expect(preview.getByRole("img", { name: "Classroom.webp" })).toBeVisible();
    await expect(preview.getByRole("button", { name: "Close image preview" })).toBeVisible();
    await expect(offer).toBeHidden();
    await expect(temporary).toBeHidden();
    await expect(preview.getByLabel("Image zoom")).toHaveValue("fit");
    await preview.getByLabel("Image zoom").selectOption("150");
    await expect(preview.getByLabel("Image zoom")).toHaveValue("150");
    await preview.getByLabel("Image zoom").selectOption("fit");
    for (const name of ["Markup", "Comment", "Remove BG", "Erase", "Resize"]) {
      await expect(preview.getByRole("button", { name, exact: true })).toBeVisible();
    }
    await expect(preview.getByRole("textbox", { name: "Describe edits" })).toBeVisible();
    await expect
      .poll(async () => {
        const b = await preview.boundingBox();
        return b && [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)];
      })
      .toEqual([0, 0, page.viewportSize()!.width, page.viewportSize()!.height]);
    await page.screenshot({
      path: info.outputPath(`home-image-preview-${theme}.png`),
      animations: "disabled",
    });
    await preview.getByRole("button", { name: "Close image preview" }).click();
    await expect(preview).toBeHidden();
    await expect(offer).toBeVisible();
    await expect(temporary).toBeVisible();
    await expect(input).toHaveValue("Keep this image draft");
    await thumbnail.click();
    await expect(preview).toBeVisible();
    await expect(preview.getByLabel("Image zoom")).toHaveValue("fit");
    await preview.getByLabel("Image menu").click();
    await expect(preview.getByRole("button", { name: "Copy image" })).toBeVisible();
    await expect(preview.getByRole("button", { name: "Share", exact: true })).toBeVisible();
    await preview.getByRole("button", { name: "Remove attachment" }).click();
    await expect(preview).toBeHidden();
    await expect(thumbnail).toBeHidden();
    await expect(input).toHaveValue("Keep this image draft");
  });

  test(`${theme}: desktop image preview keeps composer stable`, async ({ page }) => {
    const desktop = await page.evaluate(() => {
      return innerWidth >= 1024 && !matchMedia("(pointer: coarse)").matches;
    });
    test.skip(!desktop, "Desktop pointer composer only.");
    await fixture(page, theme, true, true);
    await page.goto("/");
    await waitForKovaHydration(page);
    await expect(page.getByText("Draft a release checklist.", { exact: true })).toBeVisible();
    const composer = page.locator(".spec400-composer");
    const input = composer.getByRole("textbox", { name: "Message KovaGPT" });
    await input.fill("Keep this image draft");
    await expect(composer).toHaveCSS("display", "grid");
    const attach = composer.getByRole("button", { name: "Attach", exact: true });
    await attach.click();
    const menu = page.getByRole("dialog", { name: "Attach files and tools", exact: true });
    const chooser = page.waitForEvent("filechooser");
    await menu.getByRole("button", { name: "Add photos & files", exact: true }).click();
    const photo =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zf1sAAAAASUVORK5CYII=";
    await (
      await chooser
    ).setFiles({
      name: "Desktop image.png",
      mimeType: "image/png",
      buffer: Buffer.from(photo, "base64"),
    });
    const preview = page.getByRole("dialog", { name: "Desktop image.png", exact: true });
    await expect(preview).toBeVisible();
    await expect(preview.getByRole("img")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(preview).toBeHidden();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("Keep this image draft");
    await expect(composer).toHaveCSS("display", "grid");
    const thumbnail = composer.getByRole("button", { name: "Inspect Desktop image.png" });
    await expect(thumbnail).toBeVisible();
    const tile = (await thumbnail.boundingBox())!;
    const field = (await input.boundingBox())!;
    const control = (await attach.boundingBox())!;
    expect(tile.y + tile.height).toBeLessThanOrEqual(field.y + 1);
    expect(control.x + control.width).toBeLessThanOrEqual(field.x + 1);
    await thumbnail.click();
    await expect(preview).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(thumbnail).toBeFocused();
  });

  test(`${theme}: saved conversation preserves edit drafts and clipboard fallback`, async ({
    page,
  }, info) => {
    await fixture(page, theme, true, true);
    await page.goto("/");
    await waitForKovaHydration(page);
    const input = page.getByRole("textbox", { name: "Message KovaGPT" });
    await expect(page.getByText("Draft a release checklist.", { exact: true })).toBeVisible();
    await geometry(page);
    await input.fill("My unsent follow-up");
    await page.getByLabel("Choose files", { exact: true }).setInputFiles({
      name: "Keep.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Keep this local draft."),
    });
    await expect(page.getByLabel("Remove Keep.txt", { exact: true })).toBeVisible();
    if (page.viewportSize()!.width >= 1024) {
      const card = page.getByRole("button", { name: "Inspect Keep.txt", exact: true });
      const preview = card.locator(".file-attachment-thumbnail");
      await expect(preview).toBeVisible();
      const color = await preview.evaluate((el) => getComputedStyle(el).backgroundColor);
      await expect(card.locator(".spec400-chip-labels")).toHaveCSS("background-color", color);
    }
    if (page.viewportSize()!.height <= 500) {
      // Routine account reconnection stays silent, including compact landscape.
      await expect(page.getByText("Retry chat sync", { exact: true })).toHaveCount(0);
      await expect
        .poll(async () => {
          const dock = await page.locator(".spec400-composer-dock").boundingBox();
          return dock!.y + dock!.height;
        })
        .toBeLessThanOrEqual(page.viewportSize()!.height + 1);
    }
    await page.locator(".kova-user-message").last().click({ button: "right" });
    await page.getByRole("menuitem", { name: "Edit message", exact: true }).click();
    await expect(input).toHaveValue("Draft a release checklist.");
    await input.fill("A revised prompt");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(input).toHaveValue("My unsent follow-up");
    await expect(page.getByLabel("Remove Keep.txt", { exact: true })).toBeVisible();
    await expect(input).toBeFocused();
    await page.screenshot({
      path: info.outputPath(`conversation-${theme}.png`),
      fullPage: true,
      animations: "disabled",
    });
    if (page.viewportSize()!.width >= 1024) {
      await page.locator(".kova-user-message").last().click({ button: "right" });
      await page.getByRole("menuitem", { name: "Edit message", exact: true }).click();
      await revealSidebar(page);
      await page.getByRole("button", { name: "Open chat Second review chat", exact: true }).click();
      await expect(input).toHaveValue("Second chat draft");
      await expect(page.getByText("Editing a previous prompt", { exact: true })).toHaveCount(0);
      await expect(page.getByLabel("Remove Keep.txt", { exact: true })).toHaveCount(0);
      await revealSidebar(page);
      await page
        .getByRole("button", { name: "Open chat Composer review chat", exact: true })
        .click();
      await expect(input).toHaveValue("My unsent follow-up");
      await expect(page.getByLabel("Remove Keep.txt", { exact: true })).toBeVisible();
    }
    await page.getByRole("button", { name: "Copy response", exact: true }).first().click();
    const copy = page.getByRole("dialog", { name: "Copy response", exact: true });
    await expect(copy).toBeVisible();
    await expect(copy.getByRole("textbox", { name: "Response text to copy" })).toBeFocused();
    await expect(copy.getByRole("textbox", { name: "Response text to copy" })).toHaveValue(
      /A practical release checklist/,
    );
    await copy.getByRole("button", { name: "Close", exact: true }).first().click();
    await expect(
      page.getByRole("button", { name: "Copy response", exact: true }).first(),
    ).toBeFocused();
  });
}

test("v11 shared controls preserve chat data and return focus", async ({ page }, info) => {
  await coreFixture(page, "dark");
  const copied: string[] = [];
  await page.route("**/_serverFn/**", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    if (!functionNames.get(id)?.startsWith("importChatToProject_")) return route.fallback();
    copied.push(route.request().postData() ?? "");
    return route.fulfill({
      json: { result: { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }, context: {} },
    });
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT" });
  await input.fill("Keep this unsent draft");
  await revealSidebar(page);
  if (await page.getByRole("navigation", { name: "Primary navigation", exact: true }).isVisible()) {
    await page.getByRole("button", { name: "Open chat Composer review chat", exact: true }).hover();
  }
  await page.getByRole("button", { name: "Options for Composer review chat", exact: true }).click();
  await page.getByRole("menuitem", { name: "Move to project", exact: true }).click();
  const projectChoice = page.getByRole("menuitem", { name: "Review project", exact: true });
  // Touch menus expand inline; short landscape screens scroll their own list.
  await projectChoice.scrollIntoViewIfNeeded();
  await expect(projectChoice).toBeInViewport({ ratio: 1 });
  expect((await projectChoice.boundingBox())!.width).toBeGreaterThanOrEqual(160);
  await expect
    .poll(() =>
      projectChoice.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
        );
      }),
    )
    .toBe(true);
  await projectChoice.click();
  const projectDialog = page.getByRole("dialog", { name: "Move to project", exact: true });
  await expect(
    projectDialog.getByRole("button", { name: "Move to project", exact: true }),
  ).toBeEnabled();
  await projectDialog.getByRole("button", { name: "Move to project", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Chat moved", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open project chat" })).toHaveAttribute(
    "href",
    /\/projects\/[^/]+\/chat\/cccccccc-cccc-4ccc-8ccc-cccccccccccc$/,
  );
  expect(copied).toHaveLength(1);
  expect(copied[0]).toContain("Draft a release checklist.");
  expect(copied[0]).not.toContain("Keep this unsent draft");
  const retained = await page.evaluate(
    async ({ owner, chatA }) => {
      const record = await new Promise<{
        archived: boolean;
        local: { messages: { content: string }[] };
      }>((resolve, reject) => {
        const opening = indexedDB.open("kovagpt-chat-history-v1", 1);
        opening.onerror = () => reject(opening.error);
        opening.onupgradeneeded = () => {
          opening.transaction?.abort();
          reject(new Error("The durable history store is missing"));
        };
        opening.onsuccess = () => {
          const db = opening.result;
          const tx = db.transaction("records", "readonly");
          const request = tx.objectStore("records").get([owner, chatA]);
          request.onsuccess = () => resolve(request.result?.record);
          request.onerror = () => reject(request.error);
          tx.oncomplete = () => db.close();
        };
      });
      return { record, draft: localStorage.getItem(`kova-draft-v2:user:${owner}:${chatA}`) };
    },
    { owner, chatA },
  );
  // Moving stores the durable project copy and removes the ordinary-history source.
  expect(retained.record?.local ?? null).toBeNull();
  expect(retained.draft).toBe("Keep this unsent draft");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(input).toHaveValue("Keep this unsent draft");
  // Done dismisses the move receipt. The original no longer belongs in ordinary history.
  await expect(page.getByRole("dialog", { name: "Chat moved" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Open chat Composer review chat", exact: true }),
  ).toHaveCount(0);

  await page.goto("/");
  await waitForKovaHydration(page);
  const sidebar = await revealSidebar(page);
  await sidebar.getByRole("button", { name: "New chat", exact: true }).click();
  if (await page.getByRole("dialog", { name: "Primary navigation", exact: true }).isVisible())
    await dismissMobileSidebar(page);
  await input.fill("Keep this unsent draft");
  const temporary = page.getByRole("button", { name: "Start temporary chat", exact: true });
  await temporary.click();
  await expect(
    page.getByRole("dialog", { name: "Start a temporary chat", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(temporary).toBeFocused();
  await expect(input).toHaveValue("Keep this unsent draft");

  await page.goto("/projects/33333333-3333-4333-8333-333333333333");
  await waitForKovaHydration(page);
  await page.getByRole("button", { name: "More project tools", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Timers", exact: true }).click();
  const timer = page.getByRole("button", { name: "Timers", exact: true });
  await timer.click();
  const timerPanel = page.getByRole("region", { name: "Timer controls", exact: true });
  await expect(timerPanel).toBeVisible();
  const panelBox = await timerPanel.boundingBox();
  expect(panelBox!.x).toBeGreaterThanOrEqual(0);
  expect(panelBox!.x + panelBox!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.keyboard.press("Escape");
  await expect(timerPanel).toBeHidden();
  await expect(timer).toBeFocused();
});

test("guest account gate prevents messaging and restores login focus", async ({ page }) => {
  await fixture(page, "light", false);
  let requests = 0;
  await page.route("**/api/chat", (route) => {
    requests++;
    return route.abort("blockedbyclient");
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  await expect(page.getByRole("textbox", { name: "Message KovaGPT" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Attach", exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Continue with email", exact: true }),
  ).toBeVisible();
  // The homepage opens auth inline; paid entry still exercises the shared modal.
  await page.goto("/pricing");
  await waitForKovaHydration(page);
  await page.getByRole("button", { name: "Upgrade to Plus", exact: true }).click();
  await expect(page).toHaveURL(/\/subscribe\?plan=plus_monthly/);
  const login = page.getByRole("button", { name: "Sign in to continue", exact: true });
  await login.click();
  const dialog = page.getByRole("dialog", { name: "Log in to Kova", exact: true });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(login).toBeFocused();
  expect(requests).toBe(0);
});

test("authenticated send reaches the actual request path and reports provider failure", async ({
  page,
}) => {
  await fixture(page, "light", true);
  let requests = 0;
  await page.route("**/api/chat", (route) => {
    requests++;
    return route.fulfill({
      status: 503,
      json: {
        error: "Provider unavailable",
        category: "model_provider_failure",
        retryable: false,
        requestId: "composer-local-test",
      },
    });
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT" });
  await expect(input).toBeEnabled();
  await input.fill("Review this authenticated draft");
  await page.getByTestId("send-button").click();
  await expect.poll(() => requests).toBe(1);
  await expect(
    page.getByText(/Provider unavailable|AI provider had a hiccup/).first(),
  ).toBeVisible();
});

test("voice stays disconnected while typing, attachments and Stop retain their contracts", async ({
  page,
}, info) => {
  await fixture(page, "dark");
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: () => {
        document.documentElement.dataset.unexpectedMicrophoneRequest = "true";
        return Promise.reject(new Error("Microphone access is forbidden in this UI test"));
      },
    });
  });
  let requests = 0;
  let releaseResponse!: () => void;
  const pendingResponse = new Promise<void>((resolve) => {
    releaseResponse = resolve;
  });
  await page.route("**/api/chat", async (route) => {
    requests++;
    await pendingResponse;
    await route.fulfill({ status: 503, json: { error: "Local fixture stopped" } }).catch(() => {});
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT" });
  const voice = page.getByRole("button", { name: "Type with voice", exact: true });
  await expect(input).toBeEnabled();
  await expect(voice).toBeEnabled();
  await expect(page.getByTestId("send-button")).toBeDisabled();
  await geometry(page);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath("voice-empty-dark.png"), animations: "disabled" });
  await voice.click();
  const dialog = page.getByRole("region", { name: "Type with voice", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Dictation is unavailable right now");
  await page.screenshot({
    path: info.outputPath("voice-not-connected.png"),
    animations: "disabled",
  });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(voice).toBeFocused();
  expect(requests).toBe(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-unexpected-microphone-request");

  await input.fill(" ");
  await expect(voice).toBeVisible();
  await expect(page.getByTestId("send-button")).toBeDisabled();
  await input.fill("A typed draft");
  await expect(page.getByTestId("send-button")).toBeEnabled();
  await expect(input).toBeFocused();
  await input.dispatchEvent("compositionstart", { data: "あ" });
  await input.dispatchEvent("keydown", { key: "Enter", code: "Enter", isComposing: true });
  await expect(input).toHaveValue("A typed draft");
  expect(requests).toBe(0);
  await input.dispatchEvent("compositionend", { data: "あ" });
  await page.screenshot({
    path: info.outputPath("voice-switched-to-send.png"),
    animations: "disabled",
  });
  await input.fill("");
  await expect(voice).toBeVisible();
  await expect(input).toBeFocused();

  await page.getByLabel("Choose files", { exact: true }).setInputFiles({
    name: "Voice test.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Synthetic attachment-only message."),
  });
  await expect(page.getByLabel("Remove Voice test.txt", { exact: true })).toBeVisible();
  await expect(voice).toBeVisible();
  await expect(page.getByTestId("send-button")).toBeEnabled();
  await page.getByTestId("send-button").click();
  await expect.poll(() => requests).toBe(1);
  await expect(page.getByRole("button", { name: "Stop generating", exact: true })).toBeVisible();
  await expect(voice).toBeDisabled();
  await expect(page.getByTestId("send-button")).toHaveCount(0);
  await page.getByRole("button", { name: "Stop generating", exact: true }).click();
  releaseResponse();
  await expect(page.getByRole("button", { name: "Stop generating", exact: true })).toHaveCount(0);
  await expect(voice).toBeVisible();
  await geometry(page);

  const thinking = page.getByTestId("thinking-toggle");
  await thinking.click();
  await expect(thinking).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("model-selector-trigger")).toHaveCount(0);
});

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: Free composer keeps a quiet writing surface and offers Thinking`, async ({
    page,
  }, info) => {
    await fixture(page, theme);
    await page.goto("/");
    await waitForKovaHydration(page);
    const input = page.getByRole("textbox", { name: "Message KovaGPT" });
    await input.click();
    await expect(input).toHaveCSS("outline-style", "none");
    await input.fill("Keep this draft while choosing Thinking");
    const thinking = page.getByTestId("thinking-toggle");
    await expect(thinking).toHaveAttribute("aria-pressed", "false");
    await thinking.click();
    await expect(thinking).toHaveAttribute("aria-pressed", "true");
    await expect(thinking).toHaveCSS("color", "rgb(59, 130, 246)");
    await expect(thinking.locator("svg")).toHaveCSS("color", "rgb(59, 130, 246)");
    await expect(page.getByTestId("model-selector-trigger")).toHaveCount(0);
    await expect(input).toHaveValue("Keep this draft while choosing Thinking");
    await geometry(page);
    await page.screenshot({
      path: info.outputPath(`free-pointer-${theme}.png`),
      animations: "disabled",
    });
  });
}

for (const tier of ["plus", "pro"] as const) {
  test(`${tier}: paid model selection remains available`, async ({ page }, info) => {
    await fixture(page, "dark", true, false, tier);
    await page.goto("/");
    await waitForKovaHydration(page);
    await expect(page.getByTestId("thinking-upgrade-button")).toHaveCount(0);
    const picker = page.getByTestId("model-selector-trigger").filter({ visible: true });
    await expect(picker).toBeVisible();
    await picker.click();
    const slider = page.getByRole("slider", { name: "Response effort", exact: true });
    await expect(slider).toHaveAttribute("max", tier === "pro" ? "5" : "4");
    await slider.press("ArrowRight");
    await slider.press("ArrowRight");
    await expect(slider).toHaveAttribute("aria-valuetext", "High");
    await expect(picker).toHaveAttribute(
      "aria-label",
      "Choose model and effort, Kova Xenon 5 High",
    );
    await expect(picker).toContainText("High");
    await page.keyboard.press("Escape");
    await geometry(page);
    await page.screenshot({
      path: info.outputPath(`${tier}-selected-model.png`),
      animations: "disabled",
    });
  });
}

test("requested polish: empty composer swaps voice and send and has compact attachment choices", async ({
  page,
}, info) => {
  await fixture(page, "dark", true);
  if (info.project.name === "desktop") {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value: "Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/537.36",
      }),
    );
  }
  await page.goto("/");
  await waitForKovaHydration(page);
  await expect(
    page.getByRole("button", { name: "Start with Write something", exact: true }),
  ).toHaveCount(0);
  const input = page.getByRole("textbox", { name: "Message KovaGPT" });
  await input.clear();
  await expect(page.getByTestId("voice-button")).toBeVisible();
  await expect(page.getByTestId("send-button")).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Type with voice", exact: true }).locator("svg"),
  ).toHaveCount(1);
  await expect(page.locator(".kova-dictation-wave")).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await input.fill("A draft stays editable");
  await expect(page.getByTestId("voice-button")).toBeHidden();
  await expect(page.getByTestId("send-button")).toBeVisible();
  const touchLayout = await page.evaluate(() => matchMedia("(width < 1024px)").matches);
  const sendTarget = await page.getByTestId("send-button").boundingBox();
  expect(sendTarget!.width).toBe(touchLayout ? 44 : 36);
  expect(sendTarget!.height).toBe(touchLayout ? 44 : 36);
  await input.clear();
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  const menu = page
    .getByRole("dialog", { name: "Attach", exact: true })
    .or(page.getByRole("dialog", { name: "Attach files and tools", exact: true }))
    .filter({ visible: true });
  await expect(menu.getByRole("button", { name: /^Add photos & files/ })).toBeVisible();
  await expect(menu.locator(".kova-composer-quick-menu > button")).toHaveCount(9);
  await expect(menu).toHaveCSS("border-top-width", "0px");
  await page.screenshot({
    path: info.outputPath("polish-attachment-menu.png"),
    animations: "disabled",
  });
});

test("requested polish: Health and Finances own separate connection panels without tab counts", async ({
  page,
}, info) => {
  await coreFixture(page, "dark");
  await page.goto("/apps");
  await waitForKovaHydration(page);
  const tabs = page.getByRole("tablist", { name: "Connections", exact: true });
  for (const name of ["All", "Connected", "Health", "Finances"]) {
    await expect(tabs.getByRole("tab", { name, exact: true })).toBeVisible();
  }
  await tabs.getByRole("tab", { name: "Finances", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Spending", exact: true })).toBeVisible();
  await expect(page.getByText("$12,483.92", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bank accounts", exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "A new way to manage your health", exact: true }),
  ).toBeHidden();
  await page.screenshot({ path: info.outputPath("polish-finances.png"), animations: "disabled" });
  await tabs.getByRole("tab", { name: "Health", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "A new way to manage your health", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Spending", exact: true })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("polish-health.png"), animations: "disabled" });
});

test("requested polish: phone sidebar leaves a chat preview and settings has touch navigation", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone", "Mobile drawer geometry");
  await fixture(page, "dark", true);
  await page.goto("/");
  await waitForKovaHydration(page);
  const sidebar = await revealSidebar(page);
  const box = await sidebar.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(page.viewportSize()!.width - 64);
  expect(box!.width).toBeGreaterThan(260);
  await page.screenshot({ path: info.outputPath("polish-sidebar.png"), animations: "disabled" });
  const settings = await openCurrentSettings(page);
  await expect(settings).toBeVisible();
  await chooseSettingsSection(page, "General");
  await expect(
    settings.getByRole("switch", { name: "Live web search", exact: true }),
  ).toBeVisible();
  await expect(
    settings.getByRole("button", { name: "Back to settings", exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath("polish-settings.png"), animations: "disabled" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: temporary chat notice and draft controls`, async ({ page }, info) => {
    await fixture(page, theme, true);
    await page.goto("/");
    await waitForKovaHydration(page);
    const draft = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
    await draft.fill("Keep this unsent temporary-chat draft");
    const temporary = page
      .getByRole("button", { name: "Start temporary chat", exact: true })
      .filter({ visible: true })
      .first();
    await temporary.click();
    const dialog = page.getByRole("dialog", { name: "Start a temporary chat", exact: true });
    await dialog.getByRole("button", { name: "Start temporary chat", exact: true }).click();
    const banner = page.locator(".kova-temporary-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toHaveCSS("border-top-width", "0px");
    await banner.locator("summary").click();
    await expect(banner.getByText(/does not use or update saved memory/)).toBeVisible();
    await expect(draft).toHaveValue("Keep this unsent temporary-chat draft");
    await page.screenshot({
      path: info.outputPath("polish-temporary-chat.png"),
      animations: "disabled",
    });

    await page.getByRole("button", { name: "Turn off temporary chat", exact: true }).click();
    await expect(page.getByText("Temporary chat off", { exact: true })).toBeVisible();
    await expect(temporary).toBeVisible();
    await expect
      .poll(() =>
        temporary.evaluate((button) => {
          const rect = button.getBoundingClientRect();
          return button.contains(
            document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
          );
        }),
      )
      .toBe(true);
    await expect(page.getByText("Temporary chat off", { exact: true })).toBeVisible();
    await temporary.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("radio", { name: /Start fresh/ })).toBeChecked();
    await dialog.getByRole("radio", { name: /Use my existing context/ }).click();
    await dialog.getByRole("button", { name: "Start temporary chat", exact: true }).click();
    await banner.locator("summary").click();
    await expect(banner.getByText(/on with existing context/)).toBeVisible();
    await expect(draft).toHaveValue("Keep this unsent temporary-chat draft");
    await page.getByRole("button", { name: "Turn off temporary chat", exact: true }).click();
    await expect(draft).toHaveValue("Keep this unsent temporary-chat draft");
  });
}

test("critical sync chunk failures leave the signed-out page usable without account notices", async ({
  page,
}) => {
  await fixture(page, "dark", false);
  const failures = new Set<string>();
  await page.route(/\/assets\/(ChatHistorySync|WorkSyncStatus)-[^/?]+\.js(?:\?|$)/, (route) => {
    failures.add(new URL(route.request().url()).pathname);
    return route.fulfill({
      status: 503,
      contentType: "application/javascript",
      headers: { "Cache-Control": "no-store" },
      body: "",
    });
  });
  await page.goto("/pricing");
  await waitForKovaHydration(page);
  await expect.poll(() => failures.size).toBe(2);
  await expect(page.locator("[data-public-shell]")).toBeVisible();
  await expect(page.getByRole("alert", { name: "Chat history recovery", exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByRole("alert", { name: "Work sync recovery", exact: true })).toHaveCount(0);
});

test("simultaneous sync failures preserve chat controls in a short viewport", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await fixture(page, "dark", true);
  await page.route(/\/assets\/(ChatHistorySync|WorkSyncStatus)-[^/?]+\.js(?:\?|$)/, (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/javascript",
      headers: { "Cache-Control": "no-store" },
      body: "",
    }),
  );
  await page.goto("/");
  await waitForKovaHydration(page);
  const history = page.getByRole("alert", { name: "Chat history recovery", exact: true });
  const work = page.getByRole("alert", { name: "Work sync recovery", exact: true });
  await expect(history).toHaveCount(1);
  await expect(work).toHaveCount(1);
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  const draft = "Keep chat usable while both account modules recover.";
  await input.fill(draft);
  const originalInput = await input.elementHandle();
  const notices = page.locator("[data-chat-notice-region]");
  await expect.poll(async () => (await notices.boundingBox())!.height).toBeLessThanOrEqual(118);
  await expect(input).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId("send-button")).toBeInViewport({ ratio: 1 });
  for (const [notice, link] of [
    [history, "Open chat in a new tab"],
    [work, "Open Work in a new tab"],
  ] as const) {
    const retry = notice.getByRole("button", { name: "Try again", exact: true });
    await retry.scrollIntoViewIfNeeded();
    await expect(retry).toBeInViewport({ ratio: 1 });
    await retry.click();
    await expect(notice.getByRole("button", { name: "Trying again…", exact: true })).toBeDisabled();
    await expect(retry).toBeEnabled();
    const fresh = notice.getByRole("link", { name: link, exact: true });
    await fresh.scrollIntoViewIfNeeded();
    await expect(fresh).toBeInViewport({ ratio: 1 });
    await fresh.click({ trial: true });
    await expect(input).toHaveValue(draft);
    await expect(input).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("send-button")).toBeInViewport({ ratio: 1 });
    expect(await originalInput!.evaluate((node) => node.isConnected)).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({
    path: info.outputPath("combined-chunk-recovery-landscape.png"),
    animations: "disabled",
  });
});

test("history chunk failure keeps temporary text and attachments through manual recovery", async ({
  page,
}, info) => {
  await fixture(page, "dark", true, false, "free", { preserveStorageOnReload: true });
  const historyChunk = /\/assets\/ChatHistorySync-[^/?]+\.js(?:\?|$)/;
  let failedRequests = 0;
  const freshModule = Promise.withResolvers<void>();
  page.context().on("response", (response) => {
    if (
      historyChunk.test(response.url()) &&
      response.status() === 200 &&
      response.frame().page() !== page
    )
      freshModule.resolve();
  });
  await page.context().route(historyChunk, (route) => {
    if (route.request().frame().page() !== page) return route.continue();
    failedRequests += 1;
    return route.fulfill({
      status: 503,
      contentType: "application/javascript",
      headers: { "Cache-Control": "no-store" },
      body: "",
    });
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  const recovery = page.getByRole("alert", { name: "Chat history recovery", exact: true });
  await expect(recovery).toHaveCount(1);
  await expect(recovery).toBeVisible();
  expect(failedRequests).toBeGreaterThan(0);
  await page
    .getByRole("button", { name: "Start temporary chat", exact: true })
    .filter({ visible: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: "Start a temporary chat", exact: true });
  await dialog.getByRole("button", { name: "Start temporary chat", exact: true }).click();
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  const draft = "Keep this private temporary draft in its current tab.";
  await input.fill(draft);
  await page.getByLabel("Choose files", { exact: true }).setInputFiles({
    name: "Recovery notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Keep this unsent attachment in the mounted workspace."),
  });
  const attachment = page.getByRole("button", { name: "Remove Recovery notes.txt", exact: true });
  await expect(attachment).toBeVisible();
  const originalInput = await input.elementHandle();
  expect(originalInput).not.toBeNull();
  await recovery.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(recovery.getByRole("button", { name: "Trying again…", exact: true })).toBeDisabled();
  await expect(recovery.getByRole("button", { name: "Try again", exact: true })).toBeEnabled();
  await expect(recovery).toHaveCount(1);
  await expect(input).toHaveValue(draft);
  await expect(attachment).toBeVisible();
  await expect(page.locator(".kova-temporary-banner")).toBeVisible();
  expect(await originalInput!.evaluate((node) => node.isConnected)).toBe(true);
  const newTab = recovery.getByRole("link", { name: "Open chat in a new tab", exact: true });
  await expect(newTab).toHaveAttribute("href", "/");
  await expect(newTab).toHaveAttribute("rel", "noopener noreferrer");
  await expect(recovery).toContainText(
    "Temporary Chat drafts and all attachments stay in this tab.",
  );
  const opened = page.waitForEvent("popup");
  await newTab.click();
  const next = await opened;
  await expect(next).toHaveURL(new URL("/", page.url()).href);
  await freshModule.promise;
  // The synthetic auth fixture is page-scoped. Give this fresh tab the same
  // returning profile before verifying its authenticated chat surface.
  await fixture(next, "dark", true, false, "free", { preserveStorageOnReload: true });
  await next.reload();
  await waitForKovaHydration(next);
  await expect(next.getByRole("textbox", { name: "Message KovaGPT", exact: true })).toBeEditable();
  await expect(next.getByRole("alert", { name: "Chat history recovery", exact: true })).toHaveCount(
    0,
  );
  await expect(input).toHaveValue(draft);
  await expect(attachment).toBeVisible();
  await expect(page.locator(".kova-temporary-banner")).toBeVisible();
  expect(await originalInput!.evaluate((node) => node.isConnected)).toBe(true);
  await next.close();
  await page.screenshot({
    path: info.outputPath("history-chunk-recovery.png"),
    animations: "disabled",
  });
});

test("a reply in another chat shows a top-right notification and an unread dot", async ({
  page,
}) => {
  await fixture(page, "dark", true, true);
  const requested = Promise.withResolvers<void>();
  const complete = Promise.withResolvers<void>();
  await page.route("**/api/chat", async (route) => {
    requested.resolve();
    await complete.promise;
    await route.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"choices":[{"delta":{"content":"The background reply is ready."}}]}\n\ndata: [DONE]\n\n',
    });
  });
  await page.goto("/");
  await waitForKovaHydration(page);

  const originChat = page.getByRole("button", {
    name: "Open chat Composer review chat",
    exact: true,
  });
  await revealSidebar(page);
  await originChat.click();
  await expect(page.getByText("Draft a release checklist.", { exact: true })).toBeVisible();
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  await input.fill("Finish this while I read another chat.");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await requested.promise;

  try {
    const sidebar = await revealSidebar(page);
    await sidebar
      .getByRole("button", { name: "Open chat Second review chat", exact: true })
      .click();
    await expect(input).toHaveValue("Second chat draft");
    await expect(page.getByText("New reply", { exact: true })).toHaveCount(0);
  } finally {
    complete.resolve();
  }

  const horizontal = page.viewportSize()!.width >= 1024 ? "right" : "center";
  const notification = page
    .locator(`[data-sonner-toast][data-x-position="${horizontal}"][data-y-position="top"]`)
    .filter({ hasText: "New reply" });
  await expect(notification).toContainText("Composer review chat");
  const closeNotice = notification.getByRole("button", { name: "Close toast", exact: true });
  await closeNotice.click({ trial: true });
  if (horizontal === "center") {
    const header = page.locator(".kova-topbar").filter({ visible: true }).first();
    const headerBox = await header.boundingBox();
    expect(headerBox).not.toBeNull();
    const closeTarget = await closeNotice.evaluate((button) => {
      const box = button.getBoundingClientRect();
      const style = getComputedStyle(button);
      const target = getComputedStyle(button, "::after");
      const pixels = (value: string) => Number.parseFloat(value) || 0;
      const coarse = matchMedia("(pointer: coarse)").matches;
      const top = box.top + pixels(style.borderTopWidth) + pixels(target.top);
      const left = box.left + pixels(style.borderLeftWidth) + pixels(target.left);
      const width = pixels(target.width);
      const height = pixels(target.height);
      const hitPoints = [
        { x: box.x + box.width / 2, y: top + 1 },
        { x: box.x + box.width / 2, y: top + height - 1 },
        { x: left + 1, y: box.y + box.height / 2 },
        { x: left + width - 1, y: box.y + box.height / 2 },
      ];
      return {
        coarse,
        top: coarse ? top : box.top,
        left,
        right: left + width,
        viewportWidth: innerWidth,
        width,
        height,
        receivesHits: hitPoints.every(({ x, y }) =>
          button.contains(document.elementFromPoint(x, y)),
        ),
      };
    });
    expect(closeTarget.top).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height);
    if (closeTarget.coarse) {
      expect(closeTarget.width).toBeGreaterThanOrEqual(44);
      expect(closeTarget.height).toBeGreaterThanOrEqual(44);
      expect(closeTarget.left).toBeGreaterThanOrEqual(0);
      expect(closeTarget.right).toBeLessThanOrEqual(closeTarget.viewportWidth);
      expect(closeTarget.receivesHits).toBe(true);
      await closeNotice.click({ trial: true, position: { x: 10, y: 30 } });
    }
    await header.getByRole("button", { name: "Open menu", exact: true }).click({ trial: true });
    await header
      .getByRole("button", { name: "Start temporary chat", exact: true })
      .click({ trial: true });
  }
  await page.screenshot({
    path: test.info().outputPath("background-reply-header.png"),
    animations: "disabled",
  });
  const sidebar = await revealSidebar(page);
  const dot = originChat.getByTestId("chat-unread-dot");
  await expect(dot).toHaveCSS("background-color", "rgb(124, 196, 255)");
  await expect(originChat).toHaveAttribute("aria-description", "Unread reply");
  if ((await sidebar.getAttribute("role")) === "dialog") await dismissMobileSidebar(page);
  await notification.getByRole("button", { name: "Open chat", exact: true }).click();
  await expect(page.getByText("The background reply is ready.", { exact: true })).toBeVisible();
  await revealSidebar(page);
  await expect(dot).toHaveCount(0);
});
