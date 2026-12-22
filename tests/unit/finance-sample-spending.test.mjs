import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../../src/components/BankConnectionsPanel.tsx", import.meta.url),
  "utf8",
);
const block = source.slice(
  source.indexOf("const exampleSpending"),
  source.indexOf("const exampleTotal"),
);
const cents = [...block.matchAll(/cents: (\d+)/g)].map((match) => Number(match[1]));

test("Sample spending lists the biggest categories first", () => {
  assert.equal(cents.length, 6);
  assert.deepEqual(
    cents,
    [...cents].sort((a, b) => b - a),
  );
});

test("Sample spending rows line up with the Spending header", () => {
  assert.match(source, /<ul className="-mx-2 space-y-1">\s*\{exampleSpending\.map/);
});
