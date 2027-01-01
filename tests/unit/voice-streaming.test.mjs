import { mockDialogue } from "./dialogue-socket.fixture.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createSpeechHandler, speechConfiguration } from "../../src/lib/speech.server.mjs";
import {
  issueVoiceModelReceipt,
  issueVoiceSegmentReceipt,
  verifyVoiceModelReceipt,
  verifyVoiceSegmentReceipt,
  voiceModelPolicy,
} from "../../src/lib/voice/openai-model-eligibility.server.mjs";
import { relayEligibleVoiceChat } from "../../src/lib/voice/chat-model-receipt.server.mjs";
import { createSpeechSegmenter, speakableText } from "../../src/lib/voice/speech-segmenter.mjs";

const owner = "11111111-1111-4111-8111-111111111111";
const policy = voiceModelPolicy(
  (key) =>
    ({
      KOVA_VOICE_OPENAI_MODELS_JSON: '["fixture-openai-model"]',
      KOVA_VOICE_MODEL_PROOF_SECRET: "fixture-only-signing-key-with-enough-bytes",
    })[key],
);
const identity = {
  ownerId: owner,
  chatId: "chat-1",
  messageId: "msg-1",
  provider: "openai",
  modelId: "fixture-openai-model",
};
const digest = (v) => createHash("sha256").update(v).digest("hex");
const segmentBody = (index, text, overrides = {}) => ({
  ownerId: owner,
  chatId: "chat-1",
  messageId: "msg-1",
  mode: "live-segment",
  segmentIndex: index,
  text,
  contentSha256: digest(text),
  segmentReceipt: issueVoiceSegmentReceipt(policy, { ...identity, index, text }),
  ...overrides,
});
const post = (body) =>
  new Request("https://kova.test/api/speech", {
    method: "POST",
    headers: { origin: "https://kova.test", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
function fixture(overrides = {}) {
  const calls = { provider: [], limits: [], quota: 0, principal: 0 };
  const handler = createSpeechHandler({
    authenticate: async () => ({ userId: owner }),
    rateLimit: async (bucket) => {
      calls.limits.push(bucket);
      return { allowed: true, status: "allowed", retryAfter: 1 };
    },
    revalidate: async () => {
      calls.principal++;
    },
    quota: async () => {
      calls.quota++;
      return null;
    },
    config: () => ({ enabled: true, apiKey: "mock-key-never-live", voiceId: "mockVoice" }),
    modelPolicy: () => policy,
    connectDialogue: mockDialogue(calls.provider),
    fetchImpl: async (...args) => {
      calls.provider.push(args);
      return new Response(new Uint8Array([73, 68, 51]), {
        headers: { "Content-Type": "audio/mpeg" },
      });
    },
    ...overrides,
  });
  return { handler, calls };
}

test("segmenter starts early at a clause, keeps punctuation, and avoids false sentence ends", () => {
  const s = createSpeechSegmenter();
  const out = [];
  const text =
    "Sure, here is the plan. First, we check the cache, then we measure latency. Dr. Smith said 3.5 seconds is fine! Ok.";
  for (const ch of text) out.push(...s.push(ch));
  out.push(...s.flush());
  assert.equal(out[0], "Sure, here is the plan.");
  assert.ok(out.join(" ").includes("Dr. Smith said 3.5 seconds is fine!"));
  assert.equal(out.join(" "), text);
});

test("segmenter never speaks markup or splits inside an unfinished code fence", () => {
  assert.equal(speakableText("## **Hi** [link](http://x.y) `code`"), "Hi link code");
  const s = createSpeechSegmenter();
  const out = [...s.push("Here you go. ```js\nconst a = 1. 2. 3.\n"), ...s.push("```\nDone now.")];
  out.push(...s.flush());
  assert.ok(out.every((part) => !part.includes("const")));
});

test("segment receipts bind owner, chat, reply, index and exact text and are not whole-reply receipts", () => {
  const text = "Hello there, friend.";
  const receipt = issueVoiceSegmentReceipt(policy, { ...identity, index: 0, text });
  const base = { ownerId: owner, chatId: "chat-1", messageId: "msg-1", index: 0, text };
  assert.deepEqual(verifyVoiceSegmentReceipt(policy, receipt, base), {
    provider: "openai",
    modelId: "fixture-openai-model",
  });
  for (const change of [
    { text: "Hello there, friends." },
    { index: 1 },
    { messageId: "msg-2" },
    { chatId: "chat-2" },
    { ownerId: "22222222-2222-4222-8222-222222222222" },
  ])
    assert.equal(verifyVoiceSegmentReceipt(policy, receipt, { ...base, ...change }), null);
  const whole = issueVoiceModelReceipt(policy, { ...identity, content: text });
  assert.equal(verifyVoiceSegmentReceipt(policy, whole, base), null);
  assert.equal(verifyVoiceModelReceipt(policy, receipt, { ...base, content: text }), null);
  assert.equal(
    issueVoiceSegmentReceipt(policy, { ...identity, modelId: "unlisted", index: 0, text }),
    null,
  );
});

test("relay emits signed segments before the stream ends and still issues the whole-reply receipt last", async () => {
  const events = [
    "Sure, here is the plan. ",
    "First, we check the cache. ",
    "Then we measure.",
  ].map((content) => ({ choices: [{ delta: { content } }] }));
  events.push({ choices: [{ delta: {}, finish_reason: "stop" }] });
  const body = new ReadableStream({
    start(c) {
      for (const e of events) c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(e)}\n\n`));
      c.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
      c.close();
    },
  });
  const frames = [];
  const receipt = await relayEligibleVoiceChat(body, {
    policy,
    identity,
    emit: (f) => frames.push(JSON.parse(f.replace(/^data: /u, ""))),
  });
  const segments = frames
    .map((f) => f.choices?.[0]?.delta)
    .filter((delta) => delta?.kind === "voice_segment");
  assert.ok(segments.length >= 2);
  assert.deepEqual(
    segments.map((s) => s.index),
    segments.map((_, i) => i),
  );
  for (const seg of segments) {
    assert.equal(seg.contentSha256, digest(seg.text));
    assert.equal(
      seg.receipt,
      issueVoiceSegmentReceipt(policy, { ...identity, index: seg.index, text: seg.text }),
    );
    assert.ok(
      verifyVoiceSegmentReceipt(policy, seg.receipt, {
        ownerId: owner,
        chatId: "chat-1",
        messageId: "msg-1",
        index: seg.index,
        text: seg.text,
      }),
    );
  }
  assert.equal(
    verifyVoiceModelReceipt(policy, receipt, {
      ownerId: owner,
      chatId: "chat-1",
      messageId: "msg-1",
      content: "Sure, here is the plan. First, we check the cache. Then we measure.",
    })?.modelId,
    "fixture-openai-model",
  );
});

test("a spoken reply charges plan quota and provider buckets once, even with parallel segments", async () => {
  const f = fixture();
  const responses = await Promise.all([
    f.handler(post(segmentBody(0, "Sure, here is the plan."))),
    f.handler(post(segmentBody(1, "First, we check the cache."))),
    f.handler(post(segmentBody(2, "Then we measure."))),
  ]);
  for (const r of responses) {
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("x-kova-speech-provider"), "elevenlabs");
    assert.equal(r.headers.get("x-kova-speech-model"), "eleven_flash_v2_5");
    await r.arrayBuffer();
  }
  assert.equal(f.calls.quota, 1);
  assert.equal(f.calls.limits.length, 3);
  assert.equal(f.calls.provider.length, 3);
  const bodies = f.calls.provider.map(([, init]) => JSON.parse(init.body));
  assert.ok(bodies.every((b) => b.model_id === "eleven_flash_v2_5"));
  assert.ok(bodies.some((b) => b.previous_text === "Sure, here is the plan."));
});

test("a different reply is a new quota charge and stream model is configurable but allowlisted", async () => {
  const f = fixture({ streamModelId: "eleven_v4_turbo" });
  const a = await f.handler(post(segmentBody(0, "One.")));
  await a.arrayBuffer();
  const other = segmentBody(0, "Two.", {
    messageId: "msg-2",
    segmentReceipt: issueVoiceSegmentReceipt(policy, {
      ...identity,
      messageId: "msg-2",
      index: 0,
      text: "Two.",
    }),
  });
  const b = await f.handler(post(other));
  await b.arrayBuffer();
  assert.equal(f.calls.quota, 2);
  assert.match(f.calls.provider[0][0], /model_id=eleven_v4_turbo&output_format=mp3_44100_128$/);
  assert.equal(a.headers.get("x-kova-speech-model"), "eleven_v4_turbo");
  assert.ok(
    f.calls.provider.every(([url]) =>
      url.startsWith("wss://api.elevenlabs.io/v1/text-to-dialogue/stream-input?"),
    ),
  );
});

test("signed whole-reply fallback uses the configured live ElevenLabs model", async () => {
  const f = fixture({ streamModelId: "eleven_v4_turbo" });
  const text = "Here is the complete reply.";
  const response = await f.handler(
    post({
      ownerId: owner,
      chatId: identity.chatId,
      messageId: identity.messageId,
      mode: "live-reply",
      text,
      contentSha256: digest(text),
      voiceModelReceipt: issueVoiceModelReceipt(policy, { ...identity, content: text }),
    }),
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-kova-speech-provider"), "elevenlabs");
  assert.equal(response.headers.get("x-kova-speech-model"), "eleven_v4_turbo");
  await response.arrayBuffer();
  assert.match(f.calls.provider[0][0], /model_id=eleven_v4_turbo&output_format=mp3_44100_128$/);
});

test("signed Turbo recovery speaks only the continuation of the exact recorded opening", async () => {
  const text = "So, basically, forty two. That is the result.";
  const body = {
    ownerId: owner,
    chatId: identity.chatId,
    messageId: identity.messageId,
    mode: "live-reply",
    text,
    contentSha256: digest(text),
    voiceModelReceipt: issueVoiceModelReceipt(policy, { ...identity, content: text }),
  };
  const recording = "starter-01:eleven_v4_turbo:" + digest("mockVoice");
  const resume = (input, header) => {
    const request = post(input);
    request.headers.set("X-Kova-Voice-Resume", header);
    return request;
  };
  const { handler, calls } = fixture({ streamModelId: "eleven_v4_turbo" });
  for (const wrong of [
    "",
    recording.replace("01:", "02:"),
    recording.replace("v4_turbo", "v4"),
    "starter-01:eleven_v4_turbo:" + digest("other"),
  ])
    assert.equal((await handler(resume(body, wrong))).status, 400);
  assert.equal((await handler(resume(segmentBody(0, text), recording))).status, 400);
  const ambiguous = resume(body, recording);
  ambiguous.headers.set("X-Kova-Voice-Starter", recording);
  assert.equal((await handler(ambiguous)).status, 400);
  const edited = text + " Added.";
  assert.equal(
    (await handler(resume({ ...body, text: edited, contentSha256: digest(edited) }, recording)))
      .status,
    403,
  );
  assert.equal(calls.provider.length, 0);
  assert.equal(calls.quota, 0);
  const response = await handler(resume(body, recording));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-Kova-Speech-Starter"), "starter-01");
  assert.equal(response.headers.get("X-Kova-Speech-Model"), "eleven_v4_turbo");
  await response.arrayBuffer();
  assert.equal(calls.quota, 1);
  assert.equal(calls.provider.length, 1);
  assert.equal(calls.provider[0][1].frames[1].inputs[0].text, "forty two. That is the result.");
});

test("tampered text, replayed segments, forged receipts and an exhausted quota never reach the provider", async () => {
  const f = fixture();
  const good = segmentBody(0, "Sure, here is the plan.");
  const mismatched = await f.handler(post({ ...good, contentSha256: digest("other words") }));
  assert.equal(mismatched.status, 400);
  assert.equal(f.calls.provider.length, 0);
  assert.equal(f.calls.quota, 0);
  const tampered = await f.handler(
    post({ ...good, text: "Something else.", contentSha256: digest("Something else.") }),
  );
  assert.equal(tampered.status, 403);
  const forged = await f.handler(post({ ...good, segmentReceipt: "abc.def" }));
  assert.equal(forged.status, 403);
  const ok = await f.handler(post(good));
  assert.equal(ok.status, 200);
  await ok.arrayBuffer();
  const replay = await f.handler(post(good));
  assert.equal(replay.status, 409);
  assert.equal(f.calls.provider.length, 1);

  let quotaAttempts = 0;
  const denied = fixture({
    quota: async () => {
      quotaAttempts++;
      return Response.json({ error: "message_window_limit" }, { status: 429, headers: {} });
    },
  });
  const r = await denied.handler(post(segmentBody(0, "Hi there.")));
  assert.equal(r.status, 429);
  assert.equal(denied.calls.provider.length, 0);
  const retry = await denied.handler(post(segmentBody(0, "Hi there.")));
  assert.equal(retry.status, 429);
  const nextSegment = await denied.handler(post(segmentBody(1, "Still denied.")));
  assert.equal(nextSegment.status, 429);
  assert.equal(quotaAttempts, 1);
  assert.equal(denied.calls.provider.length, 0);
});

test("segment limits cap index, length and total characters per reply", async () => {
  const f = fixture();
  assert.equal((await f.handler(post(segmentBody(99, "Hi."), {}))).status, 400);
  const long = "a".repeat(1001);
  assert.equal((await f.handler(post(segmentBody(0, long)))).status, 400);
});

test("short complete opening sentences can reach synthesis before the remaining reply", () => {
  const s = createSpeechSegmenter();
  assert.deepEqual(s.push("Of course! "), ["Of course!"]);
  assert.deepEqual(s.push("Here are the details."), []);
  assert.deepEqual(s.flush(), ["Here are the details."]);
});

test("early sentence segmentation does not cut a short opening clause or decimal", () => {
  const s = createSpeechSegmenter();
  assert.deepEqual(s.push("Sure, "), []);
  assert.deepEqual(s.push("the value is 3."), []);
  assert.deepEqual(s.push("5 volts. "), ["Sure, the value is 3.5 volts."]);
  assert.deepEqual(s.flush(), []);
});

test("signed live segments negotiate 24 kHz PCM without changing the selected ElevenLabs voice", async () => {
  const f = fixture({
    fetchImpl: async (url, init) => {
      assert.match(url, /\/mockVoice\/stream\?output_format=pcm_24000$/u);
      assert.equal(init.headers.Accept, "audio/pcm");
      assert.equal(JSON.parse(init.body).model_id, "eleven_flash_v2_5");
      return new Response(new Uint8Array([0, 0, 1, 0]), {
        headers: { "Content-Type": "audio/pcm" },
      });
    },
  });
  const request = new Request("https://kova.test/api/speech", {
    method: "POST",
    headers: {
      origin: "https://kova.test",
      "Content-Type": "application/json",
      Accept: "audio/pcm",
    },
    body: JSON.stringify(segmentBody(0, "Hello there.")),
  });
  const response = await f.handler(request);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "audio/pcm; rate=24000");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array([0, 0, 1, 0]));
  assert.equal(f.calls.quota, 1);
});

test("a short complete greeting starts synthesis without waiting for a longer sentence", () => {
  const s = createSpeechSegmenter();
  assert.deepEqual(s.push("Hi! "), ["Hi!"]);
  assert.deepEqual(s.push("How can I help?"), []);
  assert.deepEqual(s.flush(), ["How can I help?"]);
});

test("a matching cached starter requests only the signed continuation, retaining quota and replay checks", async () => {
  const { handler, calls } = fixture();
  const text = "So, basically, American history is complicated.";
  const body = segmentBody(0, text);
  const request = post(body);
  request.headers.set(
    "X-Kova-Voice-Starter",
    "starter-01:eleven_flash_v2_5:" + digest("mockVoice"),
  );
  const response = await handler(request);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-Kova-Speech-Starter"), "starter-01");
  assert.deepEqual(JSON.parse(calls.provider[0][1].body), {
    text: "American history is complicated.",
    model_id: "eleven_flash_v2_5",
    previous_text: "So, basically,",
  });
  await response.arrayBuffer();
  assert.equal(calls.quota, 1);
  assert.equal((await handler(post(body))).status, 409);
});

test("wrong starter voice, model or phrase leaves the signed answer intact", async () => {
  const text = "So, basically, American history is complicated.";
  for (const header of [
    "starter-01:eleven_flash_v2_5:" + digest("differentVoice"),
    "starter-01:eleven_v4_turbo:" + digest("mockVoice"),
    "starter-02:eleven_flash_v2_5:" + digest("mockVoice"),
  ]) {
    const { handler, calls } = fixture();
    const request = post(segmentBody(0, text));
    request.headers.set("X-Kova-Voice-Starter", header);
    const response = await handler(request);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("X-Kova-Speech-Starter"), null);
    assert.equal(JSON.parse(calls.provider[0][1].body).text, text);
    await response.arrayBuffer();
  }
});

test("a long cached response opening is not emitted without its continuation", () => {
  const segmenter = createSpeechSegmenter();
  assert.deepEqual(segmenter.push("From a practical standpoint, "), []);
  const parts = [
    ...segmenter.push("American history contains many different periods. "),
    ...segmenter.flush(),
  ];
  assert.equal(
    parts[0],
    "From a practical standpoint, American history contains many different periods.",
  );
});

test("review fix: a short rest after the browser's exact recording is synthesized alone, and live audio names its voice", async () => {
  const { handler, calls } = fixture();
  const request = post(segmentBody(0, "So, basically, yes."));
  request.headers.set(
    "X-Kova-Voice-Starter",
    "starter-01:eleven_flash_v2_5:" + digest("mockVoice"),
  );
  const response = await handler(request);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-Kova-Speech-Starter"), "starter-01");
  assert.equal(response.headers.get("X-Kova-Speech-Voice"), digest("mockVoice"));
  assert.equal(JSON.parse(calls.provider[0][1].body).text, "yes.");
  await response.arrayBuffer();
  // Without the browser naming its recording, a short rest is never cut.
  const plain = fixture();
  const whole = await plain.handler(post(segmentBody(0, "So, basically, yes.")));
  assert.equal(whole.headers.get("X-Kova-Speech-Starter"), null);
  assert.equal(JSON.parse(plain.calls.provider[0][1].body).text, "So, basically, yes.");
  await whole.arrayBuffer();
});

test("live Turbo renders signed cues only once and keeps the signed answer clean", async () => {
  const { audioCue } = await import("../../src/lib/voice/audio-tags.server.mjs");
  const text = "The sun is rising.";
  for (const tag of "laughs|crying|sighs|gasps|clears throat|gulps|excited|sad|angry|nervous|sarcastic|worried|whispers|shouts|rushed|stammers|pause|French accent|pirate voice|clapping|gunshot|warm and curious".split(
    "|",
  )) {
    const cue = audioCue("Use audio tag " + tag + ", tell me a story.", text);
    assert.equal(cue, "[" + tag + "]");
    const f = fixture({ streamModelId: "eleven_v4_turbo" });
    const segmentReceipt = issueVoiceSegmentReceipt(policy, { ...identity, index: 0, text, cue });
    const response = await f.handler(post(segmentBody(0, text, { segmentReceipt })));
    await response.arrayBuffer();
    assert.equal(f.calls.provider[0][1].frames[1].inputs[0].text, cue + " " + text);
    assert.equal(
      verifyVoiceSegmentReceipt(policy, segmentReceipt, {
        ...identity,
        index: 0,
        text: text + "!",
      }),
      null,
    );
  }
  assert.equal(audioCue("[slowly] [softly] Tell me a story.", text), "[slowly] [softly]");
  assert.equal(audioCue("Speak in a pirate voice, tell me a story.", text), "[pirate voice]");
  assert.equal(audioCue("Explain [laughs] in a script.", text), "");
  assert.equal(audioCue("I won the match!", "Congratulations!"), "[excited]");
  for (const [streamModelId, index] of [
    ["eleven_flash_v2_5", 0],
    ["eleven_v4_turbo", 1],
  ]) {
    const f = fixture({ streamModelId });
    const segmentReceipt = issueVoiceSegmentReceipt(policy, {
      ...identity,
      index,
      text,
      cue: "[laughs]",
    });
    await (await f.handler(post(segmentBody(index, text, { segmentReceipt })))).arrayBuffer();
    assert.equal(
      index
        ? f.calls.provider[0][1].frames[1].inputs[0].text
        : JSON.parse(f.calls.provider[0][1].body).text,
      text,
    );
  }
});

test("live requests keep the voice and follow the authenticated tier across upgrades and downgrades", async () => {
  let tier = "free";
  const env = {
    KOVA_SPEECH_ENABLED: "true",
    ELEVENLABS_API_KEY: "mock-key-never-live",
    ELEVENLABS_VOICE_ID: "mockVoice",
    KOVA_VOICE_STREAM_TTS_MODEL: "eleven_flash_v2_5",
  };
  const f = fixture({ config: () => speechConfiguration((k) => env[k], tier) });
  for (const [i, level] of ["free", "plus", "pro", "free"].entries()) {
    tier = level;
    const expected = level === "free" ? "eleven_v4" : "eleven_v4_turbo";
    const text = "Welcome back.";
    const messageId = "reply-" + i;
    const segmentReceipt = issueVoiceSegmentReceipt(policy, {
      ...identity,
      messageId,
      index: 0,
      text,
      cue: "[excited]",
    });
    const response = await f.handler(post(segmentBody(0, text, { messageId, segmentReceipt })));
    await response.arrayBuffer();
    assert.equal(response.headers.get("x-kova-speech-model"), expected);
    const [url, init] = f.calls.provider[i];
    const line = { voice_id: "mockVoice", text: "[excited] Welcome back." };
    if (level === "free") {
      assert.ok(url.startsWith("https://api.elevenlabs.io/v1/text-to-dialogue/stream?"));
      assert.deepEqual(JSON.parse(init.body), { model_id: expected, inputs: [line] });
    } else {
      assert.equal(new URL(url).searchParams.get("model_id"), expected);
      assert.deepEqual(init.frames, [
        { voices: ["mockVoice"], xi_api_key: env.ELEVENLABS_API_KEY },
        { inputs: [{ ...line, new_turn: false }] },
        { close_socket: true },
      ]);
    }
  }
});

test("Turbo emits PCM before final, then cancels its socket on disconnect", async () => {
  let closed = false;
  const f = fixture({
    streamModelId: "eleven_v4_turbo",
    connectDialogue(url) {
      assert.equal(new URL(url).searchParams.get("output_format"), "pcm_24000");
      const socket = {
        send(raw) {
          if (JSON.parse(raw).close_socket)
            socket.onmessage({ data: JSON.stringify({ audio: "AAABAA==" }) });
        },
        close() {
          closed = true;
        },
      };
      queueMicrotask(() => socket.onopen());
      return socket;
    },
  });
  const req = post(segmentBody(0, "Three."));
  req.headers.set("accept", "audio/pcm");
  const response = await f.handler(req);
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  assert.deepEqual(Array.from((await reader.read()).value), [0, 0, 1, 0]);
  assert.equal(closed, false);
  await reader.cancel();
  assert.equal(closed, true);
});
test("empty or rejected Turbo responses never pass as generated speech", async () => {
  for (const frame of [{ is_final: true }, { error: "private detail" }, { audio: "??" }]) {
    const f = fixture({
      streamModelId: "eleven_v4_turbo",
      connectDialogue() {
        const socket = { send() {}, close() {} };
        queueMicrotask(() => socket.onmessage({ data: JSON.stringify(frame) }));
        return socket;
      },
    });
    const response = await f.handler(post(segmentBody(0, "Three.")));
    assert.ok(response.status >= 500);
    assert.doesNotMatch(await response.text(), /private detail/);
  }
});
