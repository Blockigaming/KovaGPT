import { expect } from "@playwright/test";

// A focus change can move the header between mouse down and mouse up.
// Require both trusted events on the same control, including nested icons.
export async function zoomClick(locator) {
  const page = locator.page();
  await locator.evaluate((el) => {
    window.__zoomEvents = [];
    for (const type of ["pointerdown", "click"])
      document.addEventListener(
        type,
        (event) => {
          window.__zoomEvents.push({
            type,
            trusted: event.isTrusted,
            pointer: event.pointerType,
            onTarget: event.composedPath().includes(el),
          });
        },
        { once: true, capture: true },
      );
  });
  await locator.click();
  expect(await page.evaluate(() => window.__zoomEvents)).toEqual(
    ["pointerdown", "click"].map((type) => ({
      type,
      trusted: true,
      pointer: "mouse",
      onTarget: true,
    })),
  );
}
