import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

test("the MCP glyph's fixed dark fill follows the text color", () => {
  const glyph = readFileSync("src/components/ui/product-icons/glyphs/Mcp.tsx", "utf8");
  const css = readFileSync("src/styles/app-finish.css", "utf8");
  for (const color of new Set(glyph.match(/fill="#[0-9a-fA-F]{3,6}"/g) ?? [])) {
    const value = color.slice(6, -1);
    assert.match(
      css,
      new RegExp(`svg\\[data-product-icon\\] \\[fill="${value}"\\] \\{\\s*fill: currentColor;`),
      value,
    );
  }
});

test("the Omega tabs wrap instead of showing a scrollbar", () => {
  const page = readFileSync("src/routes/omega.tsx", "utf8");
  const tabs = page.match(/className=\{"kova-tool-tabs " \+ "([^"]*)"\}/);
  assert.ok(tabs);
  assert.match(tabs[1], /\bflex-wrap\b/);
  assert.doesNotMatch(tabs[1], /overflow-x-auto/);
});
