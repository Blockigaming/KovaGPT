import test from "node:test";
import assert from "node:assert/strict";
import { CONSUMER_MODELS } from "../../src/lib/consumer-model-selection.mjs";
import { MODE_IDS_BY_TIER } from "../../src/lib/mode-entitlements.mjs";
import { principalScopedStorageKey } from "../../src/lib/principal-browser-storage.mjs";
import {
  PUBLIC_MODEL_LAUNCH_KEY,
  parsePublicModelLaunch,
  publicModelLaunchAllowed,
  writePublicModelLaunch,
  consumePublicModelLaunch,
} from "../../src/lib/public-model-launch.mjs";
const makeStorage = () => {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
};
const request = { prompt: "Plan an example.", modelId: "kova-xenon-6.1", modeId: "ultra" };
test("all seven product IDs and six configurations follow the existing plan contract", () => {
  assert.equal(CONSUMER_MODELS.length, 7);
  const counts = { free: 0, plus: 0, pro: 0 };
  for (const model of CONSUMER_MODELS)
    for (const modeId of MODE_IDS_BY_TIER.pro)
      for (const tier of Object.keys(counts)) {
        const launch = { ...request, modelId: model.id, modeId };
        assert.deepEqual(parsePublicModelLaunch(launch), launch);
        counts[tier] += Number(publicModelLaunchAllowed(launch, tier));
      }
  assert.deepEqual(counts, { free: 2, plus: 35, pro: 42 });
});
test("passes exact text and selection once, only to the same signed-in account", () => {
  const storage = makeStorage();
  const launch = { ...request, prompt: "  A & B?\nEmoji: \ud83d\ude80  " };
  assert.equal(writePublicModelLaunch(storage, "alice", launch, "pro").ok, true);
  assert.equal(consumePublicModelLaunch(storage, "bob"), null);
  assert.deepEqual(consumePublicModelLaunch(storage, "alice").value, {
    ...launch,
    prompt: launch.prompt.trim(),
  });
  assert.equal(consumePublicModelLaunch(storage, "alice"), null);
});
test("rejects blank, unknown, legacy, overlong, unauthorized and signed-out requests", () => {
  const storage = makeStorage();
  for (const change of [
    { prompt: " " },
    { modelId: "unknown" },
    { modeId: "medium" },
    { prompt: "a".repeat(8001) },
  ])
    assert.equal(parsePublicModelLaunch({ ...request, ...change }), null);
  assert.equal(writePublicModelLaunch(storage, null, request, "pro").ok, false);
  assert.equal(writePublicModelLaunch(storage, "alice", request, "plus").ok, false);
  assert.equal(writePublicModelLaunch(storage, "alice", request, "free").ok, false);
  assert.equal(writePublicModelLaunch(null, "alice", request, "pro").ok, false);
});
test("expired and tampered envelopes do not replay", () => {
  const storage = makeStorage();
  assert.equal(writePublicModelLaunch(storage, "alice", request, "pro").ok, true);
  assert.equal(
    consumePublicModelLaunch(storage, "alice", { now: Date.now() + 6 * 60 * 1000 }),
    null,
  );
  assert.equal(consumePublicModelLaunch(storage, "alice"), null);
  storage.setItem(principalScopedStorageKey(PUBLIC_MODEL_LAUNCH_KEY, "alice"), "not valid json");
  assert.equal(consumePublicModelLaunch(storage, "alice"), null);
});
