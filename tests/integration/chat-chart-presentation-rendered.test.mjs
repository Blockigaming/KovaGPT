import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";

const result = await build({
  stdin: {
    contents: `
      import React from "react";
      import { renderToStaticMarkup } from "react-dom/server";
      import { ChatChart } from "./src/components/ChatChart";
      import { parseChartSpec } from "./src/components/chat-chart-utils";
      export function render(input) {
        const spec = parseChartSpec(JSON.stringify(input));
        if (!spec) throw new Error("Invalid chart fixture");
        return renderToStaticMarkup(<ChatChart spec={spec} />);
      }
    `,
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  write: false,
  bundle: true,
  platform: "node",
  format: "cjs",
  loader: { ".css": "empty" },
  logLevel: "silent",
});
const module = { exports: {} };
new Function("module", "exports", "require", result.outputFiles[0].text)(
  module,
  module.exports,
  createRequire(import.meta.url),
);
const { render } = module.exports;

for (const [label, colors, expected] of [
  ["default", undefined, "#3b82f6"],
  ["custom", ["#d946ef", "#14b8a6"], "#d946ef"],
]) {
  test(`heatmap cells render the ${label} chart palette and retain their values`, () => {
    const html = render({
      type: "heatmap",
      colors,
      xKey: "name",
      keys: ["score"],
      data: [
        { name: "Low", score: -8 },
        { name: "High", score: 12 },
      ],
    });
    const cells = [...html.matchAll(/<td\b[^>]*style="([^"]*)"[^>]*>(.*?)<\/td>/g)];
    assert.equal(cells.length, 2);
    assert.equal([...html.matchAll(/<table\b/g)].length, 1);
    assert.match(html, /title="Low · score: -8"/);
    assert.match(html, /title="High · score: 12"/);
    assert.deepEqual(
      cells.map((cell) => cell[2]),
      ["-8", "12"],
    );
    assert.deepEqual(
      cells.map((cell) => cell[1]),
      [0, 32].map(
        (intensity) =>
          `background-color:color-mix(in srgb, ${expected} ${intensity}%, var(--card))`,
      ),
    );
  });

  test(`calendar heatmap renders the ${label} chart palette and date/value titles`, () => {
    const html = render({
      type: "calendar-heatmap",
      colors,
      xKey: "date",
      keys: ["count"],
      data: [
        { date: "2026-01-05", count: 1 },
        { date: "2026-01-06", count: 4 },
      ],
    });
    const cells = [...html.matchAll(/<rect\b[^>]*fill="([^"]*)"[^>]*><title>(.*?)<\/title>/g)];
    assert.equal(cells.length, 2);
    assert.deepEqual(
      cells.map((cell) => cell[2]),
      ["2026-01-05: 1", "2026-01-06: 4"],
    );
    assert.deepEqual(
      cells.map((cell) => cell[1]),
      [15, 100].map((intensity) => `color-mix(in srgb, ${expected} ${intensity}%, var(--card))`),
    );
  });
}

test("small multiples retain accessible values with borderless panels without chart controls", () => {
  const html = render({
    type: "small-multiples",
    xKey: "month",
    keys: ["Alpha", "Beta"],
    data: [
      { month: "January", Alpha: 1, Beta: 4 },
      { month: "February", Alpha: 2, Beta: 5 },
    ],
  });
  const panels = [...html.matchAll(/<div\b[^>]*role="listitem"[^>]*class="([^"]*)"/g)];
  assert.equal(panels.length, 2);
  for (const panel of panels) {
    assert.doesNotMatch(panel[1], /(?:^|\s)(?:border(?:-\S+)?|rounded(?:-\S+)?|p-\S+)(?:\s|$)/);
  }
  assert.match(html, /aria-label="Small multiples"/);
  assert.match(html, /<span[^>]*>Alpha<\/span>/);
  assert.match(html, /<span[^>]*>Beta<\/span>/);
  assert.match(html, /<table/);
  for (const value of [1, 2, 4, 5]) assert.match(html, new RegExp(`<td[^>]*>${value}</td>`));
  const figure = html.match(/<figure\b[\s\S]*?<\/figure>/)?.[0];
  assert.ok(figure);
  assert.doesNotMatch(figure, /<button\b|<select\b/);
  assert.doesNotMatch(html, /Chart options|kova-chart-option-panel|<details/);
});
test("chart revisions can change appearance and request only an export", () => {
  const base = { type: "bar", data: [{ name: "Apple", value: 3 }] };
  const html = render({ ...base, theme: "dark", interactiveTools: ["export"] });
  assert.match(html, /data-chart-theme="dark"/);
  assert.match(html, /Export CSV/);
  assert.doesNotMatch(html, /Chart options|Filter data|Show data table/);
  assert.throws(() => render({ ...base, interactiveTools: ["unknown"] }), /Invalid chart fixture/);
});
