import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  createAckCache,
  createAcknowledgmentPolicy,
  ackClipUrl,
  ACK_VARIANTS,
  ACK_RECORDING_PLAN,
  classifyVoiceDelay,
} from "../../src/lib/voice/acknowledgments.mjs";
import {
  createStreamingVoicePlayback,
  parseVoiceSegment,
  predictedDelay,
} from "../../src/lib/voice/streaming-playback.mjs";
import {
  createVoiceLatencyTracker,
  percentile,
  summarizeLatency,
} from "../../src/lib/voice/voice-latency.mjs";

function harness({ clips = true, fetchImpl, afterAcknowledgment } = {}) {
  let clock = 0;
  const timers = [];
  const writes = [];
  const states = [];
  const sinkEvents = {};
  let disposed = 0;
  let ended = 0;
  const requests = [];
  const tracker = createVoiceLatencyTracker({ now: () => clock });
  const ackCache = createAckCache({
    fetchImpl: async () =>
      clips
        ? new Response(new Uint8Array(16000), { headers: { "Content-Type": "audio/mpeg" } })
        : new Response("", { status: 404 }),
  });
  const playback = createStreamingVoicePlayback({
    ownerId: "owner-1",
    voiceId: "jessica",
    ackCache,
    tracker,
    now: () => clock,
    setTimer: (fn, ms) => {
      const t = { fn, at: clock + ms, live: true };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => {
      if (t) t.live = false;
    },
    createSink: (events) => {
      Object.assign(sinkEvents, events);
      return {
        afterAcknowledgment,
        async write(bytes) {
          writes.push(bytes.byteLength);
        },
        async end() {
          writes.push("end");
        },
        dispose() {
          disposed++;
        },
      };
    },
    fetchImpl:
      fetchImpl ??
      (async (url, init) => {
        const body = JSON.parse(init.body);
        requests.push(body);
        return new Response(new Uint8Array([body.segmentIndex + 1, 0, 0]), {
          headers: { "Content-Type": "audio/mpeg" },
        });
      }),
    onState: (state, code) => states.push([state, code]),
    onEnded: () => ended++,
  });
  const advance = async (ms) => {
    clock += ms;
    for (const t of timers.filter((x) => x.live && x.at <= clock)) {
      t.live = false;
      t.fn();
    }
    for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 4));
  };
  const flush = async () => {
    for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 4));
  };
  return {
    playback,
    writes,
    states,
    sinkEvents,
    requests,
    tracker,
    advance,
    flush,
    get disposed() {
      return disposed;
    },
    get ended() {
      return ended;
    },
  };
}
const seg = (index, text = `Segment ${index}.`) => ({
  chatId: "chat-1",
  messageId: "msg-1",
  index,
  text,
  receipt: `receipt-${index}`,
});

test("an acknowledgment plays once after a real delay and is written before the reply", async () => {
  const h = harness();
  await h.ackWarm?.();
  h.playback.begin();
  h.playback.delay("search");
  await h.advance(1199);
  assert.deepEqual(h.writes, []);
  await h.advance(1);
  assert.deepEqual(h.writes, [16000]);
  h.sinkEvents.onPlaying();
  assert.equal(h.tracker.records()[0].firstFeedback, 1200);
  h.playback.segment(seg(0));
  await h.flush();
  assert.deepEqual(h.writes, [16000, 3]);
  await h.advance(5000);
  assert.equal(h.writes.filter((w) => w === 16000).length, 1);
});

test("no acknowledgment when the reply arrives before the delay, and the real audio is substantive feedback", async () => {
  const h = harness();
  h.playback.begin();
  await h.advance(300);
  h.playback.segment(seg(0));
  await h.flush();
  await h.advance(1500);
  await h.advance(2000);
  assert.deepEqual(h.writes, [3]);
  h.sinkEvents.onPlaying();
  const r = h.tracker.records();
  assert.deepEqual(
    r.map((x) => Object.keys(x)[0]),
    ["firstSegment", "firstAudioBytes", "firstFeedback", "firstSubstantive"],
  );
  assert.equal(r[0].firstSegment, 300);
});

test("search is the most specific reason; reasoning never downgrades it; no repeat per turn", () => {
  const p = createAcknowledgmentPolicy();
  p.reason("reasoning");
  p.reason("search");
  p.reason("reasoning");
  assert.equal(p.due(), "search");
  assert.equal(p.due(), null);
  const q = createAcknowledgmentPolicy();
  q.realSpeechStarted();
  assert.equal(q.due(), null);
  assert.equal(ackClipUrl("jessica", "search"), "/voice-acks/jessica/check.mp3");
  assert.equal(ackClipUrl("../x", "search"), null);
});

test("missing clips are skipped silently and the reply still plays", async () => {
  const h = harness({ clips: false });
  h.playback.begin();
  await h.advance(1700);
  assert.deepEqual(h.writes, []);
  h.playback.segment(seg(0));
  await h.flush();
  assert.deepEqual(h.writes, [3]);
});

test("segments are fetched in parallel (max 3) but written in order, then the sink ends", async () => {
  const resolvers = [];
  const h = harness({
    fetchImpl: (url, init) =>
      new Promise((resolve) => {
        const body = JSON.parse(init.body);
        resolvers[body.segmentIndex] = () =>
          resolve(
            new Response(new Uint8Array([body.segmentIndex + 1, 0, 0]), {
              headers: { "Content-Type": "audio/mpeg" },
            }),
          );
      }),
  });
  h.playback.begin();
  for (let i = 0; i < 5; i++) h.playback.segment(seg(i));
  await h.flush();
  assert.equal(resolvers.filter(Boolean).length, 3);
  resolvers[2]();
  resolvers[1]();
  await h.flush();
  assert.deepEqual(h.writes, []);
  resolvers[0]();
  await h.flush();
  assert.deepEqual(h.writes, [3, 3, 3]);
  resolvers[3]();
  resolvers[4]();
  assert.equal(h.playback.finish(), true);
  await h.flush();
  assert.deepEqual(h.writes, [3, 3, 3, 3, 3, "end"]);
});

test("each request carries the exact signed segment and a matching digest, never the receipt in a header", async () => {
  const h = harness();
  h.playback.begin();
  h.playback.segment(seg(0, "Hello there, friend."));
  await h.flush();
  const [r] = h.requests;
  assert.equal(r.mode, "live-segment");
  assert.equal(r.segmentReceipt, "receipt-0");
  assert.equal(r.text, "Hello there, friend.");
  assert.match(r.contentSha256, /^[a-f0-9]{64}$/u);
  assert.deepEqual(Object.keys(r).sort(), [
    "chatId",
    "contentSha256",
    "messageId",
    "mode",
    "ownerId",
    "segmentIndex",
    "segmentReceipt",
    "text",
    "voiceId",
  ]);
});

test("a signed segment with a valid server digest dispatches immediately without a WebCrypto round trip", async (t) => {
  const text = "Here's the answer.";
  const contentSha256 = createHash("sha256").update(text).digest("hex");
  const delta = { ...seg(0, text), kind: "voice_segment", receipt: "a." + "b".repeat(43) };
  const digest = t.mock.method(crypto.subtle, "digest");
  const h = harness();
  h.playback.begin();
  const segment = parseVoiceSegment({ ...delta, contentSha256 });
  assert.equal(segment.contentSha256, contentSha256);
  h.playback.segment(segment);
  assert.equal(digest.mock.callCount(), 0);
  assert.equal(h.requests.length, 1, "fetch started in the segment callback");
  assert.equal(h.requests[0].contentSha256, contentSha256);
  assert.equal(h.requests[0].segmentReceipt, delta.receipt);
  assert.equal(await h.playback.waitForFirstAudio(), true);
  h.playback.stop();
  for (const supplied of [
    undefined,
    "abc",
    "0".repeat(65),
    contentSha256.toUpperCase(),
    [contentSha256],
  ]) {
    const legacy = parseVoiceSegment({ ...delta, contentSha256: supplied });
    assert.equal(Object.hasOwn(legacy, "contentSha256"), false);
    h.playback.begin();
    h.playback.segment(legacy);
    assert.equal(await h.playback.waitForFirstAudio(), true);
    assert.equal(h.requests.at(-1).contentSha256, contentSha256);
    h.playback.stop();
  }
  assert.equal(digest.mock.callCount(), 5);
});

test("a denied segment surfaces its code and silences everything", async () => {
  const h = harness({
    fetchImpl: async () => new Response(JSON.stringify({ error: "x" }), { status: 429 }),
  });
  h.playback.begin();
  h.playback.segment(seg(0));
  await h.flush();
  assert.deepEqual(h.states.at(-1), ["error", "speech_limit_reached"]);
  assert.equal(h.disposed >= 1, true);
  assert.equal(h.playback.active, false);
});

test("interrupting stops playback immediately and records interruption latency", async () => {
  const h = harness();
  h.playback.begin();
  h.playback.segment(seg(0));
  await h.flush();
  h.playback.interrupt();
  assert.equal(h.playback.active, false);
  assert.ok(h.disposed >= 1);
  const interrupt = h.tracker.records().find((x) => "interrupt" in x);
  assert.ok(interrupt && interrupt.interrupt >= 0);
  h.playback.segment(seg(1));
  await h.flush();
  assert.equal(h.writes.includes("end"), false);
});

test("natural end calls onEnded once so listening can resume; no segments means fall back", async () => {
  const h = harness();
  h.playback.begin();
  h.playback.segment(seg(0));
  h.playback.finish();
  await h.flush();
  h.sinkEvents.onEnded();
  assert.equal(h.ended, 1);
  const empty = harness();
  empty.playback.begin();
  assert.equal(empty.playback.finish(), false);
});

test("percentiles use nearest rank and ignore missing values", () => {
  assert.equal(percentile([], 50), null);
  assert.equal(percentile([10, 20, 30, 40], 50), 20);
  assert.equal(percentile([10, 20, 30, 40], 95), 40);
  const s = summarizeLatency([{ firstFeedback: 500 }, { firstFeedback: 700 }, { interrupt: 12 }]);
  assert.deepEqual(s.firstFeedback, { count: 2, p50: 500, p95: 700 });
  assert.deepEqual(s.firstSubstantive, { count: 0, p50: null, p95: null });
});

test("a reply that is only slightly slow gets no generic acknowledgment; a truly late one does", async () => {
  const quick = harness();
  quick.playback.begin();
  await quick.advance(1400);
  quick.playback.segment(seg(0));
  await quick.flush();
  assert.deepEqual(quick.writes, [3]);
  const late = harness();
  late.playback.begin();
  await late.advance(1500);
  assert.deepEqual(late.writes, [16000]);
  late.playback.delay("search");
  await late.advance(100);
  assert.equal(late.writes.length, 1);
});

test("learning the reason after begin() re-arms the acknowledgment sooner", async () => {
  const h = harness();
  h.playback.begin();
  await h.advance(200);
  h.playback.delay("reasoning");
  await h.advance(999);
  assert.deepEqual(h.writes, []);
  await h.advance(1);
  assert.deepEqual(h.writes, [16000]);
});

import { createBargeInDetector } from "../../src/lib/voice/barge-in.mjs";

test("barge-in ignores Kova's own echo and brief noises but catches sustained user speech", () => {
  const d = createBargeInDetector();
  d.reset(0);
  // Grace period: nothing fires while echo cancellation settles.
  assert.equal(d.feed({ mic: 0.5, playback: 0.1, now: 100 }), false);
  // Loud playback leaking into the mic never triggers.
  for (let t = 500; t < 1500; t += 20)
    assert.equal(d.feed({ mic: 0.12, playback: 0.1, now: t }), false);
  // A short cough does not trigger.
  assert.equal(d.feed({ mic: 0.3, playback: 0.1, now: 1600 }), false);
  assert.equal(d.feed({ mic: 0.01, playback: 0.1, now: 1700 }), false);
  // Sustained speech clearly above the playback level triggers after the hold.
  let fired = false;
  for (let t = 1800; t < 2200 && !fired; t += 20)
    fired = d.feed({ mic: 0.4, playback: 0.1, now: t });
  assert.equal(fired, true);
});

import { readFileSync } from "node:fs";

test("inline Voice keeps the glow for the whole session and shows no Starting/speaking/Resume text", () => {
  const dialog = readFileSync("src/components/ComposerVoiceDialog.tsx", "utf8");
  const view = readFileSync("src/components/ComposerVoiceDialogView.tsx", "utf8");
  const inline = dialog.slice(dialog.indexOf('mode === "voice" && autoStartVoice'));
  // Glow is gated only on error/idle, not on listening or speaking.
  assert.match(inline, /!error && \(startingVoice \|\| phase !== "idle"\)/u);
  // Status remains announced but is visually hidden except for actionable errors.
  assert.match(
    inline,
    /role="status"\s+aria-live="polite"\s+className=\{error \? undefined : "sr-only"\}/u,
  );
  assert.doesNotMatch(dialog, /<VoiceTiming|Generated playback estimate|Server model /u);
  assert.match(dialog, /currentTurn: \(\) => latencyTracker\.currentTurn\(\)/u);
  assert.doesNotMatch(inline, />\s*Resume\s*</u);
  assert.match(inline, /aria-label="Resume Voice"/u);
  assert.match(view, /startingVoice \? "kova-voice-heading sr-only"/u);
});

test("stream deltas are validated before speaking and request hints only predict delays", () => {
  const receipt = `${"a".repeat(20)}.${"b".repeat(43)}`;
  const ok = {
    kind: "voice_segment",
    chatId: "c",
    messageId: "m",
    index: 0,
    text: "Hello.",
    receipt,
  };
  assert.deepEqual(parseVoiceSegment(ok), {
    chatId: "c",
    messageId: "m",
    index: 0,
    text: "Hello.",
    receipt,
  });
  for (const bad of [
    { ...ok, kind: "other" },
    { ...ok, index: 1.5 },
    { ...ok, text: "" },
    { ...ok, text: "x".repeat(1001) },
    { ...ok, receipt: "nope" },
    { ...ok, chatId: "" },
    { ...ok, messageId: 7 },
  ])
    assert.equal(parseVoiceSegment(bad), null);
  assert.equal(predictedDelay("max"), "reasoning");
  assert.equal(predictedDelay("instant"), null);
  assert.equal(predictedDelay(undefined), null);
});

test("sinks that cannot stream partial MP3 are told when each segment and acknowledgment is complete", async () => {
  const h = harness();
  const marks = [];
  const original = h.playback;
  void original;
  const calls = [];
  const wrapped = createStreamingVoicePlayback({
    ownerId: "o",
    voiceId: "jessica",
    ackCache: createAckCache({
      fetchImpl: async () =>
        new Response(new Uint8Array(16000), { headers: { "Content-Type": "audio/mpeg" } }),
    }),
    setTimer: (fn, ms) => setTimeout(fn, ms / 100),
    clearTimer: (t) => clearTimeout(t),
    createSink: () => ({
      async write(bytes) {
        calls.push(["write", bytes.byteLength]);
      },
      async segmentEnd() {
        calls.push(["segmentEnd"]);
      },
      async end() {
        calls.push(["end"]);
      },
      dispose() {},
    }),
    fetchImpl: async (_url, init) =>
      new Response(new Uint8Array([JSON.parse(init.body).segmentIndex + 1, 0, 0]), {
        headers: { "Content-Type": "audio/mpeg" },
      }),
  });
  void marks;
  wrapped.begin();
  wrapped.delay("search");
  await new Promise((r) => setTimeout(r, 40));
  wrapped.segment(seg(0));
  wrapped.segment(seg(1));
  wrapped.finish();
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(calls, [
    ["write", 16000],
    ["segmentEnd"],
    ["write", 3],
    ["segmentEnd"],
    ["write", 3],
    ["segmentEnd"],
    ["end"],
  ]);
});

import { existsSync, readFileSync as readBytes } from "node:fs";
import { ACK_KINDS } from "../../src/lib/voice/acknowledgments.mjs";

test("all nine acknowledgment clips exist at the exact URLs the client requests and are short MP3s", () => {
  const manifest = JSON.parse(readBytes("public/voice-acks/manifest.json", "utf8"));
  const voices = ["jarnathan", "jessica", "lauren"];
  for (const voice of voices)
    for (const kind of Object.keys(ACK_KINDS)) {
      const url = ackClipUrl(voice, kind);
      const file = `public${url}`;
      assert.ok(existsSync(file), `${file} exists`);
      const bytes = readBytes(file);
      const id3 = bytes.subarray(0, 3).toString("latin1") === "ID3";
      const frame = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
      assert.ok(id3 || frame, `${file} is MP3`);
      assert.ok(
        bytes.byteLength > 4000 && bytes.byteLength < 256 * 1024,
        `${file} size is bounded`,
      );
      const meta = manifest[voice][ACK_KINDS[kind].id];
      assert.ok(
        meta?.provider === "elevenlabs" ? meta.durationMs <= 5000 : bytes.byteLength / 16000 < 4,
        `${file} is a short clip`,
      );
    }
  const core = Object.keys(manifest)
    .filter((id) => voices.includes(id))
    .sort();
  assert.deepEqual(core, voices);
});

test("listening resumes after a spoken reply, speaking over Kova interrupts, and the glow animates in every phase", () => {
  const dialog = readBytes("src/components/ComposerVoiceDialog.tsx", "utf8");
  // Natural end -> automatic listening.
  assert.match(
    dialog,
    /onEnded: \(\) => \{[\s\S]{0,400}updatePhase\("idle"\);[\s\S]{0,200}resumeRecording\.current\?\.\(true\)/u,
  );
  // Barge-in -> interrupt, then listen.
  assert.match(
    dialog,
    /oldChat\?\.abort\(\);[\s\S]{0,400}playback\.interrupt\(\);[\s\S]{0,400}resumeRecording\.current\?\.\(true\)/u,
  );
  // Glow breathes while thinking/searching and follows audio while listening/speaking.
  assert.match(dialog, /active === "recording" \|\| active === "speaking"/u);
  assert.match(dialog, /0\.2 \+ 0\.08 \* Math\.sin\(now \/ 700\)/u);
  // iOS: Web Audio sink when MP3 MediaSource is missing; audio unlocked inside the tap.
  assert.match(
    dialog,
    /supportsWebAudio\(\) \? createWebAudioSegmentSink : createBrowserSpeechSink/u,
  );
  assert.match(
    readBytes("src/components/ChatInput.tsx", "utf8"),
    /if \(next === "voice"\) primeVoiceAudio\(\)/u,
  );
});

test("an acknowledgment without signed reply segments falls back instead of completing the turn", async () => {
  const h = harness();
  h.playback.begin();
  await h.advance(1500);
  assert.deepEqual(h.writes, [16000]);
  h.sinkEvents.onPlaying();
  assert.equal(h.playback.finish(), false);
  assert.equal(h.playback.active, false);
  assert.equal(h.disposed, 1);
  h.sinkEvents.onEnded();
  assert.equal(h.ended, 0);
});

test("acknowledgments are picked at random and never repeat within eight clips", async () => {
  const urls = [];
  let seed = 7;
  const cache = createAckCache({
    random: () => (seed = (seed * 48271) % 2147483647) / 2147483647,
    fetchImpl: async (url) => {
      urls.push(url);
      return new Response(new Uint8Array(16000), { headers: { "Content-Type": "audio/mpeg" } });
    },
  });
  const heard = [];
  for (let i = 0; i < 40; i++) heard.push((await cache.get("jessica", "search")).text);
  for (let i = 8; i < heard.length; i++)
    assert.ok(!heard.slice(i - 8, i).includes(heard[i]), "repeated within eight: " + heard[i]);
  assert.ok(new Set(heard).size > 20);
  assert.ok(heard.every((text) => ACK_VARIANTS.search.some((entry) => entry.text === text)));
  // Each file is downloaded once and then served from memory.
  assert.equal(new Set(urls).size, urls.length);
  assert.equal(ackClipUrl("jessica", "search", 99), null);
  assert.equal(ackClipUrl("jessica", "__proto__"), null);
});

test("missing alternatives fall back to the existing clip without switching voices", async () => {
  const urls = [];
  const cache = createAckCache({
    fetchImpl: async (url) => {
      urls.push(url);
      return url.endsWith("/check.mp3")
        ? new Response(new Uint8Array(16000), { headers: { "Content-Type": "audio/mpeg" } })
        : new Response(null, { status: 404 });
    },
  });
  // The original plays once; with nothing else recorded it is skipped, not repeated.
  assert.equal((await cache.get("lauren", "search")).bytes.byteLength, 16000);
  assert.equal(await cache.get("lauren", "search"), null);
  assert.ok(urls.every((url) => url.startsWith("/voice-acks/lauren/")));
});

test("the expanded acknowledgment catalog has exactly 259 distinct phrases and valid asset IDs", () => {
  const entries = Object.values(ACK_VARIANTS).flat();
  assert.equal(entries.length, 259);
  assert.equal(new Set(entries.map((entry) => entry.id)).size, 259);
  assert.equal(new Set(entries.map((entry) => entry.text)).size, 259);
  const counts = Object.values(ACK_VARIANTS).map((entries) => entries.length);
  assert.deepEqual(counts, [86, 85, 88]);
  for (const entry of entries) {
    assert.match(entry.id, /^[a-z0-9-]+$/u);
    assert.ok(entry.text.length <= 60);
  }
});

test("warming a voice fetches only the three original clips, not all 259 alternatives", async () => {
  const urls = [];
  const cache = createAckCache({
    fetchImpl: async (url) => {
      urls.push(url);
      return new Response(new Uint8Array(16000), { headers: { "Content-Type": "audio/mpeg" } });
    },
  });
  await cache.warm("jessica");
  assert.deepEqual(urls, [
    "/voice-acks/jessica/check.mp3",
    "/voice-acks/jessica/think.mp3",
    "/voice-acks/jessica/moment.mp3",
  ]);
});

test("manifest-aware playback skips unrecorded and unverified alternatives", async () => {
  const urls = [];
  const alternative = ACK_VARIANTS.search[1];
  const meta = {
    provider: "elevenlabs",
    text: alternative.text,
    bytes: 16000,
    sha256: "a".repeat(64),
    voiceFingerprint: "b".repeat(64),
  };
  const cache = createAckCache({
    useManifest: true,
    random: () => 0,
    fetchImpl: async (url) => {
      urls.push(url);
      if (url === "/voice-acks/jessica/manifest.json") {
        return Response.json({
          voiceId: "jessica",
          clips: {
            [alternative.id]: meta,
            "check-details": { ...meta, provider: "openai" },
          },
        });
      }
      return new Response(new Uint8Array(16000), { headers: { "Content-Type": "audio/mpeg" } });
    },
  });
  await cache.warm("jessica");
  assert.equal((await cache.get("jessica", "search")).text, ACK_VARIANTS.search[0].text);
  assert.equal((await cache.get("jessica", "search")).text, alternative.text);
  // Both recorded clips were just heard: skip rather than repeat one.
  assert.equal(await cache.get("jessica", "search"), null);
  assert.deepEqual(urls, [
    "/voice-acks/jessica/manifest.json",
    "/voice-acks/jessica/check.mp3",
    "/voice-acks/jessica/think.mp3",
    "/voice-acks/jessica/moment.mp3",
    "/voice-acks/jessica/look-more.mp3",
  ]);
});

test("older shared manifests remain usable when a per-voice manifest is missing", async () => {
  const alternative = ACK_VARIANTS.search[1];
  const urls = [];
  const cache = createAckCache({
    useManifest: true,
    random: () => 0,
    fetchImpl: async (url) => {
      urls.push(url);
      if (url === "/voice-acks/jessica/manifest.json") return new Response(null, { status: 404 });
      if (url === "/voice-acks/manifest.json")
        return Response.json({
          jessica: {
            [alternative.id]: {
              provider: "elevenlabs",
              text: alternative.text,
              bytes: 16000,
              sha256: "a".repeat(64),
              voiceFingerprint: "b".repeat(64),
            },
          },
        });
      return new Response(new Uint8Array(16000), { headers: { "Content-Type": "audio/mpeg" } });
    },
  });
  await cache.warm("jessica");
  await cache.get("jessica", "search");
  assert.equal((await cache.get("jessica", "search")).text, alternative.text);
  assert.ok(urls.includes("/voice-acks/manifest.json"));
});

test("every planned recording can play, within its selected voice and reason category", async () => {
  const clips = Object.fromEntries(
    ACK_RECORDING_PLAN.map((entry) => [
      entry.id,
      {
        provider: "elevenlabs",
        text: entry.text,
        bytes: 16000,
        durationMs: 1020,
        sha256: "a".repeat(64),
        voiceFingerprint: "b".repeat(64),
      },
    ]),
  );
  const urls = [];
  let seed = 11;
  const cache = createAckCache({
    useManifest: true,
    random: () => (seed = (seed * 48271) % 2147483647) / 2147483647,
    fetchImpl: async (url) => {
      urls.push(url);
      if (url.endsWith("/manifest.json")) return Response.json({ voiceId: "roger", clips });
      return new Response(new Uint8Array(16000), { headers: { "Content-Type": "audio/mpeg" } });
    },
  });
  await cache.warm("roger");
  const heard = new Set();
  for (const kind of Object.keys(ACK_KINDS)) {
    const expected = new Set(
      ACK_VARIANTS[kind].filter((entry) => Object.hasOwn(clips, entry.id)).map((e) => e.text),
    );
    for (let i = 0; i < 400; i++) {
      const text = (await cache.get("roger", kind)).text;
      assert.ok(expected.has(text), kind + ": " + text);
      heard.add(text);
    }
  }
  assert.deepEqual([...heard].sort(), ACK_RECORDING_PLAN.map((entry) => entry.text).sort());
  assert.ok(urls.every((url) => url.startsWith("/voice-acks/roger/")));
});

test("a delayed TTS response can receive one acknowledgment after signed text arrives", async () => {
  let resolveSpeech;
  const h = harness({
    fetchImpl: () =>
      new Promise((resolve) => {
        resolveSpeech = resolve;
      }),
  });
  h.playback.begin();
  h.playback.segment(seg(0));
  await h.flush();
  assert.equal(h.writes.length, 0);
  await h.advance(1500);
  assert.equal(h.writes.length, 0);
  await h.advance(700);
  assert.deepEqual(h.writes, [16000]);
  resolveSpeech(
    new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "audio/mpeg" } }),
  );
  await h.flush();
  assert.deepEqual(h.writes, [16000, 3]);
  await h.advance(5000);
  assert.deepEqual(h.writes, [16000, 3]);
  h.playback.stop();
});

test("a PCM-capable sink requests raw audio but leaves prerecorded MP3 on the compressed path", async () => {
  const writes = [];
  const playback = createStreamingVoicePlayback({
    ownerId: "owner-1",
    voiceId: "jessica",
    createSink: () => ({
      async write() {
        assert.fail("PCM must not enter the MP3 decoder");
      },
      async writePcm(bytes) {
        writes.push(bytes.byteLength);
      },
      async segmentEnd() {
        writes.push("segmentEnd");
      },
      async end() {
        writes.push("end");
      },
      dispose() {},
    }),
    fetchImpl: async (_url, init) => {
      assert.equal(init.headers.Accept, "audio/pcm");
      assert.equal(JSON.parse(init.body).voiceId, "jessica");
      return new Response(new Uint8Array(3840), {
        headers: { "Content-Type": "audio/pcm; rate=24000" },
      });
    },
  });
  playback.begin();
  playback.segment(seg(0));
  playback.finish();
  for (let i = 0; i < 50 && !writes.includes("end"); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.deepEqual(writes, [3840, "segmentEnd", "end"]);
  playback.stop();
});

test("an acknowledgment finishes naturally before whole-reply fallback", async () => {
  const h = harness();
  h.playback.begin();
  await h.advance(1500);
  assert.deepEqual(h.writes, [16000]);
  const drained = h.playback.finishAcknowledgment();
  await h.flush();
  assert.deepEqual(h.writes, [16000, "end"]);
  assert.equal(h.disposed, 0);
  h.sinkEvents.onEnded();
  await drained;
  assert.equal(h.disposed, 1);
  assert.equal(h.ended, 0);
  assert.equal(h.playback.finish(), false);
});

test("search acknowledgments require an active matching tool, not arbitrary activity", () => {
  assert.equal(
    classifyVoiceDelay({ kind: "activity", tool: "search_web", status: "running" }),
    "search",
  );
  for (const status of ["complete", "failed", "canceled", "done", "pending"]) {
    assert.equal(classifyVoiceDelay({ kind: "activity", tool: "search_web", status }), null);
  }
  assert.equal(
    classifyVoiceDelay({ kind: "activity", tool: "image_generation", status: "running" }),
    null,
  );
  assert.equal(classifyVoiceDelay({ kind: "sources", sources: [] }), null);
});

test("expanded delay transitions are complete utterances without dangling attribution", () => {
  const transitions = Object.values(ACK_VARIANTS)
    .flat()
    .filter((entry) => entry.id.startsWith("transition-"));
  assert.equal(transitions.length, 200);
  for (const { text } of transitions) {
    assert.match(text, /[.!?…]$/u);
    assert.doesNotMatch(text, /according to|\[|\]|___/iu);
  }
});

test("the exact prerecorded phrase is reported only when playback starts", async () => {
  const spoken = [];
  let due;
  let sinkEvents;
  const playback = createStreamingVoicePlayback({
    ownerId: "owner-1",
    voiceId: "jessica",
    ackCache: {
      async get() {
        return {
          bytes: new Uint8Array(16000),
          durationMs: 1000,
          text: "Hmm, let me see.",
        };
      },
    },
    onAcknowledgment: (text) => spoken.push(text),
    setTimer(fn) {
      due = fn;
      return 1;
    },
    clearTimer() {},
    createSink: (events) => {
      sinkEvents = events;
      return { async write() {}, async end() {}, dispose() {} };
    },
  });
  playback.begin();
  due();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(spoken, []);
  sinkEvents.onPlaying();
  sinkEvents.onPlaying();
  assert.deepEqual(spoken, ["Hmm, let me see."]);
  playback.stop();
});

test("a stalled acknowledgment releases the complete reply without ending the voice turn", async () => {
  const h = harness();
  h.playback.begin();
  await h.advance(1500);
  assert.deepEqual(h.writes, [16000]);
  const drained = h.playback.finishAcknowledgment();
  await h.flush();
  await h.advance(5000);
  await drained;
  assert.equal(h.playback.active, false);
  assert.equal(h.playback.finish(), false);
  assert.equal(h.ended, 0);
});

test("a stalled first speech request becomes eligible for signed whole-reply recovery", async () => {
  const h = harness({ clips: false, fetchImpl: () => new Promise(() => {}) });
  h.playback.begin();
  h.playback.segment(seg(0));
  assert.equal(h.playback.finish(), true);
  const audio = h.playback.waitForFirstAudio();
  await h.advance(15000);
  assert.equal(await audio, false);
  assert.equal(h.playback.recoverableFailure, true);
  assert.equal(h.playback.active, false);
  assert.deepEqual(h.states.at(-1), ["error", "speech_unavailable"]);
  assert.equal(h.ended, 0);
});

test("stopping while awaiting speech never starts a whole-reply recovery", async () => {
  const h = harness({ clips: false, fetchImpl: () => new Promise(() => {}) });
  h.playback.begin();
  h.playback.segment(seg(0));
  const audio = h.playback.waitForFirstAudio();
  h.playback.interrupt();
  assert.equal(await audio, false);
  await h.advance(15000);
  assert.equal(h.playback.recoverableFailure, false);
  assert.deepEqual(h.states.at(-1), ["idle", undefined]);
});

test("starter waits for the complete continuation, never duplicates the transcript, and uses one joined write", async () => {
  const calls = [];
  let stream;
  const playback = createStreamingVoicePlayback({
    ownerId: "o",
    voiceId: "jessica",
    ackCache: {
      get: async () => null,
      getStarter: async () => ({
        bytes: new Uint8Array([1, 2]),
        modelId: "eleven_flash_v2_5",
        voiceFingerprint: "b".repeat(64),
      }),
    },
    createSink: () => ({
      async write() {
        calls.push("ordinary");
      },
      async writeJoined(prefix, suffix) {
        calls.push([Array.from(prefix), Array.from(suffix)]);
      },
      async end() {
        calls.push("end");
      },
      dispose() {},
    }),
    onAcknowledgment: () => calls.push("duplicate transcript"),
    fetchImpl: async (_url, init) => {
      assert.equal(
        init.headers["X-Kova-Voice-Starter"],
        "starter-01:eleven_flash_v2_5:" + "b".repeat(64),
      );
      return new Response(
        new ReadableStream({
          start(controller) {
            stream = controller;
          },
        }),
        {
          headers: {
            "Content-Type": "audio/mpeg",
            "X-Kova-Speech-Starter": "starter-01",
            "X-Kova-Speech-Model": "eleven_flash_v2_5",
          },
        },
      );
    },
  });
  playback.begin();
  playback.segment(seg(0, "So, basically, American history is complicated."));
  for (let i = 0; i < 50 && !stream; i++) await new Promise((resolve) => setTimeout(resolve, 2));
  assert.ok(stream);
  stream.enqueue(new Uint8Array([3]));
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(calls, []);
  stream.enqueue(new Uint8Array([4]));
  stream.close();
  playback.finish();
  assert.equal(await playback.waitForFirstAudio(), true);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(calls, [
    [
      [1, 2],
      [3, 4],
    ],
    "end",
  ]);
  playback.stop();
});

function openingHarness({
  commitAt = "stream",
  clipDelay = 0,
  modelId = "eleven_flash_v2_5",
  responseGate,
  now,
} = {}) {
  const calls = [];
  const openings = [];
  const prepared = [];
  const requests = [];
  let stream;
  const entry = { id: "starter-01", text: "So, basically," };
  const clip = {
    bytes: new Uint8Array([9, 9]),
    modelId,
    voiceFingerprint: "c".repeat(64),
    durationMs: 700,
  };
  const tracker = createVoiceLatencyTracker({ now });
  const playback = createStreamingVoicePlayback({
    ownerId: "o",
    voiceId: "jessica",
    tracker,
    now,
    ackCache: {
      get: async () => ({ bytes: new Uint8Array([7]), durationMs: 300 }),
      getStarter: async () => clip,
    },
    createSink: (events) => ({
      prepareStarter(bytes) {
        prepared.push(bytes);
      },
      async writeStarter(bytes) {
        calls.push(["starter", Array.from(bytes)]);
        events.onPlaying();
      },
      async writePcm(bytes) {
        calls.push(["pcm", bytes.byteLength]);
      },
      async write() {
        calls.push("mp3");
      },
      async segmentEnd() {
        calls.push("segmentEnd");
      },
      async end() {
        calls.push("end");
        events.onJoin?.(12, 620);
      },
      dispose() {},
    }),
    onOpening: (result) => openings.push(result),
    fetchImpl: async (_url, init) => {
      requests.push(init);
      if (responseGate) await responseGate.promise;
      return new Response(
        new ReadableStream({
          start(controller) {
            stream = controller;
          },
        }),
        {
          headers: {
            "Content-Type": "audio/pcm; rate=24000",
            ...(init.headers["X-Kova-Voice-Starter"]
              ? {
                  "X-Kova-Speech-Starter": "starter-01",
                  "X-Kova-Speech-Model": modelId,
                }
              : {}),
          },
        },
      );
    },
  });
  playback.begin();
  const ready = clipDelay
    ? new Promise((resolve) => setTimeout(() => resolve(clip), clipDelay))
    : Promise.resolve(clip);
  playback.plan({ kind: "starter", opening: { entry, clip: ready, commitAt } });
  const waitFor = async (check) => {
    for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 2));
  };
  return { playback, calls, openings, prepared, requests, tracker, waitFor, stream: () => stream };
}

for (const modelId of ["eleven_v4_turbo", "eleven_v4"]) {
  for (const commitAt of ["begin", "stream", "segment"]) {
    test(`a late ${modelId} segment overlaps synthesis only with a confirmed ${commitAt} opening`, async () => {
      let clock = 1000;
      const responseGate = Promise.withResolvers();
      const h = openingHarness({ commitAt, modelId, responseGate, now: () => clock });
      try {
        await Promise.resolve();
        clock += 100;
        h.playback.answerText("So, basically, ");
        await Promise.resolve();
        assert.deepEqual(h.calls, [], "a fast turn can still use full generated speech");
        clock += 450;
        h.playback.segment(seg(0, "So, basically, the answer is forty two."));
        await h.waitFor(() => h.requests.length);
        assert.equal(h.requests.length, 1);
        assert.equal(
          h.requests[0].headers["X-Kova-Voice-Starter"],
          `starter-01:${modelId}:` + "c".repeat(64),
        );
        assert.deepEqual(
          h.calls,
          commitAt === "segment" ? [] : [["starter", [9, 9]]],
          "only a voice already confirmed by the server can play before the response",
        );
        clock += 400;
        responseGate.resolve();
        await h.waitFor(() => h.stream());
        h.stream().enqueue(new Uint8Array(1920).fill(16));
        await h.waitFor(() => h.calls.length >= 2);
        assert.deepEqual(h.calls, [
          ["starter", [9, 9]],
          ["pcm", 1920],
        ]);
        h.stream().close();
        assert.equal(h.tracker.currentTurn().opening, commitAt === "segment" ? 950 : 550);
      } finally {
        responseGate.resolve();
        h.playback.stop();
      }
    });

    test(`an early ${modelId} answer speaks every signed word without a long ${commitAt} recording`, async () => {
      let clock = 1000;
      const h = openingHarness({ commitAt, modelId, now: () => clock });
      await Promise.resolve();
      clock += 125;
      const text = "So, basically, the answer is forty two.";
      h.playback.answerText(text);
      h.playback.segment(seg(0, text));
      await h.waitFor(() => h.stream());
      assert.equal(h.requests.length, 1);
      assert.equal(h.requests[0].headers["X-Kova-Voice-Starter"], undefined);
      assert.equal(JSON.parse(h.requests[0].body).text, text);
      assert.deepEqual(h.prepared, [], "no decoding work for a bypassed clip");
      h.stream().enqueue(new Uint8Array(1920).fill(16));
      await h.waitFor(() => h.calls.length);
      assert.deepEqual(h.calls, [["pcm", 1920]]);
      h.stream().close();
      h.playback.stop();
    });
  }

  test(`a delayed ${modelId} turn can still use a verified opening and request only its continuation`, async () => {
    let clock = 1000;
    const h = openingHarness({ commitAt: "begin", modelId, now: () => clock });
    await Promise.resolve();
    assert.deepEqual(h.calls, []);
    clock += 510;
    const text = "So, basically, the answer is forty two.";
    h.playback.answerText(text);
    h.playback.segment(seg(0, text));
    await h.waitFor(() => h.stream());
    assert.deepEqual(h.calls[0], ["starter", [9, 9]]);
    assert.equal(
      h.requests[0].headers["X-Kova-Voice-Starter"],
      `starter-01:${modelId}:` + "c".repeat(64),
    );
    h.stream().enqueue(new Uint8Array(1920).fill(16));
    await h.waitFor(() => h.calls.length > 1);
    assert.deepEqual(h.calls[1], ["pcm", 1920]);
    h.stream().close();
    h.playback.stop();
  });
}

test("a recorded opening starts as soon as the answer text confirms it, then the rest streams after it", async () => {
  const h = openingHarness();
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(h.calls, [], "nothing plays before the answer is known to start with it");
  h.playback.answerText("So, basically, ");
  await h.waitFor(() => h.calls.length > 0);
  assert.deepEqual(h.calls[0], ["starter", [9, 9]], "the opening is the very first sound");
  h.playback.segment(seg(0, "So, basically, American history is the story of the United States."));
  await h.waitFor(() => h.stream());
  const headers = h.requests[0].headers;
  assert.equal(headers["X-Kova-Voice-Starter"], "starter-01:eleven_flash_v2_5:" + "c".repeat(64));
  assert.equal(headers.Accept, "audio/pcm", "the continuation streams as raw audio");
  h.stream().enqueue(new Uint8Array(1920));
  await h.waitFor(() => h.calls.length > 1);
  assert.deepEqual(h.calls[1], ["pcm", 1920]);
  h.stream().close();
  h.playback.finish();
  await h.waitFor(() => h.calls.includes("end"));
  assert.equal(
    h.calls.filter((c) => c[0] === "starter").length,
    1,
    "the opening is never repeated",
  );
  assert.ok(!h.calls.includes("mp3"), "no waiting clip plays in front of the opening");
  assert.equal(h.openings[0].mode, "stream");
  assert.equal(typeof h.openings[0].leadMs, "number");
  assert.deepEqual(h.openings[1], { mode: "stream", gapMs: 12 });
  const record = h.tracker.records().at(-1);
  assert.equal(record.kind, "starter");
  assert.equal(record.openingGap, 12);
  assert.ok(h.tracker.summary().continuationScheduled.p50 >= 620);
  h.playback.stop();
});

test("an answer that does not start with the planned opening drops it before anything plays", async () => {
  const h = openingHarness();
  h.playback.answerText("It's 9 PM.");
  h.playback.segment(seg(0, "It's 9 PM right now in Boston."));
  await h.waitFor(() => h.stream());
  assert.equal(h.requests[0].headers["X-Kova-Voice-Starter"], undefined);
  assert.equal(h.requests[0].headers.Accept, "audio/pcm");
  h.stream().enqueue(new Uint8Array(1920));
  h.stream().close();
  h.playback.finish();
  await h.waitFor(() => h.calls.includes("end"));
  assert.ok(!h.calls.some((c) => c[0] === "starter"));
  h.playback.stop();
});

test("a direct answer never gets a waiting clip, even when it is slow", async () => {
  const timers = [];
  const writes = [];
  const playback = createStreamingVoicePlayback({
    ownerId: "o",
    voiceId: "jessica",
    ackCache: { get: async () => ({ bytes: new Uint8Array([7]), durationMs: 300 }) },
    setTimer: (fn) => {
      timers.push(fn);
      return timers.length;
    },
    clearTimer() {},
    createSink: () => ({
      async write(b) {
        writes.push(b.byteLength);
      },
      async end() {},
      dispose() {},
    }),
    fetchImpl: async () => new Response(new Uint8Array([1])),
  });
  playback.begin();
  playback.plan({ kind: "direct" });
  for (const fn of timers) fn();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(writes, []);
  playback.stop();
});

test("pass 13: a late opening check from an interrupted turn cannot cancel the next turn's opening", async () => {
  const timers = [];
  const requests = [];
  const clip = {
    bytes: new Uint8Array([9, 9]),
    modelId: "eleven_flash_v2_5",
    voiceFingerprint: "c".repeat(64),
    durationMs: 700,
  };
  const playback = createStreamingVoicePlayback({
    ownerId: "o",
    voiceId: "jessica",
    // No recorded opening can be found again by the answer's words alone.
    ackCache: { get: async () => null },
    setTimer: (fn, ms) => {
      timers.push({ fn, ms });
      return timers.length;
    },
    clearTimer: () => {},
    createSink: (events) => ({
      async writeStarter() {
        events.onPlaying();
      },
      async writePcm() {},
      async write() {},
      async segmentEnd() {},
      async end() {},
      dispose() {},
    }),
    fetchImpl: async (_url, init) => {
      requests.push(init);
      return new Response(new ReadableStream({ start() {} }), {
        headers: { "Content-Type": "audio/pcm; rate=24000" },
      });
    },
  });
  const waitFor = async (check) => {
    for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 2));
  };
  // Turn one: its opening recording is still loading when the first sentence arrives.
  playback.begin();
  playback.plan({
    kind: "starter",
    opening: {
      entry: { id: "starter-01", text: "So, basically," },
      clip: new Promise(() => {}),
      commitAt: "segment",
    },
  });
  playback.segment(seg(0, "So, basically, it is a long story."));
  await waitFor(() => timers.some((t) => t.ms === 180));
  const lateCheck = timers.find((t) => t.ms === 180);
  // The user talks over Kova and asks something new.
  playback.interrupt();
  playback.begin();
  playback.plan({
    kind: "starter",
    opening: {
      entry: { id: "starter-03", text: "In short," },
      clip: Promise.resolve(clip),
      commitAt: "segment",
    },
  });
  await new Promise((r) => setTimeout(r, 5));
  // Turn one's wait for its recording ends only now.
  lateCheck.fn();
  await new Promise((r) => setTimeout(r, 5));
  playback.segment(seg(0, "In short, it was the start of the war."));
  await waitFor(() => requests.length > 0);
  assert.equal(
    requests.at(-1).headers["X-Kova-Voice-Starter"],
    "starter-03:eleven_flash_v2_5:" + "c".repeat(64),
    "the new turn still uses its own opening",
  );
  playback.stop();
});

test("pass 22: a planned opening that is still loading delays the first sentence's audio request once, not twice", async () => {
  const timers = [];
  const requests = [];
  let starterLookups = 0;
  const playback = createStreamingVoicePlayback({
    ownerId: "o",
    voiceId: "jessica",
    ackCache: {
      get: async () => null,
      getStarter: () => {
        starterLookups++;
        return new Promise(() => {});
      },
    },
    // The 180 ms waits for a recording run at once; other timers never fire.
    setTimer: (fn, ms) => {
      timers.push(ms);
      if (ms === 180) setTimeout(fn, 0);
      return timers.length;
    },
    clearTimer: () => {},
    createSink: () => ({
      async writeStarter() {},
      async writePcm() {},
      async write() {},
      async segmentEnd() {},
      async end() {},
      dispose() {},
    }),
    fetchImpl: async (_url, init) => {
      requests.push(init);
      return new Response(new ReadableStream({ start() {} }), {
        headers: { "Content-Type": "audio/pcm; rate=24000" },
      });
    },
  });
  playback.begin();
  playback.plan({
    kind: "starter",
    opening: {
      entry: { id: "starter-01", text: "So, basically," },
      // The recording is still downloading.
      clip: new Promise(() => {}),
      commitAt: "segment",
    },
  });
  playback.segment(seg(0, "So, basically, it is a long story."));
  for (let i = 0; i < 100 && !requests.length; i++) await new Promise((r) => setTimeout(r, 2));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].headers["X-Kova-Voice-Starter"], undefined);
  assert.equal(
    timers.filter((ms) => ms === 180).length,
    1,
    "the first sentence waits at most once for its opening",
  );
  assert.equal(starterLookups, 0, "the same recording is not looked up a second time");
  playback.stop();
});

test("the scheduled answer after a wait survives natural completion before the duration estimate", async () => {
  let notify;
  const h = harness({
    afterAcknowledgment: (callback) => {
      notify = callback;
    },
  });
  h.playback.begin();
  h.playback.delay("search");
  await h.advance(1200);
  h.sinkEvents.onPlaying();
  h.playback.segment(seg(0));
  await h.flush();
  await h.advance(400);
  assert.ok(!h.tracker.records().some((r) => "firstSubstantive" in r));
  notify(30);
  h.sinkEvents.onEnded();
  await h.advance(2000);
  assert.deepEqual(
    h.tracker
      .records()
      .filter((r) => "firstSubstantive" in r)
      .map((r) => r.firstSubstantive),
    [1630],
  );
});

test("a matching prefix cannot bypass a decision to skip a recorded starter", async () => {
  const requests = [];
  let lookups = 0;
  const playback = createStreamingVoicePlayback({
    ownerId: "o",
    voiceId: "jessica",
    ackCache: {
      get: async () => null,
      getStarter: async () => {
        lookups++;
        return null;
      },
    },
    createSink: () => ({
      async write() {},
      async writeJoined() {},
      async end() {},
      dispose() {},
    }),
    fetchImpl: async (_url, init) => {
      requests.push(init);
      return new Response(new Uint8Array([1]), { headers: { "Content-Type": "audio/mpeg" } });
    },
  });
  const text = "In short, the sky scatters more blue light.";
  for (const kind of ["direct", "starter", "wait", "search"]) {
    playback.begin();
    playback.plan({ kind });
    playback.segment(seg(0, text));
    playback.finish();
    assert.equal(await playback.waitForFirstAudio(), true);
    assert.equal(lookups, 0);
    assert.equal(requests.at(-1).headers["X-Kova-Voice-Starter"], undefined);
    assert.equal(JSON.parse(requests.at(-1).body).text, text);
    playback.stop();
  }
});
