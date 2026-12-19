import { test, expect } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { openComposerAddMenu } from "./current-ui";

test("attachment menu stays focused on attachments and image creation without invoking services", async ({
  page,
}) => {
  await fixture(page, "dark", true);
  const writes: string[] = [];
  await page.route("**/api/ai/services", (route) => {
    writes.push(route.request().method());
    return route.fulfill({ json: {} });
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  await input.fill("Keep this unsent draft.");
  const menu = await openComposerAddMenu(page);
  const expected = [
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
  const rows = menu.locator(".kova-composer-quick-menu > button");
  await expect(rows).toHaveCount(expected.length);
  await expect(menu.locator(".kova-composer-plugin")).toHaveCount(0);
  await expect(rows.last()).toContainText("Explain with a more visual approach");
  for (const [index, label] of expected.entries())
    await expect(rows.nth(index)).toHaveAccessibleName(label);
  expect(writes).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Attach", exact: true })).toBeFocused();
  await expect(input).toHaveValue("Keep this unsent draft.");
});

for (const theme of ["light", "dark"] as const) {
  test(`legacy Images keeps history and moves creation into chat in ${theme} mode`, async ({
    page,
  }) => {
    await fixture(page, theme, true);
    const generationRequests: string[] = [];
    await page.route("**/api/generate-image", (route) => {
      generationRequests.push(route.request().method());
      return route.fulfill({ json: {} });
    });

    await page.goto("/images");
    await waitForKovaHydration(page);
    await expect(page.getByRole("heading", { name: "Previous images" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Describe the image to generate" })).toHaveCount(
      0,
    );
    await page.getByRole("button", { name: "Create an image", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Message KovaGPT" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove Create Image" })).toBeVisible();
    expect(generationRequests).toEqual([]);
  });
}

test("image completion in chat keeps focus on a newer unsent draft", async ({ page }) => {
  await fixture(page, "dark", true);
  let complete!: () => void;
  const waiting = new Promise<void>((resolve) => {
    complete = resolve;
  });
  let requestTool: unknown;
  await page.route("**/api/chat", async (route) => {
    requestTool = route.request().postDataJSON().clientTool;
    await waiting;
    await route.fulfill({
      contentType: "text/event-stream",
      body: [
        'data: {"choices":[{"delta":{"content":"Synthetic image response"}}]}',
        "data: [DONE]",
        "",
      ].join("\n\n"),
    });
  });

  await page.goto("/?compose=image");
  await waitForKovaHydration(page);
  await expect(page.getByRole("button", { name: "Remove Create Image" })).toBeVisible();
  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  await input.fill("Draw a blue circle");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  try {
    await expect.poll(() => requestTool).toBe("image");
    await input.fill("Keep this newer draft");
    await expect(input).toBeFocused();
  } finally {
    complete();
  }
  await expect(page.getByText("Synthetic image response", { exact: true })).toBeVisible();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("Keep this newer draft");
});
