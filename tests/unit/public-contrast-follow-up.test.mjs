import assert from "node:assert/strict";
import test from "node:test";
import { checkContrast } from "../../scripts/public-qa/zoom-contrast.mjs";
import { verifyContrastScan } from "../../scripts/public-qa/coverage.mjs";

function target(textContent) {
  return {
    target: [textContent],
    element: {
      isConnected: true,
      textContent,
      childNodes: [{ nodeType: 3, textContent }],
    },
  };
}

function fixture(pending, recheck, onFrame = () => {}) {
  const root = {
    isConnected: true,
    contains: (element) => element.isConnected,
    createRange: () => ({
      selectNodeContents() {},
      getClientRects: () => [
        { left: 0, top: 0, width: 90, height: 20 },
        { left: 0, top: 120, width: 90, height: 20 },
      ],
    }),
    elementFromPoint: (x) => (x < 50 ? pending[0].element : null),
  };
  let calls = 0;
  const axe = {
    version: "4.10.3",
    async run(context, options) {
      assert.equal(options.elementRef, true);
      assert.deepEqual(options.runOnly.values, ["color-contrast"]);
      const audit = { passes: [], incomplete: [], violations: [] };
      if (++calls === 1) {
        assert.equal(context, root);
        return { ...audit, incomplete: [{ nodes: pending }] };
      }
      assert.equal(calls, 2);
      return { ...audit, ...recheck(context.include) };
    },
  };
  return {
    evaluate(fn, arg) {
      const call = Function(
        "window",
        "document",
        "requestAnimationFrame",
        "innerWidth",
        "innerHeight",
        "arg",
        "return (" + fn.toString() + ")(arg)",
      );
      return call(
        { axe },
        root,
        (callback) => {
          onFrame();
          callback();
        },
        100,
        100,
        arg,
      );
    },
  };
}

test("Scoped contrast matches exact elements and preserves every unresolved selector", async () => {
  const pending = ["#one", "#two", "#three", "#four"].map(target);
  const [one, two, three, four] = pending;
  const page = fixture(
    pending,
    (include) => {
      assert.deepEqual(include, [one.element, two.element, three.element]);
      return {
        passes: [{ nodes: [one, target("#three")] }],
        incomplete: [{ nodes: [two, target("#nested")] }],
      };
    },
    () => {
      four.element.textContent = "changed";
    },
  );
  const scan = await checkContrast(page, "page");
  assert.deepEqual(
    scan.manual,
    pending.map((n) => n.target),
  );
  assert.equal(scan.passes, 0);
  assert.deepEqual(scan.followUp, {
    nodes: [
      { target: one.target, status: "pass", points: 9, hits: 5 },
      { target: two.target, status: "incomplete", points: 9, hits: 0 },
      { target: three.target, status: "unmeasured", points: 9, hits: 0 },
      { target: four.target, status: "unavailable" },
    ],
    additional: [["#nested"]],
  });
  verifyContrastScan(scan);
  for (const change of [
    (s) => delete s.followUp,
    (s) => s.followUp.nodes.pop(),
    (s) => s.followUp.nodes.reverse(),
    (s) => (s.followUp.nodes[0].status = "success"),
    (s) => (s.followUp.nodes[1].hits = 10),
    (s) => (s.followUp.nodes[3].points = 1),
    (s) => delete s.followUp.additional,
  ]) {
    const altered = structuredClone(scan);
    change(altered);
    assert.throws(() => verifyContrastScan(altered));
  }
});

test("A new violation blocks native zoom with the other unresolved evidence intact", async () => {
  const pending = target("#link");
  const unresolved = target("#other");
  const page = fixture([pending, unresolved], () => ({
    violations: [{ nodes: [{ ...pending, failureSummary: "3.1 below 4.5" }] }],
    incomplete: [{ nodes: [unresolved] }],
  }));
  await assert.rejects(checkContrast(page, "page"), (error) => {
    assert.match(error.message, /3.1 below 4.5/);
    const proof = JSON.parse(error.message.slice("page contrast ".length));
    assert.deepEqual(proof.manual, [["#link"], ["#other"]]);
    assert.deepEqual(
      proof.followUp.nodes.map((n) => n.status),
      ["violation", "incomplete"],
    );
    return true;
  });
});

test("Detached targets remain unresolved without an empty or document-wide retry", async () => {
  const pending = target("#menu");
  const page = fixture([pending], assert.fail, () => {
    pending.element.isConnected = false;
  });
  const scan = await checkContrast(page, "menu");
  assert.deepEqual(scan.followUp.nodes, [{ target: pending.target, status: "unavailable" }]);
  verifyContrastScan(scan);
  const clear = await checkContrast(fixture([], assert.fail), "page");
  assert.deepEqual(clear, { state: "page", passes: 0, manual: [] });
  verifyContrastScan(clear);
});
