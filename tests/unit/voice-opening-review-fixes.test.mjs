// Each test here failed before its fix (PR 832 line-by-line review, Dec 16).
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createStreamingVoicePlayback } from "../../src/lib/voice/streaming-playback.mjs";
import { continueOpening, createOpeningLearner } from "../../src/lib/voice/opening-plan.mjs";
import { matchResponseStarter } from "../../src/lib/voice/response-starters.mjs";
import { voiceNeedsConnectorTools } from "../../src/lib/voice/fast-path.mjs";

const entry = { id: "starter-01", text: "So, basically," };
const FP = "c".repeat(64);
const seg = (index, text) => ({
  chatId: "chat",
  messageId: "msg",
  index,
  text,
  receipt: "a".repeat(20) + "." + "b".repeat(43),
});

// A PCM sink, a manual clock for waiting clips, and a server that honors the
// starter header only for the exact recording (like /api/speech does).
function harness({ commitAt = "stream", writeStarter, serverModel = "eleven_flash_v2_5" } = {}) {
  const calls = [];
  const requests = [];
  const timers = [];
  const states = [];
  const voices = [];
  const answers = [];
  const streams = [];
  const clip = {
    bytes: new Uint8Array([9, 9]),
    modelId: "eleven_flash_v2_5",
    voiceFingerprint: FP,
    durationMs: 700,
  };
  let respond;
  const playback = createStreamingVoicePlayback({
    ownerId: "o",
    voiceId: "jessica",
    setTimer: (fn) => {
      timers.push(fn);
      return timers.length;
    },
    clearTimer: (id) => {
      if (id) timers[id - 1] = null;
    },
    ackCache: {
      get: async () => ({ bytes: new Uint8Array([7]), durationMs: 300, text: "One moment." }),
      getStarter: async () => clip,
    },
    createSink: (events) => ({
      async writeStarter(bytes) {
        calls.push(["starter", Array.from(bytes)]);
        if (writeStarter) return writeStarter();
        events.onPlaying();
      },
      async writePcm(bytes) {
        calls.push(["pcm", bytes.byteLength]);
      },
      async write() {
        calls.push("mp3");
      },
      async segmentEnd() {},
      async end() {
        calls.push("end");
      },
      dispose() {},
    }),
    onState: (state, code) => states.push([state, code]),
    onServerVoice: (voice) => voices.push(voice),
    onOpeningAnswer: (result) => answers.push(result),
    fetchImpl: async (_url, init) => {
      requests.push(init);
      const send = () => {
        const starter = init.headers["X-Kova-Voice-Starter"];
        const body = JSON.parse(init.body);
        const short = matchResponseStarter(body.text, { minRemainder: starter ? 1 : 12 });
        const honored =
          short && starter === [short.entry.id, serverModel, FP].join(":") ? short : null;
        return new Response(
          new ReadableStream({
            start(controller) {
              streams.push({ controller, text: honored ? honored.remainder : body.text });
              controller.enqueue(new Uint8Array(1920));
              controller.close();
            },
          }),
          {
            headers: {
              "Content-Type": "audio/pcm; rate=24000",
              "X-Kova-Speech-Model": serverModel,
              "X-Kova-Speech-Voice": FP,
              ...(honored ? { "X-Kova-Speech-Starter": honored.entry.id } : {}),
            },
          },
        );
      };
      if (respond === null) return new Promise((resolve) => (respond = () => resolve(send())));
      return send();
    },
  });
  playback.begin();
  playback.plan({ kind: "starter", opening: { entry, clip: Promise.resolve(clip), commitAt } });
  const waitFor = async (check) => {
    for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 2));
  };
  return {
    playback,
    calls,
    requests,
    timers,
    states,
    voices,
    answers,
    streams,
    waitFor,
    holdResponses: () => (respond = null),
    release: () => respond?.(),
  };
}

test("bug 1: a short rest after a committed opening still uses the recording, so the opening is never heard twice", async () => {
  assert.equal(
    matchResponseStarter("So, basically, yes."),
    null,
    "the default still wants a real remainder",
  );
  assert.deepEqual(matchResponseStarter("So, basically, yes.", { minRemainder: 1 }), {
    entry,
    remainder: "yes.",
  });
  const h = harness();
  h.playback.answerText("So, basically, ");
  await h.waitFor(() => h.calls.length > 0);
  h.playback.segment(seg(0, "So, basically, yes."));
  h.playback.finish();
  await h.waitFor(() => h.calls.includes("end"));
  assert.equal(h.requests[0].headers["X-Kova-Voice-Starter"], "starter-01:eleven_flash_v2_5:" + FP);
  assert.equal(h.streams[0].text, "yes.", "only the words after the opening are synthesized");
  assert.equal(h.calls.filter((c) => c[0] === "starter").length, 1);
  assert.ok(!h.states.some(([state]) => state === "error"));
  h.playback.stop();
});

test("bug 1: a first sentence that is only the opening is not synthesized again", async () => {
  const h = harness();
  h.playback.answerText("So, basically, ");
  await h.waitFor(() => h.calls.length > 0);
  h.playback.segment(seg(0, "So, basically, ..."));
  h.playback.segment(seg(1, "The rest of the answer follows here."));
  h.playback.finish();
  await h.waitFor(() => h.calls.includes("end"));
  assert.equal(h.requests.length, 1, "only the second sentence is requested");
  assert.equal(JSON.parse(h.requests[0].body).segmentIndex, 1);
  assert.ok(!h.states.some(([state]) => state === "error"));
  h.playback.stop();
});

test("bug 2: an opening is only played before the server answers when its recording matches the server's voice and model", () => {
  let clock = 0;
  const storage = new Map();
  const store = { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) };
  const learner = createOpeningLearner({ storage: store, now: () => clock });
  const clip = { modelId: "eleven_flash_v2_5", voiceFingerprint: FP };
  const context = { voiceId: "jessica", scope: "chat|model", clip };
  assert.equal(learner.commitAt(900, context), "segment", "unknown server voice: let it decide");
  learner.server({ voiceId: "jessica", modelId: "eleven_v4_turbo", fingerprint: FP });
  assert.equal(learner.commitAt(900, context), "segment", "a different model: let it decide");
  learner.server({ voiceId: "jessica", modelId: "eleven_flash_v2_5", fingerprint: "d".repeat(64) });
  assert.equal(learner.commitAt(900, context), "segment", "a different voice: let it decide");
  learner.server({ voiceId: "jessica", modelId: "eleven_flash_v2_5", fingerprint: FP });
  assert.equal(learner.commitAt(900, context), "stream");
  // Remembered on this device for the next visit.
  assert.equal(
    createOpeningLearner({ storage: store, now: () => clock }).commitAt(900, context),
    "stream",
  );
});

test("bug 2: live speech responses report the server's voice and model to the learner", async () => {
  const h = harness();
  h.playback.segment(seg(0, "It's nine at night right now."));
  h.playback.finish();
  await h.waitFor(() => h.calls.includes("end"));
  assert.deepEqual(h.voices[0], {
    voiceId: "jessica",
    modelId: "eleven_flash_v2_5",
    fingerprint: FP,
  });
  h.playback.stop();
});

test("bug 3: an opening that fails to play before the answer arrives is dropped and the whole sentence plays", async () => {
  const h = harness({ writeStarter: () => Promise.reject(new Error("decode failed")) });
  h.playback.answerText("So, basically, ");
  await h.waitFor(() => h.calls.length > 0);
  await new Promise((r) => setTimeout(r, 5));
  h.playback.segment(seg(0, "So, basically, the answer is longer than this."));
  h.playback.finish();
  await h.waitFor(() => h.calls.includes("end"));
  assert.equal(h.requests[0].headers["X-Kova-Voice-Starter"], undefined);
  assert.equal(h.streams[0].text, "So, basically, the answer is longer than this.");
  assert.ok(h.calls.some((c) => c[0] === "pcm"));
  assert.ok(!h.states.some(([state]) => state === "error"));
  h.playback.stop();
});

test("bug 3: an opening that fails to play after only the rest was requested leaves the turn recoverable", async () => {
  const h = harness({
    commitAt: "segment",
    writeStarter: () => Promise.reject(new Error("decode failed")),
  });
  await new Promise((r) => setTimeout(r, 5));
  h.playback.segment(seg(0, "So, basically, the answer is longer than this."));
  await h.waitFor(() => h.states.some(([state]) => state === "error"));
  assert.deepEqual(h.states.at(-1), ["error", "speech_unavailable"]);
  assert.equal(h.playback.recoverableFailure, true, "the whole reply can still be spoken once");
});

test("bug 4: when the wait gets long while the rest is being synthesized, the opening fills it, not a waiting clip", async () => {
  const h = harness({ commitAt: "segment" });
  h.holdResponses();
  await new Promise((r) => setTimeout(r, 5));
  h.playback.segment(seg(0, "So, basically, the answer is longer than this."));
  await h.waitFor(() => h.requests.length === 1);
  assert.equal(h.requests[0].headers["X-Kova-Voice-Starter"], "starter-01:eleven_flash_v2_5:" + FP);
  // The waiting-clip timer fires while that response is still on its way.
  for (const fn of h.timers.filter(Boolean)) fn();
  await h.waitFor(() => h.calls.length > 0);
  assert.deepEqual(h.calls[0], ["starter", [9, 9]]);
  h.release();
  h.playback.finish();
  await h.waitFor(() => h.calls.includes("end"));
  assert.ok(!h.calls.includes("mp3"), "no waiting clip in front of the answer");
  assert.ok(!h.states.some(([state]) => state === "error"));
  h.playback.stop();
});

test("bug 5: an opening starts before the server confirms it only where the server honored one before", () => {
  let clock = 0;
  const learner = createOpeningLearner({ storage: null, now: () => clock });
  learner.server({ voiceId: "jessica", modelId: "eleven_flash_v2_5", fingerprint: FP });
  for (let i = 0; i < 3; i++) learner.record({ mode: "stream", leadMs: 400 });
  const clip = { modelId: "eleven_flash_v2_5", voiceFingerprint: FP };
  const at = (scope) => learner.commitAt(900, { voiceId: "jessica", scope, clip });
  assert.equal(at("chat-a|model"), "stream", "never honored here yet");
  learner.answered("chat-a|model", true);
  assert.equal(at("chat-a|model"), "begin");
  assert.equal(at("chat-b|model"), "stream", "another chat or model must confirm again");
  assert.equal(at(undefined), "stream");
  learner.answered("chat-a|model", false);
  assert.equal(at("chat-a|model"), "stream", "a refused opening stops early starts");
});

test("bug 5: the answer reports whether it began with the planned opening", async () => {
  const yes = harness();
  yes.playback.answerText("So, basically, ");
  assert.deepEqual(yes.answers, [{ honored: true }]);
  yes.playback.stop();
  const no = harness();
  no.playback.answerText("It's 9 PM.");
  assert.deepEqual(no.answers, [{ honored: false }]);
  no.playback.stop();
});

test("bug 5: no opening is planned where the server can never honor one, and its scope follows the chat and model", () => {
  const dialog = readFileSync("src/components/ComposerVoiceDialog.tsx", "utf8");
  assert.match(dialog, /plan\.kind === "starter" &&\s*scope\.voiceId &&\s*openingScopeForTurn &&/u);
  assert.match(dialog, /openingLearner\.answered\(openingScopeForTurn, honored\)/u);
  const index = readFileSync("src/routes/index.tsx", "utf8");
  assert.match(
    index,
    /voiceOpeningScope=\{[^}]*active\?\.kova \|\| selectedWorkflowSkill\s*\? undefined/u,
  );
});

test("bug 6: a repeated opening is dropped only on a word boundary", () => {
  const first = { id: "starter-22", text: "First," };
  assert.equal(
    continueOpening(first, "Firstly, we check the cache.", true),
    "Firstly, we check the cache.",
  );
  assert.equal(continueOpening(first, "First, we check the cache.", true), "we check the cache.");
});

test("nit: questions about the user's own plans load the calendar on a spoken turn", () => {
  for (const text of [
    "What do I have going on tomorrow?",
    "Am I free Friday?",
    "Do I have anything due this week?",
    "How's my week looking?",
  ])
    assert.equal(voiceNeedsConnectorTools(text), true, text);
  for (const text of [
    "What is photosynthesis?",
    "Explain the free market",
    "Is there free parking in Boston?",
  ])
    assert.equal(voiceNeedsConnectorTools(text), false, text);
});

test("pass 2: a yes-or-no question is never forced to start with a hedge, and an unclear turn gets no opening", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  const yesNo = planVoiceOpening("Is the Earth round like a ball?");
  assert.equal(yesNo.kind, "starter");
  for (const entry of yesNo.starters)
    assert.doesNotMatch(entry.text, /most part|most cases|generally/iu, entry.text);
  for (const q of ["Tell me a joke please", "Sing me a little song"])
    assert.deepEqual(planVoiceOpening(q), { kind: "wait", starters: [] }, q);
});

test("pass 2: a turn's question type is attached to every measurement of that turn", async () => {
  const { createVoiceLatencyTracker } = await import("../../src/lib/voice/voice-latency.mjs");
  let clock = 1000;
  const tracker = createVoiceLatencyTracker({ now: () => clock });
  tracker.speechHeard({ lastSpeechAt: 900, committedAt: 1000 });
  tracker.speechEnded(1000);
  tracker.label("starter");
  clock = 1300;
  tracker.stage("opening");
  assert.deepEqual(tracker.records(), [
    { endpoint: 100, kind: "starter" },
    { opening: 400, kind: "starter" },
  ]);
  assert.equal(tracker.summary("starter").endpoint.count, 1);
});

test("pass 2: news, weather and TV questions about today don't wait on connected apps", () => {
  for (const text of [
    "Is there anything interesting in the news today?",
    "What's happening in the world today?",
    "Anything good on TV tonight?",
    "What's the weather going to be like tomorrow?",
  ])
    assert.equal(voiceNeedsConnectorTools(text), false, text);
  for (const text of [
    "Is there anything on my calendar today?",
    "What's going on today?",
    "Anything due tomorrow?",
    "Do I have anything due this week?",
    "Do I have a game tomorrow?",
  ])
    assert.equal(voiceNeedsConnectorTools(text), true, text);
});
