import { expect, test } from "@playwright/test";
import { fixture, owner } from "./actual-app-fixture";
import { resolveFixtureFunctionName } from "./server-function-fixture";
import { waitForKovaHydration } from "./hydration";
import { openComposerAddMenu } from "./current-ui";

for (const width of [375, 768, 1440]) {
  for (const theme of ["light", "dark"] as const) {
    test.describe(`image composer at ${width} in ${theme}`, () => {
      test.use({ viewport: { width, height: 900 }, hasTouch: width < 1024 });
      test("create, attach above draft and save one PNG", async ({ page }, info) => {
        await fixture(page, theme, true);
        const saves: string[] = [];
        await page.route("**/_serverFn/**", (route) => {
          const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
          if (!resolveFixtureFunctionName(id)?.startsWith("saveImageToLibrary_"))
            return route.fallback();
          saves.push(route.request().postData() ?? "");
          return route.fulfill({
            json: { result: { id: "33333333-3333-4333-8333-333333333333" }, context: {} },
          });
        });
        await page.goto("/");
        await waitForKovaHydration(page);
        const input = page.getByRole("textbox", { name: "Message KovaGPT" });
        // Hydration can complete while the guest composer is still mounted.
        // Never put a private draft into a different account's composer.
        await expect(page.locator(".spec400-chat-input")).toHaveAttribute("data-signed-in", "true");
        await expect(input).toBeEnabled();
        await input.fill("Review this drawing");
        await expect(input).toHaveValue("Review this drawing");
        const menu = await openComposerAddMenu(page);
        const create = menu.getByRole("button", { name: "Create an image", exact: true });
        if (width < 1024) await create.tap();
        else await create.click();
        const canvas = page.getByLabel("Drawing canvas");
        await expect(canvas).toBeVisible();
        await expect(page.locator("textarea.spec400-composer-input")).toHaveValue(
          "Review this drawing",
        );
        const generate = page.getByRole("button", { name: "Generate from text", exact: true });
        await expect(generate).toBeVisible();
        if (width < 1024) await canvas.tap();
        else await canvas.click();
        await expect(generate).toBeHidden();
        await page.getByRole("button", { name: "Attach drawing", exact: true }).click();
        await expect(canvas).toBeHidden();
        const preview = page.getByRole("button", { name: /^Inspect Drawing-.*\.png$/ });
        await expect(preview).toBeVisible();
        await expect(input).toHaveValue("Review this drawing");
        await expect(
          page.getByText("Drawing saved to Library", { exact: true }).first(),
        ).toBeVisible();
        expect(saves).toHaveLength(1);
        expect(saves[0]).toContain(owner);
        expect(saves[0]).toContain("data:image/png;base64,");
        const tile = (await preview.boundingBox())!;
        const gap = (await input.boundingBox())!.y - tile.y - tile.height;
        expect(gap).toBeGreaterThanOrEqual(0);
        expect(gap).toBeLessThanOrEqual(20);
        await page.screenshot({ path: info.outputPath("attached.png"), animations: "disabled" });
      });
    });
  }
}
