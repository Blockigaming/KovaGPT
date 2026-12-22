import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { colorToHex } from "../../src/lib/appearance-preferences.mjs";

test("colorToHex reads hex and rgb colors and rejects the rest", () => {
  assert.equal(colorToHex("#1A1A1A"), "#1a1a1a");
  assert.equal(colorToHex("#abc"), "#aabbcc");
  assert.equal(colorToHex("rgb(33, 33, 33)"), "#212121");
  assert.equal(colorToHex("rgb(33 33 33 / 0.5)"), "#212121");
  assert.equal(colorToHex("rgba(255, 0, 128, 1)"), "#ff0080");
  assert.equal(colorToHex("rgba(0, 0, 0, 0)"), "");
  assert.equal(colorToHex("oklch(0.2 0 0)"), "");
  assert.equal(colorToHex(""), "");
});

test("Appearance color pickers start from the theme's real colors, not a flat gray", () => {
  const source = readFileSync("src/components/AppearanceSettings.tsx", "utf8");
  assert.match(source, /values\.interfaceColors\[key\] \|\| themeColors\[key\]/);
  assert.match(source, /currentThemeColor\(root, key\)/);
});
