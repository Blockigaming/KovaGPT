import test from "node:test";
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { linkSyncSignals } from "../../src/lib/sync-signals.mjs";

for (const native of [true, false]) {
  test(`sync cancellation preserves the first reason ${native ? "with" : "without"} AbortSignal.any`, (t) => {
    if (!native) {
      const original = Object.getOwnPropertyDescriptor(AbortSignal, "any");
      Object.defineProperty(AbortSignal, "any", { value: undefined });
      t.after(() => Object.defineProperty(AbortSignal, "any", original));
    }
    for (const early of [true, false])
      for (const index of [0, 1]) {
        const sources = [new AbortController(), new AbortController()];
        const reason = new Error(index === 0 ? "owner left" : "writer released");
        if (early) sources[index].abort(reason);
        const linked = linkSyncSignals(sources[0].signal, sources[1].signal);
        assert.equal(linked.signal.aborted, early);
        if (!early) sources[index].abort(reason);
        assert.equal(linked.signal.aborted, true);
        assert.equal(sources[1 - index].signal.aborted, false);
        sources[1 - index].abort(new Error("later"));
        assert.equal(linked.signal.reason, reason);
        for (const { signal } of sources)
          assert.equal(getEventListeners(signal, "abort").length, 0);
      }
    const owner = new AbortController();
    for (let index = 0; index < 25; index++) {
      const commit = new AbortController();
      const completed = linkSyncSignals(owner.signal, commit.signal);
      completed.dispose();
      assert.equal(getEventListeners(owner.signal, "abort").length, 0);
      assert.equal(getEventListeners(commit.signal, "abort").length, 0);
      assert.equal(completed.signal.aborted, false);
    }
  });
}
