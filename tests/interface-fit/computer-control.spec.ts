import { test, expect } from "@playwright/test";

for (const theme of ["dark", "light"] as const) {
  test(`Computer Control ${theme} permissions and layout at normal and increased contrast`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
    await page.goto("/computer-control");
    const guide = page.locator("main.computer-guide");
    const form = guide.locator(".cc-product");
    await expect(guide.getByRole("heading", { level: 1 })).toHaveText(
      "Kova can check dates, draft lists & fill forms on your computer.",
    );
    await expect(guide.locator(".cc-guide-decor i").first()).toHaveCSS("animation-name", "none");
    await expect(guide.getByRole("status")).not.toBeEmpty();
    for (const contrast of ["no-preference", "more"] as const) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce", contrast });
      for (const zoom of [1, 1.25, 2]) {
        await guide.evaluate((el, z) => {
          el.style.zoom = String(z);
        }, zoom);
        await expect(guide.locator(".cc-cinema")).toBeVisible();
        for (const selector of [
          ".cc-heading",
          ".cc-flow-grid",
          ".cc-launch",
          ".try",
          ".cc-work",
          ".cc-faq",
          "#cc-start",
        ]) {
          const area = guide.locator(selector);
          expect(
            await area.evaluate((el) => el.scrollWidth - el.clientWidth),
            selector + " zoom " + zoom,
          ).toBeLessThanOrEqual(1);
        }
      }
      await guide.evaluate((el) => el.style.removeProperty("zoom"));
      await form.getByRole("textbox", { name: "App name" }).fill("Google Chrome");
      await form.getByRole("button", { name: "Preview opening this app" }).click();
      await expect(form.getByText("Open Google Chrome?", { exact: true })).toBeVisible();
      await form.getByRole("button", { name: "Don’t allow" }).click();
      await expect(form.getByText("Launch declined")).toBeVisible();
      await form.getByRole("button", { name: "Try another" }).click();
    }
    await expect(guide.locator("[data-kova-computer-task]")).toHaveCount(0);
  });
}

test("Features advances one chapter per press and keeps the same artwork on the way to Computer Control", async ({
  page,
}, testInfo) => {
  await page.goto("/features");
  const story = page.locator("main.public-features .about-statement");
  const art = story.locator("img.feature-story-art");
  await expect(art).toBeVisible();
  await art.evaluate((img: HTMLImageElement) => img.decode());
  await page.evaluate(() => document.fonts.ready);
  const measure = () =>
    art.evaluate((img) => {
      const box = img.getBoundingClientRect();
      const style = getComputedStyle(img);
      return {
        bounds: [box.left + window.scrollX, box.top + window.scrollY, box.width, box.height],
        position: style.objectPosition,
        transform: style.transform,
        opacity: style.opacity,
        clip: style.clipPath,
      };
    });
  const { bounds: initial, ...appearance } = await measure();
  const counter = story.locator("[data-chapter-count]");
  await expect(counter).toHaveText("1 / 4");
  for (const [label, count] of [
    ["Next chapter", "2 / 4"],
    ["Next chapter", "3 / 4"],
    ["Next chapter", "4 / 4"],
    ["Previous chapter", "3 / 4"],
  ] as const) {
    const arrow = story.getByRole("button", { name: label, exact: true });
    if (testInfo.project.use.hasTouch) await arrow.tap();
    else await arrow.click();
    await expect(counter).toHaveText(count);
    const { bounds, ...current } = await measure();
    expect(current).toEqual(appearance);
    // Firefox rounds the viewport box and scroll position separately.
    // Allow only subpixel rounding (less than 0.005 CSS pixels).
    bounds.forEach((value, index) => expect(value).toBeCloseTo(initial[index]!, 2));
  }
  const entry = page.locator('main a[href="/computer-control"]');
  await entry.click();
  await expect(page.locator("main.computer-guide h1")).toHaveText(
    "Kova can check dates, draft lists & fill forms on your computer.",
  );
});
