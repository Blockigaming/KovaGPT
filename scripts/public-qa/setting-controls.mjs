import { inspectArtwork } from "./artwork.mjs";
import { secondaryControls } from "./secondary-controls.mjs";
import { expect } from "@playwright/test";
import { exerciseChoices } from "./platform-choices.mjs";
import { interceptLink } from "./native-navigation.mjs";
import { artworkSummary } from "./coverage.mjs";
import { pageLinks, verifySetting } from "./setting-proof.mjs";

function sampleDisplay() {
  const root = document.documentElement;
  return {
    width: innerWidth,
    height: innerHeight,
    dpr: devicePixelRatio,
    path: location.pathname,
    font: parseFloat(getComputedStyle(root).fontSize),
    dark: matchMedia("(prefers-color-scheme: dark)").matches,
    reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
    more: matchMedia("(prefers-contrast: more)").matches,
    forced: matchMedia("(forced-colors: active)").matches,
    overflow: root.scrollWidth - root.clientWidth,
    comparison: !!document.querySelector("details.pricing-detailed-comparison[open]"),
  };
}

async function exerciseInput(page, route, method, width, capture, mouse) {
  const activate = async (item) => {
    await item.evaluate((el) =>
      el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }),
    );
    if (method === "keyboard") return item.press("Enter");
    if (method === "touch") return item.tap();
    return mouse(item);
  };
  const driver = {
    evaluate: (fn, arg) => page.evaluate(fn, arg),
    clickLink: (s) => activate(page.locator(s)),
  };
  const origin = "http://127.0.0.1:4189";
  // Switching from keyboard navigation to a pointer must not move the
  // header between press and release, even when the mobile header wraps.
  const first = page.locator('a.sr-only[href="#main-content"]');
  await first.focus();
  const skip = await first.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return {
      focused: el === document.activeElement,
      position: getComputedStyle(el).position,
      visible:
        box.width > 0 &&
        box.height > 0 &&
        box.top >= 0 &&
        box.left >= 0 &&
        box.bottom <= innerHeight + 1 &&
        box.right <= innerWidth + 1 &&
        el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)),
    };
  });
  let header;
  if (route === "/") {
    await activate(page.locator(".public-home-launch"));
    await expect(page.locator("#public-sign-in-email")).toBeFocused();
    header = "sign-in focus";
  } else if (width < 1024) {
    const menu = page.locator('button[aria-controls="public-mobile-navigation"]');
    const drawer = page.locator("#public-mobile-navigation");
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    await activate(menu);
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    await expect(drawer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    await expect(drawer).toBeHidden();
    header = "menu";
  } else {
    await interceptLink(
      driver,
      ".kova-public-header > nav:first-child > a:first-child",
      origin + "/",
    );
    header = "home link";
  }
  if (route === "/contact-support") {
    const box = page.getByRole("searchbox", { name: "Search support" });
    if (method === "keyboard") await box.focus();
    else await activate(box);
    await expect(box).toBeFocused();
    await box.fill("billing");
    await expect(page.locator(".kova-support-answer").first()).toBeVisible();
    await activate(page.getByRole("button", { name: "Clear search", exact: true }).first());
    await expect(box).toHaveValue("");
    await expect(box).toBeFocused();
  }
  // These section links live inside a closed outline on narrow screens.
  const outline =
    width < 1024 && ["/terms", "/privacy", "/refund"].includes(route)
      ? page.locator("main details.legal-toc-mobile")
      : null;
  const toggle = async (open) => {
    await activate(outline.locator(":scope > summary"));
    await expect(outline).toHaveJSProperty("open", open);
  };
  if (outline) await toggle(true);
  const secondary = await secondaryControls(driver, route, width, capture);
  const links = [];
  for (const path of pageLinks(route)) {
    const locator = page.locator('main a[href="' + path + '"]:visible').first();
    await locator.evaluate((el) => el.setAttribute("data-setting-link", ""));
    try {
      links.push(
        await interceptLink(driver, "[data-setting-link]", new URL(path, origin + route).href),
      );
    } finally {
      await page.evaluate(() =>
        document.querySelector("[data-setting-link]")?.removeAttribute("data-setting-link"),
      );
    }
  }
  if (outline) await toggle(false);
  return { method, skip, header, secondary, support: route === "/contact-support", links };
}

// Never reset emulation or text size between the visual and interaction passes.
export async function exerciseSetting(page, route, setting, mouse = (locator) => locator.click()) {
  const position = await page.evaluate(() => ({ left: scrollX, top: scrollY }));
  const before = await page.evaluate(sampleDisplay);
  const inputs = [];
  const assets = new Map();
  const remember = (images) => {
    for (const image of images) assets.set(JSON.stringify(image), image);
  };
  const capture = async () => remember(await page.evaluate(inspectArtwork));
  for (const method of setting.methods)
    inputs.push(await exerciseInput(page, route, method, setting.width, capture, mouse));
  const selections = await exerciseChoices(page, route, setting.methods, mouse);
  remember(selections.images);
  const images = [...assets.values()],
    choices = selections.choices;
  await page.evaluate((pos) => {
    document.activeElement?.blur?.();
    window.scrollTo({ ...pos, behavior: "instant" });
  }, position);
  const proof = {
    samples: [before, await page.evaluate(sampleDisplay)],
    inputs,
    choices,
    images,
    review: artworkSummary(images, route),
  };
  verifySetting(proof, route, setting);
  return proof;
}
