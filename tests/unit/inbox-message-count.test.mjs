import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../../src/routes/inbox.tsx", import.meta.url), "utf8");

test("the inbox count is a plain count, not a 1–N range", () => {
  const count = source.slice(source.indexOf('className="kova-mail-count"'));
  const line = count.slice(0, count.indexOf("</span>"));
  assert.doesNotMatch(line, /1–/);
  assert.match(line, /visible\.length === 1 && !next \? "message" : "messages"/);
});
