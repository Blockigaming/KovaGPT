import assert from "node:assert/strict";
import test from "node:test";
import { checkContrast } from "../../scripts/public-qa/zoom-contrast.mjs";

function fixture(results) {
  const target = { isConnected: true };
  const axe = {
    version: "4.10.3",
    async run(root, options) {
      assert.equal(root, target);
      assert.deepEqual(options.runOnly.values, ["color-contrast"]);
      return { passes: [], incomplete: [], violations: [], ...results };
    },
  };
  const page = {
    evaluate(fn, arg) {
      const evaluate = Function("window", "document", "arg", "return (" + fn.toString() + ")(arg)");
      return evaluate({ axe }, target, arg);
    },
  };
  return { page, target };
}

test("a low-contrast action fails even alongside passing nodes", async () => {
  const { page, target } = fixture({
    passes: [{ nodes: [{}] }],
    violations: [{ nodes: [{ target: ["a"], failureSummary: "3.65 below 4.5" }] }],
  });
  await assert.rejects(checkContrast(page, "hover", target), /3.65 below 4.5/);
});

test("inconclusive colors remain manual and disconnected targets fail", async () => {
  const { page, target } = fixture({
    incomplete: [{ nodes: [{ target: ["button"] }] }],
  });
  assert.deepEqual(await checkContrast(page, "page"), {
    state: "page",
    passes: 0,
    manual: [["button"]],
  });
  target.isConnected = false;
  await assert.rejects(checkContrast(page, "focus", target), /Missing contrast target/);
});
