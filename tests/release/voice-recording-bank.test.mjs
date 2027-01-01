import assert from "node:assert/strict";
import test from "node:test";
import { verifyRecordingBank } from "../../scripts/voice/verify-recording-bank.mjs";

// This gate is intentionally not satisfied by the nine legacy clips or by the
// phrase catalog alone. The release must include every recorded voice bank.
test("every published voice bank has 150 complete recordings with matching provenance", async () => {
  const report = await verifyRecordingBank();
  assert.equal(report.voices, 38);
  assert.equal(report.clipsPerVoice, 150);
  assert.equal(report.clips, report.voices * 150);
});
