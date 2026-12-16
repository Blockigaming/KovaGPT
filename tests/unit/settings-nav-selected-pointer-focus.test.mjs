import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(
  new URL("../../src/styles/settings-reference.css", import.meta.url),
  "utf8",
);

test("a clicked Settings section keeps its selected border while it has focus", () => {
  assert.match(
    css,
    /:root\[data-kova-input-modality="pointer"\]\s+\.kova-settings-reference\s+\.kova-settings-nav\s+\.kova-settings-nav-item\[aria-selected="true"\]:focus\s*\{\s*box-shadow:\s*inset 0 0 0 1px var\(--border-strong\) !important;/,
  );
});
