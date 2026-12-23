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
