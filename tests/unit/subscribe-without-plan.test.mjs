import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../../src/routes/subscribe.tsx", import.meta.url), "utf8");

test("the checkout page only says it is opening checkout when a plan was picked", () => {
  const noPlan = source.match(
    /\{!plan \? \(\s*<h1([^>]*)>([^<]*)<\/h1>\s*\) : \(\s*<h1([^>]*)>([^<]*)<\/h1>/,
  );
  assert.ok(noPlan, "the heading depends on whether a plan was picked");
  assert.equal(noPlan[2].trim(), "Choose a plan to continue.");
  assert.doesNotMatch(noPlan[1], /kova-checkout-wave/);
  assert.equal(noPlan[4].trim(), "Opening checkout…");
  assert.match(noPlan[3], /kova-checkout-wave/);
  assert.equal(source.match(/<h1/g).length, 2);
});

test("with no plan picked, the page offers a way to see the plans", () => {
  assert.match(source, /\{!plan \? \(\s*<Link to="\/pricing"[^>]*>\s*View plans\s*<\/Link>/);
});
