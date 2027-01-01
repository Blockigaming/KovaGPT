import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createVoiceSilenceGate } from "../../src/lib/voice/speech-pause.mjs";
import { packVoicePcm, inspectVoicePcm } from "../../src/lib/voice-pcm.mjs";

const source = ts.transpileModule(readFileSync("src/lib/voice/realtime-client.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function load({
  deviceRate = null,
  audioNeverStarts = false,
  cold = false,
  history = false,
  FrameBytes = Uint8Array,
  tone,
} = {}) {
  const sockets = [];
  const contexts = [];
  let clock = 1000;
  class FakeSocket {
    static OPEN = 1;
    constructor(url) {
      this.url = new URL(url);
      this.readyState = 1;
      this.bufferedAmount = 0;
      this.sent = [];
      this.closed = false;
      sockets.push(this);
    }
    send(data) {
      this.sent.push(JSON.parse(data));
    }
    close() {
      this.closed = true;
    }
    emit(message) {
      this.onmessage?.({ data: JSON.stringify(message) });
    }
  }
  const nodes = [];
  const moduleLoad = Promise.withResolvers();
  const intervals = new Set();
  const analysers = [];
  const delays = [];
  let audioMs = 0;
  let microphoneRequests = 0;
  const track = {
    enabled: true,
    stopped: 0,
    stop() {
      this.stopped++;
    },
  };
  const context = {
    exports: {},
    Blob,
    require(name) {
      if (name === "../voice-pcm.mjs") return { packVoicePcm };
      if (name === "./speech-pause.mjs") return { createVoiceSilenceGate };
      assert.fail("Unexpected import " + name);
    },
    URL,
    URLSearchParams,
    Promise,
    Error,
    Int16Array,
    Float32Array,
    Uint8Array: FrameBytes,
    setInterval(callback) {
      intervals.add(callback);
      return callback;
    },
    clearInterval: (callback) => intervals.delete(callback),
    JSON,
    Math,
    String,
    btoa,
    // The audio-start deadline is shortened so the stuck case runs quickly.
    setTimeout: (fn, ms) => setTimeout(fn, audioNeverStarts && ms === 5_000 ? 20 : ms),
    clearTimeout,
    WebSocket: FakeSocket,
    performance: { now: () => clock },
    navigator: {
      mediaDevices: {
        getUserMedia: async () => {
          microphoneRequests++;
          return { getAudioTracks: () => [track], getTracks: () => [track] };
        },
      },
    },
    AudioWorkletNode: class {
      constructor(_audio, _name, options) {
        this.options = options;
        this.port = { close() {}, onmessage: null };
        nodes.push(this);
      }
      connect(next) {
        return next;
      }
    },
    AudioContext: class {
      constructor(options) {
        // deviceRate simulates Firefox: the microphone only connects to a
        // context running at the device's own rate.
        this.sampleRate = options?.sampleRate ?? deviceRate ?? 48000;
        this.destination = {};
        this.closed = false;
        this.audioWorklet = { addModule: () => (cold ? moduleLoad.promise : Promise.resolve()) };
        if (history) {
          this.createDelay = () => {
            const delay = {
              delayTime: { value: 0 },
              disconnected: false,
              outputs: [],
              connect(next) {
                next.parent = this;
                this.outputs.push(next);
                return next;
              },
              disconnect() {
                this.disconnected = true;
                for (const next of this.outputs) next.disconnected = true;
              },
            };
            delays.push(delay);
            return delay;
          };
        }
        contexts.push(this);
      }
      resume() {
        return audioNeverStarts ? new Promise(() => undefined) : Promise.resolve();
      }
      close() {
        this.closed = true;
        return Promise.resolve();
      }
      get currentTime() {
        return audioMs / 1000;
      }
      createAnalyser() {
        const analyser = {
          disconnected: false,
          getFloatTimeDomainData: (samples) => {
            let end = Math.round(this.sampleRate * this.currentTime);
            for (let tap = analyser.parent; tap; tap = tap.parent)
              end -= Math.round(this.sampleRate * tap.delayTime.value);
            for (let i = 0; i < samples.length; i++) {
              const t = (end - samples.length + i) / this.sampleRate;
              // A short "word" immediately on permission, then silence.
              samples[i] = tone
                ? tone(t)
                : t >= 0 && t < 0.34
                  ? 0.5 * Math.sin(2 * Math.PI * 220 * t)
                  : 0;
            }
          },
        };
        analysers.push(analyser);
        return analyser;
      }
      createMediaStreamSource() {
        if (deviceRate && this.sampleRate !== deviceRate)
          throw new Error("Connecting AudioNodes from AudioContexts with different sample-rate");
        return {
          connect: (next) => next,
          disconnect: (node) => {
            node.disconnected = true;
          },
        };
      }
    },
  };
  vm.runInNewContext(source, context);
  return {
    listen: context.exports.listenForVoiceTurn,
    prepare: context.exports.prepareVoiceCapture,
    track,
    microphoneRequests: () => microphoneRequests,
    sockets,
    nodes,
    contexts,
    tick: (ms) => (clock += ms),
    advanceAudio(ms) {
      audioMs += ms;
      clock += ms;
      for (const callback of intervals) callback();
    },
    loadProcessor: moduleLoad.resolve,
    intervals,
    analysers,
    delays,
  };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const options = (extra = {}) => ({
  signal: new AbortController().signal,
  getToken: async () => "single-use",
  onListening() {},
  ...extra,
});

test("turns end by turn prediction and report when the user stopped talking", async () => {
  const r = load();
  const timings = [];
  const turn = r.listen(options({ onCommitted: (t) => timings.push(t) }));
  await settle();
  const socket = r.sockets[0];
  assert.equal(socket.url.searchParams.get("model_id"), "scribe_v3_live");
  assert.equal(socket.url.searchParams.get("commit_strategy"), "turn_prediction");
  const threshold = Number(socket.url.searchParams.get("end_of_turn_threshold"));
  assert.ok(threshold >= 0.7 && threshold <= 0.95);
  socket.emit({ message_type: "session_started" });
  await settle();
  const loud = new Int16Array(160).fill(8000);
  r.nodes[0].port.onmessage({ data: loud.buffer });
  r.tick(120);
  socket.emit({ message_type: "eager_end_of_turn" });
  socket.emit({ message_type: "keyterms_updated" });
  socket.emit({ message_type: "committed_transcript", text: " What time is it? " });
  assert.equal(await turn, "What time is it?");
  assert.equal(timings[0].endpointing, "turn_prediction");
  assert.equal(timings[0].committedAt - timings[0].lastSpeechAt, 120);
});

test("pass 20: end of speech is when the last loud part of a chunk ended, not when the chunk arrived", async () => {
  // A 100 ms chunk reaches the page when it ends. If the user stopped talking
  // 20 ms into it, they stopped 80 ms before it arrived; timing from arrival
  // would make every answer look up to 100 ms faster than it was.
  const r = load();
  const timings = [];
  const turn = r.listen(options({ onCommitted: (t) => timings.push(t) }));
  await settle();
  const socket = r.sockets[0];
  socket.emit({ message_type: "session_started" });
  await settle();
  const chunk = new Int16Array(1600);
  chunk.fill(8000, 0, 320);
  r.nodes[0].port.onmessage({ data: chunk.buffer });
  r.tick(120);
  socket.emit({ message_type: "committed_transcript", text: "Why is the sky blue?" });
  assert.equal(await turn, "Why is the sky blue?");
  assert.equal(timings[0].committedAt - timings[0].lastSpeechAt, 200);
});

test("if turn prediction is refused before the session starts, silence endpointing takes over", async () => {
  const r = load();
  const turn = r.listen(options());
  await settle();
  r.sockets[0].emit({ message_type: "invalid_request", error: "unsupported commit_strategy" });
  await settle();
  assert.equal(r.sockets.length, 2);
  assert.equal(r.sockets[1].url.searchParams.get("commit_strategy"), "vad");
  assert.equal(r.sockets[1].url.searchParams.get("model_id"), "scribe_v2_realtime");
  r.sockets[1].emit({ message_type: "session_started" });
  await settle();
  r.sockets[1].emit({ message_type: "committed_transcript", text: "Hello" });
  assert.equal(await turn, "Hello");
  // Later turns go straight to the working mode.
  const next = r.listen(options());
  await settle();
  assert.equal(r.sockets[2].url.searchParams.get("commit_strategy"), "vad");
  r.sockets[2].emit({ message_type: "session_started" });
  await settle();
  r.sockets[2].emit({ message_type: "committed_transcript", text: "Again" });
  assert.equal(await next, "Again");
});

test("a provider error after the session started ends the turn without retrying", async () => {
  const r = load();
  const turn = r.listen(options());
  await settle();
  r.sockets[0].emit({ message_type: "session_started" });
  await settle();
  r.sockets[0].emit({ message_type: "quota_exceeded", error: "quota" });
  await assert.rejects(turn, /Live Voice paused/);
  assert.equal(r.sockets.length, 1);
});

test("a microphone that only runs at its own rate is captured there and resampled", async () => {
  const r = load({ deviceRate: 44100 });
  const turn = r.listen(options());
  await settle();
  assert.equal(r.contexts.length, 1);
  assert.equal(r.contexts[0].sampleRate, 44100);
  assert.equal(r.nodes[0].options.processorOptions.inputRate, 44100);
  assert.equal(r.sockets[0].url.searchParams.get("audio_format"), "pcm_16000");
  r.sockets[0].emit({ message_type: "session_started" });
  r.sockets[0].emit({ message_type: "committed_transcript", text: "hello" });
  assert.equal(await turn, "hello");
});

test("a 16 kHz microphone context needs no resampling", async () => {
  const r = load({ deviceRate: 16000 });
  const turn = r.listen(options());
  await settle();
  assert.equal(r.contexts.length, 1);
  assert.equal(r.nodes[0].options.processorOptions.inputRate, 16000);
  r.sockets[0].emit({ message_type: "session_started" });
  r.sockets[0].emit({ message_type: "committed_transcript", text: "hi" });
  assert.equal(await turn, "hi");
});

test("a browser whose audio never starts gets a clear error instead of hanging on Starting", async () => {
  const r = load({ audioNeverStarts: true });
  let listening = false;
  const turn = r.listen(options({ onListening: () => (listening = true) }));
  await settle();
  r.sockets[0].emit({ message_type: "session_started" });
  await assert.rejects(turn, /could not start live audio/);
  assert.equal(listening, false);
});

test("review fix: a lost connection before the session starts keeps turn prediction for the next turn", async () => {
  const r = load();
  const turn = r.listen(options());
  await settle();
  r.sockets[0].onerror();
  await assert.rejects(turn, /lost its connection/);
  assert.equal(r.sockets.length, 1, "no second 15-second attempt");
  const next = r.listen(options());
  await settle();
  assert.equal(r.sockets[1].url.searchParams.get("commit_strategy"), "turn_prediction");
  r.sockets[1].emit({ message_type: "session_started" });
  await settle();
  r.sockets[1].emit({ message_type: "committed_transcript", text: "Hi" });
  assert.equal(await next, "Hi");
});

test("review fix: a close that refuses the request before the session starts falls back to silence endpointing", async () => {
  const r = load();
  const turn = r.listen(options());
  await settle();
  r.sockets[0].onclose({ code: 1008 });
  await settle();
  assert.equal(r.sockets.length, 2);
  assert.equal(r.sockets[1].url.searchParams.get("commit_strategy"), "vad");
  r.sockets[1].emit({ message_type: "session_started" });
  await settle();
  r.sockets[1].emit({ message_type: "committed_transcript", text: "Hello" });
  assert.equal(await turn, "Hello");
});

test("review fix: a fatal provider message of a new kind ends the turn instead of hanging", async () => {
  const r = load();
  const turn = r.listen(options());
  await settle();
  r.sockets[0].emit({ message_type: "session_started" });
  await settle();
  r.sockets[0].emit({ message_type: "session_terminated" });
  await assert.rejects(turn, /Live Voice paused/);
});

test("pass 3: a quota or sign-in error before the session starts keeps turn prediction for later turns", async () => {
  for (const message of [
    { message_type: "quota_exceeded", error: "quota" },
    { message_type: "auth_error", error: "expired token" },
  ]) {
    const r = load();
    const turn = r.listen(options());
    await settle();
    r.sockets[0].emit(message);
    await assert.rejects(turn, /Live Voice paused/);
    assert.equal(r.sockets.length, 1, message.message_type + ": no silence-endpointing retry");
    const next = r.listen(options());
    await settle();
    assert.equal(r.sockets[1].url.searchParams.get("commit_strategy"), "turn_prediction");
    r.sockets[1].emit({ message_type: "session_started" });
    await settle();
    r.sockets[1].emit({ message_type: "committed_transcript", text: "Hi" });
    assert.equal(await next, "Hi");
  }
});

test("pass 4: unaccepted terms are not a refusal of turn prediction, and a rejected key-term update keeps listening", async () => {
  const r = load();
  const turn = r.listen(options());
  await settle();
  r.sockets[0].emit({ message_type: "unaccepted_terms", error: "terms" });
  await assert.rejects(turn, /Live Voice paused/);
  assert.equal(r.sockets.length, 1, "no silence-endpointing retry");
  const next = r.listen(options());
  await settle();
  assert.equal(r.sockets[1].url.searchParams.get("commit_strategy"), "turn_prediction");
  r.sockets[1].emit({ message_type: "session_started" });
  await settle();
  // ElevenLabs documents this as informational: the session stays open.
  r.sockets[1].emit({ message_type: "keyterms_update_rejected" });
  r.sockets[1].emit({ message_type: "committed_transcript", text: "Still here" });
  assert.equal(await next, "Still here");
});

test("speech during token fetch and handshake is delivered once in order with the original timestamp", async () => {
  const r = load();
  let grant;
  const token = new Promise((resolve) => {
    grant = resolve;
  });
  const timings = [];
  const turn = r.listen(options({ getToken: () => token, onCommitted: (t) => timings.push(t) }));
  await settle();
  const speak = (sample) =>
    r.nodes[0].port.onmessage({ data: new Int16Array(1600).fill(sample).buffer });
  assert.equal(r.sockets.length, 0);
  speak(4000);
  grant("single-use");
  await settle();
  const socket = r.sockets[0];
  assert.equal(socket.url.searchParams.get("end_of_turn_silence_ms"), "200");
  r.tick(100);
  speak(6000);
  r.tick(300);
  assert.deepEqual(socket.sent, []);
  socket.emit({ message_type: "session_started" });
  await settle();
  speak(0);
  socket.emit({ message_type: "committed_transcript", text: "What time is it?" });
  assert.equal(await turn, "What time is it?");
  assert.deepEqual(
    socket.sent.map((m) => Buffer.from(m.audio_base_64, "base64").readInt16LE(0)),
    [4000, 6000, 0],
  );
  assert.equal(timings[0].committedAt - timings[0].lastSpeechAt, 300);
  assert.equal(r.nodes[0].port.onmessage, null);
});

test("a refused handshake keeps the original capture and buffered audio for the single fallback", async () => {
  const r = load();
  const turn = r.listen(options());
  await settle();
  r.nodes[0].port.onmessage({ data: new Int16Array(1600).fill(8000).buffer });
  r.sockets[0].emit({ message_type: "invalid_request", error: "unsupported" });
  await settle();
  assert.equal(r.nodes.length, 1);
  assert.equal(r.sockets[0].sent.length, 0);
  const fallback = r.sockets[1];
  assert.equal(fallback.url.searchParams.has("end_of_turn_silence_ms"), false);
  fallback.emit({ message_type: "session_started" });
  await settle();
  assert.equal(fallback.sent.length, 1);
  fallback.emit({ message_type: "committed_transcript", text: "Hello" });
  assert.equal(await turn, "Hello");
});

test("stop during startup discards audio and an oversized backlog never sends a partial question", async () => {
  for (const cancel of [true, false]) {
    const r = load();
    const controller = new AbortController();
    const turn = r.listen(options({ signal: controller.signal }));
    await settle();
    for (let i = 0; i < (cancel ? 1 : 81); i++)
      r.nodes[0].port.onmessage({ data: new Int16Array(1600).fill(8000).buffer });
    if (cancel) controller.abort();
    r.sockets[0].emit({ message_type: "session_started" });
    await assert.rejects(turn, cancel ? /abort/i : /repeat your question/);
    assert.equal(r.sockets[0].sent.length, 0);
    assert.ok(r.sockets[0].closed);
    assert.ok(r.contexts[0].closed);
  }
});

const frame = (r, sample) =>
  r.nodes[0].port.onmessage({ data: new Int16Array(1600).fill(sample).buffer });

test("preparing the processor avoids a cold microphone start without opening the mic or provider", async () => {
  const r = load();
  const prepared = r.prepare();
  assert.equal(await prepared.ready, true);
  assert.equal(r.microphoneRequests(), 0);
  assert.equal(r.sockets.length, 0);
  assert.equal(r.nodes.length, 0);
  const turn = r.listen(options({ prepared }));
  await settle();
  assert.equal(r.contexts.length, 1, "the prepared audio context is reused");
  assert.equal(r.analysers.length, 0, "a warm start connects directly to the worklet");
  assert.equal(r.microphoneRequests(), 1);
  frame(r, 8100);
  r.sockets[0].emit({ message_type: "session_started" });
  await settle();
  assert.equal(Buffer.from(r.sockets[0].sent[0].audio_base_64, "base64").readInt16LE(0), 8100);
  r.sockets[0].emit({ message_type: "committed_transcript", text: "First question" });
  assert.equal(await turn, "First question");
  assert.ok(r.contexts[0].closed);
});

test("a transport failure mid-question carries the first and final syllables into one recorded turn", async () => {
  const r = load();
  let recovered = 0;
  const turn = r.listen(options({ onRecordedFallback: () => ++recovered === 1 }));
  await settle();
  frame(r, 4000);
  frame(r, 5000);
  r.sockets[0].onerror();
  await settle();
  assert.equal(recovered, 1);
  assert.equal(r.track.stopped, 0, "same microphone remains live");
  assert.equal(r.sockets[0].sent.length, 0);
  frame(r, 6000);
  for (let i = 0; i < 6; i++) frame(r, 0);
  assert.equal(r.track.stopped, 0, "a mid-sentence pause cannot finish the turn");
  r.track.enabled = false;
  frame(r, 9999);
  r.track.enabled = true;
  frame(r, 7000);
  for (let i = 0; i < 12; i++) frame(r, 0);
  const wav = await turn;
  assert.equal(wav.type, "audio/wav");
  const bytes = new Uint8Array(await wav.arrayBuffer());
  assert.equal(inspectVoicePcm(bytes).samples, 22 * 1600);
  const pcm = new Int16Array(bytes.buffer, 44);
  assert.deepEqual(
    [0, 1, 2, 9].map((i) => pcm[i * 1600]),
    [4000, 5000, 6000, 7000],
  );
  assert.equal(pcm.includes(9999), false, "muted samples are excluded");
  assert.equal(r.microphoneRequests(), 1);
  assert.ok(r.track.stopped);
  assert.equal(r.nodes[0].port.onmessage, null);
});

test("the entire first question can finish before the token request fails", async () => {
  const r = load();
  const { promise, reject } = Promise.withResolvers();
  const turn = r.listen(options({ getToken: () => promise, onRecordedFallback: () => true }));
  await settle();
  for (let i = 0; i < 5; i++) frame(r, 8200);
  for (let i = 0; i < 13; i++) frame(r, 0);
  reject(new Error("gateway unavailable"));
  const bytes = new Uint8Array(await (await turn).arrayBuffer());
  assert.equal(inspectVoicePcm(bytes).samples, 17 * 1600);
  assert.equal(r.sockets.length, 0);
  assert.equal(r.microphoneRequests(), 1);
  assert.ok(r.track.stopped);
});

test("cancel, explicit provider denials and post-start failures cannot replay a recording", async () => {
  for (const failure of ["cancel", "quota_exceeded", "auth_error", "after_start"]) {
    const r = load();
    const controller = new AbortController();
    let recorded = 0;
    const turn = r.listen(
      options({
        signal: controller.signal,
        onRecordedFallback: () => {
          recorded++;
          return true;
        },
      }),
    );
    await settle();
    frame(r, 8100);
    const socket = r.sockets[0];
    if (failure === "cancel") {
      socket.onerror();
      await settle();
      frame(r, 8100);
      controller.abort();
    } else if (failure === "after_start") {
      socket.emit({ message_type: "session_started" });
      await settle();
      socket.onerror();
    } else socket.emit({ message_type: failure, error: "refused" });
    await assert.rejects(turn, /abort|paused|lost its connection/iu);
    assert.equal(recorded, failure === "cancel" ? 1 : 0);
    assert.ok(r.track.stopped);
    assert.ok(r.contexts[0].closed);
    assert.equal(r.nodes[0].port.onmessage, null);
  }
});

test("provider access and ambiguous application refusals cannot reserve another token or recover recorded audio", async () => {
  for (const close of [
    { code: 1008, reason: "quota exceeded" },
    { code: 4003, reason: "invalid token" },
    { code: 4429, reason: "rate limited" },
    { code: 4000 },
    { code: 4001, reason: "unsupported model for this subscription" },
  ]) {
    const r = load();
    let tokens = 0;
    const turn = r.listen(
      options({
        getToken: async () => "token-" + ++tokens,
        onRecordedFallback: () => assert.fail("access refusal cannot replay the recording"),
      }),
    );
    await settle();
    frame(r, 6400);
    r.sockets[0].onclose(close);
    await assert.rejects(turn, { name: "VoiceStartupRejected" });
    assert.equal(tokens, 1);
    assert.equal(r.sockets[0].sent.length, 0);
    assert.ok(r.track.stopped);
  }
});

test("an explicit model rejection can negotiate once, with no third path after a denial", async () => {
  const r = load();
  const turn = r.listen(
    options({
      onRecordedFallback: () => assert.fail("access refusal cannot replay the recording"),
    }),
  );
  await settle();
  frame(r, 8000);
  r.sockets[0].onclose({ code: 4000, reason: "unsupported model: scribe_v3_live" });
  await settle();
  assert.equal(r.sockets[1].url.searchParams.get("commit_strategy"), "vad");
  r.sockets[1].onclose({ code: 1008, reason: "invalid token" });
  await assert.rejects(turn, { name: "VoiceStartupRejected" });
  assert.equal(r.sockets.length, 2);
  assert.ok(r.sockets.every((socket) => socket.sent.length === 0));
});

test("a cold worklet preserves the entire first sound and its original end time", async () => {
  for (const ms of [500, 900]) {
    const r = load({ cold: true, deviceRate: 48000 });
    const timings = [];
    const turn = r.listen(options({ onCommitted: (t) => timings.push(t) }));
    await settle();
    assert.equal(r.intervals.size, 1);
    assert.equal(r.nodes.length, 0);
    for (let elapsed = 0; elapsed < ms; elapsed += 100) r.advanceAudio(100);
    r.loadProcessor();
    await settle();
    assert.equal(r.intervals.size, 0);
    assert.ok(r.analysers[0].disconnected);
    assert.equal(r.microphoneRequests(), 1);
    const node = r.nodes[0];
    const prefix = node.options.processorOptions.prefix;
    assert.equal(
      prefix.reduce((sum, block) => sum + block.length, 0),
      48 * ms,
    );
    // Run the checked-in processor to include the resampling and 40 ms framing.
    let Processor;
    const frames = [];
    vm.runInNewContext(readFileSync("public/worklets/voice-pcm.js", "utf8"), {
      AudioWorkletProcessor: class {
        constructor() {
          this.port = { postMessage: (data) => frames.push(data) };
        }
      },
      registerProcessor: (_name, ctor) => {
        Processor = ctor;
      },
      Float32Array,
      Int16Array,
    });
    const worklet = new Processor(node.options);
    worklet.process([[new Float32Array(960)]]);
    assert.equal(frames.length, (ms + 20) / 40);
    r.tick(60);
    for (const data of frames) node.port.onmessage({ data });
    const socket = r.sockets[0];
    assert.equal(socket.sent.length, 0);
    socket.emit({ message_type: "session_started" });
    await settle();
    assert.equal(socket.sent.length, frames.length);
    const audible = socket.sent.filter((frame) => {
      const bytes = Buffer.from(frame.audio_base_64, "base64");
      return new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2).some(
        (v) => Math.abs(v) > 3000,
      );
    });
    assert.equal(audible.length, 9);
    r.tick(100);
    socket.emit({ message_type: "committed_transcript", text: "Hello" });
    assert.equal(await turn, "Hello");
    assert.equal(timings[0].lastSpeechAt, 1340);
    assert.equal(timings[0].committedAt - timings[0].lastSpeechAt, ms + 160 - 340);
  }
});

test("cold capture respects mute, stop and the rolling window's bounds", async () => {
  for (const scenario of ["mute", "stop", "overrun", "limit"]) {
    const r = load({ cold: true });
    const controller = new AbortController();
    const turn = r.listen(options({ signal: controller.signal }));
    await settle();
    if (scenario === "mute") r.track.enabled = false;
    if (scenario === "overrun") r.advanceAudio(800);
    else for (let i = 0; i < (scenario === "limit" ? 81 : 4); i++) r.advanceAudio(100);
    if (scenario === "stop") {
      controller.abort();
      assert.equal(r.intervals.size, 0);
      assert.ok(r.analysers[0].disconnected);
    }
    // Leave addModule unresolved for Stop and both bounds.
    if (scenario === "mute") {
      r.loadProcessor();
      await settle();
      assert.equal(r.nodes[0].options.processorOptions.prefix.length, 0);
      controller.abort();
    }
    await assert.rejects(
      turn,
      scenario === "mute" || scenario === "stop" ? /abort/i : /repeat your question/,
    );
    assert.equal(r.intervals.size, 0);
    assert.ok(r.analysers[0].disconnected);
    assert.ok(r.sockets.every((socket) => socket.sent.length === 0));
    assert.ok(r.track.stopped);
  }
});

test("cold capture cleans up when a stalled device or failed snapshot never reaches the worklet", async () => {
  for (const scenario of ["stalled", "unreadable"]) {
    const r = load({ cold: true });
    const turn = r.listen(options());
    await settle();
    if (scenario === "unreadable")
      r.analysers[0].getFloatTimeDomainData = () => {
        throw new Error("device unavailable");
      };
    else r.tick(8100);
    r.advanceAudio(scenario === "unreadable" ? 100 : 0);
    await assert.rejects(
      turn,
      scenario === "stalled" ? /repeat your question/ : /device unavailable/,
    );
    assert.equal(r.intervals.size, 0);
    assert.ok(r.analysers[0].disconnected);
    assert.ok(r.track.stopped);
    assert.equal(r.sockets.length, 0);
    assert.equal(r.nodes.length, 0);
    r.loadProcessor();
    await settle();
    assert.equal(r.nodes.length, 0, "late worklet cannot restart capture");
  }
});

test("cold audio survives missed JS snapshots in order, without clipping or duplicating the prefix", async () => {
  const tone = (t) => (t < 0 || t > 2.2 ? 0 : Math.sin(2 * Math.PI * 311 * t) * (0.4 + t / 8));
  for (const deviceRate of [16000, 44100, 48000, 96000]) {
    const r = load({ cold: true, deviceRate, history: true, tone });
    const controller = new AbortController();
    const turn = r.listen(options({ signal: controller.signal }));
    await settle();
    // A single callback is delayed for two seconds during the first word.
    r.advanceAudio(2000);
    r.advanceAudio(250);
    r.loadProcessor();
    await settle();
    const prefix = r.nodes[0].options.processorOptions.prefix;
    assert.equal(prefix.length, 2);
    assert.equal(prefix[0].length, deviceRate * 2);
    assert.equal(prefix[1].length, deviceRate / 4);
    let index = 0;
    for (const block of prefix)
      assert.ok(
        block.every((sample) => sample === Math.fround(tone(index++ / deviceRate))),
        "unchanged sample sequence at " + deviceRate,
      );
    assert.ok(r.intervals.size === 0);
    assert.ok(r.analysers.every((tap) => tap.disconnected));
    assert.ok(r.delays.length > 0 && r.delays.every((delay) => delay.disconnected));
    controller.abort();
    await assert.rejects(turn, /abort/iu);
  }
});

test("a stalled main thread cannot exceed eight seconds, transmit muted history, or revive a stopped turn", async () => {
  for (const scenario of ["limit", "mute", "cancel", "full"]) {
    const r = load({ cold: true, deviceRate: 48000, history: true });
    const controller = new AbortController();
    const turn = r.listen(options({ signal: controller.signal }));
    await settle();
    if (scenario === "mute") r.track.enabled = false;
    r.advanceAudio(scenario === "limit" ? 8001 : 8000);
    if (scenario === "mute" || scenario === "full") {
      r.loadProcessor();
      await settle();
      const prefix = r.nodes[0].options.processorOptions.prefix;
      assert.equal(
        prefix.reduce((sum, v) => sum + v.length, 0),
        scenario === "full" ? 384000 : 0,
      );
    }
    if (scenario !== "limit") controller.abort();
    await assert.rejects(turn, scenario === "limit" ? /repeat your question/ : /abort/iu);
    assert.equal(r.intervals.size, 0);
    assert.ok(r.analysers.every((node) => node.disconnected));
    assert.ok(r.delays.every((node) => node.disconnected));
    assert.ok(r.sockets.every((socket) => socket.sent.length === 0));
  }
});

test("native and legacy PCM encoding send identical frames with the same speech endpoint", async () => {
  for (const native of [true, false]) {
    let calls = 0;
    class FrameBytes extends Uint8Array {}
    FrameBytes.prototype.toBase64 = native
      ? function () {
          calls++;
          return Buffer.from(this).toString("base64");
        }
      : undefined;
    const r = load({ FrameBytes });
    const timings = [];
    const turn = r.listen(options({ onCommitted: (t) => timings.push(t) }));
    await settle();
    const socket = r.sockets[0];
    socket.emit({ message_type: "session_started" });
    await settle();
    const frame = new Int16Array(640);
    frame.fill(-32768, 0, 160);
    frame.fill(32767, 160, 320);
    r.nodes[0].port.onmessage({ data: frame.buffer });
    socket.emit({ message_type: "committed_transcript", text: "Hello." });
    assert.equal(await turn, "Hello.");
    assert.equal(calls, native ? 1 : 0);
    assert.equal(socket.sent.length, 1);
    assert.equal(socket.sent[0].audio_base_64, Buffer.from(frame.buffer).toString("base64"));
    assert.equal(timings[0].committedAt - timings[0].lastSpeechAt, 20);
  }
});
