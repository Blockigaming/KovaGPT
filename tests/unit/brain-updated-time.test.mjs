import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync(new URL("../../src/routes/brain.tsx", import.meta.url), "utf8");

test("Kova Brain keeps the Updated time on one line on phones", () => {
  assert.match(
    page,
    /<span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">\n\s+Updated\{" "\}/,
  );
});
