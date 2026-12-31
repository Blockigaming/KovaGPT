import { expect, test } from "@playwright/test";
import { png } from "../helpers/image-fixture.mjs";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { resolveFixtureFunctionName } from "./server-function-fixture";

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: image gallery, selection and edit request preserve the draft`, async ({
    page,
  }, info) => {
    await fixture(page, theme, true);
    const original = png(120, 80, false);
    const second = png(80, 120, true);
    const edited = `data:image/png;base64,${png(100, 100, true).toString("base64")}`;
    const saves: unknown[] = [];
    const requests: Record<string, unknown>[] = [];
    await page.route("**/_serverFn/**", async (route) => {
      const name =
        resolveFixtureFunctionName(new URL(route.request().url()).pathname.split("/").at(-1)!) ??
        "";
      if (!name.startsWith("saveImageToLibrary_")) return route.fallback();
      saves.push(route.request().postData());
      return route.fulfill({
        json: {
          result: { id: "11111111-1111-4111-8111-" + String(saves.length).padStart(12, "0") },
          context: {},
        },
      });
    });
    await page.route("**/api/generate-image", async (route) => {
      if (route.request().method() === "GET")
        return route.fulfill({
          json: { editingEnabled: true, aspectRatios: ["1:1", "3:2", "2:3"] },
        });
      requests.push(route.request().postDataJSON());
      return route.fulfill({ json: { imageUrl: edited } });
    });
    await page.goto("/");
    await waitForKovaHydration(page);
    const input = page.getByRole("textbox", { name: "Message KovaGPT" });
    // Hydration and native account modality are separate gates. Real pointer
    // focus must reach the composer before entering the first keystroke.
    await expect(page.locator('dialog[aria-label="Checking account"][open]')).toHaveCount(0);
    await input.click();
    await expect(input).toBeFocused();
    await input.pressSequentially("Keep this draft");
    await expect(input).toHaveValue("Keep this draft");
    await page.getByLabel("Choose files", { exact: true }).setInputFiles([
      { name: "First.png", mimeType: "image/png", buffer: original },
      { name: "Second.png", mimeType: "image/png", buffer: second },
    ]);
    const tile = page.getByRole("button", { name: "Inspect First.png" });
    const viewer = page.getByRole("dialog", { name: "First.png", exact: true });
    await expect(tile.or(viewer).first()).toBeVisible();
    if (!(await viewer.isVisible())) {
      await expect(input).toHaveValue("Keep this draft");
      const remove = page.getByRole("button", { name: "Remove First.png" });
      const viewport = page.viewportSize();
      if (viewport && viewport.width <= 1023 && viewport.height <= 500) {
        const [inspectBox, removeBox] = await Promise.all([
          tile.boundingBox(),
          remove.boundingBox(),
        ]);
        expect(inspectBox).not.toBeNull();
        expect(removeBox).not.toBeNull();
        expect(inspectBox!.x + inspectBox!.width).toBeLessThanOrEqual(removeBox!.x + 0.5);
        expect(Math.min(removeBox!.width, removeBox!.height)).toBeGreaterThanOrEqual(44);
        await remove.click({ trial: true });
      }
      await tile.click();
    }
    await expect(viewer.getByRole("img", { name: "First.png" })).toBeVisible();
    const previous = viewer.getByRole("button", { name: "Previous image" });
    const next = viewer.getByRole("button", { name: "Next image" });
    await expect(previous).toBeDisabled();
    const [left, right] = await Promise.all([previous.boundingBox(), next.boundingBox()]);
    expect(Math.min(left!.width, left!.height, right!.width, right!.height)).toBeGreaterThanOrEqual(
      44,
    );
    expect(right!.x - (left!.x + left!.width)).toBeGreaterThanOrEqual(8);
    await next.click();
    await expect(viewer.getByRole("img", { name: "Second.png" })).toBeVisible();
    await expect(next).toBeDisabled();
    await previous.click();
    await expect(viewer.getByRole("img", { name: "First.png" })).toBeVisible();
    await viewer.getByLabel("Image menu").click();
    const colors = await viewer.locator(".kova-reference-viewer-menu").evaluate((el) => ({
      pill: getComputedStyle(el.querySelector("summary")!).backgroundColor,
      menu: getComputedStyle(el.querySelector(".kova-reference-dropdown")!).backgroundColor,
      border: getComputedStyle(el.querySelector(".kova-reference-dropdown")!).borderTopWidth,
    }));
    expect(colors.menu).not.toBe(colors.pill);
    expect(colors.border).toBe("0px");
    await page.evaluate(() => {
      const state = { copied: 0, shared: 0 };
      Object.defineProperty(window, "__viewerActions", { value: state, configurable: true });
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          write: async (items: ClipboardItem[]) => {
            const blob = await items[0].getType("image/png");
            state.copied = blob.size;
          },
        },
      });
      Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: async (data: ShareData) => {
          state.shared = data.files?.[0]?.size ?? 0;
        },
      });
    });
    await viewer.getByRole("button", { name: "Copy image" }).click();
    if (await page.evaluate(() => typeof ClipboardItem !== "undefined")) {
      await expect
        .poll(() => page.evaluate(() => Reflect.get(window, "__viewerActions").copied))
        .toBeGreaterThan(0);
    } else {
      await expect(viewer.getByRole("alert")).toContainText("Image copying is unavailable");
    }
    await viewer.getByRole("button", { name: "Share", exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => Reflect.get(window, "__viewerActions").shared))
      .toBeGreaterThan(0);
    await viewer.getByRole("button", { name: "Save to Library" }).click();
    await expect(viewer.getByRole("button", { name: "Saved to Library" })).toBeDisabled();
    await viewer.getByLabel("Image menu").click();
    const download = page.waitForEvent("download");
    await viewer.getByRole("button", { name: "Download image" }).click();
    expect((await download).suggestedFilename()).toMatch(/\.png$/);
    await viewer.getByRole("button", { name: "Markup", exact: true }).click();
    const selection = viewer.getByRole("img", { name: "Image edit selection" });
    await expect(selection).toBeVisible();
    const bounds = (await selection.boundingBox())!;
    await page.mouse.move(bounds.x + bounds.width * 0.3, bounds.y + bounds.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width * 0.5, bounds.y + bounds.height * 0.5, {
      steps: 4,
    });
    await page.mouse.up();
    await expect(selection.locator("polyline")).toHaveCount(1);
    await viewer.getByRole("button", { name: "Clear selection" }).click();
    await expect(selection.locator("polyline")).toHaveCount(0);
    await viewer.getByRole("button", { name: "Comment", exact: true }).click();
    await selection.click({
      position: { x: Math.max(1, bounds.width / 2), y: Math.max(1, bounds.height / 2) },
    });
    await expect(selection.locator("circle")).toHaveCount(1);
    await viewer.getByRole("button", { name: "Clear selection" }).click();
    await viewer.getByRole("button", { name: "Erase", exact: true }).click();
    await selection.click({
      position: { x: Math.max(1, bounds.width / 2), y: Math.max(1, bounds.height / 2) },
    });
    await viewer.getByRole("button", { name: "Remove BG", exact: true }).click();
    await viewer.getByRole("button", { name: "Resize", exact: true }).click();
    await viewer.getByLabel("Output shape").selectOption("3:2");
    await viewer.getByRole("button", { name: "Done", exact: true }).click();
    const editPrompt = viewer.getByRole("textbox", { name: "Describe edits" });
    await editPrompt.fill("A short edit");
    const singleLineHeight = await editPrompt.evaluate((input) => input.clientHeight);
    await editPrompt.fill("Keep the subject and remove the background.\nPreserve the lighting.");
    await expect
      .poll(() => editPrompt.evaluate((input) => input.clientHeight))
      .toBeGreaterThan(singleLineHeight);
    await expect
      .poll(() => editPrompt.evaluate((input) => input.scrollHeight - input.clientHeight))
      .toBeLessThanOrEqual(1);
    await editPrompt.fill("Keep the subject and remove the background.");
    await expect
      .poll(() => editPrompt.evaluate((input) => input.scrollHeight - input.clientHeight))
      .toBeLessThanOrEqual(1);
    await page.screenshot({ path: info.outputPath(`image-actions-${theme}.png`) });
    await viewer.getByRole("button", { name: "Create edited image" }).click();
    await expect(viewer.getByRole("img", { name: "Edited image.png" })).toBeVisible();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      operation: "edit",
      aspectRatio: "3:2",
      transparentBackground: true,
      parentImageId: expect.any(String),
      maskAssetId: expect.any(String),
    });
    await viewer.getByRole("button", { name: "Close image preview" }).click();
    await expect(viewer).toBeHidden();
    await expect(input).toHaveValue("Keep this draft");
    await expect(tile).toBeVisible();
    await page.getByRole("button", { name: "Remove First.png" }).click();
    await expect(tile).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Inspect Second.png" })).toBeVisible();
    await expect(input).toHaveValue("Keep this draft");
  });
}
