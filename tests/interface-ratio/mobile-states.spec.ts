import { verifyPhoneSettings } from "../e2e/phone-settings";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { fixture, owner } from "../e2e/actual-app-fixture";
import { waitForCommittedChat } from "../e2e/chat-history-commit";
import { coreFixture } from "../e2e/core-app-fixture";
import { revealSidebar, usesSidebarDrawer } from "../e2e/current-ui";
import { waitForKovaHydration } from "../e2e/hydration";

async function expectReachable(control: Locator, top: number, bottom: number) {
  await expect(control).toBeVisible();
  await expect(async () => {
    const geometry = await control.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      const ancestors = [];
      for (
        let node = element.parentElement;
        node && ancestors.length < 6;
        node = node.parentElement
      ) {
        const style = getComputedStyle(node);
        ancestors.push({
          className: node.className,
          box: node.getBoundingClientRect().toJSON(),
          scrollTop: node.scrollTop,
          maxHeight: style.maxHeight,
          minHeight: style.minHeight,
          flex: style.flex,
          overflow: style.overflow,
          translate: style.translate,
          transform: style.transform,
        });
      }
      return {
        top: box.top,
        bottom: box.bottom,
        left: box.left,
        right: box.right,
        width: document.documentElement.clientWidth,
        receivesPointer: hit !== null && element.contains(hit),
        hit: hit?.outerHTML.slice(0, 250),
        ancestors,
      };
    });
    expect(geometry.top, JSON.stringify(geometry)).toBeGreaterThanOrEqual(top - 1);
    expect(geometry.bottom, JSON.stringify(geometry)).toBeLessThanOrEqual(bottom + 1);
    expect(geometry.left).toBeGreaterThanOrEqual(0);
    expect(geometry.right).toBeLessThanOrEqual(geometry.width + 1);
    expect(geometry.receivesPointer, JSON.stringify(geometry)).toBe(true);
  }).toPass({ timeout: 5_000 });
}

async function simulateKeyboard(page: Page, height: number, top: number) {
  await page.evaluate(
    ({ height, top }) => {
      const visual = window.visualViewport!;
      Object.defineProperties(visual, {
        height: { configurable: true, value: height },
        offsetTop: { configurable: true, value: top },
      });
      visual.dispatchEvent(new Event("resize"));
      visual.dispatchEvent(new Event("scroll"));
    },
    { height, top },
  );
  await expect(page.locator("html")).toHaveAttribute("data-kova-keyboard");
}

test("committed mobile composition survives an immediate attachment change", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone-320");
  await fixture(page, "dark", true, false, "plus");
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  const draft = "下書きを残す\nKeep the draft.";
  await input.focus();
  await input.evaluate((field: HTMLTextAreaElement, text) => {
    const dispatch = (type: string, data: string) =>
      field.dispatchEvent(new CompositionEvent(type, { data, bubbles: true }));
    dispatch("compositionstart", "");
    field.setRangeText(text, 0, field.value.length, "end");
    dispatch("compositionend", text);
  }, draft);
  await page.getByLabel("Choose files", { exact: true }).setInputFiles({
    name: "Composition notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Synthetic notes."),
  });
  await expect(page.getByLabel("Remove Composition notes.txt", { exact: true })).toBeVisible();
  await expect(input).toHaveValue(draft);
});

test("native mobile composition survives a render before its commit event", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone-320");
  await fixture(page, "light", true, false, "plus");
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  const draft = "入力中の下書き\nKeep the current edit.";
  await input.focus();
  await input.evaluate((field: HTMLTextAreaElement, text) => {
    field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    field.setRangeText(text, 0, field.value.length, "end");
  }, draft);

  await page.getByLabel("Choose files", { exact: true }).setInputFiles({
    name: "In-progress composition.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Test attachment"),
  });
  const remove = page.getByRole("button", { name: "Remove In-progress composition.txt" });
  await expect(remove).toBeVisible();
  await expect(input).toHaveValue(draft);
  await input.evaluate((field, text) => {
    field.dispatchEvent(new CompositionEvent("compositionend", { data: text, bubbles: true }));
  }, draft);
  await remove.click();
  await expect(input).toHaveValue(draft);
  await expect(page.getByRole("button", { name: "Send message", exact: true })).toBeEnabled();
});

test("rich replies preserve nested bullets and name checklist items", async ({ page }, info) => {
  test.skip(info.project.name !== "phone-390");
  await fixture(page, "light", true, true, "plus", {
    savedMessages: [
      {
        id: "ratio-rich-list",
        role: "assistant",
        content: "1. Check the result\n   - Verify the preview\n\n- [x] Confirm the checklist",
      },
    ],
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);

  const reply = page.locator(".kova-assistant-message .prose-chat");
  const bullet = reply.locator("ol > li > ul > li").filter({ hasText: "Verify the preview" });
  await expect(bullet).toHaveCSS("list-style-type", "disc");
  const task = reply.getByRole("checkbox", { name: "Confirm the checklist", exact: true });
  await expect(task).toBeChecked();
  await expect(task).toBeDisabled();
});

test("a transient history storage failure recovers without reloading or losing the draft", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone-390");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await fixture(page, "dark", true, true);
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    let unavailable = true;
    window.addEventListener("test:restore-chat-storage", () => {
      unavailable = false;
    });
    IDBFactory.prototype.open = function (name, version) {
      if (name === "kovagpt-chat-history-v1" && unavailable) {
        throw new DOMException("Storage temporarily unavailable", "UnknownError");
      }
      return version === undefined ? open.call(this, name) : open.call(this, name, version);
    };
  });
  await page.route("**/api/chat", (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"choices":[{"delta":{"content":"Recovered chat reply"}}]}\n\ndata: [DONE]\n\n',
    }),
  );
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  const draft = "Keep this draft across a browser storage retry.";
  const retry = page.getByRole("button", { name: "Sync now", exact: true });
  await expect(retry).toBeEnabled();
  await input.fill(draft);
  const send = page.getByRole("button", { name: "Send message", exact: true });
  await page.evaluate(() => window.dispatchEvent(new Event("test:restore-chat-storage")));
  await retry.click();
  await expect(retry).toBeHidden();
  await expect(input).toHaveValue(draft);
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page.getByText("Recovered chat reply", { exact: true })).toBeVisible();
  await waitForCommittedChat(page, draft);
  expect(errors).toEqual([]);
});

test("a transient history storage failure recovers automatically without a retry click", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone-390");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await fixture(page, "dark", true, true);
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    let failuresRemaining = 2;
    IDBFactory.prototype.open = function (name, version) {
      if (name === "kovagpt-chat-history-v1" && failuresRemaining > 0) {
        failuresRemaining--;
        throw new DOMException("Storage temporarily unavailable", "UnknownError");
      }
      return version === undefined ? open.call(this, name) : open.call(this, name, version);
    };
  });
  await page.route("**/api/chat", (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"choices":[{"delta":{"content":"Recovered chat reply"}}]}\n\ndata: [DONE]\n\n',
    }),
  );
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  const draft = "Keep this draft across a browser storage retry.";
  const retry = page.getByRole("button", { name: "Sync now", exact: true });
  await input.fill(draft);
  await expect(retry).toHaveCount(0);
  const send = page.getByRole("button", { name: "Send message", exact: true });
  await expect(send).toBeEnabled();
  await send.click();
  await expect(retry).toHaveCount(0);
  await expect(page.getByText("Recovered chat reply", { exact: true })).toBeVisible();
  await waitForCommittedChat(page, draft);
  expect(errors).toEqual([]);
});

test("chat search keeps the back button and message matches reachable above the keyboard", async ({
  page,
}, info) => {
  test.skip(!["phone-320", "phone-390", "landscape-844"].includes(info.project.name));
  await fixture(page, "dark", true, true);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const drawer = await revealSidebar(page);
  const trigger = drawer.getByRole("button", { name: "Search chats", exact: true });
  await trigger.click();
  const search = page.getByRole("dialog", { name: "Search chats", exact: true });
  const field = search.getByRole("searchbox");
  const back = search.getByRole("button", { name: "Close chat search", exact: true });
  await expect(field).toBeFocused();
  const height = Math.min(330, page.viewportSize()!.height - 140);
  await simulateKeyboard(page, height, 12);
  await field.fill("practical release unrelatedword");
  await expect(search.getByText("1 matching chat", { exact: true })).toBeAttached();
  const match = search.getByRole("button", { name: "Open chat Composer review chat", exact: true });
  await expect(match).toContainText("practical release checklist");
  await expectReachable(back, 12, 12 + height);
  await expectReachable(field, 12, 12 + height);
  await expectReachable(match, 12, 12 + height);
  await back.click();
  await expect(search).toBeHidden();
  await expect(drawer).toBeVisible();
  await expect(trigger).toBeFocused();
});

test("crossing the phone and tablet boundaries preserves the draft and model menu", async ({
  page,
}, info) => {
  test.skip(
    !["desktop-1440", "phone-390"].includes(info.project.name),
    "one fine and one coarse pointer sweep",
  );
  await coreFixture(page, "dark", "plus");
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  const draft = "Keep this draft across breakpoints.\nAnd keep the second line.";
  await input.fill(draft);
  for (const width of [767, 768, 1023, 1024, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(input).toHaveValue(draft);
    await expect(input).toHaveCSS("font-size", "16px");
    const mobileHeader = page.locator(".kova-chat-main > .kova-topbar:not(.kova-desktop-topbar)");
    if (await usesSidebarDrawer(page)) await expect(mobileHeader).toBeVisible();
    else await expect(mobileHeader).toBeHidden();
    const trigger = page.getByRole("button", { name: /^Choose model and effort/ });
    await trigger.click();
    const menu = page.getByRole("dialog", { name: "Select model", exact: true });
    await expect(menu).toBeVisible();
    if (width < 768) {
      // Phones anchor the popup directly above the chat bar at the bar's width.
      const bar = (await page.locator(".spec400-composer:visible").first().boundingBox())!;
      await expect.poll(async () => (await menu.boundingBox())?.width).toBeCloseTo(bar.width, 0);
      const above = (await menu.boundingBox())!;
      expect(above.y + above.height).toBeLessThanOrEqual(bar.y);
    } else await expect.poll(async () => (await menu.boundingBox())?.width).toBeCloseTo(282, 0);
    const box = (await menu.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(input).toHaveValue(draft);
    expect(
      await page.locator("html").evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
  }
});

test("tablet Settings remains inside the visible viewport when searching", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet-768");
  await fixture(page, "dark", true, true);
  await page.goto("/?settings=appearance", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  const field = settings.getByPlaceholder("Search settings");
  const close = settings.getByRole("button", { name: "Close settings", exact: true });
  await field.fill("appearance");
  await simulateKeyboard(page, 360, 24);
  await expectReachable(field, 24, 384);
  await expectReachable(close, 24, 384);
  await expect(settings.getByRole("tab", { name: "Appearance", exact: true })).toBeVisible();
  await close.click({ delay: 150 });
  await expect(settings).toBeHidden();
  await expect(page.locator("html")).not.toHaveAttribute("data-kova-keyboard");
});

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: mobile chrome resize and live text scaling preserve the draft and controls`, async ({
    page,
  }, info) => {
    test.skip(!["phone-320", "phone-390", "landscape-844"].includes(info.project.name));
    const { width, height } = page.viewportSize()!;
    const portrait = height > width;
    const safe = portrait
      ? { top: 44, right: 0, bottom: 34, left: 0 }
      : { top: 0, right: 47, bottom: 21, left: 47 };
    await fixture(page, theme, true, true, "plus");
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    const html = page.locator("html");
    await html.evaluate((root, insets) => {
      for (const [edge, value] of Object.entries(insets)) {
        root.style.setProperty(`--safe-${edge}`, `${value}px`);
      }
    }, safe);
    const shell = page.locator('.kova-assistant[data-ui="modern"]');
    const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
    const send = page.getByRole("button", { name: "Send message", exact: true });
    const open = page.getByRole("button", { name: "Open menu", exact: true });
    const draft = "The same draft should survive browser controls and text size changes.";
    await input.fill(draft);
    await input.blur();
    const themeColor = page.locator('meta[name="theme-color"]');
    const color = (await themeColor.getAttribute("content"))!;
    expect(color).toMatch(/^#[0-9a-f]{6}$/i);
    const background = await shell.evaluate((node) => getComputedStyle(node).backgroundColor);

    // Resize the browser before and after applying the value from the native text bridge.
    for (const [availableHeight, size] of [
      [height - 108, 32],
      [height, 32],
      [height, 16],
    ]) {
      await page.setViewportSize({ width, height: availableHeight });
      await html.evaluate((root, size) => {
        root.style.setProperty("--kova-native-font-size", `${size}px`);
      }, size);
      await expect(html).toHaveCSS("font-size", `${size}px`);
      await expect
        .poll(async () => (await shell.boundingBox())?.height)
        .toBeCloseTo(availableHeight, 0);
      await expect(shell).toHaveCSS("background-color", background);
      await expect(themeColor).toHaveAttribute("content", color);
      await expect(html).not.toHaveAttribute("data-kova-keyboard");
      await expect(input).toHaveValue(draft);
      await expectReachable(open, safe.top, availableHeight);
      await expectReachable(input, safe.top, availableHeight - safe.bottom);
      await expectReachable(send, safe.top, availableHeight - safe.bottom);
      expect(await html.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
  });

  test(`${theme}: saved reading sizes reach the rendered answer after reload`, async ({ page }) => {
    await coreFixture(page, theme, "plus", { preserveStorageOnReload: true });
    for (const [label, size] of [
      ["Large", 18],
      ["Extra large", 20],
    ] as const) {
      await page.goto("/?settings=appearance", { waitUntil: "domcontentloaded" });
      await waitForKovaHydration(page);
      await page.getByRole("combobox", { name: "Text size", exact: true }).click();
      await page.getByRole("option", { name: label, exact: true }).click();
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await waitForKovaHydration(page);
      const answer = page.locator(".kova-assistant-message .prose-chat").first();
      await expect(answer).toContainText("A practical release checklist");
      await expect(answer).toHaveCSS("font-size", `${size}px`);
      const paragraph = answer.locator("p").first();
      await expect(paragraph).toHaveCSS("font-size", `${size}px`);
      expect(
        await page.locator("html").evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
    }
  });

  for (const saved of [false, true]) {
    test(`${theme}: ${saved ? "conversation" : "home"} long draft and attachment remain reachable above a panned keyboard`, async ({
      page,
    }, info) => {
      const viewport = page.viewportSize()!;
      test.skip(viewport.width >= 768 && viewport.height > 500, "phone keyboard contract");
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await fixture(page, theme, true, saved, "plus");
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await waitForKovaHydration(page);
      expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
      await page.evaluate((portrait) => {
        const root = document.documentElement;
        root.style.setProperty("--safe-top", portrait ? "47px" : "0px");
        root.style.setProperty("--safe-left", portrait ? "0px" : "47px");
        root.style.setProperty("--safe-right", portrait ? "0px" : "47px");
        root.style.setProperty("--safe-bottom", portrait ? "34px" : "21px");
      }, viewport.height > viewport.width);
      const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
      const draft = Array.from(
        { length: 24 },
        (_, i) => `Line ${i + 1}: preserve this mobile draft.`,
      ).join("\n");
      await input.focus();
      await input.fill(draft);
      await expect(page.locator(".spec400-composer")).toHaveAttribute("data-long-draft", "true");
      await page.getByLabel("Choose files", { exact: true }).setInputFiles([
        {
          name: "Mobile draft notes.txt",
          mimeType: "text/plain",
          buffer: Buffer.from("Synthetic mobile attachment, never uploaded to production."),
        },
        {
          name: "Mobile image.png",
          mimeType: "image/png",
          buffer: Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKUlEQVR4nO3NMQEAAAjDsIF/z2ACvlRAU8nks369AwAAAAAAAAAAgMMWocYBP7wfsd0AAAAASUVORK5CYII=",
            "base64",
          ),
        },
      ]);
      await expect(page.getByLabel("Remove Mobile draft notes.txt", { exact: true })).toBeVisible();
      await input.focus();
      const height = viewport.height <= 500 ? 220 : 360;
      const top = viewport.height <= 500 ? 12 : 24;
      await simulateKeyboard(page, height, top);
      const shell = page.locator('.kova-assistant[data-ui="modern"]');
      await expect(shell).toHaveAttribute("data-keyboard-open", "true");
      await expect.poll(async () => (await shell.boundingBox())?.height).toBe(height);
      await expect(input).toHaveValue(draft);
      if (!saved) {
        const composer = (await page.locator(".spec400-composer").boundingBox())!;
        const keyboardGap = top + height - composer.y - composer.height;
        expect(keyboardGap).toBeGreaterThanOrEqual(8);
        expect(keyboardGap).toBeLessThanOrEqual(16);
      }
      await info.attach("keyboard-geometry", {
        body: JSON.stringify(
          await page.locator(".spec400-composer").evaluate((element) => ({
            composer: element.getBoundingClientRect().toJSON(),
            input: element.querySelector("textarea")?.getBoundingClientRect().toJSON(),
            toolbar: element
              .querySelector(".spec400-composer-toolbar")
              ?.getBoundingClientRect()
              .toJSON(),
          })),
          null,
          2,
        ),
        contentType: "application/json",
      });
      // The primary action must be immediately tappable while writing, without
      // making the user scroll the composer just to find Send.
      await expectReachable(
        page.getByRole("button", { name: "Send message", exact: true }),
        top,
        top + height,
      );
      await expectReachable(input, top, top + height);
      await expectReachable(
        page.getByRole("button", { name: "Expand input", exact: true }),
        top,
        top + height,
      );
      await expect(input).toHaveCSS("overflow-y", "auto");
      const imageChip = page.locator('.spec400-attachment-chip[data-kind="image"]');
      await expect(imageChip.locator("img")).toHaveJSProperty("naturalWidth", 32);
      await expect(imageChip).toHaveCSS("height", "108px");
      await expect(imageChip).toHaveCSS("width", "108px");
      const removeImage = page.getByLabel("Remove Mobile image.png", { exact: true });
      await removeImage.scrollIntoViewIfNeeded();
      await expectReachable(removeImage, top, top + height);
      expect(
        await page.locator("html").evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
      await page.screenshot({ path: info.outputPath("keyboard-long-draft.png") });
      expect(errors).toEqual([]);
    });
  }

  test(`${theme}: rotating an expanded draft preserves text, attachments, and dismissal`, async ({
    browserName,
    page,
  }, info) => {
    const viewport = page.viewportSize()!;
    test.skip(viewport.width >= 768 && viewport.height > 500, "phone rotation contract");
    await fixture(page, theme, true, false, "plus");
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
    const line = "An unsent draft that must survive rotation.";
    const draft = (line + "\n").repeat(8);
    if (browserName === "firefox") {
      // Firefox can deliver an empty input event for a bulk fill. Exercise
      // the phone keyboard and verify each newline before rotating the draft.
      await expect(input).toBeEnabled();
      await input.tap();
      await expect(input).toBeFocused();
      for (let count = 1; count <= 8; count++) {
        await page.keyboard.type(line);
        await page.keyboard.press("Enter");
        await expect(input).toHaveValue((line + "\n").repeat(count));
      }
    } else {
      await input.focus();
      await input.fill(draft);
    }
    await expect(page.locator(".spec400-composer")).toHaveAttribute("data-long-draft", "true");
    await expect(input).toHaveValue(draft);
    await page.getByLabel("Choose files", { exact: true }).setInputFiles({
      name: "Rotation notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Synthetic notes."),
    });
    await expect(input).toHaveValue(draft);
    const trigger = page.getByRole("button", { name: "Expand input", exact: true });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Expand input", exact: true });
    const editor = dialog.getByRole("textbox", { name: "Message", exact: true });
    await expect(editor).toHaveValue(draft);
    const edited = `${draft}Added in the expanded editor.`;
    await editor.fill(edited);
    for (const size of [{ width: 844, height: 390 }, { width: 390, height: 844 }, viewport]) {
      await page.setViewportSize(size);
      await page.evaluate((portrait) => {
        const root = document.documentElement;
        root.style.setProperty("--safe-top", portrait ? "47px" : "0px");
        root.style.setProperty("--safe-left", portrait ? "0px" : "47px");
        root.style.setProperty("--safe-right", portrait ? "0px" : "47px");
        root.style.setProperty("--safe-bottom", portrait ? "34px" : "21px");
      }, size.height > size.width);
      await expect(editor).toHaveValue(edited);
      await expectReachable(
        dialog.getByRole("button", { name: "Close", exact: true }),
        0,
        size.height,
      );
      await expectReachable(
        dialog.getByRole("button", { name: "Collapse input", exact: true }),
        0,
        size.height,
      );
      expect(
        await page.locator("html").evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
    }
    await editor.focus();
    await simulateKeyboard(page, 220, 12);
    await expectReachable(dialog.getByRole("button", { name: "Close", exact: true }), 12, 232);
    await expectReachable(
      dialog.getByRole("button", { name: "Collapse input", exact: true }),
      12,
      232,
    );
    await expectReachable(editor, 12, 232);
    await dialog.getByRole("button", { name: "Collapse input", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(input).toHaveValue(edited);
    await expect(trigger).toBeFocused();
    await expect(page.getByLabel("Remove Rotation notes.txt", { exact: true })).toBeVisible();
    await trigger.click();
    await expect(editor).toHaveValue(edited);
    await editor.focus();
    await simulateKeyboard(page, 220, 12);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(input).toHaveValue(edited);
    await expect(trigger).toBeFocused();
    await page.screenshot({ path: info.outputPath("rotated-draft.png") });
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: generated file and expanded activity stay contained on narrow screens`, async ({
    page,
  }) => {
    const filename = `${"long-generated-filename-".repeat(5)}.pdf`;
    const response = [
      "A document with **important information**.",
      `~~~pdf filename="${filename}"`,
      "Document body",
      "~~~",
    ].join("\n\n");
    await fixture(page, theme, true, true, "plus", {
      savedMessages: [
        {
          id: "ratio-generated-file",
          role: "assistant",
          content: response,
          workedMs: 2000,
          activities: [
            {
              activityId: "ratio-parent",
              tool: "github_search",
              label: "Reviewed a very long repository and document path",
              status: "done",
              at: 0,
            },
            {
              parentId: "ratio-parent",
              tool: "file_search",
              label: "Located document",
              detail: "unbroken-document-path-".repeat(8),
              count: 12345,
              total: 99999,
              status: "done",
              durationMs: 123456,
            },
          ],
        },
        {
          id: "ratio-interrupted-file",
          role: "assistant",
          content: '~~~pdf filename="unfinished-letter.pdf"\nPartial document',
          generationStatus: "failed",
        },
      ],
    });
    // The transcript can become interactive before the independently loaded
    // history notice is mounted. Complete that load during the held press.
    let allowNotice!: () => void;
    const deferredNotice = new Promise<void>((resolve) => {
      allowNotice = resolve;
    });
    await page.route("**/assets/ChatWorkspaceControls-*.js", async (route) => {
      await deferredNotice;
      await route.fallback();
    });
    await page.addInitScript((ownerId) => {
      const release = new Promise<void>((resolve) => {
        window.addEventListener("test:release-history-writer", () => resolve(), { once: true });
      });
      void navigator.locks.request(`kova-chat-history:${ownerId}`, () => release);
    }, owner);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    const ready = page.locator('.kova-assistant-message .kova-file-card[data-state="ready"]');
    const failed = page.locator('.kova-file-card[data-state="interrupted"]');
    await expect(ready).toBeVisible();
    await expect(failed).toContainText("Generation interrupted. Retry the response.");
    await expect(failed.getByRole("button")).toBeDisabled();
    const group = page.locator(".kova-step-group").first();
    await expect(group).not.toHaveAttribute("open", "");
    await group.locator("summary").click();
    await expect(group).toHaveAttribute("open", "");
    await expect(group.getByText("Located document")).toBeVisible();
    const emphasis = page.locator(".kova-response-emphasis").first();
    await expect(emphasis).toBeVisible();
    expect(
      await emphasis.evaluate((element) => {
        const style = getComputedStyle(element);
        const parent = getComputedStyle(element.parentElement!);
        return style.color !== parent.color && style.fontWeight === parent.fontWeight;
      }),
    ).toBe(true);
    for (const selector of [
      ".kova-file-card",
      ".kova-file-card-open",
      ".kova-file-card-title",
      ".kova-file-card-meta",
      ".kova-step-group",
      ".kova-activity-row",
      ".kova-activity-progress",
    ]) {
      const boxes = await page.locator(selector).evaluateAll((nodes) =>
        nodes.map((node) => {
          const element = node as HTMLElement;
          const box = element.getBoundingClientRect();
          return {
            left: box.left,
            right: box.right,
            viewport: document.documentElement.clientWidth,
            overflow: element.scrollWidth - element.clientWidth,
            verticalOverflow: element.scrollHeight - element.clientHeight,
          };
        }),
      );
      expect(boxes.length, selector).toBeGreaterThan(0);
      for (const box of boxes) {
        expect(box.left, selector).toBeGreaterThanOrEqual(-1);
        expect(box.right, selector).toBeLessThanOrEqual(box.viewport + 1);
        expect(box.overflow, selector).toBeLessThanOrEqual(1);
        expect(box.verticalOverflow, selector).toBeLessThanOrEqual(1);
      }
    }
    const viewport = page.viewportSize()!;
    if (viewport.width < 480) {
      const download = ready.getByRole("button", { name: `Download ${filename}`, exact: true });
      await expect(download).toHaveCSS("opacity", "1");
      const box = (await download.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    // A history prompt arriving between press and release must not move the
    // disclosure away from the pointer before the native click completes.
    const summary = group.locator("summary");
    await summary.scrollIntoViewIfNeeded();
    const box = (await summary.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    const noticeLoaded = page.waitForResponse((response) =>
      /\/assets\/ChatWorkspaceControls-[^/]+\.js$/u.test(new URL(response.url()).pathname),
    );
    allowNotice();
    await (await noticeLoaded).finished();
    const sync = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/chat/history",
    );
    await page.evaluate(() => window.dispatchEvent(new Event("test:release-history-writer")));
    await (await sync).finished();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const saveChats = page.getByRole("button", { name: "Save existing chats to my account" });
    await expect(saveChats).toHaveCount(0);
    await page.mouse.up();
    await expect(group).not.toHaveAttribute("open", "");
    await expect(saveChats).toBeVisible();
    await summary.click();
    await expect(group).toHaveAttribute("open", "");
    expect(
      await page.locator("html").evaluate((element) => element.scrollWidth - element.clientWidth),
    ).toBeLessThanOrEqual(1);
  });
}

test("a late history notice cannot move an activity disclosure during its press", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "landscape-844", "Short landscape disclosure regression");
  await fixture(page, "dark", true, true, "plus", {
    savedMessages: [
      {
        id: "ratio-notice-press",
        role: "assistant",
        content: "A response with activity to inspect.",
        workedMs: 2000,
        activities: [
          {
            activityId: "ratio-notice-step",
            tool: "github_search",
            label: "Reviewed the repository",
            status: "done",
            at: 0,
          },
        ],
      },
    ],
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await expect(page.locator("[data-chat-history-migration]")).toBeVisible();
  const region = page.locator("[data-chat-notice-region]");
  const group = page.locator(".kova-step-group").first();
  const summary = group.locator("summary");
  await expect(group).not.toHaveAttribute("open", "");
  await summary.click();
  await expect(group).toHaveAttribute("open", "");
  await summary.scrollIntoViewIfNeeded();
  const before = (await summary.boundingBox())!;
  const regionHeight = await region.evaluate((element) => element.getBoundingClientRect().height);
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  try {
    await region.evaluate((element) => {
      const notice = document.createElement("div");
      notice.dataset.testLateNotice = "";
      notice.style.height = "52px";
      notice.setAttribute("aria-hidden", "true");
      element.appendChild(notice);
    });
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const held = (await summary.boundingBox())!;
    expect(Math.abs(held.y - before.y)).toBeLessThanOrEqual(1);
    expect(
      Math.abs(
        (await region.evaluate((element) => element.getBoundingClientRect().height)) - regionHeight,
      ),
    ).toBeLessThanOrEqual(1);
  } finally {
    await page.mouse.up();
  }
  await expect(group).not.toHaveAttribute("open", "");
  await expect
    .poll(() => region.evaluate((element) => element.getBoundingClientRect().height))
    .toBeGreaterThanOrEqual(regionHeight + 51);
  await region.locator("[data-test-late-notice]").evaluate((element) => element.remove());
  await summary.click();
  await expect(group).toHaveAttribute("open", "");
});

test("composer accepts the first native keyboard edit and replacement", async ({ page }) => {
  test.skip(
    ![320, 768].includes(page.viewportSize()?.width ?? 0),
    "Narrow phone and tablet input regression",
  );
  await fixture(page, "dark", true, false, "plus");
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  await expect(input).toBeEnabled();
  await input.click();
  await expect(input).toBeFocused();
  await input.pressSequentially("Open browser");
  await expect(input).toHaveValue("Open browser");
  await input.fill("Open a website");
  await expect(input).toHaveValue("Open a website");
  await input.press("End");
  await input.press("Backspace");
  await expect(input).toHaveValue("Open a websit");
});

test("browser handoff docks on desktop and covers the mobile workspace", async ({ page }) => {
  const viewport = page.viewportSize()!;
  await fixture(page, "dark", true, false, "plus");
  await page.route("**/api/chat", (route) => {
    const observedAt = Date.now();
    const sessionId = "99999999-9999-4999-8999-999999999999";
    const frame = (delta: object) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;
    const body =
      frame({
        kind: "activity",
        activity_id: "ratio-browser-session",
        tool: "browser_interact",
        label: "Opened a browser session",
        status: "running",
        browser: {
          sessionId,
          tabCount: 1,
          observedAt,
          expiresAt: observedAt + 300000,
          hostname: `${"long-hostname-".repeat(4)}example.test`,
          previewPath: `/api/browser/preview/${sessionId}`,
        },
      }) +
      frame({ content: "The website requires you to sign in." }) +
      "data: [DONE]\n\n";
    return route.fulfill({ status: 200, contentType: "text/event-stream", body });
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  await expect(input).toBeEnabled();
  // Exercise the focused composer through real key events. Firefox can emit
  // an input event with an empty value after Playwright's bulk text insertion.
  await input.click();
  await expect(input).toBeFocused();
  await input.pressSequentially("Open browser");
  await expect(input).toHaveValue("Open browser");
  const send = page.getByRole("button", { name: "Send message", exact: true });
  await expect(send).toBeEnabled();
  await send.click();
  const card = page.locator(".kova-response-browser-card");
  await expect(card).toBeVisible();
  await expect(card).toHaveAccessibleName("Take control");
  await expect(card).toContainText("Ready for you");
  await expect(card).toContainText("Kova's browser");
  await expect(page.getByText("Click Take control to open the browser workspace.")).toBeVisible();
  const geometry = await card.evaluate((element) => {
    const root = element.getBoundingClientRect();
    return {
      left: root.left,
      right: root.right,
      viewport: document.documentElement.clientWidth,
      overflow: element.scrollWidth - element.clientWidth,
      children: Array.from(element.children).map((child) => {
        const box = child.getBoundingClientRect();
        return {
          left: box.left - root.left,
          right: root.right - box.right,
          top: box.top - root.top,
          bottom: root.bottom - box.bottom,
        };
      }),
    };
  });
  expect(geometry.left).toBeGreaterThanOrEqual(0);
  expect(geometry.right).toBeLessThanOrEqual(geometry.viewport + 1);
  expect(geometry.overflow).toBeLessThanOrEqual(1);
  for (const child of geometry.children) {
    for (const distance of Object.values(child)) expect(distance).toBeGreaterThanOrEqual(-1);
  }
  await card.click();
  const dialog = page.getByRole("dialog", { name: "Cloud browser", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Take over", exact: true })).toBeVisible();
  const close = dialog.getByRole("button", { name: "Close browser workspace", exact: true });
  await expectReachable(close, 0, viewport.height);
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
  if (viewport.width >= 1024) {
    const conversation = page.locator("main.kova-chat-main");
    await expect(conversation).not.toHaveAttribute("inert", "");
    await expect
      .poll(async () => {
        const chat = (await conversation.boundingBox())!;
        const panel = (await dialog.boundingBox())!;
        return Math.abs(chat.x + chat.width - panel.x);
      })
      .toBeLessThanOrEqual(2);
    const expand = dialog.getByRole("button", { name: "Expand browser panel" });
    await expand.click();
    await expect(dialog.getByRole("button", { name: "Restore browser panel" })).toBeVisible();
    await expect(conversation).toHaveAttribute("inert", "");
    await dialog.getByRole("button", { name: "Restore browser panel" }).click();
    await expect(conversation).not.toHaveAttribute("inert", "");
  } else {
    expect(box.width).toBeGreaterThanOrEqual(viewport.width - 2);
    expect(box.y).toBeLessThanOrEqual(1);
    await expect(page.locator("main.kova-chat-main")).toHaveAttribute("inert", "");
  }
  await close.click();
  await expect(dialog).toBeHidden();
  await expect(card).toBeFocused();
});

test("a browser request without a URL keeps its address form within the chat", async ({ page }) => {
  await fixture(page, "dark", true, false, "plus");
  await page.route("**/api/chat", (route) =>
    route.fulfill({
      status: 400,
      json: {
        error: "Include one public HTTPS link for Cloud Browser to open.",
        code: "cloud_browser_url_required",
        stage: "cloud_browser",
        retryable: false,
      },
    }),
  );
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const composer = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  await expect(composer).toBeEnabled();
  await composer.click();
  await expect(composer).toBeFocused();
  await composer.pressSequentially("Open cloud browser");
  await expect(composer).toHaveValue("Open cloud browser");
  const send = page.getByRole("button", { name: "Send message", exact: true });
  await expect(send).toBeEnabled();
  await send.click();
  const form = page.locator(".kova-browser-destination-form");
  await expect(form).toBeVisible();
  const input = form.getByRole("textbox", { name: "Website address" });
  const button = form.getByRole("button", { name: "Open browser", exact: true });
  await expect(button).toBeDisabled();
  await input.fill("https://example.com");
  await expect(button).toBeEnabled();
  let opens = 0;
  await page.route("**/api/browser/open", (route) => {
    opens += 1;
    return route.fulfill({
      status: 503,
      json: { error: "Synthetic provider unavailable" },
    });
  });
  const dimensions = await form.evaluate((element) => ({
    overflow: element.scrollWidth - element.clientWidth,
    pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }));
  expect(dimensions.overflow).toBeLessThanOrEqual(1);
  expect(dimensions.pageOverflow).toBeLessThanOrEqual(1);
  const box = (await button.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  await button.click();
  const browser = page.getByRole("dialog", { name: "Cloud browser", exact: true });
  await expect(browser.getByText("Computer is idle", { exact: true })).toBeVisible();
  await expect(browser.getByRole("button", { name: "Click to wake", exact: true })).toBeVisible();
  expect(opens).toBe(0);
  await browser.getByRole("button", { name: "Click to wake", exact: true }).click();
  await expect(browser.getByRole("status")).toHaveText("Synthetic provider unavailable");
  expect(opens).toBe(1);
  expect(await page.getByText("Synthetic provider unavailable", { exact: true }).count()).toBe(1);
  await browser.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(browser.getByText("Computer is idle", { exact: true })).toBeVisible();
  expect(await page.getByText("Synthetic provider unavailable", { exact: true }).count()).toBe(0);
  expect(opens).toBe(1);
  await browser.getByRole("button", { name: "Click to wake", exact: true }).click();
  await expect(browser.getByRole("status")).toHaveText("Synthetic provider unavailable");
  expect(opens).toBe(2);
  expect(await page.getByText("Synthetic provider unavailable", { exact: true }).count()).toBe(1);
  const close = browser.getByRole("button", { name: "Close browser workspace" });
  await expectReachable(close, 0, page.viewportSize()!.height);
  await close.click();
  await expect(browser).toBeHidden();
});

test("a generated blank PDF renders its real page without distorting the mobile preview", async ({
  page,
}) => {
  await fixture(page, "dark", true, true, "plus", {
    savedMessages: [
      {
        id: "ratio-blank-pdf",
        role: "assistant",
        content: 'Your file is ready.\n\n~~~pdf filename="blank-letter.pdf"\n~~~',
      },
    ],
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const card = page.locator('.kova-file-card[data-state="ready"]');
  await expect(card).toBeVisible();
  await card.locator(".kova-file-card-open").click();
  const pane = page.locator(".kova-file-pane");
  await expect(pane).toBeVisible();
  await expect(pane.getByText("Page 1 of 1", { exact: true })).toBeVisible();
  const canvas = pane.locator("canvas");
  await expect(canvas).toHaveAttribute("aria-busy", "false");
  const dimensions = await canvas.evaluate((element) => {
    const bitmap = element as HTMLCanvasElement;
    const rect = bitmap.getBoundingClientRect();
    return {
      bitmapRatio: bitmap.width / bitmap.height,
      displayedRatio: rect.width / rect.height,
      left: rect.left,
      right: rect.right,
      viewport: document.documentElement.clientWidth,
    };
  });
  expect(dimensions.bitmapRatio).toBeCloseTo(612 / 792, 2);
  expect(dimensions.displayedRatio).toBeCloseTo(dimensions.bitmapRatio, 2);
  expect(dimensions.left).toBeGreaterThanOrEqual(-1);
  expect(dimensions.right).toBeLessThanOrEqual(dimensions.viewport + 1);
  const close = pane.getByRole("button", { name: "Close preview", exact: true });
  await expectReachable(close, 0, page.viewportSize()!.height);
  await close.click();
  await expect(pane).toBeHidden();
});

for (const theme of ["dark", "light"] as const) {
  test(`phone app sidebar opens settings with one tap per control (${theme})`, async ({
    page,
    hasTouch,
  }, info) => {
    await verifyPhoneSettings(page, info, hasTouch, theme);
  });
}
