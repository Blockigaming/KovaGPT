import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");

test("study cards retain a borderless rounded surface with separate result colors", () => {
  const study = source("src/components/interactive-ui/StudyCards.tsx");
  assert.match(study, /rounded-2xl border-0 bg-card/);
  assert.match(study, /text-green-700 dark:text-green-400/);
  assert.match(study, /text-red-700 dark:text-red-400/);
  assert.match(study, /correct \? "Correct" : "Incorrect"/);
  assert.match(study, /<p className="mt-1">\{card.back\}<\/p>/);
  assert.match(study, /sm:min-h-9/);
});

test("widget prompts prioritize useful surrounding text without spoiling quizzes", () => {
  const interactive = source("src/lib/interactive-ui.mjs");
  const chart = source("src/routes/api/chat.ts");
  assert.match(interactive, /ordinary response text before the widget by default/);
  assert.match(interactive, /never reveal quiz answers before checking/);
  assert.match(chart, /ordinary text before the chart/);
});
