import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";
import {
  VISUALIZATION_CATALOG,
  CATALOG_NATIVE_TYPES,
} from "../../src/lib/visualization-catalog.mjs";
import { visualizationFixture } from "../fixtures/visualization-catalog-fixtures.mjs";

const result = await build({
  stdin: {
    contents: `
  import React from "react";
  import { renderToStaticMarkup } from "react-dom/server";
  import { ChatChart } from "./src/components/ChatChart";
  import { parseChartSpec } from "./src/components/chat-chart-utils";
  export function render(input) {
    const spec = parseChartSpec(JSON.stringify(input));
    if (!spec) throw new Error("Invalid visualization fixture");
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

for (const type of CATALOG_NATIVE_TYPES) {
  const entry = VISUALIZATION_CATALOG.find((item) => item.renderer === type);
  test(`${type} renders meaningful native markup with its retained source values`, () => {
    assert.ok(entry, type);
    const spec = visualizationFixture(entry);
    const html = render(spec);
    assert.match(html, /<figure/);
    assert.match(html, /<table/);
    assert.doesNotMatch(html, /(?:NaN|Infinity)(?:[ ,"<]|$)/);
    assert.doesNotMatch(html, /<script\b|javascript:/);
    if (!["stem-leaf", "word-cloud", "satellite-map"].includes(type))
      assert.match(html, /<svg[^>]*role="img"/);
    if (type === "satellite-map") {
      assert.match(html, /https:\/\/gibs\.earthdata\.nasa\.gov\/wms\/epsg4326\/best\/wms\.cgi/);
      assert.match(html, /NASA EOSDIS GIBS/);
      assert.match(html, /Loading NASA satellite imagery/);
      assert.match(html, /referrerPolicy="no-referrer"/);
    }
    if (type === "movement-map") {
      assert.match(html, /<button[^>]*>Play<\/button>/);
      assert.match(html, /type="range"/);
      assert.match(html, /Journey/);
    }
    if (type === "volume-rendering") {
      assert.match(html, /depth-composited volume splats/);
      assert.equal((html.match(/type="range"/g) ?? []).length, 3);
      assert.match(html, /<radialGradient/);
    }
  });
}

test("the scene renderer escapes text and renders only validated shapes", () => {
  const entry = VISUALIZATION_CATALOG.find((item) => item.id === 276);
  const spec = {
    ...visualizationFixture(entry),
    data: [
      { mark: "text", x: 20, y: 20, text: '<script src="https://invalid.example">x</script>' },
    ],
  };
  const html = render(spec);
  assert.doesNotMatch(html, /<script/);
  assert.match(html, /&lt;script/);
  assert.match(html, /aria-label="Zoom in"/);
  assert.match(html, /aria-label="Pan left"/);
});

test("volume splatting keeps opacity data-dependent and renders every nonzero sample", () => {
  const fixture = visualizationFixture(VISUALIZATION_CATALOG.find((entry) => entry.id === 206));
  const html = render(fixture);
  const circles = [...html.matchAll(/<circle[^>]*opacity="([0-9.eE-]+)"/g)];
  assert.equal(circles.length, fixture.data.filter((row) => row.value > 0).length);
  assert.ok(new Set(circles.map((match) => match[1])).size > 1);
  assert.ok(circles.every((match) => Number(match[1]) > 0 && Number(match[1]) < 1));
});
