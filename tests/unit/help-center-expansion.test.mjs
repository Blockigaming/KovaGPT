import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { HELP_EXPANSION } from "../../src/lib/help-center-expansion.mjs";

const legacy = readFileSync(new URL("../../src/lib/help-center-data.ts", import.meta.url), "utf8");
const normalize = (value) =>
  value
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]/gu, "");
const legacyRows = legacy.split("const rows: Row[] = [")[1].split("export const HELP_FAQS")[0];
const existing = [...legacyRows.matchAll(/\[\s*"([^"]+)",\s*"((?:[^"\\]|\\.)*)"/g)];

test("help expansion uses unique stable IDs, questions, and substantive answers", () => {
  const ids = new Set();
  const questions = new Set(existing.map((row) => normalize(row[2])));
  const answers = new Set();
  const categories = new Set(existing.map((row) => row[1]));
  assert.equal(existing.length, 156);
  for (const faq of HELP_EXPANSION) {
    assert.match(faq.id, /^help-guide-[a-z0-9-]+$/);
    assert.ok(!ids.has(faq.id), faq.id);
    assert.ok(!questions.has(normalize(faq.question)), faq.question);
    assert.ok(!answers.has(normalize(faq.answer)), faq.question);
    assert.ok(categories.has(faq.category));
    assert.notEqual(faq.category, "Local places");
    assert.ok(faq.answer.length >= 65);
    ids.add(faq.id);
    questions.add(normalize(faq.question));
    answers.add(normalize(faq.answer));
  }
  assert.equal(
    existing.filter((row) => row[1] !== "Local places").length + HELP_EXPANSION.length,
    1000,
  );
  assert.match(legacy, /\.\.\.HELP_EXPANSION/);
});
