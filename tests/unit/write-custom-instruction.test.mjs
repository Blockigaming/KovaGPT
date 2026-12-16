import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../../src/routes/write.tsx", import.meta.url), "utf8");

test("the Write custom instruction field has a short hint that fits on phones and a real label", () => {
  assert.match(
    source,
    /placeholder="Tell Kova how to rewrite it"\s+aria-label="Custom instruction"/,
  );
  assert.doesNotMatch(source, /rewrite as a cover letter/);
});
