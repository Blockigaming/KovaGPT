import { expect } from "@playwright/test";

// With real Firefox tab zoom the browser receives mouse coordinates in
// unzoomed window coordinates. Remove the original display density before
// mapping a zoomed CSS point back to the browser window. Find a reachable point in the current layout, including
// multi-line links. Verify the browser's trusted events after one click.
async function firefoxPoint(locator, initialDpr) {
  await expect(locator).toBeVisible();
  await expect(locator).toBeEnabled();
  return locator.evaluate(async (el, baseline) => {
    // Firefox may reflow after scrolling at real tab zoom. Recheck geometry
    // before the single trusted click and try alternate viewport alignments.
    const deadline = performance.now() + 3000;
    for (let attempt = 0; attempt < 4 || performance.now() < deadline; attempt++) {
      const block = ["center", "end", "start", "center"][attempt % 4];
      el.scrollIntoView({ block, inline: "center", behavior: "instant" });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const scale = devicePixelRatio / baseline;
      const hit = (x, y) => el.contains(document.elementFromPoint(x / scale, y / scale));
      for (const box of el.getClientRects()) {
        const left = Math.max(0, box.left),
          top = Math.max(0, box.top);
        const width = Math.min(innerWidth, box.right) - left,
          height = Math.min(innerHeight, box.bottom) - top;
        if (width <= 0 || height <= 0) continue;
        for (const dy of [0.5, 0.75, 0.25, 0.9, 0.1])
          for (const dx of [0.5, 0.25, 0.75]) {
            const x = Math.round((left + width * dx) * scale),
              y = Math.round((top + height * dy) * scale);
            if (!hit(x, y)) continue;
            await new Promise(requestAnimationFrame);
            if (scale === devicePixelRatio / baseline && hit(x, y)) return { x, y };
          }
      }
    }
    throw Error("No reachable zoom target " + el.outerHTML.slice(0, 140));
  }, initialDpr);
}

// A focus change can move the header between mouse down and mouse up.
// Require both trusted events on the same control, including nested icons.
export async function zoomClick(locator, initialDpr = 1) {
  const page = locator.page();
  const point =
    page.context().browser().browserType().name() === "firefox"
      ? await firefoxPoint(locator, initialDpr)
      : null;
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
  if (point) await page.mouse.click(point.x, point.y);
  else await locator.click();
  expect(await page.evaluate(() => window.__zoomEvents)).toEqual(
    ["pointerdown", "click"].map((type) => ({
      type,
      trusted: true,
      pointer: "mouse",
      onTarget: true,
    })),
  );
}
