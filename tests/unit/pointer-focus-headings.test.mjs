import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";

test("headings that take focus when a view opens draw no ring after a pointer click", () => {
  const sheet = postcss.parse(readFileSync("src/styles.css", "utf8"));
  const rules = [];
  sheet.walkRules((rule) => {
    if (rule.selector.startsWith(':root[data-kova-input-modality="pointer"]')) rules.push(rule);
  });
  assert.equal(rules.length, 1);
  assert.match(rules[0].selector, /\[tabindex="-1"\]\s*\):focus/);
  assert.ok(
    rules[0].nodes.some(
      (node) => node.prop === "outline" && node.value === "none" && node.important,
    ),
  );
  const dialog = readFileSync("src/components/SettingsDialog.tsx", "utf8");
  assert.match(dialog, /<h2 ref=\{navigationHeadingRef\} tabIndex=\{-1\}>/);
});
