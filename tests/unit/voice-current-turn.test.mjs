import assert from "node:assert/strict";
import test from "node:test";
import { createVoiceLatencyTracker } from "../../src/lib/voice/voice-latency.mjs";

test("the timing display isolates the current turn and separates recorded and generated speech", () => {
  let now = 1300;
  const tracker = createVoiceLatencyTracker({ now: () => now });
  tracker.speechHeard({ lastSpeechAt: 1000, committedAt: 1200 });
  tracker.speechEnded();
  tracker.label("starter");
  tracker.stage("opening");
  tracker.audible({ substantive: true });
  assert.equal(tracker.currentTurn().continuationScheduled, undefined);
  now = 1800;
  tracker.stage("continuationScheduled", 500);
  assert.deepEqual(tracker.currentTurn(), {
    endpoint: 200,
    kind: "starter",
    opening: 300,
    firstFeedback: 300,
    firstSubstantive: 300,
    continuationScheduled: 1300,
  });
  tracker.speechEnded();
  assert.deepEqual(tracker.currentTurn(), {});
});
