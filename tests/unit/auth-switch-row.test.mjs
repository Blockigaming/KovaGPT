import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync("src/components/public/public-website.css", "utf8");
const dialog = readFileSync("src/components/auth/AuthDialog.tsx", "utf8");

function rule(selector) {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `${selector} rule exists`);
  return css.slice(start, css.indexOf("}", start));
}

test("the Log in / Create an account toggle is text-sized with a rounded hover", () => {
  const base = rule(".public-auth-switch button");
  assert.match(base, /min-height: 0/, "must not stretch the sentence's line box");
  assert.match(base, /border-radius: 8px/);
  assert.doesNotMatch(base, /min-height: 44px/);
  assert.doesNotMatch(css, /\.public-auth-switch button \{\s*min-height: 44px/);
  const hover = rule(".public-sign-in .public-auth-switch button:enabled:hover");
  assert.match(hover, /rgb\(255 255 255 \/ 10%\)/);
});

test("the 44px touch target lives in an invisible pseudo-element", () => {
  const target = rule(".public-auth-switch button::after");
  assert.match(target, /position: absolute/);
  assert.match(target, /inset: -14px -6px/);
});

test("the sign-in dialog footer toggles use the same short rounded control", () => {
  assert.equal(dialog.match(/after:absolute after:-inset-x-1\.5 after:-inset-y-3\.5/g)?.length, 2);
  assert.equal(dialog.match(/hover:bg-foreground\/10/g)?.length, 2);
  assert.doesNotMatch(dialog, /inline-flex min-h-11 items-center rounded-full px-4 font-medium/);
});
