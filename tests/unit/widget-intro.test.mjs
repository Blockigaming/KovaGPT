import assert from "node:assert/strict";
import test from "node:test";
import { widgetIntro } from "../../src/components/widget-intro.ts";
import { splitGenerativeContent } from "../../src/lib/generative-ui.mjs";
import { VISUALIZATION_CATALOG } from "../../src/lib/visualization-catalog.mjs";
import { visualizationFixture } from "../fixtures/visualization-catalog-fixtures.mjs";

const fence = (type, data) => ["```kova-" + type, JSON.stringify(data), "```"].join("\n");
const intro = (content) => widgetIntro(splitGenerativeContent(content));
const quiz = fence("interactive", {
  version: 1,
  type: "quiz",
  title: "American History",
  id: "history",
  cards: [
    {
      front: "Which purchase?",
      options: [
        { label: "Louisiana", value: "a" },
        { label: "Florida", value: "b" },
      ],
      answer: "a",
      back: "Louisiana in 1803.",
    },
  ],
});
test("offer quiz guidance without disclosing the solution or rewriting prose", () => {
  assert.match(intro(quiz), /^Try this question/);
  assert.doesNotMatch(intro(quiz), /Louisiana|1803/);
  for (const value of [
    "",
    "Plain text",
    "```kova-interactive\n{}",
    fence("interactive", {}),
    "Start here.\n" + quiz,
    quiz + "\nDone.",
    quiz + "\nThen try this.\n" + quiz,
  ])
    assert.equal(intro(value), null);
});
test("every catalog fixture supports standalone charts and mixed narrative positions", () => {
  assert.equal(VISUALIZATION_CATALOG.length, 340);
  for (const entry of VISUALIZATION_CATALOG) {
    const chart = fence("chart", visualizationFixture(entry));
    assert.ok(intro(chart), entry.name);
    assert.ok(intro(quiz + "\n\n" + chart), entry.name);
    for (const text of [
      "First.\n" + chart,
      chart + "\nThen.\n" + quiz,
      quiz + "\n" + chart + "\nLast.",
    ])
      assert.equal(intro(text), null, entry.name);
  }
});
