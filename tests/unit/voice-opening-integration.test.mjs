import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import {
  createAckCache,
  createAcknowledgmentPolicy,
} from "../../src/lib/voice/acknowledgments.mjs";
import { createVoiceLatencyTracker } from "../../src/lib/voice/voice-latency.mjs";
import { chatRequestHeaders } from "../../src/lib/chat-summary-snapshot.mjs";
import { RESPONSE_STARTERS } from "../../src/lib/voice/response-starters.mjs";

const clipBytes = new Uint8Array(4000).fill(3);
const starterMeta = (entry) => ({
  provider: "elevenlabs",
  text: entry.text,
  modelId: "eleven_flash_v2_5",
  bytes: clipBytes.byteLength,
  sha256: createHash("sha256").update(clipBytes).digest("hex"),
  voiceFingerprint: "b".repeat(64),
  durationMs: 800,
});

test("only verified recordings of an opening count, and prefetch fetches only those", async () => {
  const [recorded, missing] = RESPONSE_STARTERS;
  const urls = [];
  const cache = createAckCache({
    useManifest: true,
    fetchImpl: async (url) => {
      urls.push(url);
      if (url.endsWith("/manifest.json"))
        return Response.json({
          voiceId: "jessica",
          clips: { [recorded.id]: starterMeta(recorded) },
        });
      return new Response(clipBytes, { headers: { "Content-Type": "audio/mpeg" } });
    },
  });
  assert.equal(cache.hasStarter("jessica", recorded), false, "unknown until the manifest is read");
  await cache.warm("jessica");
  assert.equal(cache.hasStarter("jessica", recorded), true);
  assert.equal(cache.hasStarter("jessica", missing), false);
  assert.equal(cache.hasStarter("jessica", { id: recorded.id, text: "Something else," }), false);
  const warming = cache.prefetchStarters("jessica", RESPONSE_STARTERS);
  assert.equal(cache.starterReady("jessica", recorded), false, "pending clips cannot delay a turn");
  await warming;
  assert.equal(cache.starterReady("jessica", recorded), true);
  assert.equal(cache.starterReady("jessica", missing), false);
  const starterUrls = urls.filter((url) => url.includes("/starter-"));
  assert.deepEqual(starterUrls, [`/voice-acks/jessica/${recorded.id}.mp3`]);
  const clip = await cache.getStarter("jessica", recorded);
  assert.equal(clip.durationMs, 800);
  assert.equal(urls.filter((url) => url.includes("/starter-")).length, 1, "downloaded once");
});

test("a recording whose bytes do not match its manifest is never played", async () => {
  const [entry] = RESPONSE_STARTERS;
  const cache = createAckCache({
    useManifest: true,
    fetchImpl: async (url) =>
      url.endsWith("/manifest.json")
        ? Response.json({ voiceId: "jessica", clips: { [entry.id]: starterMeta(entry) } })
        : new Response(new Uint8Array(4000).fill(4), { headers: { "Content-Type": "audio/mpeg" } }),
  });
  await cache.warm("jessica");
  assert.equal(await cache.getStarter("jessica", entry), null);
  assert.equal(cache.starterReady("jessica", entry), false);
});

test("a suppressed turn never plays a waiting clip", () => {
  const policy = createAcknowledgmentPolicy();
  policy.suppress();
  policy.reason("search");
  assert.equal(policy.due(), null);
});

test("latency is summarized per question type", () => {
  let clock = 0;
  const tracker = createVoiceLatencyTracker({ now: () => clock });
  for (const [kind, ms] of [
    ["direct", 300],
    ["direct", 400],
    ["starter", 200],
  ]) {
    tracker.speechEnded();
    tracker.label(kind);
    clock += ms;
    tracker.audible({ substantive: true });
    tracker.measure("openingGap", 15);
  }
  assert.equal(tracker.summary("direct").firstSubstantive.p50, 300);
  assert.equal(tracker.summary("direct").firstSubstantive.count, 2);
  assert.equal(tracker.summary("starter").firstSubstantive.p50, 200);
  assert.equal(tracker.summary().firstSubstantive.count, 3);
  assert.equal(tracker.summary().openingGap.p50, 15);
});

test("the chat request names a planned opening only when it is a real opening id", () => {
  const base = chatRequestHeaders("r", "m");
  assert.equal(base["X-Kova-Voice-Opening"], undefined);
  assert.equal(
    chatRequestHeaders("r", "m", { openingId: "starter-07" })["X-Kova-Voice-Opening"],
    "starter-07",
  );
  assert.equal(
    chatRequestHeaders("r", "m", { openingId: "starter-07\r\nX-Evil: 1" })["X-Kova-Voice-Opening"],
    undefined,
  );
});

test("changing tier or provider prevents stale starter downloads, prompts and reuse", async () => {
  const entry = RESPONSE_STARTERS[0],
    voiceId = "jessica",
    fingerprint = "b".repeat(64);
  let requests = 0;
  const cache = createAckCache({
    useManifest: true,
    fetchImpl: async (url) => {
      if (url.endsWith("manifest.json"))
        return Response.json({ voiceId, clips: { [entry.id]: starterMeta(entry) } });
      if (url.includes("/starter-")) requests++;
      return new Response(clipBytes, { headers: { "Content-Type": "audio/mpeg" } });
    },
  });
  await cache.warm(voiceId);
  for (const modelId of ["eleven_v4", "eleven_v4_turbo"]) {
    cache.server({ voiceId, modelId, fingerprint });
    await cache.prefetchStarters(voiceId, [entry]);
    assert.equal(cache.hasStarter(voiceId, entry), false);
    assert.equal(await cache.getStarter(voiceId, entry), null);
    assert.equal(requests, 0);
  }
  cache.server({ voiceId, modelId: "eleven_flash_v2_5", fingerprint });
  assert.ok(await cache.getStarter(voiceId, entry));
  cache.server({ voiceId, modelId: "eleven_flash_v2_5", fingerprint: "a".repeat(64) });
  assert.equal(await cache.getStarter(voiceId, entry), null);
  assert.equal(cache.starterReady(voiceId, entry), false);
  assert.equal(requests, 1);
});

test("shared voices read independent v4 and Turbo banks after a change of plan", async () => {
  const entry = RESPONSE_STARTERS[0],
    voiceId = "jessica",
    fingerprint = "b".repeat(64),
    downloads = [];
  const cache = createAckCache({
    useManifest: true,
    fetchImpl: async (url) => {
      const modelId = url.split("/")[2];
      if (url.endsWith("manifest.json"))
        return Response.json({
          voiceId,
          clips: { [entry.id]: { ...starterMeta(entry), modelId } },
        });
      if (url.includes("/starter-")) downloads.push(url);
      return new Response(clipBytes, { headers: { "Content-Type": "audio/mpeg" } });
    },
  });
  for (const modelId of ["eleven_v4", "eleven_v4_turbo", "eleven_v4"]) {
    cache.server({ voiceId, modelId, fingerprint });
    await cache.warm(voiceId);
    assert.equal(cache.hasStarter(voiceId, entry), true);
    assert.equal((await cache.getStarter(voiceId, entry)).modelId, modelId);
  }
  assert.deepEqual(
    downloads,
    ["eleven_v4", "eleven_v4_turbo"].map(
      (m) => "/voice-openings/" + m + "/" + voiceId + "/" + entry.id + ".mp3",
    ),
  );
});
