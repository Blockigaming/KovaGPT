import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../../src/components/AppearanceSettings.tsx", import.meta.url),
  "utf8",
);

test("the sidebar width range writes px the same way as its current value", () => {
  assert.match(source, /<span>200px<\/span>/);
  assert.match(source, /<span>440px<\/span>/);
  assert.match(source, /settingsNavigationWidth\}px<\/output>/);
  assert.doesNotMatch(source, /\d px</);
});
