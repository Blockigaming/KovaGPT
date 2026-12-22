import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(new URL("../../src/routes/kovas.tsx", import.meta.url), "utf8");

test("Kovas does not say there are no Kovas when the list failed to load", () => {
  const empty = route.slice(
    route.indexOf("{!cards.length"),
    route.indexOf('"No saved Kovas yet."'),
  );
  assert.match(empty, /^\{!cards\.length && !error && \(/);
});
