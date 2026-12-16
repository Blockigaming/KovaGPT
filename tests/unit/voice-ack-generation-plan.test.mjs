import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import {
  ACK_VARIANTS,
  ACK_RECORDING_PLAN,
  VOICE_RECORDING_PLAN,
} from "../../src/lib/voice/acknowledgments.mjs";
import { RESPONSE_STARTERS } from "../../src/lib/voice/response-starters.mjs";
import { VOICE_IDS_BY_PLAN } from "../../src/lib/voice/catalog.server.mjs";

function previewWithCatalog(catalog, ...args) {
  return previewWithOverrides(catalog, "{}", ...args);
}

function previewWithOverrides(catalog, overrides, ...args) {
  return spawnSync(process.execPath, ["scripts/generate-voice-acks.mjs", ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      ELEVENLABS_API_KEY: "",
      KOVA_ACK_TTS_MODEL: "eleven_flash_v2_5",
      KOVA_STARTER_TTS_MODEL: "eleven_flash_v2_5",
      KOVA_ACK_MODEL_OVERRIDES: overrides,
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
  assert.equal(plan.remainingClips, VOICE_RECORDING_PLAN.length - 9);
  assert.equal(plan.targetClips, 150);
  assert.equal(
    plan.characters,
    Object.values(ACK_VARIANTS)
      .flatMap((group) => group.slice(0, 3))
      .reduce((sum, entry) => sum + entry.text.length, 0),
  );
});

test("reviewed per-voice models keep the default and report the exact bounded character split", () => {
  const starterCharacters = RESPONSE_STARTERS.reduce((sum, entry) => sum + entry.text.length, 0);
  const catalog = [...VOICE_IDS_BY_PLAN.plus, "hope-fixture"].map((id) => ({
    id,
    label: id,
    providerVoiceId: "fixture-never-live-" + id,
    allowedPlans: ["free", "plus", "pro"],
  }));
  const overrides = JSON.stringify({ "hope-fixture": "eleven_multilingual_v2" });
  const result = previewWithOverrides(catalog, overrides, "--plan=pro");
  assert.equal(result.status, 0, result.stderr);
  const plan = JSON.parse(result.stdout);
  assert.equal(plan.model, null);
  assert.equal(plan.defaultModel, "eleven_flash_v2_5");
  assert.equal(plan.characters, 16 * (2557 + starterCharacters));
  assert.deepEqual(plan.charactersByModel, {
    eleven_flash_v2_5: 15 * 2557 + 16 * starterCharacters,
    eleven_multilingual_v2: 2557,
  });
  assert.deepEqual(plan.voiceModels.at(-1), {
    id: "hope-fixture",
    modelId: "eleven_multilingual_v2",
  });
  assert.ok(plan.voiceModels.slice(0, -1).every((voice) => voice.modelId === "eleven_flash_v2_5"));
  const bounded = previewWithOverrides(
    catalog,
    JSON.stringify({ roger: "eleven_multilingual_v2" }),
    "--plan=plus",
    "--limit=152",
  );
  assert.equal(bounded.status, 0, bounded.stderr);
  assert.deepEqual(JSON.parse(bounded.stdout).charactersByModel, {
    eleven_flash_v2_5: 2557 + starterCharacters,
    eleven_multilingual_v2: ACK_RECORDING_PLAN[0].text.length + ACK_RECORDING_PLAN[1].text.length,
  });
});

test("unknown voices, unknown models and malformed override maps stop before generation", () => {
  const catalog = [
    {
      id: "jessica",
      label: "Jessica",
      providerVoiceId: "fixture-never-live-jessica",
      allowedPlans: ["free", "plus", "pro"],
    },
  ];
  for (const overrides of [
    "not-json",
    "null",
    "[]",
    '{"missing":"eleven_multilingual_v2"}',
    '{"jessica":"unknown_model"}',
    '{"jessica":null}',
  ]) {
    const result = previewWithOverrides(catalog, overrides, "--voice=jessica", "--generate");
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Invalid acknowledgment model overrides/);
    assert.equal(result.stdout, "");
  }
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
  assert.equal(plan.clipsPerVoice, 150);
  assert.equal(plan.clipsToGenerate, 150);
  assert.equal(plan.remainingClips, 0);
});

test("tier previews enumerate 750, 2250 and all account recordings without synthesis", () => {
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
    assert.equal(plan.targetClips, count * 150);
    assert.equal(plan.clipsToGenerate, count * 150);
    assert.equal(
      plan.characters,
      count * (2557 + RESPONSE_STARTERS.reduce((sum, entry) => sum + entry.text.length, 0)),
    );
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

test("pass 6: blank model variables count as unset, as the speech server treats them", async () => {
  const catalog = [
    {
      id: "jessica",
      label: "Jessica",
      providerVoiceId: "fixture-voice-never-live",
      allowedPlans: ["free", "plus", "pro"],
    },
  ];
  const blank = {
    ...process.env,
    ELEVENLABS_API_KEY: "",
    KOVA_ACK_TTS_MODEL: "",
    KOVA_STARTER_TTS_MODEL: "",
    KOVA_VOICE_STREAM_TTS_MODEL: "",
    KOVA_ACK_MODEL_OVERRIDES: "",
    KOVA_VOICE_DEFAULT_ID: "jessica",
    KOVA_VOICE_CATALOG: JSON.stringify(catalog),
  };
  const budget = spawnSync(
    process.execPath,
    ["scripts/generate-voice-acks.mjs", "--voice=jessica", "--limit=1"],
    { encoding: "utf8", env: blank },
  );
  assert.equal(budget.status, 0, budget.stderr);
  const plan = JSON.parse(budget.stdout);
  assert.equal(plan.defaultModel, "eleven_flash_v2_5");
  assert.equal(plan.starterModel, "eleven_flash_v2_5");

  // The history preview reads no audio, so an empty mocked history is enough.
  const { mkdtemp, rm, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const directory = await mkdtemp(join(tmpdir(), "kova-blank-env-"));
  try {
    const mock = join(directory, "mock.mjs");
    await writeFile(
      mock,
      "globalThis.fetch = async () => Response.json({ history: [], has_more: false });\n",
    );
    const recovered = spawnSync(
      process.execPath,
      ["--import", mock, join(process.cwd(), "scripts/voice/recover-from-history.mjs")],
      {
        cwd: directory,
        encoding: "utf8",
        env: { ...blank, ELEVENLABS_API_KEY: "fixture-no-real-provider-key" },
      },
    );
    assert.equal(recovered.status, 0, recovered.stderr);
    assert.equal(JSON.parse(recovered.stdout).perVoice[0].starterModel, "eleven_flash_v2_5");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
