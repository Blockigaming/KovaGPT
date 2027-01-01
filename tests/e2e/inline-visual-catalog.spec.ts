import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

const fence = (type: string, value: object) =>
  ["```" + type, JSON.stringify(value), "```"].join("\n");
const chart = (type: string, title: string, data: object[]) =>
  fence("kova-chart", { type, title, data });
const inline = (type: string, id: string, title: string, options: object) =>
  fence("kova-interactive", { version: 1, type, id, title, ...options });

for (const theme of ["light", "dark"] as const) {
  test(`specialty visuals and local controls work in ${theme} mode`, async ({ page }, info) => {
    test.skip(!["desktop-1440x900", "phone-390x844"].includes(info.project.name));
    test.setTimeout(60_000);
    const response = [
      "Compare the two estimates.",
      chart("dumbbell", "Estimates", [{ name: "First", low: 5, high: 8 }]),
      "See how the observations relate.",
      chart("arc-diagram", "Dependencies", [{ source: "Collect", target: "Analyze", value: 2 }]),
      chart("packed-bubble", "Groups", [
        { name: "A", count: 4 },
        { name: "B", count: 9 },
      ]),
      chart("correlation-matrix", "Correlations", [{ name: "Test A", "Test B": 0.75 }]),
      chart("point-map", "Locations", [{ name: "Boston", lat: 42.36, lon: -71.06, value: 7 }]),
      "Explore the position, then check the date.",
      inline("program", "position", "Move the mass", {
        width: 400,
        height: 200,
        editable: true,
        variables: [{ id: "position", value: 20 }],
        inputs: [{ id: "speed", label: "Speed", kind: "slider", min: 1, max: 10, default: 5 }],
        actions: [{ label: "Advance", updates: { position: ["position", "speed", "+"] } }],
        marks: [{ kind: "circle", label: "Mass", x: ["position"], y: [100], r: [5] }],
        results: [{ label: "Position", tokens: ["position"], unit: "m" }],
      }),
      inline("calendar", "project-dates", "Project dates", {
        date: "2026-12-01",
        events: [{ date: "2026-12-02", title: "Release review" }],
      }),
      inline("dashboard", "quarterly", "Segment dashboard", {
        filter: { field: "segment", label: "Segment" },
        charts: [
          {
            type: "bar",
            title: "Revenue",
            keys: ["value"],
            data: [
              { name: "Q1", value: 2, segment: "Free" },
              { name: "Q2", value: 3, segment: "Plus" },
            ],
          },
          {
            type: "line",
            title: "Retention",
            keys: ["value"],
            data: [{ name: "Q1", value: 7, segment: "Free" }],
          },
        ],
      }),
      inline("personality", "work-style", "Planning style", {
        profiles: [
          { id: "plan", title: "Planner", description: "You prefer a sequence." },
          { id: "explore", title: "Explorer", description: "You prefer trying options." },
        ],
        questions: [
          {
            prompt: "How do you start?",
            options: [
              { label: "Outline the steps", profile: "plan" },
              { label: "Try a few approaches", profile: "explore" },
            ],
          },
        ],
      }),
      inline("form", "filters", "Select preferences", {
        fields: [
          {
            id: "interests",
            kind: "multi-select",
            label: "Interests",
            options: [
              { value: "a", label: "Art" },
              { value: "s", label: "Science" },
            ],
            default: ["a"],
          },
          {
            id: "bounds",
            kind: "range",
            label: "Price range",
            min: 0,
            max: 100,
            default: [20, 75],
          },
          {
            id: "display",
            kind: "segmented",
            label: "Display",
            options: [
              { value: "day", label: "Day" },
              { value: "week", label: "Week" },
            ],
            default: "day",
          },
        ],
      }),
      "Review the project decisions.",
    ].join("\n\n");
    let sends = 0;
    await fixture(page, theme, true, false, "plus");
    await page.route("**/api/chat", async (route) => {
      sends += 1;
      await route.fulfill({
        contentType: "text/event-stream",
        body: `data: ${JSON.stringify({ choices: [{ delta: { content: response } }] })}\n\ndata: [DONE]\n\n`,
      });
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await page
      .getByRole("textbox", { name: "Message KovaGPT", exact: true })
      .fill("Create interactive comparison charts");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    for (const name of ["Estimates", "Dependencies", "Groups"]) {
      const figure = page.getByRole("figure", { name: "Interactive chart: " + name });
      await expect(figure.locator("svg[role=img]")).toBeVisible();
      await expect(figure).toHaveCSS("border-top-width", "0px");
    }
    const packed = page.getByRole("figure", { name: "Interactive chart: Groups" });
    await packed.locator("svg[role=img] circle").first().click();
    await expect(packed.getByRole("status")).toBeVisible();
    const heatmap = page.getByRole("region", { name: "Scrollable heatmap" });
    await expect(heatmap.getByRole("cell", { name: "0.75", exact: true })).toHaveAttribute(
      "title",
      /Test A.*Test B.*0.75/,
    );
    await expect(heatmap.locator("xpath=ancestor::figure").getByRole("table")).toHaveCount(1);
    const map = page.getByRole("figure", { name: "Interactive chart: Locations" });
    await map.locator("svg circle").last().click();
    await expect(map.getByRole("status")).toHaveText("Boston: 7");
    const simulator = page.getByRole("region", { name: "Move the mass" });
    const circle = simulator.locator("circle");
    await expect(circle).toHaveAttribute("cx", "20");
    await simulator.getByRole("button", { name: "Advance" }).click();
    await expect(circle).toHaveAttribute("cx", "25");
    await expect(simulator.getByText("25 m")).toBeVisible();
    await page.getByText("Edit program", { exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Program source" });
    const source = await editor.inputValue();
    await editor.fill("{");
    await page.getByRole("button", { name: "Apply program" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /program/i })).toBeVisible();
    await editor.fill(source.replace('"value": 20', '"value": 42'));
    await page.getByRole("button", { name: "Apply program" }).click();
    await expect(circle).toHaveAttribute("cx", "42");
    const calendar = page.getByRole("region", { name: "Project dates" });
    await calendar.getByRole("button", { name: /December 2,/ }).click();
    await expect(calendar.getByText("Release review")).toBeVisible();
    await calendar.getByRole("button", { name: "Next month" }).click();
    await expect(calendar.getByRole("status")).toHaveText("January 2027");
    const dashboard = page.getByRole("region", { name: "Segment dashboard" });
    await dashboard.getByLabel("Segment").selectOption({ label: "Plus" });
    await expect(dashboard.getByText("Retention has no data for Plus.")).toBeVisible();
    await expect(
      dashboard.getByRole("figure", { name: "Interactive chart: Revenue" }),
    ).toBeVisible();
    const quiz = page.getByRole("region", { name: "Planning style" });
    await expect(quiz.getByRole("button", { name: "See results" })).toBeDisabled();
    await quiz.getByText("Outline the steps", { exact: true }).click();
    await quiz.getByRole("button", { name: "See results" }).click();
    await expect(quiz.getByRole("heading", { name: "Planner" })).toBeVisible();
    await quiz.getByRole("button", { name: "Restart" }).click();
    await expect(quiz.getByRole("button", { name: "See results" })).toBeDisabled();

    const form = page.getByText("Select preferences", { exact: true });
    await expect(form).toBeVisible();
    await expect(page.getByRole("slider", { name: "Price range minimum" })).toHaveAttribute(
      "aria-valuenow",
      "20",
    );
    await expect(page.getByRole("slider", { name: "Price range maximum" })).toHaveAttribute(
      "aria-valuenow",
      "75",
    );

    const canvasSource = { ...JSON.parse(source), renderer: "canvas" };
    await editor.fill(JSON.stringify(canvasSource));
    await page.getByRole("button", { name: "Apply program" }).click();
    const canvas = simulator.locator("canvas[data-renderer=canvas]");
    await expect(canvas).toBeVisible();
    await expect
      .poll(() =>
        canvas.evaluate(
          (node: HTMLCanvasElement) => node.getContext("2d")!.getImageData(20, 100, 1, 1).data[3],
        ),
      )
      .toBe(255);
    await simulator.getByRole("button", { name: "Advance" }).click();
    await expect
      .poll(() =>
        canvas.evaluate(
          (node: HTMLCanvasElement) => node.getContext("2d")!.getImageData(26, 100, 1, 1).data[3],
        ),
      )
      .toBe(255);
    const webglSource = { ...canvasSource, renderer: "webgl" };
    await editor.fill(JSON.stringify(webglSource));
    await page.getByRole("button", { name: "Apply program" }).click();
    const gpu = simulator.locator("canvas[data-renderer=webgl]");
    const gpuAvailable = await page.evaluate(
      () => !!document.createElement("canvas").getContext("webgl"),
    );
    if (gpuAvailable) {
      await expect(gpu).toBeVisible();
      await expect
        .poll(() =>
          gpu.evaluate((node: HTMLCanvasElement) => {
            const context = node.getContext("webgl")!;
            const color = new Uint8Array(4);
            context.readPixels(20, 99, 1, 1, context.RGBA, context.UNSIGNED_BYTE, color);
            return color[3];
          }),
        )
        .toBe(255);
    } else {
      await expect(circle).toHaveAttribute("cx", "20");
    }
    expect(sends).toBe(1);
  });
}
