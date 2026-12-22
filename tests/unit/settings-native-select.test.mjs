import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(
  new URL("../../src/styles/settings-reference.css", import.meta.url),
  "utf8",
);

test("native selects in Settings draw an inset chevron in light and dark", () => {
  const rule = css.match(
    /\n\.kova-settings-reference select:not\(\[multiple\]\):not\(\[size\]\) \{([^}]*)\}/,
  );
  assert.ok(rule, "light rule");
  assert.match(rule[1], /appearance: none;/);
  assert.match(rule[1], /padding-inline-end: 2\.5rem;/);
  assert.match(rule[1], /background-position: right 0\.75rem center;/);
  assert.match(
    css,
    /\.dark \.kova-settings-reference select:not\(\[multiple\]\):not\(\[size\]\) \{\s*background-image:/,
  );
  assert.match(
    css,
    /@media \(forced-colors: active\) \{\s*\.kova-settings-reference select[^{]*\{\s*appearance: auto;/,
  );
});
