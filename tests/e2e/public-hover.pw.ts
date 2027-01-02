import { expect, test, type Locator, type Page } from "@playwright/test";
import { CONSUMER_MODELS } from "../../src/lib/consumer-model-selection.mjs";
import { HOSTED_MODEL_MAP } from "../../src/lib/kova-foundation-models.mjs";
import { waitForKovaHydration } from "./hydration";
import { loopbackPreviewHeaders } from "../helpers/loopback-preview-headers.mjs";

const clear = "rgba(0, 0, 0, 0)";
const popular = ["What is KovaGPT?", "How do I start a new chat?", "How do I contact support?"];

// A full-height background can still be transparent on the first hover frame.
async function hoverAndSettle(target: Locator) {
  await target.hover();
  await target.evaluate(async (node) => {
    const transitions = node
      .getAnimations()
      .filter((animation) => animation instanceof CSSTransition);
    await Promise.allSettled(transitions.map((animation) => animation.finished));
  });
}

async function checkTitle(title: Locator, hover: boolean) {
  await expect(title).toBeVisible();
  if (hover) {
    await hoverAndSettle(title);
    await expect(title).toHaveCSS("cursor", "pointer");
  }
  await expect(title).toHaveCSS("background-color", clear);
  await expect(title).toHaveCSS("box-shadow", "none");
}

async function checkHeader(page: Page, hover: boolean, forced: boolean) {
  const desktop = page.locator(".kova-public-desktop-links");
  if (await page.evaluate(() => matchMedia("(min-width: 64rem)").matches)) {
    const links = desktop.locator(":scope > a");
    await expect(links).toHaveCount(7);
    for (const link of await links.all()) {
      await expect(link).toBeVisible();
      if (hover) await hoverAndSettle(link);
      const styles = () =>
        link.evaluate((el) => {
          const pill = getComputedStyle(el, "::before");
          return {
            target: el.getBoundingClientRect().height,
            background: getComputedStyle(el).backgroundColor,
            fill: pill.backgroundColor,
            radius: parseFloat(pill.borderRadius),
            top: parseFloat(pill.top),
            bottom: parseFloat(pill.bottom),
          };
        });
      if (hover && !forced) await expect.poll(async () => (await styles()).fill).not.toBe(clear);
      const shape = await styles();
      expect(shape.target).toBeGreaterThanOrEqual(44);
      expect(shape.background).toBe(clear);
      expect([shape.top, shape.bottom]).toEqual([6, 6]);
      expect(shape.radius).toBeGreaterThanOrEqual(shape.target / 2);
    }
    await page.mouse.move(0, 0);
  } else {
    await expect(desktop).toBeHidden();
    const toggle = page.getByRole("button", { name: "Open navigation", exact: true });
    await toggle.click();
    const menu = page.locator("#public-mobile-navigation");
    await expect(menu).toBeVisible();
    const links = menu.locator("a:not(.kova-public-launch-menu)");
    await expect(links).toHaveCount(7);
    for (const link of await links.all()) {
      if (hover) await link.hover();
      const radius = await link.evaluate((el) =>
        parseFloat(getComputedStyle(el).borderTopLeftRadius),
      );
      expect(radius).toBeGreaterThan(0);
    }
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(toggle).toBeFocused();
  }
}

async function openPublicPage(
  page: Page,
  theme: "light" | "dark",
  baseURL: string | undefined,
  firstPath: string,
) {
  await page.addInitScript((mode) => localStorage.setItem("kova-theme-mode", mode), theme);
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (new URL(request.url()).origin !== baseURL) return route.abort();
    if (request.resourceType() !== "document") return route.continue();
    const response = await route.fetch({ maxRetries: 1 });
    return route.fulfill({
      response,
      headers: loopbackPreviewHeaders(request.url(), response.headers()),
    });
  });
  const open = async (path: string, referer?: string) => {
    const response = await page.goto(path, { referer, waitUntil: "domcontentloaded" });
    expect(response?.ok(), path).toBe(true);
    await waitForKovaHydration(page);
    await expect(page.locator(".kova-public-header")).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.classList.contains("dark")))
      .toBe(theme === "dark");
  };
  await open(firstPath);
  return open;
}

for (const theme of ["light", "dark"] as const) {
  test("public hover and support interactions in " + theme, async ({ page }, info) => {
    const open = await openPublicPage(page, theme, info.project.use.baseURL, "/contact-support");
    const hover = await page.evaluate(
      () => matchMedia("(hover: hover) and (pointer: fine)").matches,
    );
    if (!info.project.use.hasTouch) expect(hover, "Desktop mouse hover must be enabled").toBe(true);
    const forced = await page.evaluate(() => matchMedia("(forced-colors: active)").matches);
    const press = async (target: Locator) =>
      info.project.use.hasTouch ? target.tap() : target.click();
    await checkHeader(page, hover, forced);
    const shortcuts = page.locator(".kova-support-popular button");
    const first = page.locator(".kova-support-answer").first();
    const title = first.locator("summary");
    const search = page.getByRole("searchbox", { name: "Search support" });
    if ((page.viewportSize()?.width ?? 0) >= 768) {
      await expect(shortcuts).toHaveText(popular);
      for (const [index, name] of popular.entries()) {
        const shortcut = shortcuts.nth(index);
        if (hover) {
          await shortcut.hover();
          if (!forced) await expect(shortcut).not.toHaveCSS("background-color", clear);
          await expect(shortcut).toHaveCSS("text-decoration-line", "none");
        }
        await press(shortcut);
        await expect(search).toHaveValue(name);
        await expect(first).toHaveAttribute("open", "");
        await expect(title).toContainText(name);
        await checkTitle(title, hover);
        await press(page.getByRole("button", { name: "Clear search" }));
      }
    } else await expect(shortcuts.first()).toBeHidden();

    const topics = page.locator(".kova-support-topic");
    await expect(topics).toHaveCount(9);
    for (const topic of await topics.all()) {
      await press(topic);
      await expect(first).not.toHaveAttribute("open", "");
      await checkTitle(title, hover);
      await press(title);
      await expect(first).toHaveAttribute("open", "");
      await checkTitle(title, hover);
      await title.press("Enter");
      await expect(first).not.toHaveAttribute("open", "");
      await press(page.getByRole("button", { name: "All topics" }));
    }
    // Visit each route with its own header hover rules and a selected marketing link.
    for (const path of ["/help", "/status", "/privacy", "/terms", "/refund", "/business"]) {
      await test.step(path, async () => {
        await open(path);
        await checkHeader(page, hover, forced);
      });
    }
    // Simulate search referrals without depending on a live search index.
    if (page.viewportSize()?.width === 1440) {
      for (const host of [
        "www.google.com",
        "www.bing.com",
        "search.yahoo.com",
        "duckduckgo.com",
        "search.brave.com",
        "www.ecosia.org",
      ]) {
        const origin = "https://" + host + "/";
        await open("/contact-support", origin);
        await expect(shortcuts).toHaveText(popular);
        if (hover) await shortcuts.first().hover();
        await expect(shortcuts.first()).toHaveCSS("text-decoration-line", "none");
        await shortcuts.first().click();
        await checkTitle(title, hover);
      }
    }
  });
}

// Run the complete catalog once per browser and theme on a fine pointer.
// Keep traces for the matrix above. Thousands of DOM snapshots in this
// loop would swamp the runner, so log each topic and use locator diagnostics.
test.describe("entire catalog", () => {
  for (const theme of ["light", "dark"] as const) {
    test("public hover on every answer in " + theme, async ({ page }, info) => {
      test.setTimeout(900_000);
      await openPublicPage(page, theme, info.project.use.baseURL, "/contact-support");
      const topics = page.locator(".kova-support-topic");
      await expect(topics).toHaveCount(9);
      let total = 0;
      for (const topic of await topics.all()) {
        const name = await topic.locator("span").first().innerText();
        const count = parseInt(await topic.locator("span").last().innerText(), 10);
        expect(count).toBeGreaterThan(0);
        await test.step(name + " (" + count + ")", async () => {
          await topic.click();
          const summaries = page.locator(".kova-support-answer summary");
          const more = page.getByRole("button", { name: "Show more answers" });
          for (let shown = 12; shown < count; shown += 12) await more.click();
          await expect(summaries).toHaveCount(count);
          await expect(more).toHaveCount(0);
          for (const summary of await summaries.all()) {
            const point = await summary.evaluate((node) => {
              node.scrollIntoView({ block: "center", behavior: "instant" });
              const box = node.getBoundingClientRect();
              return { x: box.x + 32, y: box.y + box.height / 2 };
            });
            const appearance = () =>
              summary.evaluate((node) => {
                const style = getComputedStyle(node);
                return [
                  node.matches(":hover"),
                  style.backgroundColor,
                  style.boxShadow,
                  style.textDecorationLine,
                ];
              });
            const expected = [true, clear, "none", "none"];
            await page.mouse.move(point.x, point.y);
            await expect.poll(appearance).toEqual(expected);
            await page.mouse.click(point.x, point.y);
            await expect(summary.locator("..")).toHaveAttribute("open", "");
            await expect.poll(appearance).toEqual(expected);
            await page.mouse.click(point.x, point.y);
            await expect(summary.locator("..")).not.toHaveAttribute("open", "");
            total++;
          }
          await page.getByRole("button", { name: "All topics", exact: true }).click();
        });
      }
      expect(total).toBeGreaterThanOrEqual(1000);
      console.log(info.project.name, theme, total, "answer titles checked");
    });
  }
});

// This project runs the public pages across zoom, touch, landscape and forced-color profiles.
for (const theme of ["light", "dark"] as const) {
  test(
    "public hover and support for interactive model articles in " + theme,
    async ({ page }, info) => {
      await openPublicPage(page, theme, info.project.use.baseURL, "/modes");
      const directory = page.locator('.models-public[data-reader="false"]');
      await expect(directory.locator(".models-card")).toHaveCount(CONSUMER_MODELS.length);
      await expect(directory.locator(".public-try-kova, textarea, .models-footnote")).toHaveCount(
        0,
      );
      await expect(directory).not.toContainText(/Try Argon|Model selection and response effort/i);
      const mobileDirectory = await page.evaluate(
        () =>
          matchMedia(
            "(width < 768px), (pointer: coarse) and (height <= 500px) and (width <= 960px)",
          ).matches,
      );
      if (mobileDirectory) {
        const cards = directory.locator(".models-card a[data-model-article]");
        await expect(cards.locator(".models-card-model")).toHaveText(
          CONSUMER_MODELS.map((model) => model.label),
        );
        const rows = await cards.evaluateAll((links) =>
          links.map((link) => {
            const cover = link.querySelector(".models-card-art")!.getBoundingClientRect();
            const copy = link.querySelector(".models-card-copy")!;
            const bounds = copy.getBoundingClientRect();
            const label = copy.querySelector(".models-card-model")!.getBoundingClientRect();
            return {
              id: link.getAttribute("data-model-article"),
              square: cover.width > 0 && Math.abs(cover.width - cover.height) <= 1,
              beside:
                bounds.left > cover.right &&
                Math.abs(bounds.top + bounds.height / 2 - cover.top - cover.height / 2) <= 1,
              readable:
                label.width > 0 && label.height > 0 && copy.scrollWidth <= copy.clientWidth + 1,
              fits: bounds.right <= link.getBoundingClientRect().right + 1,
            };
          }),
        );
        expect(rows).toEqual(
          CONSUMER_MODELS.map(({ id }) => ({
            id,
            square: true,
            beside: true,
            readable: true,
            fits: true,
          })),
        );
      }
      const reader = page.locator(".models-reader");
      const viewport = page.viewportSize()!;
      const mouse = await page.evaluate(
        () => matchMedia("(hover: hover) and (pointer: fine)").matches,
      );
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      for (const model of CONSUMER_MODELS) {
        await page.evaluate((id) => {
          window.location.hash = id;
        }, model.id);
        await expect(reader).toHaveAttribute("data-active-model", model.id);
        await expect(reader.locator(".model-source code")).toHaveText(HOSTED_MODEL_MAP[model.id]);
        const evidence = reader.locator(".model-evidence");
        await expect(evidence).toHaveAttribute("data-foundation", HOSTED_MODEL_MAP[model.id]);
        await expect(evidence.locator(".evidence-stat")).toHaveCount(4);
        await expect(evidence.locator(".evidence-stat b")).toHaveText(
          Array.from({ length: 4 }, () => /^\+?\d+(?:\.\d+)?(?:%| pts)$/),
        );
        await expect(evidence.locator(".evidence-calls b")).toHaveText(["1 call", "5 calls"]);
        await expect(evidence.locator("a")).toHaveAttribute(
          "href",
          /^https:\/\/openai\.com\/index\//,
        );
        // Verify the editorial palette independently from the photography, including at zoom.
        const editorial = await reader.evaluate((root) => {
          const styles = getComputedStyle(root);
          const probe = document.createElement("span");
          probe.style.fontFamily = "var(--chat-body-font, var(--font-ui))";
          document.body.append(probe);
          const chatFont = getComputedStyle(probe).fontFamily;
          probe.remove();
          const items = Array.from(
            root.querySelectorAll(
              ".openai-comparison h2, .openai-comparison td, .comparison-options button, .film-intro h2, .story-legend button, .model-evidence h2, .evidence-number, .evidence-stat, .config-stop, .run-choice button",
            ),
          );
          return {
            chatFont,
            base: styles.getPropertyValue("--film-base").trim(),
            ink: styles.getPropertyValue("--film-ink").trim(),
            count: items.length,
            otherFonts: items
              .filter((el) => getComputedStyle(el).fontFamily !== chatFont)
              .map((el) => el.className),
          };
        });
        expect(editorial.base).toBe(theme === "dark" ? "#191919" : "#fff");
        expect(editorial.ink).toBe(theme === "dark" ? "#f4f4f4" : "#161616");
        expect(editorial.chatFont).toContain("system-ui");
        expect(editorial.count).toBeGreaterThanOrEqual(21);
        expect(editorial.otherFonts).toEqual([]);
        await expect(reader.locator(".film-beat")).toHaveCount(3);
        await expect(reader.locator(".film-final .film-signature")).toBeVisible();
        const chart = reader.locator(".story-legend button").nth(1);
        await chart.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
        if (viewport.height < 480 || viewport.width < 300) {
          // At extreme zoom, the sticky navigation can occupy the viewport center.
          await chart.press("Enter");
        } else if (info.project.use.hasTouch) {
          // Wait for the viewport update after the chapter jump before WebKit sends touch input.
          await expect(chart).toBeInViewport();
          await chart.tap();
        } else {
          if (mouse) await chart.hover();
          await chart.click();
        }
        await expect(chart).toHaveAttribute("aria-pressed", "true");
        await expect(reader.locator(".story-bar")).toHaveCount(
          await reader.locator(".story-row").count(),
        );
        const overflow = await reader.evaluate((el) => el.scrollWidth - el.clientWidth);
        expect(overflow, model.id + " horizontal overflow").toBeLessThanOrEqual(1);
      }
      expect(errors).toEqual([]);
    },
  );
}
