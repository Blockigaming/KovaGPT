import { expect } from "@playwright/test";
import { groups, groupDisclosures } from "./paths.mjs";
import { groupOutput, expectedOutput } from "./group-output.mjs";
import { inspectArtwork } from "./artwork.mjs";

// Start observing on the real input. A stale selection cannot stand in for
// a click or key press. Sample the control on successive painted frames.
async function traceChoice(button, method, activate) {
  await button.evaluate((el, keyboard) => {
    const trace = { source: null, clicked: false, frames: [] };
    window.__publicChoice = trace;
    document.addEventListener(
      keyboard ? "keydown" : "pointerdown",
      (event) => {
        if (event.isTrusted && event.composedPath().includes(el))
          trace.source = keyboard && event.key === "Enter" ? "keyboard" : event.pointerType;
      },
      { once: true, capture: true },
    );
    document.addEventListener(
      "click",
      (event) => {
        trace.clicked = event.isTrusted && event.composedPath().includes(el);
        const sample = (time) => {
          // Headless compositors may deliver several callbacks for one timestamp.
          if (trace.frames.length && time <= trace.frames.at(-1)[0]) {
            requestAnimationFrame(sample);
            return;
          }
          const bounds = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          const root = document.documentElement;
          trace.frames.push([
            time,
            bounds.width,
            bounds.height,
            el.isConnected && style.visibility === "visible" && Number(style.opacity) > 0,
            root.scrollWidth - root.clientWidth,
          ]);
          if (trace.frames.length < 3) requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      },
      { once: true, capture: true },
    );
  }, method === "keyboard");
  await activate(button, method);
  await button.page().waitForFunction(() => window.__publicChoice?.frames.length === 3, undefined, {
    timeout: 5000,
  });
  const trace = await button.page().evaluate(() => window.__publicChoice);
  expect(trace.source).toBe(method);
  expect(trace.clicked).toBe(true);
  return trace;
}

// Check visible content on each OS/browser combination, including the
// options that only appear after opening an example. Restore the initial
// choice and the original disclosure before moving to the next group.
export async function exerciseChoices(page, route, methods, mouse = (locator) => locator.click()) {
  const choices = [];
  const images = new Map();
  const capture = async () => {
    for (const image of await page.evaluate(inspectArtwork))
      images.set(JSON.stringify(image), image);
  };
  await capture();
  for (const [selector, names] of groups[route] ?? []) {
    const scope = groupDisclosures[selector];
    const disclosure = scope ? page.locator(scope) : null;
    const buttons = page.locator(selector + " button[aria-pressed]");
    const activate = (locator, method) =>
      method === "keyboard"
        ? locator.press("Enter")
        : method === "touch"
          ? locator.tap()
          : mouse(locator);
    for (const method of methods) {
      const comparison =
        route === "/pricing#compare-plans" && page.locator("details.pricing-detailed-comparison");
      if (comparison) await expect(comparison).toHaveJSProperty("open", true);
      const closed = disclosure && !(await disclosure.evaluate((el) => el.open));
      if (closed) {
        await activate(disclosure.locator(":scope > summary"), method);
        await expect(disclosure).toHaveJSProperty("open", true);
      }
      await expect(buttons).toHaveCount(names.length);
      const pressed = () =>
        buttons.evaluateAll((els) =>
          els.flatMap((el, i) => (el.getAttribute("aria-pressed") === "true" ? [i] : [])),
        );
      const initial = await pressed();
      expect(initial).toHaveLength(1);
      const [start] = initial;
      for (let step = 1; step <= names.length; step++) {
        const index = (start + step) % names.length;
        const label = names[index];
        const expected = expectedOutput(route, selector, index, label);
        const trace = await traceChoice(buttons.nth(index), method, activate);
        await expect.poll(pressed).toEqual([index]);
        await expect
          .poll(() => page.evaluate(groupOutput, expected), {
            message: route + " " + selector + " should show " + label,
          })
          .toBe(true);
        await capture();
        choices.push({ selector, method, label, trace });
      }
      if (comparison) {
        if (!(await comparison.evaluate((el) => el.open)))
          await activate(comparison.locator(":scope > summary"), method);
        await expect(comparison).toHaveJSProperty("open", true);
        await expect(comparison.locator(".pricing-detail-feature").first()).toBeVisible();
      }
      if (closed) {
        await activate(disclosure.locator(":scope > summary"), method);
        await expect(disclosure).toHaveJSProperty("open", false);
      }
    }
  }
  return { choices, images: [...images.values()] };
}
