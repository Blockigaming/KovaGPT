import { expect, test } from "@playwright/test";
import { coreFixture } from "./core-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { expectTaskToolbar } from "./current-ui";

// Isolate each navigation, hydration and screenshot so a slow route cannot
// consume the next route's deadline or prevent its assertions from running.
const routes = [
  { path: "/projects", selector: ".kova-project-directory", maximum: null },
  { path: "/library", selector: ".kova-library-page", maximum: 1200 },
  { path: "/apps", selector: ".spec400-plugins", maximum: 1200 },
  { path: "/scheduled-tasks", selector: ".spec400-schedules", maximum: 1200 },
] as const;

function spacing(path: string, width: number, phoneLayout: boolean) {
  if (path === "/projects")
    return {
      gutter: width < 768 ? 16 : Math.min(32, Math.max(16, width * 0.03)),
      top: width < 768 ? 20 : 32,
    };
  if (phoneLayout) return { gutter: 20, top: 20 };
  if (path === "/library" && width <= 640) return { gutter: 16, top: 20 };
  const inset = width < 768 && path !== "/library" ? 16 : width < 1024 ? 24 : 32;
  return { gutter: inset, top: inset };
}

for (const theme of ["light", "dark"] as const) {
  for (const route of routes) {
    test(`workspace page cascade preserves widths and responsive gutters in ${theme}: ${route.path}`, async ({
      page,
    }, info) => {
      await coreFixture(page, theme);
      const width = page.viewportSize()!.width;
      await page.goto(route.path, { waitUntil: "domcontentloaded" });
      await waitForKovaHydration(page);
      // The account placeholder shares the page classes and can detach during measurement.
      const surface = page.locator(`${route.selector}:not([data-kova-loading-destination] *)`);
      await expect(surface).toBeVisible();
      if (route.path === "/scheduled-tasks") await expectTaskToolbar(page);
      const geometry = await surface.evaluate((element) => {
        const style = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        return {
          phoneLayout: matchMedia(
            "(width < 768px), (width < 1024px) and (height <= 500px) and (pointer: coarse)",
          ).matches,
          maximum: style.maxWidth,
          available:
            element.parentElement!.clientWidth -
            parseFloat(getComputedStyle(element.parentElement!).paddingLeft) -
            parseFloat(getComputedStyle(element.parentElement!).paddingRight),
          left: parseFloat(style.paddingLeft),
          right: parseFloat(style.paddingRight),
          top: parseFloat(style.paddingTop),
          width: box.width,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      if (route.maximum === null) {
        expect(geometry.maximum, route.path).toBe("none");
        expect(geometry.width, route.path).toBeCloseTo(geometry.available, 0);
      } else {
        expect(parseFloat(geometry.maximum), route.path).toBe(route.maximum);
        expect(geometry.width, route.path).toBeLessThanOrEqual(route.maximum);
      }
      const { gutter, top } = spacing(route.path, width, geometry.phoneLayout);
      expect(geometry.left, route.path).toBeCloseTo(gutter, 1);
      expect(geometry.right, route.path).toBeCloseTo(gutter, 1);
      expect(geometry.top, route.path).toBe(top);
      expect(geometry.overflow, route.path).toBeLessThanOrEqual(1);
      await page.screenshot({
        path: info.outputPath(`${route.path.slice(1)}-layout-${theme}.png`),
        animations: "disabled",
      });
    });
  }
}
