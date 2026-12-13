import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const fixes = readFileSync(
  new URL("../../src/styles/mobile-web-fixes.css", import.meta.url),
  "utf8",
);
const offer = readFileSync(new URL("../../src/components/free-offer.css", import.meta.url), "utf8");

test("tablet headers keep the labeled Free offer button at its own width", () => {
  // The 44px icon-circle rule must not squeeze the labeled offer between 600px and 1023px,
  // or its label spills onto the temporary chat button.
  const circle = fixes.match(
    /\.kova-topbar button:not\(\.kova-auth-primary\)[^{]*\{[^}]*width: 44px;/,
  );
  assert.ok(circle, "the header icon-circle rule exists");
  assert.match(circle[0], /:not\(\.kova-free-offer\)/);
  assert.doesNotMatch(circle[0], /,\s*\.kova-topbar \.kova-free-offer\s*\{/);
});

test("phones still show the Free offer as a 44px icon circle", () => {
  const phone = offer.slice(offer.indexOf("@media (max-width: 599px)"));
  assert.match(
    phone,
    /\.kova-topbar \.kova-free-offer \{[^}]*width: 44px;[^}]*height: 44px;[^}]*padding: 0;/,
  );
  assert.match(phone, /\.kova-topbar \.kova-free-offer span \{\s*display: none;/);
});
