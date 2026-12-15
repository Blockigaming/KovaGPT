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
  PUBLIC_THINKING_AUTH_KEY,
  PUBLIC_THINKING_AUTH_MAX_AGE_MS,
  preparePublicThinkingAuthLaunch,
  consumePublicThinkingAuthLaunch,
  isPublicThinkingAuthReturn,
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

const nonce = "12345678-1234-4123-8123-123456789abc";
const secondNonce = "abcdefab-1234-4123-8123-123456789abc";
const thinkingRequest = {
  prompt: "Compare these two approaches.",
  modelId: "kova-argon-4.6",
  modeId: "thinking",
};

test("explicit guest Thinking launch survives redirect and becomes a one-use account handoff", () => {
  const storage = makeStorage();
  const now = Date.now();
  const destination = preparePublicThinkingAuthLaunch(storage, thinkingRequest, nonce, now);
  assert.equal(destination, `/features/reasoning?public_launch=${nonce}`);
  assert.ok(!destination.includes(thinkingRequest.prompt));
  assert.equal(consumePublicThinkingAuthLaunch(storage, destination, null, now), null);
  assert.equal(
    consumePublicThinkingAuthLaunch(
      storage,
      `/features/reasoning?public_launch=${secondNonce}`,
      "alice",
      now,
    ),
    null,
  );
  const launch = consumePublicThinkingAuthLaunch(storage, destination, "alice", now);
  assert.deepEqual(launch, thinkingRequest);
  assert.equal(consumePublicThinkingAuthLaunch(storage, destination, "alice", now), null);
  assert.equal(writePublicModelLaunch(storage, "alice", launch, "free").ok, true);
  assert.equal(consumePublicModelLaunch(storage, "bob"), null);
  assert.deepEqual(consumePublicModelLaunch(storage, "alice").value, thinkingRequest);
  assert.equal(consumePublicModelLaunch(storage, "alice"), null);
});

test("Thinking intents reject stale, unrelated, malformed and unauthorized launch paths", () => {
  const storage = makeStorage();
  const now = Date.now();
  for (const candidate of [
    "https://example.com/features/reasoning?public_launch=" + nonce,
    "/features/reasoning?public_launch=" + nonce + "&extra=1",
    "/features/reasoning?public_launch=wrong",
    "/modes?public_launch=" + nonce,
    "/features/reasoning?public_launch=" + nonce + "#fragment",
  ])
    assert.equal(isPublicThinkingAuthReturn(candidate), false);
  assert.equal(preparePublicThinkingAuthLaunch(storage, thinkingRequest, "bad", now), null);
  assert.equal(
    preparePublicThinkingAuthLaunch(
      storage,
      { ...thinkingRequest, tool: "web_search" },
      nonce,
      now,
    ),
    null,
  );
  assert.equal(preparePublicThinkingAuthLaunch(null, thinkingRequest, nonce, now), null);
  const destination = preparePublicThinkingAuthLaunch(
    storage,
    { ...thinkingRequest, modeId: "ultra" },
    nonce,
    now,
  );
  const launch = consumePublicThinkingAuthLaunch(storage, destination, "alice", now);
  assert.equal(publicModelLaunchAllowed(launch, "free"), false);
  assert.equal(writePublicModelLaunch(storage, "alice", launch, "free").ok, false);
  const expired = preparePublicThinkingAuthLaunch(storage, thinkingRequest, nonce, now);
  assert.equal(
    consumePublicThinkingAuthLaunch(
      storage,
      expired,
      "alice",
      now + PUBLIC_THINKING_AUTH_MAX_AGE_MS + 1,
    ),
    null,
  );
  assert.equal(storage.getItem(principalScopedStorageKey(PUBLIC_THINKING_AUTH_KEY, null)), null);
});
