import { expect, test } from "@playwright/test";
import { coreFixture } from "./core-app-fixture";
import { functionNames } from "./actual-app-fixture";
import { revealSidebar } from "./current-ui";
import { waitForKovaHydration } from "./hydration";

test("moving a chat waits for writable device history", async ({ page }) => {
  await coreFixture(page, "dark");
  await page.addInitScript(() => {
    const manager = navigator.locks;
    const request = manager.request;
    const ready = new Promise<void>((resolve) =>
      window.addEventListener("kova-test-history-ready", () => resolve(), { once: true }),
    );
    manager.request = ((...args: unknown[]) => {
      if (String(args[0]).startsWith("kova-chat-history:")) {
        const callback = args.at(-1) as (lock: Lock | null) => unknown;
        args[args.length - 1] = async (lock: Lock | null) => {
          await ready;
          return callback(lock);
        };
      }
      return Reflect.apply(request, manager, args);
    }) as typeof manager.request;
  });
  const copies: string[] = [];
  await page.route("**/_serverFn/**", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    if (!functionNames.get(id)?.startsWith("importChatToProject_")) return route.fallback();
    copies.push(route.request().postData() ?? "");
    return route.fulfill({
      json: { result: { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }, context: {} },
    });
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await revealSidebar(page);
  if (page.viewportSize()!.width >= 1024)
    await page.getByRole("button", { name: "Open chat Composer review chat", exact: true }).hover();
  await page.getByRole("button", { name: "Options for Composer review chat", exact: true }).click();
  await page.getByRole("menuitem", { name: "Move to project", exact: true }).click();
  const choice = page.getByRole("menuitem", { name: "Review project", exact: true });
  await choice.scrollIntoViewIfNeeded();
  await choice.click();
  const dialog = page.getByRole("dialog", { name: "Move to project", exact: true });
  const move = dialog.getByRole("button", { name: "Move to project", exact: true });
  await expect(move).toBeDisabled();
  await expect(dialog).toContainText("Chat history is not ready for moving chats.");
  expect(copies).toHaveLength(0);
  await page.evaluate(() => window.dispatchEvent(new Event("kova-test-history-ready")));
  await expect(move).toBeEnabled();
  await move.click();
  await expect(page.getByRole("dialog", { name: "Chat moved", exact: true })).toBeVisible();
  expect(copies).toHaveLength(1);
});

test("opening chat options with reduced motion does not select an action", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light", contrast: "more", reducedMotion: "reduce" });
  await coreFixture(page, "light");
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await revealSidebar(page);
  const chat = page.getByRole("button", { name: "Open chat Composer review chat", exact: true });
  const options = page.getByRole("button", {
    name: "Options for Composer review chat",
    exact: true,
  });
  const move = page.getByRole("menuitem", { name: "Move to project", exact: true });
  if (page.viewportSize()!.width < 1024) {
    await options.hover();
    await page.mouse.down();
    try {
      await expect(options).toHaveAttribute("aria-expanded", "false");
      await expect(move).toHaveCount(0);
    } finally {
      await page.mouse.up();
    }
  } else {
    await chat.hover();
    await options.click();
  }
  await expect(move).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open chat Composer review chat (copy)", exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(move).toHaveCount(0);
  await options.focus();
  await page.keyboard.press("Enter");
  await expect(move).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(move).toHaveCount(0);
  await expect(chat).toBeVisible();
});
