import assert from "node:assert/strict";
import test from "node:test";
import { waitForFontProvider } from "../../scripts/public-qa/android-ready.mjs";
import { appleControlTap } from "../../scripts/public-qa/apple-magnify.mjs";
import { skipSelector } from "../../scripts/public-qa/native-browser.mjs";

function emulator(pid) {
  let elapsed = 0;
  const now = () => elapsed;
  const advance = async (ms) => {
    elapsed += ms;
  };
  return { now, start: () => waitForFontProvider(() => pid(elapsed), now, advance) };
}

test("Chrome startup waits through late Play Services replacement after boot", async () => {
  const device = emulator((time) => (time < 156000 ? "594" : "891"));
  assert.equal(await device.start(), "891");
  assert.equal(device.now(), 336000);
});

test("a missing or ambiguous provider invalidates prior stability even if its PID returns", async () => {
  for (const value of ["", "0", "45 46"]) {
    const device = emulator((time) => (time === 120000 ? value : "45"));
    assert.equal(await device.start(), "45");
    assert.equal(device.now(), 303000);
  }
});

test("an unstable provider or a failed emulator transport cannot start page checks", async () => {
  const device = emulator((time) => String(time + 1));
  await assert.rejects(device.start(), /did not stabilize/);
  assert.equal(device.now(), 360000);
  const disconnected = emulator(() => {
    throw Error("device offline");
  });
  await assert.rejects(disconnected.start(), /device offline/);
  assert.equal(disconnected.now(), 0);
});

for (const [target, pointer] of [
  ["Mac", "mouse"],
  ["iPhone", "touch"],
  ["iPad", "touch"],
]) {
  test(
    target + " targets the named Safari control once and requires matching pointer evidence",
    async () => {
      for (const [selector, operation] of [
        [skipSelector, "skip"],
        ["details.pricing-detailed-comparison > summary", "compare"],
      ]) {
        const calls = [];
        const ui = { tap: async (...args) => calls.push(args) };
        const events = ["pointerdown", "click"].map((type) => ({
          type,
          trusted: true,
          onTarget: true,
          pointer,
        }));
        const evaluate = async (fn, arg) => {
          if (arg === undefined) return events;
          assert.equal(arg, selector);
          if (fn.name === "point") return { x: 57, y: 611, reachable: true, hit: "a" };
        };
        const receipt = await appleControlTap(target, evaluate, ui, selector);
        assert.deepEqual(receipt.events, events);
        assert.deepEqual(calls, [[operation]]);
        events[0].pointer = pointer === "mouse" ? "touch" : "mouse";
        await assert.rejects(appleControlTap(target, evaluate, ui, selector), /No trusted tap/);
        assert.deepEqual(calls, [[operation], [operation]]);
      }
    },
  );
}

test("Safari never sends a gesture for an unknown or obscured control", async () => {
  const ui = { tap: assert.fail };
  await assert.rejects(appleControlTap("Mac", assert.fail, ui, "a"), /Unknown Safari/);
  await assert.rejects(
    appleControlTap(
      "Mac",
      async () => ({ x: 57, y: 611, reachable: false, hit: "div" }),
      ui,
      skipSelector,
    ),
    /Obstructed/,
  );
});
