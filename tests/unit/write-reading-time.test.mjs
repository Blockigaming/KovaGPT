import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../../src/routes/write.tsx", import.meta.url), "utf8");

test("Write shows no reading time for an empty document", () => {
  assert.match(source, /words > 0 \? ` · ~\$\{readMin\} min read` : ""/);
  assert.doesNotMatch(source, /chars · ~\{readMin\} min read/);
});

test("Write says word and char in the singular", () => {
  assert.match(source, /words === 1 \? "word" : "words"/);
  assert.match(source, /chars === 1 \? "char" : "chars"/);
});
