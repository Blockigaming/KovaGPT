import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { ACK_VARIANTS } from "../../src/lib/voice/acknowledgments.mjs";

function preview(...args) {
  return spawnSync(process.execPath, ["scripts/generate-voice-acks.mjs", ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      ELEVENLABS_API_KEY: "",
      KOVA_ACK_TTS_MODEL: "eleven_flash_v2_5",
      KOVA_VOICE_DEFAULT_ID: "jessica",
      KOVA_VOICE_CATALOG: JSON.stringify([
        {
          id: "jessica",
          label: "Jessica",
          providerVoiceId: "fixture-voice-never-live",
          allowedPlans: ["free", "plus", "pro"],
        },
      ]),
    },
  });
}

test("a bounded preview covers every acknowledgment category without any provider key", () => {
  const result = preview("--voice=jessica", "--limit=9");
  assert.equal(result.status, 0, result.stderr);
  const plan = JSON.parse(result.stdout);
  assert.equal(plan.generate, false);
  assert.equal(plan.provider, "elevenlabs");
  assert.equal(plan.clipsToGenerate, 9);
  assert.equal(plan.remainingClips, Object.values(ACK_VARIANTS).flat().length - 9);
  assert.equal(
    plan.characters,
    Object.values(ACK_VARIANTS)
      .flatMap((group) => group.slice(0, 3))
      .reduce((sum, entry) => sum + entry.text.length, 0),
  );
});

test("invalid batch limits and unknown voices fail closed before provider access", () => {
  for (const args of [
    ["--limit=0"],
    ["--limit=1001"],
    ["--limit=1.5"],
    ["--voice=missing"],
    ["--voice=jessica", "--voice=jessica"],
  ]) {
    assert.notEqual(preview(...args).status, 0);
  }
});
