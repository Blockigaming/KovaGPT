import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";

// Every signed-out app page shows the welcome page's plans, and a missing
// shared chat offers "Try again": each control needs a 24px target (WCAG 2.5.8).
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const normalize = (value) => value.replace(/\s+/g, " ").trim();
const rule = (path, selector) => {
  const found = [];
  postcss.parse(read(path)).walkRules((node) => {
    if (node.parent?.type !== "root") return;
    if (node.selectors.map(normalize).includes(selector)) found.push(node);
  });
  assert.equal(found.length, 1, `${selector} has one top-level rule`);
  return found[0];
};
const value = (node, property) =>
  node.nodes.filter((child) => child.type === "decl" && child.prop === property).at(-1)?.value;
const atLeast = (node, property, minimum) => {
  const px = Number.parseFloat(value(node, property) ?? "0");
  assert.ok(px >= minimum, `${node.selector} ${property} is ${px}px, below ${minimum}px`);
};

test("plan details links on the welcome page are at least 24px tall", () => {
  const details = rule("src/components/public/public-website.css", ".public-plan-details");
  assert.equal(value(details, "display"), "inline-flex");
  assert.equal(value(details, "align-items"), "center");
  atLeast(details, "min-height", 24);
});

test("a shared chat's header links and Try again are easy to hit", () => {
  const links = rule("src/styles/app-finish.css", ".kova-public-share header a");
  atLeast(links, "min-height", 24);
  const retry = rule("src/styles/app-finish.css", '.kova-public-share [role="alert"] button');
  assert.equal(value(retry, "display"), "inline-flex");
  atLeast(retry, "min-height", 24);
  assert.match(value(retry, "border") ?? "", /var\(--border\)/);
});
