import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(new URL("../../src/routes/sites.tsx", import.meta.url), "utf8");

test("Sites shows the page skeleton while its code loads, not bare text in the corner", () => {
  assert.match(route, /import \{ RouteLoading \} from "@\/components\/RouteLoading";/);
  assert.match(route, /<Suspense fallback=\{<RouteLoading pathname="\/sites" \/>\}>/);
  assert.doesNotMatch(route, /fallback=\{<p role="status">Loading Sites…<\/p>\}/);
});
