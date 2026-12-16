import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(
  new URL("../../src/styles/settings-reference.css", import.meta.url),
  "utf8",
);

function block(selectorTail) {
  const start = css.indexOf(`  .kova-settings-reference ${selectorTail} {\n    display: block;`);
  assert.notEqual(start, -1);
  return css.slice(start, css.indexOf("}", start));
}

test("phone Settings intro lines up with the panel content below it", () => {
  const intro = block(".kova-settings-mobile-intro");
  const inline = /padding: \d+px (\d+)px \d+px;/.exec(intro)?.[1];
  const panel = /> \[role="tabpanel"\] \{\n    padding: 0 (\d+)px/.exec(css)?.[1];
  assert.ok(inline && panel);
  assert.equal(inline, panel);
});
