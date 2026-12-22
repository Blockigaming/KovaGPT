import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const source = readFileSync("src/routes/write.tsx", "utf8");

test("the Write tone picker sits in one rounded group without a second border", () => {
  const picker = source.indexOf('aria-label="Tone"');
  const group = source.lastIndexOf("<div", picker);
  const groupTag = source.slice(group, source.indexOf(">", group));
  assert.match(groupTag, /rounded-full/);
  const pickerProps = source.slice(source.lastIndexOf("<SearchablePicker", picker), picker);
  assert.match(pickerProps, /border-0/);
  assert.match(pickerProps, /rounded-full/);
});
