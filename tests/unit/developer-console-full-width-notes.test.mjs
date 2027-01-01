import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../../src/routes/developers.console.tsx", import.meta.url),
  "utf8",
);

test("the MCP link stays with its project and console messages span the full width", () => {
  assert.match(source, /to="\/developers\/connections"\s+className="[^"]*min-h-10[^"]*underline/);
  assert.match(source, /role="alert" className="text-destructive md:col-span-2"/);
  assert.match(source, /role="status" className="md:col-span-2"/);
});
