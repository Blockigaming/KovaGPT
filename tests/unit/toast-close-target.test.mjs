import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("the larger touch close target never covers the phone header behind top-center notices", () => {
  const css = readFileSync(
    new URL("../../src/styles/mobile-web-fixes.css", import.meta.url),
    "utf8",
  );
  const rule = css.match(
    /@media \(pointer: coarse\) \{\s*([^{]*\[data-close-button\]::after)\s*\{/u,
  );
  assert.ok(rule, "touch close target rule exists");
  assert.match(
    rule[1],
    /\[data-sonner-toaster\]:not\(\[data-x-position="center"\]\[data-y-position="top"\]\)/u,
  );
});
