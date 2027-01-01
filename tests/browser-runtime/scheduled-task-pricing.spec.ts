import { devices, expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";

let bundle: string;
let styles: string;
test.beforeAll(async () => {
  styles = await readFile("src/components/public/pricing-review.css", "utf8");
  const result = await build({
    stdin: {
      contents: `import {createRoot} from "react-dom/client";
        import {PlanComparison} from "./src/components/public/PlanComparison";
        createRoot(document.querySelector("main")).render(<PlanComparison detailed />);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    platform: "browser",
    // Exercise the follow-up pricing copy before it is enabled in production.
    plugins: [
      {
        name: "preview-verified-task-pricing",
        setup(builder) {
          builder.onLoad({ filter: /public-task-intervals\.mjs$/ }, () => ({
            contents: "export const PUBLISH_TASK_INTERVALS = true;",
            loader: "js",
          }));
        },
      },
    ],
  });
  bundle = result.outputFiles[0].text;
});

async function mountComparison(page: Page) {
  await page.setContent(
    '<meta name="viewport" content="width=device-width, initial-scale=1"><main class="pricing-review"></main>',
  );
  await page.addStyleTag({
    content: `*{box-sizing:border-box} body{margin:0;color-scheme:light dark} ${styles}`,
  });
  await page.addScriptTag({ content: bundle });
}

const screens = [
  [320, 700],
  [375, 812],
  [390, 844],
  [412, 915],
  [430, 932],
  [844, 390],
  [768, 1024],
  [1024, 768],
  [1280, 800],
  [1440, 900],
  [1728, 1117],
] as const;

for (const colorScheme of ["dark", "light"] as const) {
  for (const contrast of ["no-preference", "more"] as const) {
    test(`scheduled tasks comparison · ${colorScheme} · contrast ${contrast}`, async ({ page }) => {
      test.setTimeout(90000);
      await page.emulateMedia({ colorScheme, contrast, reducedMotion: "reduce" });
      await mountComparison(page);
      const panel = page.locator("details.pricing-detailed-comparison");
      const summary = panel.locator("summary");
      const search = panel.getByRole("searchbox");
      const row = panel
        .getByRole("row")
        .filter({ has: page.getByRole("rowheader", { name: "Scheduled tasks", exact: true }) });
      await expect(row).toBeHidden();
      await summary.press("Enter");
      await search.fill("scheduled");
      await panel.getByRole("checkbox", { name: "Show only differences" }).check();
      await expect(panel.getByRole("status")).toHaveText("1 feature");
      await expect(row.getByRole("cell")).toHaveCount(3);
      for (const name of [
        "Free: 2 task slots · every hour",
        "Plus: 5 task slots · every 30 minutes",
        "Pro: No plan-based slot limit · every 15 minutes",
      ]) {
        await expect(row.getByRole("cell", { name, exact: true })).toBeVisible();
      }
      await expect(panel).toContainText("Paused tasks count toward your slot limit.");
      for (const [width, height] of screens) {
        await page.setViewportSize({ width, height });
        for (const zoom of [0.8, 1, 1.25, 1.5, 2]) {
          const fits = await row.evaluate((node, factor) => {
            document.body.style.zoom = String(factor);
            const box = node.getBoundingClientRect();
            const cells = [...node.children];
            // WebKit reports CSS-zoomed DOMRects in the element's coordinate space.
            const body = document.body.getBoundingClientRect();
            return (
              box.width > 0 &&
              box.left >= body.left - 1 &&
              box.right <= body.right + 1 &&
              cells.every(
                (cell) =>
                  cell.clientWidth > 0 &&
                  cell.scrollWidth <= cell.clientWidth + 1 &&
                  cell.scrollHeight <= cell.clientHeight + 1,
              )
            );
          }, zoom);
          expect(fits, `${width}x${height} zoom ${zoom}`).toBe(true);
        }
      }
      await search.fill("nothing matches this");
      await expect(row).toBeHidden();
      await panel.getByRole("button", { name: "Clear filters" }).click();
      await expect(search).toBeFocused();
      await expect(row).toBeVisible();
      await summary.press("Space");
      await expect(row).toBeHidden();
    });
  }
}

test("touch users can find the three task limits in both orientations", async ({
  browser,
  browserName,
}) => {
  test.setTimeout(90000);
  const profiles = browserName === "webkit" ? ["iPhone 15 Pro Max", "iPad Pro 11"] : ["Pixel 7"];
  for (const profile of profiles) {
    for (const orientation of ["", " landscape"]) {
      const device = devices[profile + orientation];
      const context = await browser.newContext({
        viewport: device.viewport,
        deviceScaleFactor: device.deviceScaleFactor,
        hasTouch: true,
        isMobile: browserName !== "firefox",
        ...(device.defaultBrowserType === browserName ? { userAgent: device.userAgent } : {}),
      });
      try {
        const page = await context.newPage();
        await mountComparison(page);
        const panel = page.locator("details.pricing-detailed-comparison");
        await panel.locator("summary").tap();
        await panel.getByRole("searchbox").fill("tasks");
        await panel.getByRole("checkbox").tap();
        const cells = panel.getByRole("cell");
        await expect(cells).toHaveCount(3);
        for (const cell of await cells.all()) {
          await expect(cell).toBeVisible();
          const box = await cell.boundingBox();
          expect(box!.x).toBeGreaterThanOrEqual(-1);
          expect(box!.x + box!.width).toBeLessThanOrEqual(device.viewport.width + 1);
        }
        await panel.locator("summary").tap();
        await expect(cells).toHaveCount(0);
      } finally {
        await context.close();
      }
    }
  }
});
