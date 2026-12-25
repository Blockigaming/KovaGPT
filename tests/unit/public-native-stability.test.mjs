import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runNative, verifiedTap } from "../../scripts/public-qa/native-browser.mjs";

test("a moving mobile field is tapped once at the settled, unobstructed point", async () => {
  const ys = [400, 350, 306, 306];
  const calls = [];
  const events = ["pointerdown", "click"].map((type) => ({
    type,
    trusted: true,
    onTarget: true,
    pointer: "touch",
  }));
  const evaluate = async (fn) => {
    if (fn.name === "point") return { x: 21, y: ys.shift(), reachable: true, hit: "input" };
    if (fn.toString().includes("=> window.__kovaNativeTap")) return events;
  };
  const receipt = await verifiedTap(
    evaluate,
    async (point) => calls.push(point),
    "#public-sign-in-email",
  );
  assert.deepEqual(calls, [{ x: 21, y: 306, reachable: true, hit: "input" }]);
  assert.deepEqual(ys, []);
  assert.deepEqual(receipt.events, events);
});

test("a lost session preserves the failing row without sending more driver commands", async (t) => {
  const output = mkdtempSync(join(tmpdir(), "native-failure-"));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const failure = Object.assign(new Error("driver gone"), { fatalSession: true });
  let navigations = 0,
    screenshots = 0,
    closes = 0;
  const driver = {
    identity: { browser: "Safari" },
    async go() {
      if (++navigations > 1) throw failure;
    },
    async evaluate() {},
    async screenshot() {
      screenshots++;
    },
    async close() {
      closes++;
    },
  };
  await assert.rejects(runNative(driver, "Mac", "a".repeat(40), output), failure);
  const row = JSON.parse(readFileSync(join(output, "Mac.jsonl"), "utf8"));
  assert.equal(row.failure, failure.message);
  assert.ok(!row.state);
  assert.equal(navigations, 2);
  assert.equal(screenshots, 0);
  assert.equal(closes, 1);
});
