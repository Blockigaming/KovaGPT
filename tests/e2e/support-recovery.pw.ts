import { expect, test, type Locator } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";
for (const theme of ["dark", "light"] as const)
  test(
    "Search stays visible after topic changes, clear and keyboard activation " + theme,
    async ({ page }, info) => {
      await fixture(page, theme, true, false, "plus");
      await page.goto("/contact-support");
      await waitForKovaHydration(page);
      await expect
        .poll(() => page.locator("html").evaluate((el) => el.classList.contains("dark")))
        .toBe(theme === "dark");
      const input = page.getByLabel("Search support", { exact: true });
      const field = page.locator(".kova-support-search-field");
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const press = async (node: Locator) =>
        info.project.use.hasTouch ? node.tap() : node.click();
      const isFocused = async () => {
        await expect(input).toBeFocused();
        await expect(input).toBeVisible();
        await expect(input).toBeInViewport({ ratio: 1 });
        await expect(field).toHaveCSS("outline-style", "solid");
        await expect(field).toHaveCSS("outline-width", "2px");
        const a = await input.evaluate((el) => {
          const box = el.getBoundingClientRect(),
            c = getComputedStyle(el),
            p = getComputedStyle(el.parentElement!);
          return {
            left: box.x,
            right: innerWidth - box.right,
            text: c.color,
            caret: c.caretColor,
            outline: p.outlineColor,
            visible: c.opacity,
            outer: p.opacity,
            background: p.backgroundColor,
            overflow: document.documentElement.scrollWidth - innerWidth,
          };
        });
        expect(a.left).toBeGreaterThan(4);
        expect(a.right).toBeGreaterThan(4);
        expect(a.overflow).toBeLessThanOrEqual(1);
        expect([a.visible, a.outer]).toEqual(["1", "1"]);
        for (const c of [a.caret, a.text, a.outline]) {
          expect(c).not.toBe("rgba(0, 0, 0, 0)");
          expect(c).not.toBe(a.background);
        }
      };
      await press(input);
      await isFocused();
      await input.pressSequentially("image");
      await isFocused();
      const results = page.locator(".kova-support-answer");
      await expect(results.first()).toBeVisible();
      await press(results.first().locator("summary"));
      await expect(results.first()).toHaveAttribute("open", "");
      await press(results.first().locator("summary"));
      await expect(results.first()).not.toHaveAttribute("open", "");
      await press(input);
      await input.fill("the");
      await isFocused();
      await expect(results).toHaveCount(12);
      await press(button("Show more answers"));
      await expect.poll(() => results.count()).toBeGreaterThan(12);
      await press(button("All topics"));
      await isFocused();
      await expect(input).toHaveValue("");
      await input.fill("xyz847notarealquestion");
      await isFocused();
      await press(button("Browse all topics"));
      await isFocused();
      await expect(input).toHaveValue("");
      const topics = page.locator(".kova-support-topic");
      await expect(topics).toHaveCount(9);
      for (let i = 0; i < 9; i++) {
        await press(topics.nth(i));
        await expect(results.first()).toBeVisible();
        await press(button("All topics"));
        await isFocused();
      }
      const popular = page.locator(".kova-support-popular button");
      if ((page.viewportSize()?.width ?? 0) >= 768) {
        await expect(popular).toHaveCount(3);
        for (let i = 0; i < 3; i++) {
          const name = await popular.nth(i).innerText();
          await press(popular.nth(i));
          await isFocused();
          await expect(input).toHaveValue(name);
          await expect(results.first()).toHaveAttribute("open", "");
          await press(button("Clear search"));
          await isFocused();
        }
      } else await expect(popular.first()).toBeHidden();
      await input.fill("Login");
      await input.press("Tab");
      await expect(button("Clear search")).toBeFocused();
      await expect(field).toHaveCSS("outline-width", "2px");
      await page.keyboard.press("Enter");
      await isFocused();
      await expect(input).toHaveValue("");
      await page.getByRole("heading", { level: 1 }).click();
      await expect(input).not.toBeFocused();
      await expect(field).not.toHaveCSS("outline-style", "solid");
      await press(input);
      await isFocused();
    },
  );

for (const theme of ["light", "dark"] as const)
  test(
    theme + " Support search survives a delayed initial session check",
    async ({ page }, info) => {
      await fixture(page, theme, true, false, "plus");
      let release!: () => void;
      const paused = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route("**/auth/v1/user*", async (route) => {
        await paused;
        await route.fallback();
      });
      const requested = page.waitForRequest("**/auth/v1/user*");
      const input = page.getByLabel("Search support", { exact: true });
      try {
        await page.goto("/contact-support", { waitUntil: "domcontentloaded" });
        await requested;
        await waitForKovaHydration(page);
        await expect
          .poll(() => page.locator("html").evaluate((el) => el.classList.contains("dark")))
          .toBe(theme === "dark");
        if (info.project.use.hasTouch) await input.tap();
        else await input.click();
        await expect(input).toBeFocused();
        await input.fill("image");
        await expect(page.locator(".kova-support-answer").first()).toBeVisible();
        // The signed-in shell requests its history after the account is resolved.
        const ready = page.waitForResponse("**/api/chat/history**");
        release();
        await ready;
        await expect(input).toBeFocused();
        await expect(input).toHaveValue("image");
        await expect(input).toBeInViewport();
        await input.press("s");
        await expect(input).toHaveValue("images");
        await expect(page.locator(".kova-support-answer").first()).toBeVisible();
        await page.goto("/contact-support", { waitUntil: "domcontentloaded" });
        await waitForKovaHydration(page);
        await expect
          .poll(() => page.locator("html").evaluate((el) => el.classList.contains("dark")))
          .toBe(theme === "dark");
        await expect(input).toHaveValue("");
      } finally {
        release();
      }
    },
  );
