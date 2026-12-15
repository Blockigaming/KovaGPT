import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { ACK_VARIANTS, ACK_RECORDING_PLAN } from "../../src/lib/voice/acknowledgments.mjs";
import { VOICE_IDS_BY_PLAN } from "../../src/lib/voice/catalog.server.mjs";

function previewWithCatalog(catalog, ...args) {
  return spawnSync(process.execPath, ["scripts/generate-voice-acks.mjs", ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      ELEVENLABS_API_KEY: "",
      KOVA_ACK_TTS_MODEL: "eleven_flash_v2_5",
      KOVA_VOICE_DEFAULT_ID: "jessica",
      KOVA_VOICE_CATALOG: JSON.stringify(catalog),
    },
  });
}

function preview(...args) {
  return previewWithCatalog(
    [
      {
        id: "jessica",
        label: "Jessica",
        providerVoiceId: "fixture-voice-never-live",
        allowedPlans: ["free", "plus", "pro"],
      },
    ],
    ...args,
  );
}

test("a bounded preview covers every acknowledgment category without any provider key", () => {
  const result = preview("--voice=jessica", "--limit=9");
  assert.equal(result.status, 0, result.stderr);
  const plan = JSON.parse(result.stdout);
  assert.equal(plan.generate, false);
  assert.equal(plan.provider, "elevenlabs");
  assert.equal(plan.clipsToGenerate, 9);
  assert.equal(plan.remainingClips, ACK_RECORDING_PLAN.length - 9);
  assert.equal(plan.targetClips, 100);
  assert.equal(
    plan.characters,
    Object.values(ACK_VARIANTS)
      .flatMap((group) => group.slice(0, 3))
      .reduce((sum, entry) => sum + entry.text.length, 0),
  );
});

test("the full recording bank is exactly 100 distinct contextual phrases per voice", () => {
  assert.equal(ACK_RECORDING_PLAN.length, 100);
  assert.equal(new Set(ACK_RECORDING_PLAN.map((entry) => entry.id)).size, 100);
  assert.equal(new Set(ACK_RECORDING_PLAN.map((entry) => entry.text)).size, 100);
  const selected = new Set(ACK_RECORDING_PLAN.map((entry) => entry.id));
  assert.deepEqual(
    Object.values(ACK_VARIANTS).map(
      (group) => group.filter((entry) => selected.has(entry.id)).length,
    ),
    [34, 33, 33],
  );
  const result = preview("--voice=jessica");
  assert.equal(result.status, 0, result.stderr);
  const plan = JSON.parse(result.stdout);
  assert.equal(plan.clipsPerVoice, 100);
  assert.equal(plan.clipsToGenerate, 100);
  assert.equal(plan.remainingClips, 0);
});

test("tier previews enumerate 500, 1500 and all account recordings without synthesis", () => {
  const catalog = [...VOICE_IDS_BY_PLAN.plus, "extra-voice"].map((id) => ({
    id,
    label: id,
    providerVoiceId: "fixture-never-live-" + id,
    allowedPlans: ["free", "plus", "pro"],
  }));
  for (const [tier, count] of [
    ["free", 5],
    ["plus", 15],
    ["pro", 16],
  ]) {
    const result = previewWithCatalog(catalog, "--plan=" + tier);
    assert.equal(result.status, 0, result.stderr);
    const plan = JSON.parse(result.stdout);
    assert.equal(plan.generate, false);
    assert.equal(plan.targetClips, count * 100);
    assert.equal(plan.clipsToGenerate, count * 100);
    assert.equal(plan.characters, count * 2557);
  }
});

test("invalid batch limits and unknown voices fail closed before provider access", () => {
  for (const args of [
    ["--limit=0"],
    ["--limit=1001"],
    ["--limit=1.5"],
    ["--voice=missing"],
    ["--plan=free", "--voice=jessica"],
    ["--plan=free"],
    ["--plan=plus"],
    ["--plan=pro"],
    ["--plan=invalid"],
    ["--plan=plus", "--plan=pro"],
    ["--verify", "--generate"],
    ["--catalog-file="],
    ["--voice=jessica", "--voice=jessica"],
  ]) {
    assert.notEqual(preview(...args).status, 0);
  }
});
