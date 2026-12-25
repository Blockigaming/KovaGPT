import assert from "node:assert/strict";
import test from "node:test";
import { RESPONSE_STARTERS, matchResponseStarter } from "../../src/lib/voice/response-starters.mjs";
import { ACK_RECORDING_PLAN, VOICE_RECORDING_PLAN } from "../../src/lib/voice/acknowledgments.mjs";

test("preserve 100 waits and add 50 distinct exact answer openings", () => {
  assert.equal(ACK_RECORDING_PLAN.length, 100);
  assert.equal(RESPONSE_STARTERS.length, 50);
  assert.equal(VOICE_RECORDING_PLAN.length, 150);
  assert.equal(new Set(VOICE_RECORDING_PLAN.map((entry) => entry.id)).size, 150);
  assert.equal(new Set(VOICE_RECORDING_PLAN.map((entry) => entry.text)).size, 150);
  for (const entry of RESPONSE_STARTERS) {
    assert.deepEqual(matchResponseStarter(entry.text + " American history is complex."), {
      entry,
      remainder: "American history is complex.",
    });
    assert.equal(matchResponseStarter(entry.text), null);
    assert.equal(matchResponseStarter("Before " + entry.text + " something else happens."), null);
  }
  assert.equal(matchResponseStarter("According to an unnamed source, this is true."), null);
});
