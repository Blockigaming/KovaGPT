import assert from "node:assert/strict";
import test from "node:test";
import { verifyReaderSkip } from "../../scripts/public-qa/readers/speech.mjs";
import { traverse } from "../../scripts/public-qa/readers/traverse.mjs";

test("Reader skip requires main focus, fresh content speech, the pricing state and a spoken return", () => {
  const before = "http://127.0.0.1:4189/pricing?mode=preview";
  const evidence = {
    route: "/pricing#compare-plans",
    focusName: "Skip to content",
    nextName: "Home",
    skip: {
      before,
      after: before + "#main-content",
      landmark: "main#main-content",
      insideMain: true,
      comparison: true,
      contentName: "Get started",
      contentSpeech: ["main landmark", "Get", "started, link"],
      resumeNextName: "Home",
      resumeNextSpeech: ["Home link"],
      resumeName: "Skip to content",
      resumeSpeech: ["Skip to content link"],
    },
  };
  const check = (changes, route = evidence.route) =>
    verifyReaderSkip({ ...evidence, route, skip: { ...evidence.skip, ...changes } });
  check({});
  check({ comparison: false }, "/pricing");
  assert.throws(() => check({}, "/pricing"));
  assert.throws(() => check({}, "/help"));
  for (const changes of [
    { before: before + "#main-content" },
    { before: "https://example.org/pricing", after: "https://example.org/pricing#main-content" },
    { after: before },
    { after: "http://127.0.0.1:4189/pricing#main-content" },
    { landmark: "div#main-content" },
    { insideMain: false },
    { comparison: false },
    { contentName: "Skip to content", contentSpeech: ["Skip to content link"] },
    { contentSpeech: ["main landmark"] },
    { resumeNextName: "Other", resumeNextSpeech: ["Other link"] },
    { resumeNextSpeech: [] },
    { resumeName: "Home", resumeSpeech: ["Home link"] },
    { resumeSpeech: ["Home link"] },
  ])
    assert.throws(() => check(changes), JSON.stringify(changes));
});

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
