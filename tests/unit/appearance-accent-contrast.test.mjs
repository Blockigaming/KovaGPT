import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  applyReadingPreferences,
  readableAccentText,
} from "../../src/lib/appearance-preferences.mjs";

function contrast(first, second) {
  const lum = (color) => {
    const [r, g, b] = [1, 3, 5].map((offset) => {
      const value = parseInt(color.slice(offset, offset + 2), 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
  };
  return Math.max(lum(first), lum(second)) / Math.min(lum(first), lum(second));
}

function fakeRoot() {
  const properties = new Map();
  return {
    properties,
    style: {
      setProperty: (key, value) => properties.set(key, value),
      removeProperty: (key) => properties.delete(key),
    },
    dataset: {},
  };
}

test("a light accent gets dark button text in every mode", () => {
  const root = fakeRoot();
  applyReadingPreferences(root, { interfaceAccent: "#f5c400" });
  assert.equal(root.properties.get("--primary"), "#f5c400");
  assert.equal(root.properties.get("--primary-foreground"), "#000000");
  applyReadingPreferences(root, { interfaceAccent: "#123456" });
  assert.equal(root.properties.get("--primary-foreground"), "#ffffff");
  applyReadingPreferences(root, {});
  assert.equal(root.properties.has("--primary-foreground"), false);
});

test("highlighted words in the accent color stay readable on light and dark pages", () => {
  for (const accent of ["#f5c400", "#ffeb3b", "#00e5ff", "#123456", "#7a0000", "#12abcd"]) {
    const root = fakeRoot();
    applyReadingPreferences(root, { interfaceAccent: accent });
    const light = root.properties.get("--kova-reading-accent-light");
    const dark = root.properties.get("--kova-reading-accent-dark");
    assert.ok(contrast(light, "#ffffff") >= 4.5, `${accent} on light: ${light}`);
    assert.ok(contrast(dark, "#191919") >= 4.5, `${accent} on dark: ${dark}`);
  }
  // An accent that already reads well is kept as chosen.
  assert.equal(readableAccentText("#245eaf", "#ffffff"), "#245eaf");
  // A custom page background is the one the accent is measured against.
  const root = fakeRoot();
  applyReadingPreferences(root, {
    interfaceAccent: "#f5c400",
    interfaceColors: { background: "#202020" },
  });
  assert.equal(root.properties.get("--kova-reading-accent-light"), "#f5c400");
  applyReadingPreferences(root, {});
  assert.equal(root.properties.has("--kova-reading-accent-light"), false);
  assert.equal(root.properties.has("--kova-reading-accent-dark"), false);
});

test("the reading accent uses the version made for the current mode", () => {
  const css = readFileSync("src/styles/app-finish.css", "utf8");
  assert.match(css, /--kova-reading-accent: var\(--kova-reading-accent-light,/);
  assert.match(css, /:root\.dark \{[^}]*--kova-reading-accent: var\(--kova-reading-accent-dark,/);
});

test("saved appearance is applied on every page, not only home and settings", () => {
  const root = readFileSync("src/routes/__root.tsx", "utf8");
  const manager = root.slice(root.indexOf("function RootThemeManager"));
  assert.match(
    manager.slice(0, manager.indexOf("\n}\n")),
    /applyReadingPreferences\(document\.documentElement, loaded\)/,
  );
});

test("the system font keeps the theme's own font list", () => {
  const root = fakeRoot();
  applyReadingPreferences(root, { interfaceFont: "mono" });
  assert.equal(root.properties.get("--font-ui"), "ui-monospace, monospace");
  applyReadingPreferences(root, { interfaceFont: "system" });
  assert.equal(root.properties.has("--font-ui"), false);
});
