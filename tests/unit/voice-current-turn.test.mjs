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

test("only a measured microphone endpoint and decoded generated onset count toward latency", () => {
  let now = 500;
  const tracker = createVoiceLatencyTracker({ now: () => now });
  for (const lastSpeechAt of [null, NaN, 550, -10500]) {
    tracker.speechHeard({ lastSpeechAt, committedAt: 500 });
    tracker.speechEnded();
    tracker.generated(5, "eleven_v4_turbo");
    assert.equal(tracker.currentTurn().firstGenerated, undefined);
  }
  tracker.speechHeard({ lastSpeechAt: 330, committedAt: 490 });
  tracker.speechEnded();
  tracker.label("starter");
  tracker.stage("opening");
  tracker.audible({ substantive: true });
  tracker.stage("firstAudioBytes");
  tracker.stage("firstGenerated", 5);
  tracker.measure("firstGenerated", 5);
  tracker.generated(NaN, "eleven_v4_turbo");
  tracker.generated(-1, "eleven_v4_turbo");
  assert.equal(tracker.summary().firstGenerated.count, 0);
  now = 650;
  tracker.generated(520, "eleven_v4_turbo");
  tracker.generated(3, "eleven_v4");
  assert.equal(tracker.currentTurn().firstGenerated, 840);
  assert.equal(tracker.currentTurn().speechModel, "eleven_v4_turbo");
  assert.deepEqual(tracker.summary("starter").firstGenerated, { count: 1, p50: 840, p95: 840 });
  tracker.resetTurn();
  assert.deepEqual(tracker.currentTurn(), {});
  assert.equal(tracker.summary().firstGenerated.count, 1);
  tracker.speechHeard({ lastSpeechAt: 580, committedAt: 600 });
  tracker.speechEnded();
  tracker.generated(0, "unrecognized-server-header");
  assert.equal(tracker.currentTurn().speechModel, undefined);
  assert.equal(tracker.currentTurn().firstGenerated, 70);
  assert.ok(!JSON.stringify(tracker.records()).includes("unrecognized-server-header"));
});
