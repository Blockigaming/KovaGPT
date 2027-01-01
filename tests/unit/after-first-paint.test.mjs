import assert from "node:assert/strict";
import test from "node:test";
import { afterFirstPaint } from "../../src/lib/after-first-paint.mjs";

function mockBrowser() {
  let id = 0;
  const frames = new Map();
  const timers = new Map();
  return {
    requestAnimationFrame(fn) {
      frames.set(++id, fn);
      return id;
    },
    cancelAnimationFrame: (key) => frames.delete(key),
    setTimeout(fn, ms) {
      assert.equal(ms, 250);
      timers.set(++id, fn);
      return id;
    },
    clearTimeout: (key) => timers.delete(key),
    frame() {
      for (const [key, fn] of [...frames]) {
        frames.delete(key);
        fn();
      }
    },
    timeout() {
      for (const [key, fn] of [...timers]) {
        timers.delete(key);
        fn();
      }
    },
  };
}

test("secondary startup waits for a paint opportunity and runs exactly once", () => {
  const host = mockBrowser();
  let calls = 0;
  afterFirstPaint(host, () => calls++);
  assert.equal(calls, 0);
  host.frame();
  assert.equal(calls, 0);
  host.frame();
  host.timeout();
  host.frame();
  assert.equal(calls, 1);
});

test("throttled frames have a bounded fallback", () => {
  const host = mockBrowser();
  let calls = 0;
  afterFirstPaint(host, () => calls++);
  host.timeout();
  host.frame();
  host.frame();
  assert.equal(calls, 1);
});

test("unmount or principal change cancels pending startup", () => {
  const host = mockBrowser();
  let calls = 0;
  const cancel = afterFirstPaint(host, () => calls++);
  host.frame();
  cancel();
  host.frame();
  host.timeout();
  assert.equal(calls, 0);
});
