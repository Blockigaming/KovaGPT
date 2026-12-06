import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const groups = JSON.parse(readFileSync("src/lib/public-faq.json", "utf8"));

test("FAQ preserves the five approved topics and 23 unique answers", () => {
  assert.deepEqual(
    groups.map((group) => group.questions.length),
    [5, 5, 5, 4, 4],
  );
  const questions = groups.flatMap((group) => group.questions);
  assert.equal(new Set(questions.map((item) => item.id)).size, 23);
  for (const item of questions) {
    assert.ok(item.question.trim());
    assert.ok(item.answer.trim());
    assert.match(item.href, /^\/(?!\/)/);
    assert.ok(item.label.trim());
  }
});
