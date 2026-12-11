import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const countries = JSON.parse(readFileSync("src/lib/public-countries.json", "utf8"));

test("country directory has 249 unique geographical references, not an availability list", () => {
  assert.equal(countries.length, 249);
  assert.equal(new Set(countries.map((item) => item.code)).size, 249);
  for (const item of countries) {
    assert.match(item.code, /^[A-Z]{2}$/);
    assert.ok(item.name.trim());
    assert.ok(Array.isArray(item.aliases));
    assert.equal(Object.hasOwn(item, "supported"), false);
  }
});
