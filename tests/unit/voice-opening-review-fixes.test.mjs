// Each test here failed before its fix (PR 832 line-by-line review, Dec 16).
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createStreamingVoicePlayback } from "../../src/lib/voice/streaming-playback.mjs";
import {
  continueOpening,
  createOpeningLearner,
  planVoiceOpening,
  primeServerVoices,
} from "../../src/lib/voice/opening-plan.mjs";
import { matchResponseStarter } from "../../src/lib/voice/response-starters.mjs";
import { voiceNeedsConnectorTools, voiceShouldResearch } from "../../src/lib/voice/fast-path.mjs";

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
function harness({
  commitAt = "stream",
  writeStarter,
  serverModel = "eleven_flash_v2_5",
  prepareStarter,
} = {}) {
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
      ...(prepareStarter ? { prepareStarter } : {}),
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
  assert.equal(at("chat-b|model"), "stream", "another scope must confirm again");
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

test("bug 5: no opening is planned where the server can never honor one, and its scope follows the model", () => {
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

test("pass 3: advice and safety questions never get an opening that hedges the answer", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  for (const q of [
    "Is it safe to eat raw chicken?",
    "Should I wear a seatbelt in the back seat?",
    "Is it okay to leave a candle burning overnight?",
    "Which is better for beginners, Python or Java?",
  ]) {
    const plan = planVoiceOpening(q);
    assert.equal(plan.kind, "starter", q);
    assert.ok(plan.starters.length >= 3, q);
    for (const entry of plan.starters)
      assert.doesNotMatch(entry.text, /depends|most part|most cases|generally|general rule/iu, q);
  }
});

test("pass 3: a plain fact question never gets a hedge or a 'main idea' opening", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  for (const q of ["What is the capital of France?", "What's the tallest animal in the world?"]) {
    const plan = planVoiceOpening(q);
    assert.equal(plan.kind, "starter", q);
    assert.ok(plan.starters.length >= 3, q);
    for (const entry of plan.starters)
      assert.doesNotMatch(
        entry.text,
        /speaking|in general|main idea|at its core|basic idea|give you an idea/iu,
        q,
      );
  }
  // Asking for an explanation still gets the explanation openings.
  const explain = planVoiceOpening("Explain photosynthesis to me");
  assert.ok(explain.starters.some((entry) => entry.text === "Here's the basic idea:"));
});

test("pass 3: school and general questions that share a word with an app don't wait on connected apps", () => {
  for (const text of [
    "What events led to the American Revolution?",
    "How do I solve linear equations?",
    "How does mail get delivered?",
    "What are the best apps for studying?",
    "How many teams are in the NFL?",
    "Explain how a file system works",
    "Why do musicians read notes on a staff?",
  ])
    assert.equal(voiceNeedsConnectorTools(text), false, text);
  for (const text of [
    "What's on my calendar tomorrow?",
    "Check my email",
    "Send a message to Sam saying I'm late",
    "Remind me to call Mom at 5",
    "Draft a reply to Priya",
    "Any new messages in Slack?",
    "What's in my Google Drive?",
    "Add a meeting with Alex at 3",
    "Read my latest notes",
    "Schedule a study session for Friday",
    "What did Sarah email me about?",
    "Do I have any tasks due tomorrow?",
  ])
    assert.equal(voiceNeedsConnectorTools(text), true, text);
});

test("pass 3: settled school questions are answered at once, not after up to 4 s of web research", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  for (const text of [
    "Tell me about the American Revolution",
    "Tell me about US history",
    "Who was George Washington?",
    "When did the Battle of Saratoga happen?",
    "Where is the Liberty Bell?",
    "What happened at the Second Continental Congress?",
  ])
    assert.notEqual(planVoiceOpening(text).kind, "search", text);
  // Anything current, local or about a product still researches.
  for (const text of [
    "Who won the Super Bowl?",
    "Tell me about the iPhone 17",
    "Who is the president right now?",
    "Where is the nearest pharmacy?",
    "What happened in the news today?",
    "Tell me about the latest Claude model",
    "Who was the last person to win the Masters?",
    "What happened in 2026 with OpenAI?",
  ])
    assert.equal(planVoiceOpening(text).kind, "search", text);
  // The server decides research for a voice turn with the same rule the browser plans by.
  const chat = readFileSync(new URL("../../src/routes/api/chat.ts", import.meta.url), "utf8");
  assert.match(chat, /voiceFast\s*\?\s*voiceShouldResearch\(lastText/u);
});

test("pass 4: history, science and wars of the past are answered at once; current events still research", async () => {
  const { voiceShouldResearch } = await import("../../src/lib/voice/fast-path.mjs");
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  for (const text of [
    "When did the Revolutionary War start?",
    "How did the Revolutionary War start?",
    "What happened during the Civil War?",
    "When did the War of 1812 begin?",
    "Explain the Boston Tea Party",
    "Why did Great Britain tax the colonies?",
    "Who are the Loyalists?",
    "What is MgCl2?",
    "What is DNA?",
    "What is 5 times 7?",
  ]) {
    assert.equal(voiceShouldResearch(text), false, text);
    assert.notEqual(planVoiceOpening(text).kind, "search", text);
  }
  for (const text of [
    "When did the war in Ukraine start?",
    "What happened to interest rates?",
    "Is GTA 6 out?",
    "Who is the CEO of Nvidia?",
    "Who won the World Series?",
    "What happened in Gaza this week?",
    "Search the web for Saratoga",
  ]) {
    assert.equal(voiceShouldResearch(text), true, text);
    assert.equal(planVoiceOpening(text).kind, "search", text);
  }
});

test("pass 5: when a recorded opening fails to play, a waiting clip can still cover a long wait", async () => {
  const h = harness({ writeStarter: () => Promise.reject(new Error("decode failed")) });
  h.playback.answerText("So, basically, ");
  await h.waitFor(() => h.calls.length > 0);
  await new Promise((r) => setTimeout(r, 5));
  // The answer is slow (for example a search), and the waiting-clip timer fires.
  for (const fn of h.timers.filter(Boolean)) fn();
  await h.waitFor(() => h.calls.includes("mp3"));
  assert.ok(h.calls.includes("mp3"), "a waiting clip covers the silence");
  h.playback.segment(seg(0, "So, basically, the answer is longer than this."));
  h.playback.finish();
  await h.waitFor(() => h.calls.includes("end"));
  assert.equal(h.streams[0].text, "So, basically, the answer is longer than this.");
  assert.ok(!h.states.some(([state]) => state === "error"));
  h.playback.stop();
});

test("pass 5: a spoken explicit web search keeps its normal research limit; only optional research is capped", () => {
  const chat = readFileSync(new URL("../../src/routes/api/chat.ts", import.meta.url), "utf8");
  const cap =
    /if \(([^)]*)\)\s*researchPlan\.timeoutMs = Math\.min\(\s*researchPlan\.timeoutMs,\s*VOICE_AUTO_RESEARCH_TIMEOUT_MS/u.exec(
      chat,
    );
  assert.ok(cap, "the voice research cap is present");
  assert.match(cap[1], /voiceFast/u);
  assert.match(cap[1], /!explicitWebSearch/u);
});

test("pass 5: current sports questions research; the Patriots of 1775 are still history", async () => {
  // Only questions the shared research rule already allows; a spoken turn narrows it, never widens it.
  const { voiceShouldResearch } = await import("../../src/lib/voice/fast-path.mjs");
  for (const text of [
    "When does the Patriots game start?",
    "When is the next Patriots game?",
    "Who is the Patriots quarterback?",
    "Who plays in the Super Bowl?",
  ])
    assert.equal(voiceShouldResearch(text), true, text);
  for (const text of [
    "Who were the Patriots and Loyalists?",
    "Why did the Patriots fight the British?",
    "How did the Revolutionary War start?",
    "What happened at Saratoga?",
  ])
    assert.equal(voiceShouldResearch(text), false, text);
});

test("pass 6: everyday words that also name products or times do not send settled questions to research", async () => {
  const { voiceShouldResearch } = await import("../../src/lib/voice/fast-path.mjs");
  for (const text of [
    "Who was Claude Monet?",
    "What was Project Gemini?",
    "Why do windows fog up?",
    "When did the Open Door Policy start?",
    "Who was the last king of France?",
    "When did the last ice age end?",
    "Who was the last colonial governor of Massachusetts?",
  ])
    assert.equal(voiceShouldResearch(text), false, text);
  for (const text of [
    "Is the pharmacy open right now?",
    "Is CVS open?",
    "Is Windows 11 worth it?",
    "Is Gemini better than ChatGPT?",
    "What was the score last night?",
    "When was the last Super Bowl?",
    "Who won the last game?",
  ])
    assert.equal(voiceShouldResearch(text), true, text);
});

test("pass 6: small talk with Kova is answered directly, and a how question gets an opening that fits it", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  const { voiceShouldResearch } = await import("../../src/lib/voice/fast-path.mjs");
  for (const text of [
    "How are you?",
    "How are you doing?",
    "What's your name?",
    "What are you doing?",
    "Are you there?",
    "Can you hear me?",
    "Who are you?",
    "Do you like music?",
  ])
    assert.equal(planVoiceOpening(text).kind, "direct", text);
  assert.equal(voiceShouldResearch("Who are you?"), false);
  for (const text of [
    "How did the Revolutionary War start?",
    "How can bacteria be good?",
    "How is paper made?",
    "How are ionic bonds formed?",
  ]) {
    const plan = planVoiceOpening(text);
    assert.equal(plan.kind, "starter", text);
    for (const entry of plan.starters)
      assert.doesNotMatch(entry.text, /^Here's (?:how it works|the basic idea):$/u, text);
  }
  assert.ok(
    planVoiceOpening("How does a refrigerator work?").starters.some(
      (entry) => entry.text === "Here's how it works:",
    ),
  );
  // A polite request is planned by what it asks for, not as a yes or no question.
  const explain = planVoiceOpening("Can you explain photosynthesis?");
  assert.equal(explain.kind, "starter");
  assert.ok(explain.starters.every((entry) => entry.text !== "The short answer is"));
  assert.ok(
    planVoiceOpening("Can you tell me why the sky is blue?").starters.some(
      (entry) => entry.text === "Here's why:",
    ),
  );
  // A request for help is not a yes or no question either.
  assert.equal(planVoiceOpening("Can you help me with my essay?").starters.length, 0);
  assert.ok(
    planVoiceOpening("Can whales breathe underwater?").starters.some(
      (entry) => entry.text === "The short answer is",
    ),
  );
});

test("pass 7: a how question about life, everything or things is small talk only when it asks how they are going", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  for (const text of [
    "How is everything going?",
    "How's it going?",
    "How are things?",
    "Hows things going with you?",
    "How is life?",
    "How is your day going?",
  ])
    assert.equal(planVoiceOpening(text).kind, "direct", text);
  for (const text of [
    "How was everything made?",
    "How is life possible on Earth?",
    "How are things made in a factory?",
  ])
    assert.equal(planVoiceOpening(text).kind, "starter", text);
});

test("pass 7: settled who, when, where and how-much questions are answered at once; changing facts still research", async () => {
  const { voiceShouldResearch } = await import("../../src/lib/voice/fast-path.mjs");
  for (const text of [
    "Who is Zeus?",
    "Who is the author of Hamlet?",
    "Who is the main character in The Outsiders?",
    "When is Christmas?",
    "When will the sun die?",
    "Where can I find the Liberty Bell?",
    "How much does the Earth weigh?",
    "Compare ionic and covalent bonds",
    "Explain Article 1 of the Constitution",
    "What does Amendment 10 say?",
    "What is Chapter 5 of the Constitution about?",
  ])
    assert.equal(voiceShouldResearch(text), false, text);
  for (const text of [
    "Who is the CEO of Nvidia?",
    "Who is the current president?",
    "Who is the queen of England?",
    "Who is Taylor Swift dating?",
    "When is the next Patriots game?",
    "When does Target open?",
    "Where can I buy a PS5?",
    "How much does a Tesla cost?",
    "How much does a teacher make?",
    "Is GTA 6 out?",
    "Compare the Pixel 10 and iPhone 17",
  ])
    assert.equal(voiceShouldResearch(text), true, text);
});

test("pass 7: quick how questions and questions to Kova get no opening that cannot fit", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  const kinds = (q) => planVoiceOpening(q);
  for (const q of [
    "How do you say hello in Spanish?",
    "How do you spell necessary?",
    "How do you pronounce quinoa?",
    "How do you think the universe began?",
  ])
    assert.notEqual(kinds(q).kind, "starter", q);
  for (const q of [
    "How do you feel about cats?",
    "How do you know that?",
    "Tell me about yourself",
    "Can I ask you something?",
  ])
    assert.equal(kinds(q).kind, "direct", q);
  // A real procedure still gets its step openings.
  assert.equal(kinds("How do I change a tire?").starters[0].text, "First,");
  // "Which planet is the biggest?" is a fact: no advice openings in front of it.
  const which = kinds("Which planet is the biggest?").starters.map((s) => s.text);
  for (const text of ["The important thing is", "The key point is", "What matters here is"])
    assert.ok(!which.includes(text), text);
  assert.ok(which.length > 0);
  // Asking for a recommendation is still advice.
  assert.ok(
    kinds("Which phone is better for gaming?").starters.some(
      (s) => s.text === "The important thing is",
    ),
  );
});

test("pass 7: damaged opening memory on the device starts fresh instead of throwing", () => {
  for (const saved of [
    { recent: 5, samples: [], servers: {} },
    { recent: "x", samples: [], servers: {} },
    { recent: {}, samples: [null, 3, { at: "soon", mode: "begin" }], servers: {} },
    { recent: [], samples: [], servers: { v: "bad" } },
    { recent: { v: "starter-01" }, samples: [], servers: null },
  ]) {
    const store = new Map([["k", JSON.stringify(saved)]]);
    const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
    const learner = createOpeningLearner({ storage, key: "k", now: () => 1_000 });
    assert.doesNotThrow(() => {
      learner.remember("v", "starter-02");
      learner.record({ mode: "begin", leadMs: 10, gapMs: 5 });
      learner.enabled();
      learner.commitAt(900, { voiceId: "v", scope: "s", clip: { modelId: "m" } });
    }, JSON.stringify(saved));
    assert.deepEqual(learner.recent("v").at(-1), "starter-02", JSON.stringify(saved));
    // What it saves back reads cleanly next time.
    const again = createOpeningLearner({ storage, key: "k", now: () => 1_000 });
    assert.equal(again.recent("v").at(-1), "starter-02", JSON.stringify(saved));
  }
});

test("pass 7: each listening sample uses an opening the planner really picks for its question", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  const script = readFileSync(
    new URL("../../scripts/voice/listen-and-measure.mjs", import.meta.url),
    "utf8",
  );
  const questions = {
    "3-opening-history": "What is the history of the United States?",
    "4-opening-why": "Why is the sky blue?",
    "5-opening-compare": "Is the iPad Pro better than the MacBook Air for school?",
  };
  for (const [name, question] of Object.entries(questions)) {
    const match = new RegExp(`name: "${name}",\\s*opening: "([^"]+)"`, "u").exec(script);
    assert.ok(match, name);
    const fits = planVoiceOpening(question).starters.map((entry) => entry.text);
    assert.ok(fits.includes(match[1]), `${name}: "${match[1]}" is not chosen for "${question}"`);
  }
});

test("pass 8: calendar words in history and school questions don't wait on connected apps", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  for (const text of [
    "What happened at the first meeting of the Continental Congress?",
    "Who attended the meeting at Philadelphia?",
    "How does the Mayan calendar work?",
    "Why was the Julian calendar replaced?",
    "What is the economic outlook for next year?",
  ]) {
    assert.equal(voiceNeedsConnectorTools(text), false, text);
    assert.notEqual(planVoiceOpening(text).kind, "wait", text);
  }
  for (const text of [
    "Any meetings tomorrow?",
    "When is my next meeting?",
    "What meetings do I have?",
    "Is there a meeting today?",
    "When is the meeting with Alex?",
    "Move my dentist appointment to Friday",
    "Check Outlook",
    "What's on my calendar?",
  ])
    assert.equal(voiceNeedsConnectorTools(text), true, text);
});

test("pass 8: an opening whose recording can't be used is not picked again, and a dropped download is retried", async () => {
  const { createAckCache } = await import("../../src/lib/voice/acknowledgments.mjs");
  const { RESPONSE_STARTERS } = await import("../../src/lib/voice/response-starters.mjs");
  const { createHash } = await import("node:crypto");
  const bytes = new Uint8Array(4000).fill(3);
  const meta = (starter) => ({
    provider: "elevenlabs",
    text: starter.text,
    modelId: "eleven_flash_v2_5",
    bytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    voiceFingerprint: "b".repeat(64),
    durationMs: 800,
  });
  const [broken, flaky] = RESPONSE_STARTERS;
  let flakyFails = true;
  const cache = createAckCache({
    useManifest: true,
    fetchImpl: async (url) => {
      if (url.endsWith("/manifest.json"))
        return Response.json({
          voiceId: "jessica",
          clips: { [broken.id]: meta(broken), [flaky.id]: meta(flaky) },
        });
      if (url.includes(broken.id)) return new Response("gone", { status: 404 });
      if (url.includes(flaky.id) && flakyFails) {
        flakyFails = false;
        throw new TypeError("network dropped");
      }
      return new Response(bytes, { headers: { "Content-Type": "audio/mpeg" } });
    },
  });
  await cache.warm("jessica");
  await cache.prefetchStarters("jessica", [broken, flaky]);
  assert.equal(await cache.getStarter("jessica", broken), null);
  assert.equal(
    cache.hasStarter("jessica", broken),
    false,
    "a recording that can't be used is not offered again",
  );
  assert.equal(cache.hasStarter("jessica", flaky), true);
  const clip = await cache.getStarter("jessica", flaky);
  assert.ok(clip, "a download lost to the network is tried again on the next turn");
  assert.equal(clip.durationMs, 800);
});

test("pass 9: history meetings, 'explain it to me' and the economic outlook don't wait on connected apps", () => {
  for (const question of [
    "What happened at the meeting with the British in 1774?",
    "Why did the colonists hold a meeting with the king's governor?",
    "Explain the Mayan calendar to me",
    "What is the outlook for the economy today?",
  ])
    assert.equal(voiceNeedsConnectorTools(question), false, question);
  for (const question of [
    "Any meetings tomorrow?",
    "Do I have a meeting with Alex?",
    "When's the meeting with Alex?",
    "When is my next meeting?",
    "Is there a meeting today?",
    "Move my dentist appointment to Friday",
    "Check Outlook",
    "What's on my Outlook calendar?",
    "Did I miss anything in Outlook today?",
  ])
    assert.equal(voiceNeedsConnectorTools(question), true, question);
});

test("pass 9: a waiting clip lost to the network is tried again, not dropped for the whole page", async () => {
  const { createAckCache } = await import("../../src/lib/voice/acknowledgments.mjs");
  const bytes = new Uint8Array(16000).fill(5);
  let drops = 2;
  const cache = createAckCache({
    fetchImpl: async () => {
      if (drops > 0) {
        drops--;
        throw new TypeError("network dropped");
      }
      return new Response(bytes, { headers: { "Content-Type": "audio/mpeg" } });
    },
    // Always the original clip, so the second turn asks for the same file.
    random: () => 0,
  });
  assert.equal(await cache.get("jessica", "generic"), null);
  const clip = await cache.get("jessica", "generic");
  assert.ok(clip, "the next turn downloads the clip again");
  assert.equal(clip.text, "Give me a moment.");
});

test("pass 9: an answer that is only the recorded opening is not signed as a finished reply", async () => {
  const { relayEligibleVoiceChat } =
    await import("../../src/lib/voice/chat-model-receipt.server.mjs");
  const { voiceModelPolicy } =
    await import("../../src/lib/voice/openai-model-eligibility.server.mjs");
  const policy = voiceModelPolicy(
    (key) =>
      ({
        KOVA_VOICE_OPENAI_MODELS_JSON: '["fixture-model"]',
        KOVA_VOICE_MODEL_PROOF_SECRET: "fixture-only-signing-key-with-enough-bytes",
      })[key],
  );
  const identity = {
    ownerId: "o",
    chatId: "c",
    messageId: "m",
    provider: "openai",
    modelId: "fixture-model",
  };
  const sse = (frames) =>
    new ReadableStream({
      start(controller) {
        for (const frame of frames) controller.enqueue(new TextEncoder().encode(frame));
        controller.close();
      },
    });
  const frame = (choice) => `data: ${JSON.stringify({ choices: [choice] })}\n\n`;
  for (const frames of [
    // The model sent nothing at all.
    [frame({ delta: {}, finish_reason: "stop" }), "data: [DONE]\n\n"],
    // The model only repeated the opening.
    [frame({ delta: { content: "So, basically," }, finish_reason: "stop" }), "data: [DONE]\n\n"],
  ]) {
    const emitted = [];
    const receipt = await relayEligibleVoiceChat(sse(frames), {
      policy,
      identity,
      emit: (value) => emitted.push(value),
      opening: { id: "starter-01", text: "So, basically," },
    });
    assert.equal(receipt, null);
    const segments = emitted
      .map((value) => JSON.parse(value.slice("data: ".length)).choices[0].delta)
      .filter((d) => d.kind === "voice_segment");
    assert.deepEqual(segments, [], "no segment speaks the opening again");
  }
});

test("pass 10: the browser treats a reply that only repeats its opening as no answer", async () => {
  const { onlyOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  const opening = "So, basically,";
  assert.equal(onlyOpening("So, basically,", opening), true);
  assert.equal(onlyOpening("So, basically, ", opening), true);
  assert.equal(onlyOpening("So, basically, ...", opening), true);
  assert.equal(onlyOpening("So, basically, yes.", opening), false);
  assert.equal(onlyOpening("It's 9 PM.", opening), false, "an answer without the opening");
  assert.equal(onlyOpening("  ", undefined), true);
  assert.equal(onlyOpening("Hello.", undefined), false);
  // The spoken turn refuses such a reply instead of storing and speaking the opening alone.
  const dialog = readFileSync("src/components/ComposerVoiceDialog.tsx", "utf8");
  assert.match(dialog, /onlyOpening\(reply\.content, streaming\?\.events\.openingText\)/u);
  assert.match(dialog, /openingText: opening\?\.entry\.text/u);
});

test("pass 10: a voice's recording list lost to the network is fetched again, so openings still work", async () => {
  const { createAckCache } = await import("../../src/lib/voice/acknowledgments.mjs");
  const { RESPONSE_STARTERS } = await import("../../src/lib/voice/response-starters.mjs");
  const { createHash } = await import("node:crypto");
  const bytes = new Uint8Array(4000).fill(3);
  const [starter] = RESPONSE_STARTERS;
  const clips = {
    [starter.id]: {
      provider: "elevenlabs",
      text: starter.text,
      modelId: "eleven_flash_v2_5",
      bytes: bytes.byteLength,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      voiceFingerprint: "b".repeat(64),
      durationMs: 800,
    },
  };
  for (const failure of ["network", "server"]) {
    let manifestFails = 1;
    const cache = createAckCache({
      useManifest: true,
      fetchImpl: async (url) => {
        if (url === "/voice-acks/jessica/manifest.json") {
          if (manifestFails > 0) {
            manifestFails--;
            if (failure === "network") throw new TypeError("network dropped");
            return new Response("busy", { status: 503 });
          }
          return Response.json({ voiceId: "jessica", clips });
        }
        if (url === "/voice-acks/manifest.json") return new Response(null, { status: 404 });
        return new Response(bytes, { headers: { "Content-Type": "audio/mpeg" } });
      },
    });
    await cache.warm("jessica");
    assert.equal(cache.hasStarter("jessica", starter), false, failure);
    // The next turn asks again and finds the recordings.
    await cache.warm("jessica");
    assert.equal(cache.hasStarter("jessica", starter), true, failure);
    assert.ok(await cache.getStarter("jessica", starter), failure);
  }
});

test("pass 10: a voice with no recording list of its own is not asked again every turn", async () => {
  const { createAckCache } = await import("../../src/lib/voice/acknowledgments.mjs");
  const urls = [];
  const cache = createAckCache({
    useManifest: true,
    fetchImpl: async (url) => {
      urls.push(url);
      if (url.endsWith("manifest.json")) return new Response(null, { status: 404 });
      return new Response(new Uint8Array(16000), { headers: { "Content-Type": "audio/mpeg" } });
    },
  });
  await cache.warm("jessica");
  await cache.warm("jessica");
  assert.equal(urls.filter((url) => url === "/voice-acks/jessica/manifest.json").length, 1);
  assert.equal(urls.filter((url) => url === "/voice-acks/manifest.json").length, 1);
});

test("pass 11: questions about how the world works answer at once, without web research", async () => {
  const { voiceShouldResearch } = await import("../../src/lib/voice/fast-path.mjs");
  for (const question of [
    "Where do penguins live?",
    "How do animals live in the desert?",
    "What causes weather?",
    "What is the difference between weather and climate?",
    "How long do cats live?",
    "What is a stock?",
    "How does the stock market work?",
    "What does release mean in chemistry?",
    "Why do prices go up?",
    "Explain the election process in the US",
    "How does an election work?",
    "How do you calculate a test score average?",
    "Who won the Battle of Saratoga?",
    "Who won the War of 1812?",
  ])
    assert.equal(voiceShouldResearch(question), false, question);
});

test("pass 11: questions about today, the news or how something stands now still research", async () => {
  const { voiceShouldResearch } = await import("../../src/lib/voice/fast-path.mjs");
  for (const question of [
    "Whats the weather today",
    "What is the weather this weekend?",
    "What happened today",
    "Latest news on Apple",
    "How is the stock market doing today?",
    "Why is the stock market down?",
    "What is a good stock to buy now?",
    "Who won the Super Bowl?",
    "Who won the game last night?",
    "Who won the 2024 election?",
    "Explain the latest iPhone",
    "How does ChatGPT work?",
    "How much does a PS5 cost?",
    "Is it going to rain tomorrow?",
    "Search the web for how vaccines work",
  ])
    assert.equal(voiceShouldResearch(question), true, question);
});

test("pass 11: a two-word request for an explanation opens with a recorded starter", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  for (const question of ["Explain photosynthesis", "Define democracy"]) {
    const plan = planVoiceOpening(question);
    assert.equal(plan.kind, "starter", question);
    assert.ok(plan.starters.length > 0, question);
  }
  // Short follow-ups are still answered directly.
  for (const question of ["why?", "and then?", "Thanks Kova"])
    assert.equal(planVoiceOpening(question).kind, "direct", question);
});

test("pass 11: a talk-over before any turn still lets that turn be labeled and timed", async () => {
  const { createVoiceLatencyTracker } = await import("../../src/lib/voice/voice-latency.mjs");
  let clock = 0;
  const tracker = createVoiceLatencyTracker({ now: () => clock });
  tracker.interruptRequested();
  assert.doesNotThrow(() => tracker.label("direct"));
  clock = 5;
  tracker.stage("firstSegment");
  tracker.interruptSilenced();
  const records = tracker.records();
  assert.deepEqual(
    records.map((record) => Object.keys(record).find((key) => key !== "kind")),
    ["firstSegment", "interrupt"],
  );
  assert.ok(records.every((record) => record.kind === "direct"));
});

test("pass 12: how the weather, prices and stocks stand now still research", async () => {
  const { voiceShouldResearch } = await import("../../src/lib/voice/fast-path.mjs");
  for (const question of [
    "How is the weather?",
    "How is the weather in Boston?",
    "How does the forecast look?",
    "How are stocks?",
    "How is Apple stock?",
    "Why are gas prices so high?",
    "Why did Apple stock drop?",
  ])
    assert.equal(voiceShouldResearch(question), true, question);
  // How something is made or works is still answered at once.
  for (const question of [
    "How is glass made?",
    "How are rainbows formed?",
    "How are cells and atoms related?",
    "Why do prices go up?",
    "What is a stock?",
    "How does the stock market work?",
    "What causes weather?",
  ])
    assert.equal(voiceShouldResearch(question), false, question);
});

test("pass 13: questions about how prices, markets or an election are going right now still research", async () => {
  const { voiceShouldResearch } = await import("../../src/lib/voice/fast-path.mjs");
  for (const question of [
    "Why does gas cost so much these days?",
    "Why do stocks keep falling?",
    "Why do gas prices keep rising?",
    "Why are prices still going up?",
    "How is the election being decided?",
  ])
    assert.equal(voiceShouldResearch(question), true, question);
  // A question about how something works or is made is still answered at once.
  for (const question of [
    "Why do prices go up?",
    "Why do stocks exist?",
    "How is a human being formed?",
    "How is the president elected?",
    "Why is the sky blue?",
  ])
    assert.equal(voiceShouldResearch(question), false, question);
});

test("pass 14: a request for a recommendation opens like advice, not like an explanation", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  const advice = ["The short answer is", "The important thing is", "What matters here is"];
  for (const q of [
    "What should I eat for dinner?",
    "What would you recommend for a 13 year old?",
    "What's the best laptop for school?",
    "What is the best way to study for a history quiz?",
    "What's better, Python or JavaScript?",
    "Who should I ask for help with math?",
  ]) {
    const plan = planVoiceOpening(q);
    assert.equal(plan.kind, "starter", q);
    const texts = plan.starters.map((entry) => entry.text);
    for (const text of ["So, basically,", "In simple terms,", "To put it simply,"])
      assert.ok(!texts.includes(text), `${q}: "${text}" does not fit a recommendation`);
    assert.ok(
      advice.some((text) => texts.includes(text)),
      q,
    );
  }
  // A plain fact still gets the plain openings.
  for (const q of [
    "What is the capital of France?",
    "Which planet is the biggest?",
    "What did Washington choose to do?",
  ])
    assert.ok(
      planVoiceOpening(q).starters.some((entry) => entry.text === "In short,"),
      q,
    );
});

test("pass 15: a request for good ideas, tips or suggestions never opens like an explanation", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  for (const q of [
    "What are some good books for teens?",
    "What's a good way to make friends?",
    "What are some tips for a history quiz?",
    "What are some ideas for a science project?",
    "What would you suggest for a birthday gift?",
  ]) {
    const texts = planVoiceOpening(q).starters.map((entry) => entry.text);
    for (const explanation of ["So, basically,", "In simple terms,", "To put it simply,"])
      assert.ok(!texts.includes(explanation), `${q} -> ${texts.join(" | ")}`);
  }
});

test("pass 15: a question about who did something opens only with openings that fit a name", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  for (const q of ["Who wrote the Declaration of Independence?", "Who is Zeus?"]) {
    const texts = planVoiceOpening(q).starters.map((entry) => entry.text);
    assert.deepEqual(texts.sort(), ["In short,", "The short answer is"], q);
  }
});

test("pass 15: the time or date somewhere else is answered directly, with no opening", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  for (const q of ["What time is it in Tokyo?", "What's the date in London?"])
    assert.deepEqual(planVoiceOpening(q), { kind: "direct", starters: [] }, q);
});

test("pass 15: telling Kova how you feel today does not wait on a web search", async () => {
  const { voiceShouldResearch } = await import("../../src/lib/voice/fast-path.mjs");
  for (const q of [
    "I'm sad today",
    "I'm tired today",
    "I had a bad day today",
    "I'm so happy right now",
  ])
    assert.equal(voiceShouldResearch(q), false, q);
  for (const q of [
    "I'm going to Boston tomorrow, what's the weather?",
    "I'm wondering who won the game last night",
    "I'm curious about the latest news today",
  ])
    assert.equal(voiceShouldResearch(q), true, q);
});

test("pass 15: a percentage or Kova's own favorite is answered directly, with no opening", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  for (const q of [
    "What's 15 percent of 80?",
    "What is 20% of 50?",
    "What's your favorite color?",
    "Do you have a favorite movie?",
  ])
    assert.deepEqual(planVoiceOpening(q), { kind: "direct", starters: [] }, q);
});

test("pass 15: a why-question about the user's own situation never promises one definite reason", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  for (const q of [
    "Why does my stomach hurt?",
    "Why is my phone so slow?",
    "Why do I feel tired?",
  ]) {
    const texts = planVoiceOpening(q).starters.map((entry) => entry.text);
    assert.ok(texts.length, q);
    for (const definite of ["Here's why:", "The reason is"])
      assert.ok(!texts.includes(definite), `${q} -> ${texts.join(" | ")}`);
  }
  assert.ok(
    planVoiceOpening("Why is the sky blue?")
      .starters.map((entry) => entry.text)
      .includes("Here's why:"),
  );
});

test("pass 15: small talk and questions about Kova itself are answered directly", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  const { voiceShouldResearch } = await import("../../src/lib/voice/fast-path.mjs");
  for (const q of [
    "What can you do?",
    "What else can you help me with?",
    "Who made you?",
    "Who created you?",
    "Who is your creator?",
    "What's new with you?",
    "What's going on?",
    "What's up with you?",
  ]) {
    assert.deepEqual(planVoiceOpening(q), { kind: "direct", starters: [] }, q);
    assert.equal(voiceShouldResearch(q), false, q);
  }
  // A question about the world still gets its normal plan.
  assert.notEqual(planVoiceOpening("What can you do with leftover rice?").kind, "direct");
  assert.notEqual(planVoiceOpening("Who made the first airplane?").kind, "direct");
});

test("pass 15: an opinion or a question about what Kova just said gets no forced opening", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  for (const q of [
    "What do you think about cats?",
    "What do you think of this plan?",
    "What did you say?",
    "What did you just say?",
    "What were you saying?",
  ])
    assert.deepEqual(planVoiceOpening(q).starters, [], q);
  // Asking for advice still opens like advice.
  assert.ok(planVoiceOpening("What do you think I should do?").starters.length);
});

test("pass 16: a question said as a statement still gets the research typed chat would do", async () => {
  const { voiceShouldResearch } = await import("../../src/lib/voice/fast-path.mjs");
  for (const q of [
    "I was wondering if it will snow tomorrow.",
    "I'm wondering whether school is closed tomorrow.",
    "I'm trying to find out when the game starts tonight.",
    "I'm excited about the game tonight",
  ])
    assert.equal(voiceShouldResearch(q), true, q);
});

test("pass 16: traffic or a road or store that may be closed now still researches", async () => {
  const { voiceShouldResearch } = await import("../../src/lib/voice/fast-path.mjs");
  for (const q of [
    "How's traffic on the Mass Pike?",
    "Is the Mass Pike closed?",
    "Is Route 128 closed?",
    "Is Trader Joe's closed?",
  ])
    assert.equal(voiceShouldResearch(q), true, q);
});

test("pass 16: facts that change (a team, an owner, wealth, a line running, a yearly date) still research", async () => {
  const { voiceShouldResearch } = await import("../../src/lib/voice/fast-path.mjs");
  for (const q of [
    "Is Tom Brady retired?",
    "Where does Jayson Tatum play?",
    "What team is Jayson Tatum on?",
    "Is Logan Airport busy?",
    "Who owns the Boston Celtics?",
    "What does Elon Musk own?",
    "What is Elon Musk's net worth?",
    "How rich is Jeff Bezos?",
    "Is the Red Line running?",
    "When is the Boston Marathon?",
    "When is spring break for Massachusetts schools?",
  ])
    assert.equal(voiceShouldResearch(q), true, q);
  // Settled facts still answer at once.
  for (const q of [
    "What is the MBTA?",
    "Where is Weston Massachusetts?",
    "Who owned the colonies?",
  ])
    assert.equal(voiceShouldResearch(q), false, q);
});

test("pass 16: where a historical person lived is history, not a live stream", async () => {
  const { voiceShouldResearch } = await import("../../src/lib/voice/fast-path.mjs");
  for (const q of ["Where did George Washington live?", "Where did Abraham Lincoln live?"])
    assert.equal(voiceShouldResearch(q), false, q);
  assert.equal(voiceShouldResearch("Where can I watch the Celtics game live?"), true);
});

test("pass 16: a request for names, ideas or a list gets no opening that expects one point", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  for (const q of [
    "What's a good name for a dog?",
    "What are some good books for teens?",
    "What are some ideas for a science project?",
    "What would you suggest for a birthday gift?",
  ])
    assert.deepEqual(planVoiceOpening(q).starters, [], q);
  // Advice about a way to do something still opens like advice.
  const texts = planVoiceOpening("What's a good way to make friends?").starters.map((e) => e.text);
  assert.ok(texts.includes("The important thing is"), texts.join(" | "));
});

test("pass 16: a turn the server researches is never planned as direct, so a waiting clip can cover the search", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  const { voiceShouldResearch } = await import("../../src/lib/voice/fast-path.mjs");
  for (const q of [
    "What's the date of the next Celtics game?",
    "What's the time of the Patriots game?",
    "What's the date of the Super Bowl?",
    "Weather?",
    "What's up with the Celtics?",
  ])
    if (voiceShouldResearch(q)) assert.equal(planVoiceOpening(q).kind, "search", q);
    else assert.notEqual(planVoiceOpening(q).kind, "direct", q);
});

test("pass 16: the time or date in another place is answered from the real clock, with no search", async () => {
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  const { voiceShouldResearch, voiceTimeContext } =
    await import("../../src/lib/voice/fast-path.mjs");
  for (const q of [
    "What time is it in Tokyo?",
    "What's the date in London right now?",
    "What time is it in Paris now?",
    "What day is it in Australia today?",
    "Hey Kova, what time is it in New York City?",
  ]) {
    assert.equal(voiceShouldResearch(q), false, q);
    assert.deepEqual(planVoiceOpening(q), { kind: "direct", starters: [] }, q);
  }
  // The model is told the exact current time, so it can convert it.
  const context = voiceTimeContext(new Date("2026-12-17T05:42:31Z"));
  assert.match(context, /2026-12-17 05:42 UTC/u);
  const chat = readFileSync(new URL("../../src/routes/api/chat.ts", import.meta.url), "utf8");
  assert.match(
    chat,
    /\(voiceFast && voiceNeedsTimeContext\(lastText\) \? voiceTimeContext\(\) : ""\)/u,
  );
});

test("pass 17: per-turn voice instructions sit after the stable prompt, and the clock is added only when asked", async () => {
  const { voiceNeedsTimeContext } = await import("../../src/lib/voice/fast-path.mjs");
  for (const q of [
    "What time is it in Tokyo?",
    "What's the date in London right now?",
    "What time does the sun set in Paris?",
    "How long until midnight?",
    "What time zone is Chicago in?",
  ])
    assert.equal(voiceNeedsTimeContext(q), true, q);
  // An ordinary question keeps the prompt identical from turn to turn, so the
  // provider can reuse its cached prefix (faster first words, cheaper input).
  for (const q of ["Why is the sky blue?", "Hi", "Tell me a joke", "What is ionic bonding?"])
    assert.equal(voiceNeedsTimeContext(q), false, q);
  const chat = readFileSync(new URL("../../src/routes/api/chat.ts", import.meta.url), "utf8");
  assert.match(
    chat,
    /\(voiceFast && voiceNeedsTimeContext\(lastText\) \? voiceTimeContext\(\) : ""\)/u,
  );
  const at = (text) => chat.indexOf(text);
  // The opening and the clock change per turn: they come after every stable
  // block (memory, summary, project, tools) and just before the date line.
  for (const stable of ["memoryBlock +", "projectBlock +", "toolInstruction +"]) {
    assert.ok(at("openingInstruction(voiceOpening)") > at(stable), stable);
    assert.ok(at("voiceTimeContext() :") > at(stable), stable);
  }
  assert.ok(at("voiceTimeContext() :") < at("buildCurrentDateInstruction(timezone, locale) +"));
});

test("pass 17: every way of asking the time somewhere is answered directly from the clock, with no search", async () => {
  const { voiceShouldResearch, voiceNeedsTimeContext } =
    await import("../../src/lib/voice/fast-path.mjs");
  const { planVoiceOpening } = await import("../../src/lib/voice/opening-plan.mjs");
  for (const q of [
    "What's the local time in Rome?",
    "What time is it right now in Rome?",
    "Tell me the time in Paris",
    "Is it nighttime in Tokyo right now?",
    "Is it morning in Sydney?",
    "Do you know what time it is in London?",
    "What time is it over in Japan?",
    "What time zone is Denver in?",
    "How long until midnight?",
  ]) {
    assert.equal(voiceShouldResearch(q), false, q);
    assert.equal(voiceNeedsTimeContext(q), true, q);
    assert.equal(planVoiceOpening(q).kind, "direct", q);
  }
  // A question that only starts with "what time" is not about the clock.
  assert.equal(voiceNeedsTimeContext("What time period was the Renaissance?"), false);
  assert.notEqual(planVoiceOpening("What time period was the Renaissance?").kind, "direct");
});

test("pass 17: latency counts the moment sound leaves the speaker, not when it was scheduled", async () => {
  // The tracker adds the scheduling lead and the device's output latency.
  const { createVoiceLatencyTracker } = await import("../../src/lib/voice/voice-latency.mjs");
  let clock = 1000;
  const tracker = createVoiceLatencyTracker({ now: () => clock });
  tracker.speechEnded(1000);
  clock = 1300;
  tracker.audible({ substantive: true, delayMs: 75 });
  const [feedback, substantive] = tracker.records();
  assert.equal(feedback.firstFeedback, 375);
  assert.equal(substantive.firstSubstantive, 375);

  const starts = [];
  // A streamed PCM block still gets 30 ms of scheduling lead plus output latency.
  const sinkModule = await import("../../src/lib/voice/webaudio-sink.mjs?pass17=1");
  class Ctx {
    state = "running";
    currentTime = 5;
    outputLatency = 0.045;
    destination = {};
    resume() {
      return Promise.resolve();
    }
    createBuffer(_c, length, rate) {
      const s = new Float32Array(length);
      return { duration: length / rate, sampleRate: rate, getChannelData: () => s };
    }
    createAnalyser() {
      return { connect() {}, disconnect() {}, getFloatTimeDomainData() {} };
    }
    createBufferSource() {
      return {
        connect() {},
        start(at) {
          starts.push(at);
        },
        stop() {},
      };
    }
    decodeAudioData(_bytes, done) {
      const clip = this.createBuffer(1, 24000, 24000);
      clip.getChannelData(0).fill(0.5);
      done(clip);
    }
  }
  globalThis.AudioContext = Ctx;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  const delays = [];
  const sink = sinkModule.createWebAudioSegmentSink({
    signal: new AbortController().signal,
    onPlaying: (delayMs) => delays.push(delayMs),
    onEnded() {},
    onError() {},
  });
  await sink.writePcm(new Uint8Array(1920).fill(16));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(delays.length, 1);
  assert.ok(Math.abs(delays[0] - 75) < 0.5, String(delays[0]));

  // A complete opening starts immediately, still counting the output device.
  const opening = sinkModule.createWebAudioSegmentSink({
    signal: new AbortController().signal,
    onPlaying: (delayMs) => delays.push(delayMs),
    onEnded() {},
    onError() {},
  });
  const bytes = new Uint8Array(32);
  opening.prepareStarter(bytes);
  await opening.writeStarter(bytes);
  assert.deepEqual(starts, [5.03, 5]);
  assert.equal(delays[1], 45);

  // A 120 ms first delivery can play now. The next 80 ms must join exactly.
  const buffered = sinkModule.createWebAudioSegmentSink({
    signal: new AbortController().signal,
    onPlaying: (delayMs) => delays.push(delayMs),
    onEnded() {},
    onError() {},
  });
  await buffered.writePcm(new Uint8Array(9600).fill(16));
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(starts.slice(2), [5, 5.12]);
  assert.equal(delays[2], 45);
  buffered.dispose();
  opening.dispose();
  sink.dispose();

  // The playback engine passes the sink's delay to the tracker.
  const playback = readFileSync(
    new URL("../../src/lib/voice/streaming-playback.mjs", import.meta.url),
    "utf8",
  );
  assert.match(playback, /onPlaying: \(delayMs\) =>/u);
  assert.match(playback, /tracker\?\.audible\(\{ substantive, delayMs \}\)/u);
});

test("pass 17: an opening starts at the end of speech on the first explanation of a new chat or page once its model was honored", () => {
  let clock = 0;
  const memory = new Map();
  const storage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
  const learner = createOpeningLearner({ storage, now: () => clock });
  learner.server({ voiceId: "jessica", modelId: "eleven_flash_v2_5", fingerprint: FP });
  const clip = { modelId: "eleven_flash_v2_5", voiceFingerprint: FP };
  const at = (l, scope, durationMs = 900) =>
    l.commitAt(durationMs, { voiceId: "jessica", scope, clip });
  assert.equal(at(learner, "model-a"), "stream", "never honored for this model yet");
  learner.answered("model-a", true);
  // No turns measured yet: start right away rather than wait for the server.
  assert.equal(at(learner, "model-a"), "begin");
  // A reload (or a new chat with the same model) keeps what the server honored.
  const reloaded = createOpeningLearner({ storage, now: () => clock });
  assert.equal(at(reloaded, "model-a"), "begin");
  assert.equal(at(reloaded, "model-b"), "stream", "another model must confirm again");
  // A short natural pause after the opening is fine; a long one waits for the server.
  for (const leadMs of [1300, 1250, 1400]) reloaded.record({ mode: "begin", leadMs });
  assert.equal(at(reloaded, "model-a", 900), "begin", "at most 500 ms of pause");
  assert.equal(at(reloaded, "model-a", 600), "stream", "an 800 ms pause is too long");
  // Two long pauses in the last four joins stop early starts.
  reloaded.record({ mode: "begin", gapMs: 900 });
  reloaded.record({ mode: "begin", gapMs: 950 });
  assert.equal(at(reloaded, "model-a", 2000), "stream");
  // What the server honored is forgotten after a day, or at once on a refusal.
  const fresh = createOpeningLearner({ storage, now: () => clock });
  fresh.answered("model-c", true);
  assert.equal(at(fresh, "model-c", 2000), "stream", "rough begins still count on this device");
  clock += 31 * 60_000;
  assert.equal(at(fresh, "model-c", 2000), "begin");
  fresh.answered("model-c", false);
  assert.equal(at(fresh, "model-c", 2000), "stream");
  fresh.answered("model-a", true);
  clock += 25 * 60 * 60_000;
  assert.equal(at(fresh, "model-a", 2000), "stream");
  // Damaged memory never throws and never trusts a scope.
  memory.set(
    "kova.voice.openings.v1",
    JSON.stringify({
      servers: { jessica: { modelId: "eleven_flash_v2_5", fingerprint: FP } },
      honored: { "model-a": "soon" },
    }),
  );
  assert.equal(at(createOpeningLearner({ storage, now: () => clock }), "model-a"), "stream");
});

test("pass 17: an opening's scope is the model, so a new chat does not wait for the server again", () => {
  const index = readFileSync("src/routes/index.tsx", "utf8");
  assert.match(
    index,
    /active\?\.kova \|\| selectedWorkflowSkill\s*\? undefined\s*: `model:\$\{hostedModel \?\? "default"\}`/u,
  );
});

test("pass 17: opening Voice loads what the first spoken turn needs before it is spoken", async () => {
  // Pass 19: the preload lives in the composer, outside the first page's size limit.
  const composer = readFileSync("src/components/ChatInput.tsx", "utf8");
  assert.match(
    composer,
    /if \(voiceMode !== "voice"\) return;[\s\S]{0,400}import\("@\/lib\/composer-voice-turn"\)\s*\.then\(\(turn\) => turn\.preloadVoiceTurn\(\)\)/u,
  );
  // The turn module loads the chat request's own pieces.
  const turn = readFileSync("src/lib/composer-voice-turn.ts", "utf8");
  assert.match(
    turn,
    /export function preloadVoiceTurn\(\) \{\s*return import\("\.\/chat-summary-snapshot\.mjs"\)\.then\(\s*\(transport\) => transport\.preloadChatRequest\(\{ voice: true \}\),/u,
  );
  const { preloadChatRequest } = await import("../../src/lib/chat-summary-snapshot.mjs");
  assert.equal(typeof preloadChatRequest, "function");
  const snapshot = readFileSync("src/lib/chat-summary-snapshot.mjs", "utf8");
  const body = /export function preloadChatRequest[\s\S]*?\n\}\n/u.exec(snapshot)?.[0] ?? "";
  for (const module of [
    "../components/PersonalitySliders.tsx",
    "./voice/preference.ts",
    "../integrations/supabase/client",
  ])
    assert.ok(body.includes(`import("${module}")`), module);
});

test("pass 17: the listening script says an opening covers the wait only when it does", () => {
  const script = readFileSync(
    new URL("../../scripts/voice/listen-and-measure.mjs", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    script,
    /rows\.push\(\[sample\.name, Math\.round\(rest\.firstByteMs\), `\$\{leadMs\} ms of opening covers it`\]\)/u,
  );
  assert.match(script, /const pauseMs = Math\.round\(rest\.firstByteMs\) - leadMs;/u);
  assert.match(
    script,
    /pauseMs <= 0\s*\?\s*`\$\{leadMs\} ms of opening covers it`\s*:\s*`\$\{leadMs\} ms of opening, then a \$\{pauseMs\} ms pause`/u,
  );
  // The table is speech time only; the chat model's time comes first in the app.
  assert.match(script, /speech only, not the chat model's time/u);
});

test("pass 17: an honored time ahead of the device clock is not trusted", () => {
  let clock = 1_000_000;
  const memory = new Map();
  const storage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
  const learner = createOpeningLearner({ storage, now: () => clock });
  learner.server({ voiceId: "jessica", modelId: "eleven_flash_v2_5", fingerprint: FP });
  const clip = { modelId: "eleven_flash_v2_5", voiceFingerprint: FP };
  learner.answered("model-a", true);
  const context = { voiceId: "jessica", scope: "model-a", clip };
  assert.equal(learner.commitAt(900, context), "begin");
  // The clock is set back a day: the saved time is now in the future.
  clock -= 24 * 60 * 60_000;
  assert.equal(
    createOpeningLearner({ storage, now: () => clock }).commitAt(900, context),
    "stream",
  );
});

test("pass 19: measured turns dated ahead of the device clock do not switch openings off", () => {
  let clock = 1_000_000_000;
  const memory = new Map();
  const storage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
  const learner = createOpeningLearner({ storage, now: () => clock });
  // Two rough joins even at the safest start switch recorded openings off.
  learner.record({ mode: "segment", gapMs: 400 });
  learner.record({ mode: "segment", gapMs: 400 });
  assert.equal(learner.enabled(), false);
  clock += 31 * 60_000;
  assert.equal(learner.enabled(), true, "old samples expire");
  // The clock is set back a day: the saved samples are now in the future and
  // must not count as recent for the next day.
  clock -= 24 * 60 * 60_000;
  assert.equal(createOpeningLearner({ storage, now: () => clock }).enabled(), true);
});

test("pass 19: the server judges a question with curly apostrophes the way the browser plans it", () => {
  // The browser plans from text with straight apostrophes; the server must
  // decide research and app tools from the same reading, or an opening that
  // already started would be followed by a search the plan never expected.
  for (const q of [
    "What’s the difference between a stock and a bond?",
    "I’m sad today",
    "What’s on my calendar today?",
    "Who’s the CEO of Nvidia?",
  ]) {
    const straight = q.replace(/’/gu, "'");
    assert.equal(voiceShouldResearch(q), voiceShouldResearch(straight), q);
    assert.equal(voiceNeedsConnectorTools(q), voiceNeedsConnectorTools(straight), q);
  }
  assert.equal(voiceShouldResearch("I’m sad today"), false);
});

test("pass 19: the voice settings name the server's live voice, so a new device's first explanation does not wait for the audio reply", () => {
  const storage = new Map();
  const learner = createOpeningLearner({
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    now: () => 1_000_000,
  });
  const clip = { modelId: "eleven_flash_v2_5", voiceFingerprint: FP };
  assert.equal(learner.commitAt(400, { voiceId: "default", clip }), "segment");
  // Anything malformed is ignored and changes nothing.
  for (const bad of [
    undefined,
    null,
    "x",
    { modelId: 1, voices: [{ id: "default", fingerprint: FP }] },
    { modelId: "eleven_flash_v2_5", voices: "default" },
    { modelId: "eleven_flash_v2_5", voices: [{ id: "default", fingerprint: "nope" }] },
    { modelId: "eleven_flash_v2_5", voices: [{ id: "../x", fingerprint: FP }] },
  ])
    primeServerVoices(learner, bad);
  assert.equal(learner.commitAt(400, { voiceId: "default", clip }), "segment");
  primeServerVoices(learner, {
    modelId: "eleven_flash_v2_5",
    voices: [
      { id: "other", fingerprint: "d".repeat(64) },
      { id: "default", fingerprint: FP },
    ],
  });
  assert.equal(learner.commitAt(400, { voiceId: "default", clip }), "stream");
  // A recording made with another model or voice still waits for the server.
  assert.equal(
    learner.commitAt(400, { voiceId: "default", clip: { ...clip, modelId: "eleven_v4_turbo" } }),
    "segment",
  );
  assert.equal(learner.commitAt(400, { voiceId: "other", clip }), "segment");
});

test("pass 22: a temporary chat plans no recorded opening, because the server never honors one there", () => {
  // The server honors an opening only for a saved chat. In a temporary chat an
  // opening could play ahead of an answer that does not continue it, and the
  // unhonored turn would make the next saved chat's first opening wait.
  const route = readFileSync("src/routes/index.tsx", "utf8");
  const scope = /voiceOpeningScope=\{([\s\S]*?)\n\s{6}\}/u.exec(route)?.[1] ?? "";
  assert.match(scope, /tempChat \|\| active\?\.temporary/u);
  assert.match(scope, /\? undefined\s*:\s*`model:/u);
});

test("pass 23: a polite request to remind, invite or send to someone still loads the user's apps", () => {
  for (const q of [
    "Can you remind me about the game tonight?",
    "Could you please remind me to study at 7",
    "Please remind me to call Mom",
    "Set a reminder for 5 PM",
    "Could you invite Alex to lunch on Friday?",
    "Send Sam the score of the game",
    "Can you send Mom a text?",
  ])
    assert.equal(voiceNeedsConnectorTools(q), true, q);
  // A personal reminder is not sent to web search.
  assert.equal(voiceShouldResearch("Can you remind me about the game tonight?"), false);
  for (const q of ["Send me a joke", "Why is the sky blue?", "Can you explain invitations?"])
    assert.equal(voiceNeedsConnectorTools(q), false, q);
});

test("pass 23: the user's own classes, homework, plans and new messages load their apps and get no forced opening", () => {
  for (const q of [
    "Do I have anything after school?",
    "Any new messages?",
    "Any unread texts?",
    "What's my next class?",
    "When is my game?",
    "What time is my practice?",
    "What's due this week?",
    "Do I have homework?",
    "Have I got any plans?",
    "When is my math test?",
  ]) {
    assert.equal(voiceNeedsConnectorTools(q), true, q);
    assert.equal(planVoiceOpening(q).kind, "wait", q);
  }
  // School and world questions still answer at once.
  for (const q of [
    "Why is homework important?",
    "What is a class in programming?",
    "Explain how a test tube works",
    "What did the Founding Fathers do after school was founded?",
    "Do I have to wear a coat?",
  ])
    assert.equal(voiceNeedsConnectorTools(q), false, q);
});

test("pass 24: the chosen opening is decoded before it is due, not when it starts", async () => {
  const prepared = [];
  const h = harness({ prepareStarter: (bytes) => prepared.push(Array.from(bytes)) });
  await h.waitFor(() => prepared.length > 0);
  assert.deepEqual(prepared, [[9, 9]], "decoded as soon as the clip is ready");
  assert.equal(
    h.calls.filter((c) => c[0] === "starter").length,
    0,
    "it is not playing yet: the answer has not started",
  );
  h.playback.stop?.();
});

test("clean temporary Voice retains the voice flag without sending profile or personality", async () => {
  const { chatRequestUser } = await import("../../src/lib/chat-summary-snapshot.mjs");
  const settings = { displayName: "private name", email: "private@example.invalid" };
  assert.deepEqual(await chatRequestUser(settings, true, undefined, "owner", "pro", true), {
    voice: true,
    user: undefined,
  });
  assert.deepEqual(await chatRequestUser(settings, true, false, "owner", "pro", true), {
    voice: true,
    user: { webSearch: false },
  });
  // Typed temporary chat remains unchanged, including an explicit search override.
  assert.deepEqual(await chatRequestUser(settings, true, true, "owner", "pro", false), {
    user: { webSearch: true },
  });
});
