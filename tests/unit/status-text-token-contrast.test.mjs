import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const tokens = readFileSync(new URL("../../src/styles/visual-tokens.css", import.meta.url), "utf8");
const lightRoot = tokens.match(/^:root\s*\{[\s\S]*?^\}/m)?.[0] ?? "";

function oklchToSrgb(L, C, h) {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (x) => Math.min(1, Math.max(0, x));
  return [
    clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}
const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const contrast = (x, y) => {
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
};
function lightToken(name) {
  const match = lightRoot.match(
    new RegExp(`--${name}:\\s*oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\)`),
  );
  assert.ok(match, `light --${name} is an oklch colour`);
  return oklchToSrgb(Number(match[1]), Number(match[2]), Number(match[3]));
}

for (const name of ["text-warning", "text-success"]) {
  test(`light --${name} status text reads at WCAG AA on white and on a light grey card`, () => {
    const color = lightToken(name);
    for (const [label, bg] of [
      ["white", [1, 1, 1]],
      ["light grey", oklchToSrgb(0.97, 0, 0)],
    ]) {
      const ratio = contrast(color, bg);
      assert.ok(ratio >= 4.5, `--${name} on ${label} is ${ratio.toFixed(2)}:1, needs 4.5:1`);
    }
  });
}

test("light red error text reads at WCAG AA on white and on the muted grey surface", () => {
  const rule = tokens.match(
    /:where\(:root:not\(\.dark\)\)\s*\.text-destructive\s*\{[^}]*color-mix\(in srgb, var\(--destructive\) (\d+)%, var\(--foreground\)\)/,
  );
  assert.ok(rule, "light .text-destructive mixes the foreground into the red");
  const share = Number(rule[1]) / 100;
  const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const toGamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  const red = lightToken("destructive").map(toGamma);
  const foreground = [13 / 255, 13 / 255, 13 / 255];
  const mixed = red.map((c, i) => toLinear(c * share + foreground[i] * (1 - share)));
  for (const [label, hex] of [
    ["white", 255],
    ["muted grey", 243],
  ]) {
    const bg = [hex, hex, hex].map((c) => toLinear(c / 255));
    const ratio = contrast(mixed, bg);
    assert.ok(ratio >= 4.5, `red text on ${label} is ${ratio.toFixed(2)}:1, needs 4.5:1`);
  }
});
