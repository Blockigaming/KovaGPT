import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

const chart = (spec: object) => `\n\n\`\`\`kova-chart\n${JSON.stringify(spec)}\n\`\`\``;
const line = (title: string) => ({
  interactiveTools: [
    "filter",
    "palette",
    "series",
    "range",
    "hierarchy",
    "analysis",
    "formula",
    "annotation",
    "table",
    "fullscreen",
    "export",
    "explain",
  ],
  type: "line",
  title,
  xKey: "x",
  keys: ["value", "cost"],
  data: Array.from({ length: 8 }, (_, index) => ({
    x: index + 1,
    value: 2 * (index + 1) + 1,
    cost: 10 * (index + 1),
  })),
});

async function exported(page: Page, panel: Locator, format: string) {
  const next = page.waitForEvent("download");
  await panel.getByRole("button", { name: `Export ${format}`, exact: true }).click();
  const download = await next;
  expect(await download.failure()).toBeNull();
  expect(download.suggestedFilename()).toMatch(new RegExp(`\\.${format.toLowerCase()}$`));
  return await readFile((await download.path())!);
}

for (const theme of ["light", "dark"] as const) {
  test(`chart controls preserve data, synchronize a response and export the displayed view (${theme})`, async ({
    page,
  }) => {
    test.setTimeout(60000);
    await fixture(page, theme, true, true, "plus", {
      savedMessages: [
        { id: "chart-request", role: "user", content: "Compare these measured series." },
        {
          id: "chart-response",
          role: "assistant",
          content:
            "Here are the measured values and costs." +
            chart(line("Measurements")) +
            chart(line("Comparison")),
        },
        {
          id: "chart-isolated",
          role: "assistant",
          content: "This belongs to a separate response." + chart(line("Separate chart")),
        },
      ],
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    const panels = page.locator('[data-message-id="chart-response"] .kova-chart-workbench');
    const first = panels.nth(0),
      second = panels.nth(1);
    const isolated = page.locator('[data-message-id="chart-isolated"] .kova-chart-workbench');
    await expect(panels).toHaveCount(2);
    await expect(first.locator(".kova-chart-options")).toHaveCount(0);
    await expect(first.getByRole("button", { name: "Export CSV" })).toBeVisible();
    await expect(first.locator("figure")).toHaveCSS("border-top-width", "0px");
    for (const panel of [first, second, isolated]) {
      await expect(panel.locator("details")).toHaveCount(0);
      await panel
        .getByLabel("Synchronize view proportions with enabled charts in this response")
        .check();
    }
    await first.getByRole("button", { name: "Zoom in", exact: true }).click();
    await expect(first.getByText("Rows 3–6 of 8", { exact: false })).toBeVisible();
    await expect(second.getByText("Rows 3–6 of 8", { exact: false })).toBeVisible();
    await expect(isolated.getByText("Rows 1–8 of 8", { exact: false })).toBeVisible();
    await first.getByRole("button", { name: "Reset chart", exact: true }).click();
    await first.getByRole("checkbox", { name: "cost", exact: true }).uncheck();
    await expect(
      first.locator(".kova-chart-legend").getByText("cost", { exact: true }),
    ).toHaveCount(0);
    await first.getByRole("button", { name: "Show data table", exact: true }).click();
    await first.getByLabel("Filter data", { exact: true }).fill("8");
    await expect(
      first.getByRole("region", { name: "Chart data", exact: true }).locator("tbody tr"),
    ).toHaveCount(1);
    await first.getByLabel("Filter data", { exact: true }).fill("");
    await first.getByLabel("Edit data locally", { exact: true }).check();
    const value = first.getByRole("spinbutton", { name: "value, row 1", exact: true });
    await value.fill("5");
    await first.getByRole("slider", { name: "value at 1", exact: true }).press("ArrowUp");
    expect(Number(await value.inputValue())).toBeGreaterThan(5);
    await expect(
      first.getByText("Local edited view. The original response data is preserved.", {
        exact: true,
      }),
    ).toBeVisible();
    await first.getByLabel("Show linear trend", { exact: true }).check();
    await first
      .getByRole("combobox", { name: "Linear extrapolation", exact: true })
      .selectOption("3");
    await expect(
      first.getByText(/future points are estimates using the median observed x interval/),
    ).toBeVisible();
    await first.getByLabel("At label", { exact: true }).fill("4");
    await first.getByLabel("Note", { exact: true }).fill("Check source data");
    await first.getByRole("button", { name: "Add note", exact: true }).click();
    const csv = (await exported(page, first, "CSV")).toString("utf8");
    expect(csv).toContain('"value (linear trend)"');
    expect(csv).toContain('"value (linear extrapolation)"');
    expect(csv.split("\r\n")).toHaveLength(12);
    const svg = (await exported(page, first, "SVG")).toString("utf8");
    expect(svg).toContain("Measurements");
    expect(svg).toContain("Check source data");
    expect(svg).not.toMatch(/<script|<foreignObject|href="https?:/i);
    expect((await exported(page, first, "PNG")).subarray(0, 8)).toEqual(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    );
    expect((await exported(page, first, "PDF")).subarray(0, 4).toString()).toBe("%PDF");
    await first
      .getByRole("combobox", { name: "Chart appearance", exact: true })
      .selectOption(theme === "light" ? "dark" : "light");
    await expect(first).toHaveAttribute("data-chart-theme", theme === "light" ? "dark" : "light");
    await first.getByRole("combobox", { name: "Colors", exact: true }).selectOption("contrast");
    await expect(
      isolated.getByRole("button", { name: "Ask Kova to explain this chart", exact: true }),
    ).toBeVisible();
    expect(
      await page.locator("html").evaluate((element) => element.scrollWidth - element.clientWidth),
    ).toBeLessThanOrEqual(1);
  });

  test(`table heatmaps export visible values and imagery failures do not create incomplete images (${theme})`, async ({
    page,
  }) => {
    await page.route("https://gibs.earthdata.nasa.gov/**", async (route) => {
      if (route.request().resourceType() === "image")
        await route.fulfill({
          contentType: "image/png",
          body: Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jCh8AAAAASUVORK5CYII=",
            "base64",
          ),
        });
      else await route.abort("failed");
    });
    await fixture(page, theme, true, true, "plus", {
      savedMessages: [
        { id: "export-request", role: "user", content: "Show this heatmap and attributed map." },
        {
          id: "export-response",
          role: "assistant",
          content:
            "Here are the supplied observations." +
            chart({
              type: "heatmap",
              interactiveTools: ["export"],
              title: "Observed scores",
              xKey: "name",
              keys: ["score"],
              data: [
                { name: "Low", score: -8 },
                { name: "High", score: 12 },
              ],
            }) +
            chart({
              type: "satellite-map",
              interactiveTools: ["export"],
              title: "Satellite sample",
              data: [{ date: "2021-09-21", west: -180, south: -90, east: 180, north: 90 }],
            }),
        },
      ],
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    const panels = page.locator('[data-message-id="export-response"] .kova-chart-workbench');
    const heatmap = panels.nth(0),
      satellite = panels.nth(1);
    // Hydration can finish before the saved response mounts its plot.
    const plot = heatmap.locator(".kova-chart-workbench-plot");
    await expect(plot).toBeVisible();
    await expect(plot).toContainText("Low");
    await expect(plot).toContainText("High");
    await expect(heatmap.locator("details")).toHaveCount(0);
    const svg = (await exported(page, heatmap, "SVG")).toString("utf8");
    for (const value of ["Observed scores", "Low", "High", "-8", "12"])
      expect(svg).toContain(value);
    expect(svg).toContain("<rect");
    await expect(satellite.locator("img")).toBeVisible();
    await expect
      .poll(() =>
        satellite
          .locator("img")
          .evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
      )
      .toBeTruthy();
    await expect(satellite.locator("details")).toHaveCount(0);
    let downloads = 0;
    page.on("download", () => downloads++);
    await satellite.getByRole("button", { name: "Export SVG", exact: true }).click();
    await expect(
      satellite.getByText(
        "The imagery provider did not allow image export. Export its data as CSV.",
        { exact: true },
      ),
    ).toBeVisible();
    expect(downloads).toBe(0);
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`ordinary fruit chart keeps the full plot width and compact values (${theme})`, async ({
    page,
  }) => {
    await fixture(page, theme, true, true, "plus", {
      savedMessages: [
        { id: "fruit-request", role: "user", content: "Compare the fruit counts." },
        {
          id: "fruit-response",
          role: "assistant",
          content:
            "Fruit counts by type." +
            chart({
              type: "bar",
              title: "Fruit Counts",
              xKey: "fruit",
              keys: ["value"],
              data: [
                { fruit: "Apples", value: 3 },
                { fruit: "Pears", value: 5 },
              ],
            }),
        },
      ],
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    const panel = page.locator('[data-message-id="fruit-response"] .kova-chart-workbench');
    const bar = panel.locator(".recharts-bar-rectangle path").first();
    await expect(bar).toBeVisible();
    await expect(panel.locator("details, .kova-chart-option-panel")).toHaveCount(0);
    await expect
      .poll(() =>
        panel.evaluate((el) =>
          Math.abs(
            el.querySelector(".kova-chart-layout")!.getBoundingClientRect().width -
              el.querySelector(".recharts-wrapper")!.getBoundingClientRect().width,
          ),
        ),
      )
      .toBeLessThan(1);
    if (
      await page.evaluate(
        () => matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0,
      )
    )
      await bar.click();
    else await bar.hover();
    const tip = panel.locator(".recharts-default-tooltip");
    await expect(tip).toBeVisible();
    await expect(tip).toContainText("Apples");
    await expect(tip).toContainText("3");
    await expect(tip).toHaveCSS("border-radius", "12px");
    expect((await tip.boundingBox())!.height).toBeLessThan(70);
    await expect(panel.locator(".recharts-tooltip-cursor").first()).toHaveCSS(
      "fill-opacity",
      "0.55",
    );
  });
}
