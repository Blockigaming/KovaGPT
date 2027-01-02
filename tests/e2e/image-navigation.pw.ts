import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { reviewItems } from "./core-app-fixture";
import { revealSidebar, dismissMobileSidebar, usesSidebarDrawer } from "./current-ui";
import { waitForKovaHydration } from "./hydration";
for (const theme of ["dark", "light"] as const) {
  test("Images navigation, palette, summary and populated Library " + theme, async ({ page }) => {
    await fixture(page, theme, true, false, "plus");
    const photo = {
      ...reviewItems[1],
      title: "Winter lake",
      file_name: "Lake.png",
      file_type: "image/png",
      file_url: "/kova-logo.png",
      item_type: "image",
      source: "images",
    };
    const filters: string[] = [];
    await page.route("**/api/library/items**", (route) => {
      const { operation, filter } = route.request().postDataJSON();
      if (operation !== "list") return route.fallback();
      filters.push(filter);
      return route.fulfill({
        json: { items: [reviewItems[0], photo], cursor: null, hasMore: false },
      });
    });
    await page.goto("/images?old=bookmark#history");
    await waitForKovaHydration(page);
    await expect
      .poll(() => page.locator("html").evaluate((el) => el.classList.contains("dark")))
      .toBe(theme === "dark");
    await expect.poll(() => new URL(page.url()).pathname).toBe("/");
    const nav = await revealSidebar(page);
    await expect(nav.getByText("Images", { exact: true })).toHaveCount(0);
    await expect(page.locator('a[href="/images"]')).toHaveCount(0);
    if (await usesSidebarDrawer(page)) await dismissMobileSidebar(page);
    await page.keyboard.press("Control+k");
    const input = page.getByRole("combobox", { name: "Search workspace, commands, and chats" });
    await expect(input).toBeVisible();
    await input.fill("Generate image");
    await expect(page.getByRole("option", { name: /Generate image|Open Images/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(input).toBeHidden();
    await page.goto("/summary");
    await waitForKovaHydration(page);
    await expect
      .poll(() => page.locator("html").evaluate((el) => el.classList.contains("dark")))
      .toBe(theme === "dark");
    await expect(page.locator('a[href="/images"]')).toHaveCount(0);
    await expect(page.getByText("New image", { exact: true })).toHaveCount(0);
    // Chat history and project placeholders above the target resize independently
    // after hydration. Check the loaded rows before scrolling to Recent images.
    await expect(page.getByText("No recent chats yet.", { exact: false })).toBeVisible();
    await expect(page.getByText("No projects yet.", { exact: true })).toBeVisible();
    await expect(page.getByText("No images yet.", { exact: true })).toBeVisible();
    const link = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Recent images", exact: true }) })
      .getByRole("link", { name: "Open Library", exact: true });
    await expect(link).toHaveAttribute("href", "/library");
    if (test.info().project.use.hasTouch) await link.tap();
    else await link.click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/library");
    const note = page.getByRole("button", { name: "Actions for Release notes", exact: true }),
      pic = page.getByRole("button", { name: "Actions for Winter lake", exact: true });
    await expect.poll(() => filters.at(-1)).toBe("all");
    await expect(note).toBeVisible();
    await expect(pic).toBeVisible();
    await page.keyboard.press("Control+Shift+i");
    await page.getByRole("button", { name: "Images", exact: true }).click();
    await expect.poll(() => filters.at(-1)).toBe("images");
    await expect(pic).toBeVisible();
    await expect(note).toHaveCount(0);
    await page.getByRole("button", { name: "All", exact: true }).click();
    await expect.poll(() => filters.at(-1)).toBe("all");
    await expect(note).toBeVisible();
    await expect(pic).toBeVisible();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/library");
  });
  test("Image feature and prompt handoffs " + theme, async ({ page }) => {
    await fixture(page, theme, false);
    for (const [route, index] of [
      ["/features/images", 0],
      ["/features/images", 1],
      ["/features/images", 2],
      ["/getting-started", 0],
    ] as const) {
      await page.goto(route);
      await waitForKovaHydration(page);
      await expect
        .poll(() => page.locator("html").evaluate((el) => el.classList.contains("dark")))
        .toBe(theme === "dark");
      if (route === "/getting-started")
        await page.locator("#prompts").getByRole("button", { name: "Images", exact: true }).click();
      const link =
        route === "/getting-started"
          ? page.locator("#prompts h3 a").first()
          : page.locator('main a[href="/"]').nth(index);
      await expect(link).toHaveAttribute("href", "/");
      await expect(page.locator('a[href="/images"]')).toHaveCount(0);
      await link.click();
      await expect.poll(() => new URL(page.url()).pathname).toBe("/");
      await expect(
        page.getByRole("button", { name: "Continue with email", exact: true }),
      ).toBeVisible();
    }
  });
}

for (const theme of ["dark", "light"] as const) {
  test(
    "Image feature and prompt handoffs from Academy, tools and review pages " + theme,
    async ({ page }) => {
      await fixture(page, theme, false);
      for (const path of [
        "/ai-image-generator",
        "/academy/image-generation",
        "/review/media-photo-edit",
        "/review/media-video",
        "/imagine/template/imagine-photo-edit",
        "/imagine",
      ]) {
        await page.goto(path);
        await waitForKovaHydration(page);
        await expect
          .poll(() => page.locator("html").evaluate((el) => el.classList.contains("dark")))
          .toBe(theme === "dark");
        await expect(page.locator('a[href="/images"]')).toHaveCount(0);
        if (path !== "/imagine") {
          await expect(page.getByRole("main")).not.toContainText(/the current images page/i);
          const link = page.getByRole("link", { name: "Open chat", exact: true }).first();
          await expect(link).toHaveAttribute("href", "/");
          await link.click();
        }
        await expect.poll(() => new URL(page.url()).pathname).toBe("/");
        await expect(
          page.getByRole("button", { name: "Continue with email", exact: true }),
        ).toBeVisible();
      }
    },
  );
}
