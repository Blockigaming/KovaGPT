import test from "node:test";
import assert from "node:assert/strict";
import { meetsPasswordRules as valid } from "../src/lib/new-password.mjs";
test("new password rules allow a digit OR a symbol and preserve stricter service minimums", () => {
  for (const s of ["Abcde1", "Abcde!", "Éabcd#", "Abcde_"]) assert.equal(valid(s), true);
  for (const s of ["Abcd1", "abcde1", "Abcdef", "Abcde ", "Abcd😀"]) assert.equal(valid(s), false);
  assert.equal(valid("Abcde1", 12), false);
  assert.equal(valid("ExampleLong1", 12), true);
});
