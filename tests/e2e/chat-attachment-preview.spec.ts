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
