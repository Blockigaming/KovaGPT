import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { png } from "../helpers/image-fixture.mjs";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { usesSidebarDrawer } from "./current-ui";

test("chat attachments open in the workspace preview without downloading", async ({ page }) => {
  await fixture(page, "dark", true, true, "free", {
    preserveStorageOnReload: true,
    savedMessages: [
      {
        id: "preview-attachments",
        role: "user",
        content: "Preview my attachments.",
        attachments: [
          {
            kind: "image",
            dataUrl: `data:image/png;base64,${png(120, 80, false, (x, y) =>
              x >= 30 && x < 90 && y >= 20 && y < 60 ? [30, 64, 175] : [255, 255, 255],
            ).toString("base64")}`,
          },
          { kind: "text_file", name: "review.txt", content: "Chemical bonding study notes." },
        ],
      },
    ],
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  const message = page.locator('[data-message-id="preview-attachments"]');
  const openText = message.getByRole("button", { name: "review.txt", exact: true });
  const openImage = message.locator("[data-chat-image] > img");
  const wide = page.viewportSize()!.width >= 1024;
  const sidebar = page.locator("main[data-sidebar]");
  const sidebarState = (await usesSidebarDrawer(page)) ? "closed" : "open";
  await expect(sidebar).toHaveAttribute("data-sidebar", sidebarState);

  const checkGeometry = async (name: string, docked = wide) => {
    const preview = page.getByRole("dialog", { name, exact: true });
    await expect(preview).toBeVisible();
    await expect(preview).toHaveAttribute("data-attachment-preview", docked ? "docked" : "full");
    if (docked) {
      const chat = await page.locator("#conversation-pane").boundingBox();
      const dock = await preview.boundingBox();
      expect(chat!.x + chat!.width).toBeLessThanOrEqual(dock!.x);
    } else {
      const viewport = page.viewportSize()!;
      await expect
        .poll(async () => {
          const box = await preview.boundingBox();
          return (
            box && [
              Math.round(box.x),
              Math.round(box.y),
              Math.round(box.width),
              Math.round(box.height),
            ]
          );
        })
        .toEqual([0, 0, viewport.width, viewport.height]);
    }
    return preview;
  };

  await openText.click();
  const textPreview = await checkGeometry("review.txt");
  await expect(
    textPreview.getByText("Chemical bonding study notes.").filter({ visible: true }),
  ).toBeVisible();
  if (!wide) {
    await expect(textPreview.getByRole("textbox", { name: "Ask KovaGPT" })).toBeVisible();
    await textPreview.getByLabel("More options").click();
  }
  await expect(textPreview.getByRole("button", { name: "Copy text" })).toBeVisible();
  await expect(textPreview.getByRole("button", { name: "Download text" })).toBeVisible();
  if (wide) {
    const divider = page.getByRole("separator", {
      name: "Resize conversation and attachment preview",
    });
    const handle = (await divider.boundingBox())!;
    const previousWidth = (await textPreview.boundingBox())!.width;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + 100);
    await page.mouse.down();
    await page.mouse.move(handle.x + 100, handle.y + 100, { steps: 6 });
    await page.mouse.up();
    await expect
      .poll(async () => (await textPreview.boundingBox())!.width)
      .toBeLessThan(previousWidth);
    await expect(sidebar).toHaveAttribute("data-sidebar", sidebarState);
  }
  await page.keyboard.press("Escape");
  await expect(textPreview).toBeHidden();
  await expect(openText).toBeFocused();

  await openImage.click();
  const imagePreview = await checkGeometry("Image preview", false);
  await expect(imagePreview.getByRole("img")).toBeVisible();
  await expect(imagePreview.getByRole("button", { name: "Download image" })).toBeVisible();
  await expect(page.locator('[data-slot="dialog-overlay"]')).toHaveCSS(
    "backdrop-filter",
    "blur(12px)",
  );
  await imagePreview.getByRole("button", { name: "Annotate image" }).click();
  const annotation = imagePreview.getByRole("region", { name: "Image annotation" });
  await annotation.getByRole("button", { name: "Comment", exact: true }).click();
  await annotation.getByRole("textbox", { name: "Image comment" }).fill("Review this image.");
  await annotation.getByRole("button", { name: "Add comment" }).click();
  await expect(annotation.getByText("Review this image.")).toBeVisible();
  await annotation.getByRole("button", { name: "Erase", exact: true }).click();
  const canvas = annotation.getByLabel("Annotation canvas");
  const bounds = (await canvas.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width * 0.4, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * 0.6, bounds.y + bounds.height / 2, { steps: 5 });
  await page.mouse.up();
  const editedDownload = page.waitForEvent("download");
  await annotation.getByRole("button", { name: "Save edited PNG" }).click();
  const editedPng = await readFile((await (await editedDownload).path())!);
  const pixels = await page.evaluate(async (encoded) => {
    const image = new Image();
    image.src = `data:image/png;base64,${encoded}`;
    await image.decode();
    const view = document.createElement("canvas");
    view.width = image.width;
    view.height = image.height;
    const context = view.getContext("2d")!;
    context.drawImage(image, 0, 0);
    return [context.getImageData(60, 40, 1, 1).data[3], context.getImageData(0, 0, 1, 1).data[3]];
  }, editedPng.toString("base64"));
  expect(pixels).toEqual([0, 255]);
  await annotation.getByRole("button", { name: "Undo edit" }).click();
  await annotation.getByRole("button", { name: "Redo edit" }).click();
  await expect(annotation.getByRole("button", { name: "Save edited PNG" })).toBeEnabled();
  await annotation.getByRole("button", { name: "Undo edit" }).click();
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  const tapDownload = page.waitForEvent("download");
  await annotation.getByRole("button", { name: "Save edited PNG" }).click();
  const tapPng = await readFile((await (await tapDownload).path())!);
  expect(
    await page.evaluate(async (encoded) => {
      const image = new Image();
      image.src = "data:image/png;base64," + encoded;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      return context.getImageData(Math.floor(image.width / 2), Math.floor(image.height / 2), 1, 1)
        .data[3];
    }, tapPng.toString("base64")),
  ).toBe(0);
  await annotation.getByRole("button", { name: "Undo edit" }).click();
  await annotation.getByRole("button", { name: "Remove background" }).click();
  await expect(annotation.getByRole("button", { name: "Restore background" })).toBeVisible();
  await annotation.getByLabel("Export size").selectOption({ label: "Square (1:1)" });
  const squareDownload = page.waitForEvent("download");
  await annotation.getByRole("button", { name: "Save edited PNG" }).click();
  const square = await readFile((await (await squareDownload).path())!);
  expect([square.readUInt32BE(16), square.readUInt32BE(20)]).toEqual([120, 120]);
  await imagePreview.getByRole("button", { name: "Back to preview" }).click();

  if (wide) {
    await expect(imagePreview.getByText("Image", { exact: true })).toBeVisible();
    const pendingDownload = page.waitForEvent("download");
    await imagePreview.getByLabel("Download resized image").selectOption("0.5");
    const downloaded = await pendingDownload;
    const image = await readFile((await downloaded.path())!);
    expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([60, 40]);

    await imagePreview.getByRole("button", { name: "Open in side panel" }).click();
    await expect(imagePreview).toHaveAttribute("data-attachment-preview", "docked");
  }
  await imagePreview
    .getByRole("button", { name: wide ? "Close image preview" : "Close preview" })
    .click();
  await expect(imagePreview).toBeHidden();
});

test("background removal segments a subject from a varied backdrop on device", async ({
  page,
  browserName,
}, testInfo) => {
  test.skip(browserName !== "chromium" || testInfo.project.name !== "desktop-1440x900");
  test.setTimeout(80_000);
  const patterned = png(320, 320, false, (x, y) => {
    const subject = ((x - 160) / 66) ** 2 + ((y - 160) / 93) ** 2 < 1;
    const tile = (Math.floor(x / 14) + Math.floor(y / 14)) % 2;
    return subject ? [230, 52, 80] : [tile ? 66 : 143, 155, 215];
  });
  await fixture(page, "light", true, true, "free", {
    preserveStorageOnReload: true,
    savedMessages: [
      {
        id: "segmentation-attachment",
        role: "user",
        content: "Find the subject.",
        attachments: [
          { kind: "image", dataUrl: `data:image/png;base64,${patterned.toString("base64")}` },
        ],
      },
    ],
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  await page.locator('[data-message-id="segmentation-attachment"] [data-chat-image] > img').click();
  const preview = page.getByRole("dialog", { name: "Image preview", exact: true });
  await preview.getByRole("button", { name: "Annotate image" }).click();
  const annotation = preview.getByRole("region", { name: "Image annotation" });
  const modelRequest = page.waitForResponse("**/segmentation/u2netp-309c8469.onnx");
  await annotation.getByRole("button", { name: "Remove background" }).click();
  expect((await modelRequest).ok()).toBe(true);
  await expect(annotation.getByRole("button", { name: "Restore background" })).toBeVisible({
    timeout: 65_000,
  });

  const url = await annotation.locator("svg image").getAttribute("href");
  const pixels = await page.evaluate(async (source) => {
    const image = new Image();
    image.src = source!;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    return [
      [0, 0],
      [18, 0],
      [160, 160],
    ].map(([x, y]) => context.getImageData(x, y, 1, 1).data[3]);
  }, url);
  expect(pixels).toEqual([0, 0, 255]);
});

test("a real photograph keeps its subject through background removal, PNG export and reversible manual erasure", async ({
  page,
  browserName,
}, testInfo) => {
  test.skip(browserName !== "chromium" || testInfo.project.name !== "desktop-1440x900");
  test.setTimeout(90_000);
  const photograph = await readFile(
    new URL("../fixtures/segmentation-astronaut.png", import.meta.url),
  );
  await fixture(page, "light", true, true, "free", {
    preserveStorageOnReload: true,
    savedMessages: [
      {
        id: "photographic-attachment",
        role: "user",
        content: "Review this photograph.",
        attachments: [
          { kind: "image", dataUrl: `data:image/png;base64,${photograph.toString("base64")}` },
        ],
      },
    ],
  });
  let generationRequests = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/chat") generationRequests++;
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  await page.locator('[data-message-id="photographic-attachment"] [data-chat-image] > img').click();
  const preview = page.getByRole("dialog", { name: "Image preview", exact: true });
  await preview.getByRole("button", { name: "Annotate image" }).click();
  const annotation = preview.getByRole("region", { name: "Image annotation" });
  const model = page.waitForResponse("**/segmentation/u2netp-309c8469.onnx");
  await annotation.getByRole("button", { name: "Remove background" }).click();
  expect((await model).ok()).toBe(true);
  await expect(annotation.getByRole("button", { name: "Restore background" })).toBeVisible({
    timeout: 65_000,
  });
  const exportPng = async () => {
    const download = page.waitForEvent("download");
    await annotation.getByRole("button", { name: "Save edited PNG" }).click();
    return readFile((await (await download).path())!);
  };
  const alpha = (image: Buffer) =>
    page.evaluate(async (encoded) => {
      const image = new Image();
      image.src = "data:image/png;base64," + encoded;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      return [
        [490, 20],
        [350, 90],
        [215, 110],
        [185, 340],
      ].map(([x, y]) => context.getImageData(x, y, 1, 1).data[3]);
    }, image.toString("base64"));
  const cutout = await exportPng();
  expect([cutout.readUInt32BE(16), cutout.readUInt32BE(20)]).toEqual([512, 512]);
  const removed = await alpha(cutout);
  expect(removed[0]).toBeLessThan(32);
  expect(removed[1]).toBeLessThan(32);
  expect(removed[2]).toBeGreaterThan(220);
  expect(removed[3]).toBeGreaterThan(220);
  await testInfo.attach("photographic-cutout.png", { body: cutout, contentType: "image/png" });
  await annotation.getByRole("button", { name: "Erase", exact: true }).click();
  const canvas = (await annotation.getByLabel("Annotation canvas").boundingBox())!;
  await page.mouse.click(
    canvas.x + (canvas.width * 215) / 512,
    canvas.y + (canvas.height * 110) / 512,
  );
  const erased = await alpha(await exportPng());
  expect(erased[2]).toBe(0);
  expect(erased[3]).toBeGreaterThan(220);
  await annotation.getByRole("button", { name: "Undo edit" }).click();
  expect(await alpha(await exportPng())).toEqual(removed);
  await annotation.getByRole("button", { name: "Redo edit" }).click();
  expect((await alpha(await exportPng()))[2]).toBe(0);
  expect(generationRequests).toBe(0);
});
