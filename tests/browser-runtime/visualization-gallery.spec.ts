import { test, expect, type Page } from "@playwright/test";
import { build } from "esbuild";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Real components, real application CSS, deterministic illustrative data. This
// gallery certifies these fixtures only; it is not 340 domain-specific reviews.
const root = process.cwd();
const ids = [2, 22, 33, 34, 39, 58, 117, 157, 159, 164, 206, 211, 249, 276];
const artifacts = path.resolve(root, "test-results/visualization-gallery");
const bundled = await build({
  stdin: {
    contents: `
      import React from "react";
      import {createRoot} from "react-dom/client";
      import {ChatChart} from "./src/components/ChatChart";
      import {parseChartSpec} from "./src/components/chat-chart-utils";
      import {VISUALIZATION_CATALOG} from "./src/lib/visualization-catalog.mjs";
      import {visualizationFixture} from "./tests/fixtures/visualization-catalog-fixtures.mjs";
      const offset = location.hash.slice(1);
      const ids = offset === "" ? ${JSON.stringify(ids)} : VISUALIZATION_CATALOG.slice(Number(offset),Number(offset)+20).map(entry=>entry.id);
      const specs = ids.map(id => {
        const entry = VISUALIZATION_CATALOG.find(item => item.id === id);
        const input = visualizationFixture(entry);
        input.title = entry.name;
        if (offset !== "") input.interactiveTools = ["table", "export"];
        if (id === 276) {
          input.description = "A two-set Venn diagram: set A overlaps set B. The shaded overlap means membership in both sets; no area encodes a count.";
          input.data = [
            {mark:"circle",x:390,y:300,r:200,fill:"#3b82f6",stroke:"#3b82f6",opacity:0.5,label:"Set A"},
            {mark:"circle",x:610,y:300,r:200,fill:"#14b8a6",stroke:"#14b8a6",opacity:0.5,label:"Set B"},
            {mark:"text",x:300,y:305,text:"A",anchor:"middle",fontSize:32},
            {mark:"text",x:700,y:305,text:"B",anchor:"middle",fontSize:32},
            {mark:"text",x:500,y:305,text:"A ∩ B",anchor:"middle",fontSize:24}
          ];
        }
        const spec = parseChartSpec(JSON.stringify(input));
        if (!spec) throw new Error("Invalid gallery fixture " + id);
        return {entry, spec};
      });
      createRoot(document.getElementById("root")).render(
        <main className="gallery">
          <header className="gallery-heading"><h1>Visualization component review</h1><p>Illustrative data · actual KovaGPT components · {ids.length} selected cases</p></header>
          {specs.map(({entry,spec}) => <section id={"chart-"+entry.id} className="gallery-case" key={entry.id}>
            <p className="gallery-intro">{entry.id}. {entry.name} — {entry.renderer}</p>
            <ChatChart spec={spec} scope={"gallery:"+entry.id} />
          </section>)}
        </main>
      );
    `,
    resolveDir: root,
    loader: "tsx",
  },
  bundle: true,
  alias: { "lucide-react": path.resolve(root, "src/components/ui/product-icons.tsx") },
  write: false,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  outfile: "gallery.js",
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "silent",
});
const script = bundled.outputFiles.find((file) => file.path.endsWith(".js"))!.text;
const componentCss = bundled.outputFiles.find((file) => file.path.endsWith(".css"))?.text ?? "";
const sourceCss = await readFile(path.join(root, "src/styles.css"), "utf8");
const compiler = await compile(sourceCss, {
  base: path.join(root, "src"),
  from: path.join(root, "src/styles.css"),
  onDependency() {},
  shouldRewriteUrls: false,
});
const scanner = new Scanner({ sources: compiler.sources });
const css = compiler.build(scanner.scan()) + componentCss;
const harnessCss = `
  body{margin:0}.gallery{max-width:1240px;margin:auto;padding:32px 24px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:28px 24px}
  .gallery-heading{grid-column:1/-1}.gallery-heading h1{font-size:26px;font-weight:600}.gallery-heading p,.gallery-intro{font-size:13px;color:var(--muted-foreground);margin:6px 0 10px}
  .gallery-case{min-width:0}.gallery-case>.kova-chart-workbench{height:auto}
  @media(max-width:700px){.gallery{grid-template-columns:minmax(0,1fr);padding:20px 16px;gap:20px}.gallery-heading h1{font-size:22px}}
`;

type Observation = {
  theme: string;
  viewport: string;
  satellite: "loaded" | "unavailable" | "loading";
  pageErrors: string[];
  imageryNetwork: string[];
  chartIds: number[];
};

async function boot(page: Page, theme: "dark" | "light", failImagery = false, offset?: number) {
  const errors: string[] = [];
  const imageryNetwork: string[] = [];
  page.on("pageerror", (error) => {
    errors.push(error.message);
    console.error(error.stack);
  });
  page.on("requestfailed", (request) => {
    if (new URL(request.url()).origin === "https://gibs.earthdata.nasa.gov")
      imageryNetwork.push(request.failure()?.errorText ?? "Unknown request failure");
  });
  page.on("response", (response) => {
    if (new URL(response.url()).origin === "https://gibs.earthdata.nasa.gov")
      imageryNetwork.push(`HTTP ${response.status()}`);
  });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === "https://gibs.earthdata.nasa.gov") {
      if (failImagery) return route.abort();
      return route.continue();
    }
    if (url.origin !== "https://kova-chart-gallery.test") return route.abort();
    if (/^\/fonts\/[a-zA-Z0-9_.-]+\.woff2$/.test(url.pathname)) {
      try {
        return await route.fulfill({
          contentType: "font/woff2",
          body: await readFile(path.join(root, "public", url.pathname)),
        });
      } catch {
        return route.abort();
      }
    }
    return route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en" class="${theme === "dark" ? "dark" : ""}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kova chart gallery</title></head><body><div id="root"></div></body></html>`,
    });
  });
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await page.goto("https://kova-chart-gallery.test/" + (offset === undefined ? "" : "#" + offset), {
    waitUntil: "domcontentloaded",
  });
  await page.addStyleTag({ content: css + harnessCss });
  await page.addScriptTag({ content: script });
  if (offset !== undefined) {
    await expect(page.locator(".gallery-case figure")).toHaveCount(20);
    await page.evaluate(() => document.fonts.ready);
    return { errors, imageryNetwork };
  }
  await expect(page.locator(".gallery-case")).toHaveCount(ids.length);
  await expect(page.locator("#chart-2 .recharts-bar-rectangle")).toHaveCount(3);
  await expect(
    page.locator("#chart-2 .recharts-xAxis .recharts-cartesian-axis-tick-value"),
  ).toHaveText(["A", "B", "C"]);
  await expect(page.locator("#chart-2 .recharts-yAxis")).toBeVisible();
  await expect(page.locator("#chart-2 .recharts-cartesian-grid")).toBeVisible();
  await expect(page.locator("#chart-164 svg path").first()).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  return { errors, imageryNetwork };
}

for (const theme of ["light", "dark"] as const) {
  for (const viewport of [
    { name: "desktop", width: 1440, height: 1000 },
    { name: "phone", width: 390, height: 844 },
  ]) {
    test(`${theme} ${viewport.name}: selected native gallery is readable and responsive`, async ({
      page,
    }, testInfo) => {
      test.setTimeout(60_000);
      const projectArtifacts = path.join(artifacts, testInfo.project.name);
      await page.setViewportSize(viewport);
      const { errors, imageryNetwork } = await boot(page, theme);
      const satellite = page.locator("#chart-157");
      await expect(async () => {
        const complete = await satellite
          .locator("img")
          .evaluate((image: HTMLImageElement) => image.complete);
        expect(complete || (await satellite.getByRole("alert").count()) > 0).toBe(true);
      })
        .toPass({ timeout: 15_000 })
        .catch(() => {});
      expect(
        await page.locator("html").evaluate((element) => element.scrollWidth - element.clientWidth),
      ).toBeLessThanOrEqual(1);
      await mkdir(projectArtifacts, { recursive: true });
      for (const id of ids) {
        const chart = page.locator(`#chart-${id}`);
        await expect(chart.locator("figure")).toBeVisible();
        await expect(
          chart.locator(".kova-chart-workbench > details, .kova-chart-option-panel"),
        ).toHaveCount(0);
        const box = await chart.locator("figure").boundingBox();
        expect(box?.width).toBeGreaterThan(250);
        const invalidGeometry = await chart
          .locator("svg")
          .evaluateAll((svgs) =>
            svgs.some((svg) => /(?:NaN|Infinity)(?:[ ,"<]|$)/.test(svg.outerHTML)),
          );
        expect(invalidGeometry, `finite SVG geometry for chart ${id}`).toBe(false);
        const readableNativeLabels = await chart
          .locator(".kova-native-plot text")
          .evaluateAll((labels) =>
            labels.every((label) => {
              const transform = (label as SVGGraphicsElement).getScreenCTM();
              const renderedSize =
                parseFloat(getComputedStyle(label).fontSize) *
                Math.hypot(transform?.c ?? 0, transform?.d ?? 1);
              return renderedSize >= 10;
            }),
          );
        expect(readableNativeLabels, `native label size for chart ${id}`).toBe(true);
        if (id === 206) {
          const boundedSplats = await chart.locator("circle").evaluateAll((circles) =>
            circles.every((circle) => {
              const x = Number(circle.getAttribute("cx")),
                y = Number(circle.getAttribute("cy")),
                radius = Number(circle.getAttribute("r"));
              return x - radius >= 0 && x + radius <= 600 && y - radius >= 0 && y + radius <= 320;
            }),
          );
          expect(boundedSplats, "volume sample footprints fit inside their viewport").toBe(true);
        }
        const figureStyle = await chart.locator("figure").evaluate((element) => ({
          border: getComputedStyle(element).borderTopWidth,
          radius: getComputedStyle(element).borderRadius,
          background: getComputedStyle(element).backgroundColor,
          pageBackground: getComputedStyle(document.body).backgroundColor,
        }));
        expect(figureStyle.border).toBe("0px");
        expect(parseFloat(figureStyle.radius)).toBeGreaterThan(0);
        expect(figureStyle.background).not.toBe(figureStyle.pageBackground);
        await chart.screenshot({
          path: path.join(
            projectArtifacts,
            `${theme}-${viewport.name}-${String(id).padStart(3, "0")}.png`,
          ),
          animations: "disabled",
        });
      }
      await page.screenshot({
        path: path.join(projectArtifacts, `${theme}-${viewport.name}-gallery.png`),
        fullPage: true,
        animations: "disabled",
      });
      const imagery = await satellite
        .locator("img")
        .evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0);
      const observation: Observation = {
        theme,
        viewport: viewport.name,
        satellite: imagery
          ? "loaded"
          : (await satellite.getByRole("alert").count())
            ? "unavailable"
            : "loading",
        pageErrors: errors,
        imageryNetwork,
        chartIds: ids,
      };
      await writeFile(
        path.join(projectArtifacts, `${theme}-${viewport.name}.json`),
        JSON.stringify(observation, null, 2),
      );
      expect(errors).toEqual([]);
    });
  }
}

test("native rotation, movement, scene zoom and unavailable imagery have real behavior", async ({
  page,
}) => {
  await boot(page, "dark", true);
  const movement = page.locator("#chart-164");
  const time = movement.getByRole("slider", { name: "Time", exact: true });
  const before = await movement.locator("circle").getAttribute("cx");
  await time.press("End");
  await expect(movement.locator("output")).toHaveText("10.00 / 10");
  expect(await movement.locator("circle").getAttribute("cx")).not.toBe(before);
  await movement.getByRole("button", { name: "Play", exact: true }).click();
  await expect(movement.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await expect.poll(() => time.inputValue()).not.toBe("10");
  await movement.getByRole("button", { name: "Pause", exact: true }).click();

  const volume = page.locator("#chart-206");
  const firstPoint = await volume.locator("circle").first().getAttribute("cx");
  await volume.getByRole("slider", { name: "Rotate", exact: true }).press("End");
  expect(await volume.locator("circle").first().getAttribute("cx")).not.toBe(firstPoint);
  const firstOpacity = await volume.locator("circle").first().getAttribute("opacity");
  await volume.getByRole("slider", { name: "Opacity", exact: true }).press("End");
  expect(await volume.locator("circle").first().getAttribute("opacity")).not.toBe(firstOpacity);

  const scene = page.locator("#chart-276");
  const viewBox = await scene.locator("svg[role=img]").getAttribute("viewBox");
  await scene.getByRole("button", { name: "Zoom in", exact: true }).click();
  expect(await scene.locator("svg[role=img]").getAttribute("viewBox")).not.toBe(viewBox);
  await expect(page.locator("#chart-157").getByRole("alert")).toContainText(
    "Satellite imagery could not load",
  );
});

test("strip plot tooltip stays within a narrow phone after resize", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, "dark", true);
  const plot = page.locator("#chart-34");
  await plot.locator(".recharts-scatter-symbol").first().hover();
  await page.setViewportSize({ width: 320, height: 844 });
  await expect
    .poll(() => plot.evaluate((e) => e.scrollWidth - e.clientWidth))
    .toBeLessThanOrEqual(1);
});

// Batch the catalog so layout checks never require 340 simultaneous renderers.
for (const theme of ["light", "dark"] as const) {
  for (let offset = 0; offset < 340; offset += 20) {
    test(`${theme} catalog ${offset + 1}–${offset + 20} fits phone through desktop`, async ({
      page,
    }) => {
      test.setTimeout(90000);
      const { errors } = await boot(page, theme, true, offset);
      for (const width of [1440, 1024, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
        );
        await expect
          .poll(
            () =>
              page
                .locator(".gallery-case")
                .evaluateAll((elements) =>
                  elements
                    .filter(
                      (el) =>
                        el.scrollWidth > el.clientWidth + 1 ||
                        el.clientHeight < 60 ||
                        !el.querySelector("figure"),
                    )
                    .map((el) => el.id),
                ),
            { message: `Clipped or missing charts at ${width}px`, timeout: 5000 },
          )
          .toEqual([]);
      }
      expect(errors).toEqual([]);
    });
  }
}

if (process.env.KOVA_CATALOG_ACTIONS === "1") {
  for (const theme of ["light", "dark"] as const)
    for (let offset = 0; offset < 340; offset += 20) {
      test(`${theme} catalog actions ${offset + 1}–${offset + 20}`, async ({ page }) => {
        test.setTimeout(180000);
        const { errors } = await boot(page, theme, true, offset);
        let nextExport = 0;
        for (const panel of await page.locator(".gallery-case").all()) {
          const toggle = panel.getByRole("button", { name: /^(Show|Hide) data table$/ });
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          await expect(panel.locator(".kova-chart-data-table table")).toBeVisible();
          // Chromium throttles bursts of automatic downloads. Pace the sweep
          // while still requiring a real, nonempty CSV from every chart.
          if (page.context().browser()?.browserType().name() === "chromium") {
            const delay = nextExport - Date.now();
            if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
            nextExport = Date.now() + 200;
          }
          const [download] = await Promise.all([
            page.waitForEvent("download", { timeout: 10000 }),
            panel.getByRole("button", { name: "Export CSV", exact: true }).click(),
          ]);
          expect(await download.failure()).toBeNull();
          expect(download.suggestedFilename()).toMatch(/\.csv$/i);
          const bytes = await readFile((await download.path())!);
          expect(bytes.length).toBeGreaterThan(0);
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await expect(panel.locator(".kova-chart-data-table")).toHaveCount(0);
        }
        expect(errors).toEqual([]);
      });
    }
}
