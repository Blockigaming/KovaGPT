import assert from "node:assert/strict";
import test from "node:test";
import { traverse } from "../../scripts/public-qa/readers/traverse.mjs";

test("Speech traversal follows keyboard order, rejects focus traps and missing speech", async () => {
  const stops = [{}, {}, {}];
  const previous = globalThis.document;
  try {
    globalThis.document = { body: {} };
    async function run(order, silent = false) {
      const state = { stops, visited: new Set() };
      let disposed = false;
      const page = {
        evaluateHandle: async () => ({
          evaluate: (fn) => fn(state),
          dispose: () => {
            disposed = true;
          },
        }),
      };
      const evidence = {};
      document.activeElement = {};
      try {
        await traverse(page, evidence, async (index, next) => {
          if (next) document.activeElement = stops[order.shift()] ?? document.body;
          return { name: "Action " + index, speech: silent ? [] : ["Action " + index] };
        });
        return evidence.traversal.controls.map((x) => x.index);
      } finally {
        assert.ok(disposed);
      }
    }
    assert.deepEqual(await run([1, 0, 2]), [1, 0, 2]);
    await assert.rejects(run([1, 0, 1]), /trapped/);
    await assert.rejects(run([0]), /lost/);
    await assert.rejects(run([0, 1, 2], true), /Missing screen reader/);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test("Reader names include native summaries and YAML-quoted labels without accepting unnamed controls", async () => {
  const { snapshotName, verifyTraversal } =
    await import("../../scripts/public-qa/readers/traverse.mjs");
  assert.equal(snapshotName("- text: On this page"), "On this page");
  assert.equal(
    snapshotName(`- 'link "Read article: Alpha"':\n  - /url: "#alpha"`),
    "Read article: Alpha",
  );
  assert.equal(snapshotName('- button "Help" [expanded]'), "Help");
  assert.throws(() => snapshotName("- button"));
  assert.throws(() => snapshotName(""));
  assert.throws(() => verifyTraversal({ count: 0, controls: [] }));
});

test("Media traversal requires speech, leaves the native controls and detects traps", async () => {
  const { leaveMedia } = await import("../../scripts/public-qa/readers/traverse.mjs");
  let steps = 0;
  assert.deepEqual(await leaveMedia({ evaluate: () => ++steps === 3 }, async () => ["announced"]), {
    parts: [["announced"], ["announced"]],
    next: ["announced"],
  });
  await assert.rejects(
    leaveMedia({ evaluate: () => false }, async () => []),
    /Silent/,
  );
  await assert.rejects(
    leaveMedia({ evaluate: () => false }, async () => ["repeated"]),
    /trapped/,
  );
});
