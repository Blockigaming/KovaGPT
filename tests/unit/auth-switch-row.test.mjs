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

test("the toggle stays a 44px touch target without stretching the sentence", () => {
  const base = rule(".public-auth-switch button");
  assert.match(base, /min-height: 44px/, "the control itself must stay a 44px target");
  assert.match(base, /min-width: 44px/);
  assert.match(base, /margin-block: -13px/, "negative margins keep the text line short");
  assert.match(base, /border-radius: 8px/);
});

test("hover is a rounded, text-sized layer behind the label", () => {
  const layer = rule(".public-auth-switch button::before");
  assert.match(layer, /inset: 11px 0/);
  assert.match(layer, /z-index: -1/);
  assert.match(layer, /border-radius: 8px/);
  const flat = rule(".public-sign-in .public-auth-switch button:enabled:hover");
  assert.match(flat, /background: transparent/, "the square 44px hover fill must be gone");
  const fill = rule(".public-sign-in .public-auth-switch button:enabled:hover::before");
  assert.match(fill, /rgb\(255 255 255 \/ 10%\)/);
});

test("the sign-in dialog footer toggles use the same pattern", () => {
  assert.equal(dialog.match(/-my-3 inline-flex min-h-11 min-w-11/g)?.length, 2);
  assert.equal(dialog.match(/hover:before:bg-foreground\/10/g)?.length, 2);
  assert.equal(dialog.match(/before:inset-y-2\.5 before:-z-10 before:rounded-lg/g)?.length, 2);
  assert.doesNotMatch(dialog, /rounded-full px-4 font-medium text-foreground underline/);
});

test("Supabase uses verified email entry without a public account lookup", () => {
  assert.match(dialog, /if \(!useKovaAuth\) \{\s*void requestMagicLink\(false\)/);
  assert.match(dialog, /shouldCreateUser: true/);
  assert.match(dialog, /useKovaAuth && \(\s*<p className="public-auth-switch"/);
  assert.match(dialog, /useKovaAuth && step !== "magic-sent"/);
  assert.match(dialog, /Use a password instead/);
});
