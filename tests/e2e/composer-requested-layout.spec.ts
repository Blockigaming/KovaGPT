import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { fixture, functionNames, owner } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { composerResourceTrigger, openComposerAddMenu, usesSidebarDrawer } from "./current-ui";

async function start(page: Parameters<typeof fixture>[0], empty = false) {
  await fixture(page, "dark", true);
  if (empty)
    await page.route("**/_serverFn/**", (route) => {
      const name =
        functionNames.get(new URL(route.request().url()).pathname.split("/").at(-1)!) ?? "";
      return name.startsWith("listProjects_")
        ? route.fulfill({ json: { result: [], context: {} } })
        : route.fallback();
    });
  await page.goto("/");
  await waitForKovaHydration(page);
  await expect(page.getByRole("textbox", { name: "Message KovaGPT" })).toBeEnabled();
}

async function openResource(page: Parameters<typeof fixture>[0], name: "Choose project" | "Files") {
  const trigger = await composerResourceTrigger(page, name);
  const inAttachMenu = await trigger.evaluate(
    (element) => !!element.closest(".spec400-attach-menu"),
  );
  await trigger.click();
  return inAttachMenu ? page.getByRole("button", { name: "Attach", exact: true }) : trigger;
}

test("bottom composer keeps controls clear of the rounded edges", async ({ page }) => {
  await fixture(page, "dark", true, false, "plus");
  await page.route("**/api/chat", (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"choices":[{"delta":{"content":"Ready to check composer spacing."}}]}\n\ndata: [DONE]\n\n',
    }),
  );
  await page.goto("/");
  await waitForKovaHydration(page);
  await page.getByRole("textbox", { name: "Message KovaGPT" }).fill("Open a conversation");
  await page.getByTestId("send-button").click();
  await expect(page.getByText("Ready to check composer spacing.")).toBeVisible();
  const frame = page.locator('[data-composer-surface="conversation"] .spec400-composer');
  const input = frame.getByRole("textbox", { name: "Message KovaGPT" });
  await expect(input).toBeVisible();

  for (const draft of ["", "A short draft", "First line\nSecond line\nThird line"]) {
    if (draft) await input.fill(draft);
    const geometry = await frame.evaluate((surface) => {
      const frame = surface.getBoundingClientRect();
      const controls = [
        ...surface.querySelectorAll<HTMLElement>("textarea, .spec400-composer-toolbar button"),
      ];
      const visible = controls
        .map((control) => control.getBoundingClientRect())
        .filter((rect) => rect.width > 0 && rect.height > 0);
      const c = (r: DOMRect) => r.top + r.height / 2;
      return {
        clearance: Math.min(
          ...visible.map((r) =>
            Math.min(
              r.left - frame.left,
              frame.right - r.right,
              r.top - frame.top,
              frame.bottom - r.bottom,
            ),
          ),
        ),
        overlaps: visible.some((a, index) =>
          visible
            .slice(index + 1)
            .some(
              (b) =>
                a.left < b.right - 1 &&
                a.right > b.left + 1 &&
                a.top < b.bottom - 1 &&
                a.bottom > b.top + 1,
            ),
        ),
        inlineOffset:
          getComputedStyle(surface).display === "grid"
            ? Math.abs(c(visible[0]) - c(visible.at(-1)!))
            : 0,
      };
    });
    expect(geometry.clearance).toBeGreaterThanOrEqual(6);
    expect(geometry.overlaps).toBe(false);
    expect(geometry.inlineOffset).toBeLessThanOrEqual(1);
  }
});

test("requested: topbar, prompt insets and exact attachment actions", async ({ page }, info) => {
  await start(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT" });
  await expect(input).toHaveAttribute("placeholder", "Work with KovaGPT");
  const composer = page.locator(".spec400-composer");
  const inset = await composer.evaluate((surface) => {
    const input = surface.querySelector("textarea")!;
    const text = input.getBoundingClientRect();
    const frame = surface.getBoundingClientRect();
    return {
      x: text.x - frame.x + Number.parseFloat(getComputedStyle(input).paddingLeft),
      y: text.y - frame.y,
    };
  });
  const phoneComposer = await page.evaluate(
    () =>
      matchMedia("(width < 768px), (width < 1024px) and (height <= 500px) and (pointer: coarse)")
        .matches,
  );
  const insetComposer = await page.evaluate(
    () =>
      matchMedia("(768px <= width < 1024px) and (height > 500px) and (pointer: coarse)").matches,
  );
  if (phoneComposer) expect(inset.x).toBeCloseTo(19, 0);
  else {
    if (insetComposer) expect(inset.x).toBeGreaterThanOrEqual(19);
    expect(inset.x).toBeLessThanOrEqual(insetComposer ? 26 : 19);
  }
  expect(inset.y).toBeLessThanOrEqual(20);
  if (!(await usesSidebarDrawer(page))) {
    // Hydration can finish before the lazy desktop toolbar resolves. Measure
    // the actual header, not its Suspense placeholder or a transient absence.
    const header = page.locator("header.kova-desktop-topbar");
    await expect(header).toBeVisible();
    await expect(page.getByRole("button", { name: "Open desktop app", exact: true })).toBeVisible();
    await expect
      .poll(async () => (await header.boundingBox())?.y ?? Infinity)
      .toBeLessThanOrEqual(1);
  }
  await expect(
    page.locator(".kova-composer-tray").getByRole("button", { name: /^(Context|Options)$/ }),
  ).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("requested-home.png"), animations: "disabled" });
  const tray = page.locator(".kova-composer-tray");
  const trayColor = await tray.evaluate((row) => getComputedStyle(row).backgroundColor);
  const plus = page.getByRole("button", { name: "Attach", exact: true });
  const initial = await plus.boundingBox();
  const menu = await openComposerAddMenu(page);
  await expect(tray).toBeHidden();
  await expect(tray).toHaveJSProperty("inert", true);
  await expect(page.getByRole("group", { name: "Chat resources" })).toHaveCount(0);
  const opened = await plus.boundingBox();
  expect(Math.abs(opened!.y - initial!.y)).toBeLessThanOrEqual(1);
  await expect(tray).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const mobile = page.viewportSize()!.width < 1024;
  const buttons = menu.locator(".kova-composer-quick-menu > button");
  await expect(buttons).toHaveCount(9);
  await expect(menu.locator(".kova-composer-plugin")).toHaveCount(0);
  await expect(buttons.last().locator("small")).toHaveText("Explain with a more visual approach");
  for (const [index, name] of [
    "Add photos & files",
    "Add from Library",
    "Create an image",
    "Create document",
    "Create presentation",
    "Create spreadsheet",
    "Web search",
    "Work in a project",
    "Drawing",
  ].entries())
    await expect(buttons.nth(index)).toContainText(name);
  await expect(menu).toHaveCSS("border-top-width", "0px");
  // Compare the open menu with its live anchor, not the pre-transition composer.
  await expect
    .poll(async () => {
      const menuBox = await menu.boundingBox();
      const composerBox = await composer.boundingBox();
      if (!menuBox || !composerBox) return Infinity;
      return Math.abs(menuBox.width - composerBox.width);
    })
    .toBeLessThan(3);
  if (mobile) {
    await expect
      .poll(async () => {
        const box = await menu.boundingBox();
        return box ? Math.abs(box.x + box.width / 2 - page.viewportSize()!.width / 2) : Infinity;
      })
      .toBeLessThan(2);
  }
  await expect(menu.getByRole("button", { name: /set a goal/i })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("requested-menu.png"), animations: "disabled" });
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(tray).toBeVisible();
  await expect(tray).toHaveJSProperty("inert", false);
  await expect(tray).toHaveCSS("background-color", trayColor);
});

test("requested: project and file pickers contain no sample records or plugin picker", async ({
  page,
}) => {
  await start(page, true);
  await openResource(page, "Choose project");
  const projects = page.getByRole("dialog", { name: "Choose project", exact: true });
  await expect(projects.getByRole("button", { name: "New project" })).toBeVisible();
  await expect(projects.getByText("No active projects found.")).toHaveCount(0);
  await expect(projects.getByRole("list")).toHaveCount(0);
  if (await page.evaluate(() => matchMedia("(hover: hover)").matches)) {
    const createProject = projects.getByRole("button", { name: "New project" });
    await createProject.hover();
    await expect(createProject).toHaveCSS("background-color", "rgb(58, 58, 58)");
  }
  await expect(projects.getByRole("button", { name: "Review project", exact: true })).toHaveCount(
    0,
  );
  await page.keyboard.press("Escape");
  await expect(projects).toBeHidden();
  await openResource(page, "Files");
  const files = page.getByRole("dialog", { name: "Choose files", exact: true });
  await expect(files).toContainText("No saved files yet.");
  await expect(files.locator(".kova-composer-library button")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(files).toBeHidden();
  await expect(page.getByRole("button", { name: "Plugins", exact: true })).toHaveCount(0);
  const menu = await openComposerAddMenu(page);
  await expect(menu.getByRole("button", { name: "Connect plugins", exact: true })).toHaveCount(0);
});

test("opening Choose project uses the prefetched list", async ({ page }) => {
  await fixture(page, "dark", true);
  let requests = 0;
  await page.route("**/_serverFn/**", async (route) => {
    const name = functionNames.get(new URL(route.request().url()).pathname.split("/").at(-1)!);
    if (!name?.startsWith("listProjects_")) return route.fallback();
    requests++;
    await route.fulfill({
      json: {
        result: [
          {
            id: "33333333-3333-4333-8333-333333333333",
            name: "Prefetched project",
            role: "owner",
            archived_at: null,
            deletion_requested_at: null,
          },
        ],
        context: {},
      },
    });
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  await expect.poll(() => requests).toBe(1);
  const trigger = await openResource(page, "Choose project");
  const picker = page.getByRole("dialog", { name: "Choose project", exact: true });
  await expect(
    picker.getByRole("button", { name: "Add project Prefetched project" }),
  ).toBeVisible();
  expect(requests).toBe(1);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect.poll(() => requests).toBe(2);
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  await input.fill("Keep this project draft");
  await openResource(page, "Choose project");
  await picker.getByRole("button", { name: "Add project Prefetched project" }).click();
  await expect(input).toHaveValue("Keep this project draft");
  await expect(
    page.getByRole("button", { name: "Remove project Prefetched project" }),
  ).toBeVisible();
});

test("selected project stays removable through resource row and keyboard changes", async ({
  page,
}) => {
  await start(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  await input.fill("Keep this project draft");
  await openResource(page, "Choose project");
  const picker = page.getByRole("dialog", { name: "Choose project", exact: true });
  await picker.getByRole("button", { name: "Add project Review project" }).click();
  await expect(picker).toBeHidden();
  const removeProject = page.getByRole("button", { name: "Remove project Review project" });
  const resources = page.getByRole("group", { name: "Chat resources", exact: true });
  await expect(removeProject).toBeVisible();
  const phoneLayout = await page.evaluate(
    () =>
      matchMedia("(width < 768px), (width < 1024px) and (height <= 500px) and (pointer: coarse)")
        .matches,
  );
  if (phoneLayout) {
    const target = (await removeProject.boundingBox())!;
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
    await page.getByLabel("Choose files", { exact: true }).setInputFiles({
      name: "Project keyboard notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Keep this attachment while changing project context."),
    });
    const attachment = page.getByRole("button", {
      name: "Remove Project keyboard notes.txt",
      exact: true,
    });
    await expect(attachment).toBeVisible();
    await input.click();
    await expect(input).toBeFocused();
    const originalViewport = await page.evaluate(() => {
      const visual = window.visualViewport!;
      const original = { height: visual.height, offsetTop: visual.offsetTop };
      Object.defineProperties(visual, {
        height: { configurable: true, value: Math.max(180, innerHeight - 300) },
        offsetTop: { configurable: true, value: 0 },
      });
      visual.dispatchEvent(new Event("resize"));
      visual.dispatchEvent(new Event("scroll"));
      return original;
    });
    await expect(page.locator(".kova-assistant")).toHaveAttribute("data-keyboard-open", "true");
    await expect(resources).toBeHidden();
    await expect(removeProject).toBeVisible();
    const visibleViewport = await page.evaluate(() => ({
      x: visualViewport!.offsetLeft,
      y: visualViewport!.offsetTop,
      width: visualViewport!.width,
      height: visualViewport!.height,
    }));
    for (const control of [input, removeProject, page.getByTestId("send-button")]) {
      const box = (await control.boundingBox())!;
      if (control !== input) {
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
      expect(box.x).toBeGreaterThanOrEqual(visibleViewport.x - 1);
      expect(box.y).toBeGreaterThanOrEqual(visibleViewport.y - 1);
      expect(box.x + box.width).toBeLessThanOrEqual(visibleViewport.x + visibleViewport.width + 1);
      expect(box.y + box.height).toBeLessThanOrEqual(
        visibleViewport.y + visibleViewport.height + 1,
      );
      await expect(control).toBeInViewport({ ratio: 1 });
    }
    await removeProject.click();
    await expect(removeProject).toHaveCount(0);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("Keep this project draft");
    await page.evaluate(({ height, offsetTop }) => {
      const visual = window.visualViewport!;
      Object.defineProperties(visual, {
        height: { configurable: true, value: height },
        offsetTop: { configurable: true, value: offsetTop },
      });
      visual.dispatchEvent(new Event("resize"));
      visual.dispatchEvent(new Event("scroll"));
    }, originalViewport);
    await expect(resources).toBeVisible();
    await expect(attachment).toBeVisible();
    await attachment.click();
  } else {
    await removeProject.click();
    await expect(removeProject).toHaveCount(0);
    await expect(input).toHaveValue("Keep this project draft");
  }

  await openResource(page, "Choose project");
  await picker.getByRole("button", { name: "Add project Review project" }).click();
  await page.route("**/api/chat", (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"choices":[{"delta":{"content":"Project context retained."}}]}\n\ndata: [DONE]\n\n',
    }),
  );
  await page.getByTestId("send-button").click();
  await expect(page.getByText("Project context retained.", { exact: true })).toBeVisible();
  await expect(resources).toBeHidden();
  await expect(removeProject).toBeVisible();
  await removeProject.click();
  await expect(removeProject).toHaveCount(0);
});

test("requested: connection requests submit from ordinary text without choosing a plugin", async ({
  page,
}) => {
  await fixture(page, "dark", true);
  let sent: Record<string, unknown> | undefined;
  await page.route("**/api/chat", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"choices":[{"delta":{"content":"The connected search request reached the planner."}}]}\n\ndata: [DONE]\n\n',
    });
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  await expect(page.getByRole("button", { name: "Plugins", exact: true })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Selected plugins" })).toHaveCount(0);
  const input = page.getByRole("textbox", { name: "Message KovaGPT" });
  await input.fill("Find the release pull requests in GitHub.");
  await page.getByTestId("send-button").click();
  await expect(
    page.getByText("The connected search request reached the planner.", { exact: true }),
  ).toBeVisible();
  expect(sent?.connectorIds).toEqual([]);
  expect(JSON.stringify(sent?.messages)).toContain("Find the release pull requests in GitHub.");
});

test("requested: drawing supports history, discard, PNG attachments and Excalidraw file exchange", async ({
  page,
}, info) => {
  await start(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT" });
  await input.fill("Review this drawing");
  const menu = await openComposerAddMenu(page);
  await menu.getByRole("button", { name: "Drawing", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Drawing", exact: true });
  const canvas = dialog.getByLabel("Drawing canvas");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Attach drawing", exact: true })).toBeDisabled();
  await canvas.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  const box = (await canvas.boundingBox())!;
  const png = () => canvas.evaluate((node) => (node as HTMLCanvasElement).toDataURL());
  const blank = await png();
  if (page.viewportSize()!.width < 1024) {
    const touch = await page.context().newCDPSession(page);
    for (let index = 0; index <= 12; index++) {
      await touch.send("Input.dispatchTouchEvent", {
        type: index === 0 ? "touchStart" : "touchMove",
        touchPoints: [
          {
            x: box.x + box.width * (0.25 + (index * 0.45) / 12),
            y: box.y + box.height * (0.4 + (index * 0.2) / 12),
          },
        ],
      });
    }
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await touch.detach();
  } else {
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.4);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.6, { steps: 12 });
    await page.mouse.up();
  }
  const drawn = await png();
  expect(drawn).not.toBe(blank);
  await dialog.getByRole("button", { name: "Undo", exact: true }).click();
  expect(await png()).not.toBe(drawn);
  await expect(dialog.getByRole("button", { name: "Attach drawing", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Redo", exact: true }).click();
  expect(await png()).toBe(drawn);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", { name: "Download Excalidraw file" }).click(),
  ]);
  const sceneFile = download.suggestedFilename();
  expect(sceneFile).toMatch(/^Drawing-.*\.excalidraw$/);
  const scene = await readFile(await download.path());
  expect(JSON.parse(scene.toString())).toMatchObject({
    type: "excalidraw",
    version: 2,
    elements: [{ type: "freedraw", isDeleted: false, points: expect.any(Array) }],
  });
  await dialog.getByRole("button", { name: "Eraser", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Eraser", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  const discard = page.getByRole("alertdialog", { name: "Discard changes?", exact: true });
  await expect(discard).toBeVisible();
  await discard.getByRole("button", { name: "Keep editing", exact: true }).click();
  expect(await png()).toBe(drawn);
  await page.screenshot({ path: info.outputPath("requested-drawing.png"), animations: "disabled" });
  await dialog.getByRole("button", { name: "Attach drawing", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: /^Inspect Drawing-.*\.png$/ })).toBeVisible();
  await expect(input).toHaveValue("Review this drawing");
  await expect(input).toBeFocused();
  await page.getByLabel("Choose files", { exact: true }).setInputFiles({
    name: sceneFile,
    mimeType: "application/octet-stream",
    buffer: scene,
  });
  await expect(
    page.getByRole("button", { name: `Inspect ${sceneFile}`, exact: true }),
  ).toBeVisible();
});

test("desktop app control opens installation options directly when browser installation is unavailable", async ({
  page,
}) => {
  test.skip(page.viewportSize()!.width < 1024, "Desktop control");
  await start(page);
  await page.getByRole("button", { name: "Open desktop app", exact: true }).click();
  await expect(page).toHaveURL(/\/download$/);
  await expect(page.getByRole("link", { name: "Open installed native app" })).toHaveAttribute(
    "href",
    "kovagpt://open",
  );
});

test("slash commands are selectable by keyboard and show the account model menu", async ({
  page,
}) => {
  await start(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT" });
  await input.fill("/");
  const commands = page.getByRole("group", { name: "Chat commands", exact: true });
  const options = commands.getByRole("button");
  await expect(options).toHaveCount(5);
  await expect(commands.getByText(/Review code|Write a brief/)).toHaveCount(0);
  await expect(options.locator("span")).toHaveText([
    "Dictate",
    "Feedback",
    "Model",
    "Study",
    "Work in a project",
  ]);
  await input.fill("/model");
  await input.press("Enter");
  const models = page.getByRole("group", { name: "Choose Kova model", exact: true });
  await expect(models.getByRole("button")).toHaveText(["KovaGPT Chat", "KovaGPT Thinking 4.2"]);
  await models.getByRole("button", { name: "KovaGPT Thinking 4.2", exact: true }).click();
  await expect(input).toHaveValue("");
  await expect(input).toBeFocused();
  await input.fill("/study");
  await input.press("Enter");
  await expect(input).toHaveValue("");
  await expect(page.getByRole("button", { name: /remove study/i })).toBeVisible();
});

test("empty chat starts Voice inline and keeps the composer visible", async ({ page }) => {
  await start(page);
  let release: () => void = () => {};
  const connecting = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/voice", async (route) => {
    await connecting;
    await route
      .fulfill({
        json: { configured: false, conversation: false, stt: false, voices: [] },
      })
      .catch(() => undefined);
  });
  try {
    const button = page.getByTestId("voice-button");
    await expect(button).toBeEnabled();
    await button.click();
    const voice = page.locator("#kova-inline-voice");
    await expect(voice.getByRole("status")).toHaveText("Starting Voice…");
    await expect(page.locator(".kova-empty-chat")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Message KovaGPT" })).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Voice", exact: true })).toHaveCount(0);
    await expect(page.locator("[data-chat-transcript-loading]")).toHaveCount(0);
    await expect(page.getByText("Original", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Stop voice", exact: true }).click();
    await expect(voice).toHaveCount(0);
    await expect(button).toBeFocused();
  } finally {
    release();
  }
});

test("Add photos & files opens the real file input beyond the resource controls", async ({
  page,
}) => {
  await fixture(page, "light", true, false, "free");
  await page.goto("/");
  await waitForKovaHydration(page);
  const tray = page.locator(".kova-composer-tray");
  const plus = page.getByRole("button", { name: "Attach", exact: true });
  await expect(tray).toBeVisible();
  const attach = await openComposerAddMenu(page);
  const button = attach.getByRole("button", { name: "Add photos & files", exact: true });
  await expect(button).toBeVisible();
  await expect(tray).toBeHidden();
  await expect
    .poll(async () => {
      const [item, bar, menu] = await Promise.all(
        [button, page.locator(".spec400-composer"), attach].map((x) => x.boundingBox()),
      );
      if (!item || !bar || !menu) return false;
      const bottom = bar.y + bar.height;
      const clear = item.y + item.height <= bar.y || item.y >= bottom;
      const gap = Math.max(bar.y - menu.y - menu.height, menu.y - bottom);
      return clear && Math.abs(gap - 5) <= 1;
    })
    .toBe(true);
  const [picker] = await Promise.all([page.waitForEvent("filechooser"), button.click()]);
  expect(picker.isMultiple()).toBe(true);
  const input = picker.element();
  expect(await input.getAttribute("accept")).toContain("image/*");
  expect(await input.getAttribute("capture")).toBeNull();
  await expect(attach).toBeHidden();
  await expect(tray).toBeHidden();
  const trigger = await plus.boundingBox();
  expect(
    await input.evaluate((el, t) => {
      const r = el.getBoundingClientRect();
      return (
        r.width > 0 &&
        r.height > 0 &&
        Math.abs(r.left + r.width / 2 - t.x - t.width / 2) <= 1 &&
        Math.abs(r.top - t.y - t.height) <= 1 &&
        getComputedStyle(el).pointerEvents === "none" &&
        el.tabIndex === -1
      );
    }, trigger!),
  ).toBe(true);
  await picker.setFiles([]);
  await expect(tray).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message KovaGPT" })).toBeEnabled();

  // A cancellation must restore shortcuts even without a change event.
  const reopened = await openComposerAddMenu(page);
  const [second] = await Promise.all([
    page.waitForEvent("filechooser"),
    reopened.getByRole("button", { name: "Add photos & files", exact: true }).click(),
  ]);
  await expect(reopened).toBeHidden();
  await expect(tray).toBeHidden();
  await second.element().dispatchEvent("cancel", { bubbles: false });
  await expect(tray).toBeVisible();
  await expect(tray).toHaveJSProperty("inert", false);

  // Touch tablets should target the visible action, not the center of the
  // entire composer. A tap at the far edge of that row still opens Files.
  if (
    await page.evaluate(() => matchMedia("(min-width: 768px) and (any-pointer: coarse)").matches)
  ) {
    const thirdMenu = await openComposerAddMenu(page);
    const action = thirdMenu.getByRole("button", { name: "Add photos & files", exact: true });
    await expect(action).toBeVisible();
    await thirdMenu.evaluate((node) =>
      Promise.all(node.getAnimations().map((animation) => animation.finished.catch(() => {}))),
    );
    const edge = await action.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const copy = node.querySelector("small")!.getBoundingClientRect();
      const grid = node.parentElement!.getBoundingClientRect();
      const x = grid.right - 6;
      const y = box.top + box.height / 2;
      return {
        x,
        y,
        trailingSpace: box.right - copy.right,
        hit: node.contains(document.elementFromPoint(x, y)),
      };
    });
    expect(edge.trailingSpace).toBeLessThanOrEqual(16);
    expect(edge.hit).toBe(true);
    const [edgePicker] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.touchscreen.tap(edge.x, edge.y),
    ]);
    expect(edgePicker.isMultiple()).toBe(true);
    await edgePicker.setFiles([]);
    await expect(tray).toBeVisible();
  }
});

test("Apple standalone display signal keeps Library and native file selection without an install prompt", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "standalone", { configurable: true, value: true }),
  );
  await fixture(page, "dark", true, false, "free");
  await page.goto("/");
  await waitForKovaHydration(page);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    "href",
    "/manifest.webmanifest",
  );
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute(
    "content",
    "yes",
  );
  await expect(page.getByRole("button", { name: "Open desktop app", exact: true })).toHaveCount(0);
  const menu = await openComposerAddMenu(page);
  await expect(page.locator(".kova-composer-tray")).toBeHidden();
  await menu.getByRole("button", { name: "Add from Library", exact: true }).click();
  const library = page.getByRole("dialog", { name: "Add from Library", exact: true });
  await expect(library.getByText("No saved files yet.", { exact: true })).toBeVisible();
  await library.getByRole("button", { name: "Close", exact: true }).click();
  await expect(library).toBeHidden();
  const actions = await openComposerAddMenu(page);
  const [picker] = await Promise.all([
    page.waitForEvent("filechooser"),
    actions.getByRole("button", { name: "Add photos & files", exact: true }).click(),
  ]);
  expect(await picker.element().getAttribute("accept")).toContain("image/*");
  expect(picker.isMultiple()).toBe(true);
  await picker.setFiles([]);
});
