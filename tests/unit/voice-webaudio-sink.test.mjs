import assert from "node:assert/strict";
import test from "node:test";
let instance = 0;
// A fresh module instance per test so the shared AudioContext starts clean.
const load = () => import(`../../src/lib/voice/webaudio-sink.mjs?case=${++instance}`);

function installAudio({ decodeFails = false, resumeFails = false } = {}) {
  const log = { started: [], stopped: 0, resumed: 0, decoded: [], contexts: 0 };
  const sources = [];
  class FakeContext {
    constructor() {
      log.contexts++;
      this.state = "suspended";
      this.currentTime = 10;
      this.destination = {};
    }
    resume() {
      log.resumed++;
      if (resumeFails) return Promise.reject(new Error("Audio context interrupted"));
      this.state = "running";
      return Promise.resolve();
    }
    createBuffer(_channels, length, rate) {
      const samples = new Float32Array(length);
      return { duration: length / rate, sampleRate: rate, getChannelData: () => samples };
    }
    createAnalyser() {
      return {
        fftSize: 0,
        connect() {},
        disconnect() {},
        getFloatTimeDomainData(samples) {
          samples.fill(0.5);
        },
      };
    }
    createBufferSource() {
      const source = {
        buffer: null,
        connect() {},
        start(at) {
          log.started.push(at);
        },
        stop() {
          log.stopped++;
        },
        onended: null,
      };
      sources.push(source);
      return source;
    }
    decodeAudioData(bytes, ok, fail) {
      log.decoded.push(bytes.byteLength);
      if (decodeFails) fail(new Error("bad"));
      else ok({ duration: 1.5 });
    }
  }
  globalThis.AudioContext = FakeContext;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  return { log, sources };
}
const events = () => {
  const e = { playing: 0, ended: 0, errors: 0 };
  return {
    e,
    options: {
      signal: new AbortController().signal,
      onPlaying: () => e.playing++,
      onEnded: () => e.ended++,
      onError: () => e.errors++,
    },
  };
};
const settle = () => new Promise((r) => setTimeout(r, 5));

test("Web Audio is used wherever the browser has it, including iPhones with no MP3 MediaSource", async () => {
  const { supportsStreamingMp3, supportsWebAudio } = await load();
  delete globalThis.MediaSource;
  installAudio();
  assert.equal(supportsWebAudio(), true);
  assert.equal(supportsStreamingMp3(), false);
  globalThis.MediaSource = { isTypeSupported: (t) => t === "audio/mpeg" };
  assert.equal(supportsStreamingMp3(), true);
  delete globalThis.MediaSource;
  const saved = globalThis.AudioContext;
  delete globalThis.AudioContext;
  assert.equal(supportsWebAudio(), false, "a browser with no Web Audio uses the fallback");
  globalThis.AudioContext = saved;
});

test("segments are decoded as they complete, scheduled gaplessly in order, and playback starts at the first", async () => {
  const { createWebAudioSegmentSink, primeVoiceAudio } = await load();
  const { log } = installAudio();
  primeVoiceAudio();
  assert.ok(log.resumed >= 1, "context is resumed inside the tap");
  const { e, options } = events();
  const sink = createWebAudioSegmentSink(options);
  await sink.write(new Uint8Array(3));
  await sink.write(new Uint8Array(2));
  await sink.segmentEnd();
  await settle();
  assert.deepEqual(log.decoded, [5]);
  assert.equal(e.playing, 1);
  await sink.write(new Uint8Array(4));
  await sink.segmentEnd();
  await settle();
  // The first start is the silent unlock played inside the tap.
  const starts = log.started.slice(1);
  assert.equal(starts.length, 2);
  assert.ok(
    Math.abs(starts[1] - (starts[0] + 1.5)) < 1e-9,
    "second segment starts exactly when the first ends",
  );
  assert.equal(e.playing, 1);
  assert.equal(log.contexts, 1, "one context is reused");
});

test("ended fires only after the last scheduled segment finishes", async () => {
  const { createWebAudioSegmentSink } = await load();
  const { sources } = installAudio();
  const { e, options } = events();
  const sink = createWebAudioSegmentSink(options);
  await sink.write(new Uint8Array(3));
  await sink.segmentEnd();
  await sink.write(new Uint8Array(3));
  await sink.segmentEnd();
  await sink.end();
  assert.equal(e.ended, 0);
  sources.at(-2).onended();
  assert.equal(e.ended, 0);
  sources.at(-1).onended();
  assert.equal(e.ended, 1);
});

test("dispose stops every scheduled source immediately and never reports ended", async () => {
  const { createWebAudioSegmentSink } = await load();
  const { log, sources } = installAudio();
  const { e, options } = events();
  const sink = createWebAudioSegmentSink(options);
  await sink.write(new Uint8Array(3));
  await sink.segmentEnd();
  await sink.write(new Uint8Array(3));
  await sink.segmentEnd();
  await settle();
  sink.dispose();
  assert.equal(log.stopped, 2);
  for (const s of sources) s.onended?.();
  assert.equal(e.ended, 0);
});

test("a decode failure is reported once as a playback error", async () => {
  const { createWebAudioSegmentSink } = await load();
  installAudio({ decodeFails: true });
  const { e, options } = events();
  const sink = createWebAudioSegmentSink(options);
  await sink.write(new Uint8Array(3));
  await sink.segmentEnd();
  await settle();
  assert.equal(e.errors, 1);
  assert.equal(e.playing, 0);
});

test("whole-reply fallback decodes buffered MP3 at end and waits for actual playback", async () => {
  const { createWebAudioSegmentSink } = await load();
  const { log, sources } = installAudio();
  const { e, options } = events();
  const sink = createWebAudioSegmentSink(options);
  await sink.write(new Uint8Array(3));
  await sink.write(new Uint8Array(5));
  await sink.end();
  assert.deepEqual(log.decoded, [8]);
  assert.equal(e.playing, 1);
  assert.equal(e.ended, 0);
  sources.at(-1).onended();
  assert.equal(e.ended, 1);
});

test("PCM starts before the segment ends and preserves incomplete samples between network chunks", async () => {
  const { createWebAudioSegmentSink } = await load();
  const { log, sources } = installAudio();
  const { e, options } = events();
  const sink = createWebAudioSegmentSink(options);
  await sink.writePcm(new Uint8Array(1919).fill(16));
  await settle();
  assert.equal(e.playing, 0);
  await sink.writePcm(new Uint8Array([0, 0, 128]));
  await settle();
  assert.equal(e.playing, 1);
  assert.equal(log.decoded.length, 0, "PCM never invokes compressed audio decoding");
  assert.equal(sources.length, 1);
  await sink.segmentEnd();
  await sink.end();
  assert.equal(sources.length, 2);
  assert.equal(sources[1].buffer.getChannelData(0)[0], -1);
  assert.equal(e.ended, 0);
  sources[0].onended();
  sources[1].onended();
  assert.equal(e.ended, 1);
});

test("failed decoding cannot emit a natural completion or schedule subsequent audio", async () => {
  const { createWebAudioSegmentSink } = await load();
  const { log } = installAudio({ decodeFails: true });
  const { e, options } = events();
  const sink = createWebAudioSegmentSink(options);
  await sink.write(new Uint8Array(3));
  await sink.segmentEnd();
  await sink.write(new Uint8Array(4));
  await sink.end();
  assert.equal(e.errors, 1);
  assert.equal(e.playing, 0);
  assert.equal(e.ended, 0);
  assert.deepEqual(log.decoded, [3]);
});

test("a rejected audio context resume cannot be reported as playing or finished", async () => {
  const { createWebAudioSegmentSink, primeVoiceAudio } = await load();
  const { log } = installAudio({ resumeFails: true });
  primeVoiceAudio();
  const { e, options } = events();
  const sink = createWebAudioSegmentSink(options);
  await sink.write(new Uint8Array(3));
  await sink.end();
  assert.equal(e.errors, 1);
  assert.equal(e.playing, 0);
  assert.equal(e.ended, 0);
  assert.equal(log.started.length, 1, "only the silent unlock was attempted");
});

test("starter join removes bounded interior padding without a scheduling gap", async () => {
  const { joinVoiceOpening } = await load();
  const rate = 1000;
  const buffer = (samples) => ({
    sampleRate: rate,
    length: samples.length,
    numberOfChannels: 1,
    getChannelData: () => samples,
  });
  const context = { createBuffer: (_channels, length) => buffer(new Float32Array(length)) };
  const head = new Float32Array(400);
  head.fill(0.2, 0, 300);
  const tail = new Float32Array(400);
  tail.fill(0.2, 100);
  const joined = joinVoiceOpening(context, buffer(head), buffer(tail));
  assert.equal(joined.length, 640); // 300+20 ms on each side
  assert.throws(
    () => joinVoiceOpening(context, buffer(new Float32Array(400)), buffer(tail)),
    /speech_playback_failed/,
  );
});

test("a recorded opening is trimmed and the streamed answer follows with no audible gap", async () => {
  const { createWebAudioSegmentSink } = await load();
  const { log, sources } = installAudio();
  // 1 s opening at 24 kHz: 600 ms of speech, then 400 ms of silence.
  const rate = 24000;
  const opening = new Float32Array(rate);
  opening.fill(0.2, 0, rate * 0.6);
  globalThis.AudioContext.prototype.decodeAudioData = function (bytes, ok) {
    log.decoded.push(bytes.byteLength);
    ok({
      sampleRate: rate,
      numberOfChannels: 1,
      length: opening.length,
      duration: 1,
      getChannelData: () => opening,
    });
  };
  const joins = [];
  const { e, options } = events();
  const sink = createWebAudioSegmentSink({ ...options, onJoin: (gap) => joins.push(gap) });
  await sink.writeStarter(new Uint8Array([1, 2, 3]));
  await settle();
  assert.equal(e.playing, 1, "the opening is the first sound");
  assert.equal(sources.length, 1);
  // Trailing silence is cut to 20 ms after the last word.
  assert.ok(Math.abs(sources[0].buffer.duration - 0.62) < 0.006);
  // The continuation starts with 200 ms of silence, then speech.
  const pcm = new Uint8Array(9600 + 3840);
  const view = new DataView(pcm.buffer);
  for (let i = 9600; i < pcm.byteLength; i += 2) view.setInt16(i, 8000, true);
  await sink.writePcm(pcm.subarray(0, 4800));
  await settle();
  assert.equal(sources.length, 1, "leading silence is held, not played");
  await sink.writePcm(pcm.subarray(4800));
  await sink.segmentEnd();
  await settle();
  assert.equal(joins.length, 1);
  assert.equal(joins[0], 0, "the answer is scheduled right where the opening ends");
  assert.equal(log.started[1], log.started[0] + sources[0].buffer.duration);
  // Only 20 ms of the 200 ms lead silence survives.
  const played = sources.slice(1).reduce((sum, s) => sum + s.buffer.duration, 0);
  assert.ok(Math.abs(played - (0.02 + 0.08)) < 0.002, `played ${played}`);
});

test("an opening with no real speech is refused so the turn can fall back", async () => {
  const { createWebAudioSegmentSink } = await load();
  const { log } = installAudio();
  globalThis.AudioContext.prototype.decodeAudioData = function (bytes, ok) {
    log.decoded.push(bytes.byteLength);
    const silent = new Float32Array(24000);
    ok({
      sampleRate: 24000,
      numberOfChannels: 1,
      length: silent.length,
      duration: 1,
      getChannelData: () => silent,
    });
  };
  const { options } = events();
  const sink = createWebAudioSegmentSink(options);
  await assert.rejects(sink.writeStarter(new Uint8Array([1])), /speech_playback_failed/);
});

test("review fix: a whole MP3 sentence after an opening ends the trim and reports the join", async () => {
  const { createWebAudioSegmentSink } = await load();
  const { log, sources } = installAudio();
  const rate = 24000;
  const opening = new Float32Array(rate);
  opening.fill(0.2, 0, rate * 0.6);
  globalThis.AudioContext.prototype.decodeAudioData = function (bytes, ok) {
    log.decoded.push(bytes.byteLength);
    ok({
      sampleRate: rate,
      numberOfChannels: 1,
      length: opening.length,
      duration: 1,
      getChannelData: () => opening,
    });
  };
  const joins = [];
  const { options } = events();
  const sink = createWebAudioSegmentSink({ ...options, onJoin: (gap) => joins.push(gap) });
  await sink.writeStarter(new Uint8Array([1, 2, 3]));
  // The server answered with a whole MP3 sentence instead of a PCM continuation.
  await sink.write(new Uint8Array([9, 9, 9]));
  await sink.segmentEnd();
  await settle();
  assert.equal(sources.length, 2);
  assert.deepEqual(joins, [0], "the join is reported once the MP3 is scheduled");
  // The next sentence's PCM is not held back as if it continued the opening.
  const pcm = new Uint8Array(4800);
  await sink.writePcm(pcm);
  await settle();
  assert.ok(sources.length > 2, "later PCM plays as written, not held back");
});

test("pass 7: a continuation silent past the hold window reports that silence as the gap", async () => {
  const { createWebAudioSegmentSink } = await load();
  const { sources } = installAudio();
  const rate = 24000;
  const opening = new Float32Array(rate);
  opening.fill(0.2, 0, rate * 0.6);
  globalThis.AudioContext.prototype.decodeAudioData = function (bytes, ok) {
    ok({
      sampleRate: rate,
      numberOfChannels: 1,
      length: opening.length,
      duration: 1,
      getChannelData: () => opening,
    });
  };
  const joins = [];
  const { options } = events();
  const sink = createWebAudioSegmentSink({ ...options, onJoin: (gap) => joins.push(gap) });
  await sink.writeStarter(new Uint8Array([1, 2, 3]));
  await settle();
  // 400 ms of silence (past the 300 ms hold), then speech.
  const pcm = new Uint8Array(19200 + 3840);
  const view = new DataView(pcm.buffer);
  for (let i = 19200; i < pcm.byteLength; i += 2) view.setInt16(i, 8000, true);
  // It streams in pieces, so the hold runs out before speech arrives.
  await sink.writePcm(pcm.subarray(0, 9600));
  await sink.writePcm(pcm.subarray(9600, 19200));
  await sink.writePcm(pcm.subarray(19200));
  await sink.segmentEnd();
  await settle();
  assert.ok(sources.length > 1);
  assert.equal(joins.length, 1);
  // The listener hears at least the 300 ms of silence that could not be held back.
  assert.ok(joins[0] >= 300, `gap ${joins[0]}`);
});

test("pass 19: a short continuation that is only silence counts that silence in the join gap", async () => {
  const { createWebAudioSegmentSink } = await load();
  const { sources } = installAudio();
  const rate = 24000;
  const opening = new Float32Array(rate);
  opening.fill(0.2, 0, rate * 0.6);
  globalThis.AudioContext.prototype.decodeAudioData = function (bytes, ok) {
    ok({
      sampleRate: rate,
      numberOfChannels: 1,
      length: opening.length,
      duration: 1,
      getChannelData: () => opening,
    });
  };
  const joins = [];
  const { options } = events();
  const sink = createWebAudioSegmentSink({ ...options, onJoin: (gap) => joins.push(gap) });
  await sink.writeStarter(new Uint8Array([1, 2, 3]));
  await settle();
  // The rest of the sentence is 200 ms of silence and nothing else (a lone
  // full stop), so the hold window never sees speech before the sentence ends.
  await sink.writePcm(new Uint8Array(9600));
  await sink.segmentEnd();
  await settle();
  assert.ok(sources.length > 1, "the silence still plays in order");
  assert.equal(joins.length, 1);
  // The listener hears those 200 ms between the opening and the next words.
  assert.ok(joins[0] >= 190, `gap ${joins[0]}`);
});

test("pass 24: an opening decoded ahead of time starts with no decode on the way", async () => {
  const { createWebAudioSegmentSink } = await load();
  const { log, sources } = installAudio();
  const rate = 24000;
  const opening = new Float32Array(rate);
  opening.fill(0.2, 0, rate * 0.6);
  let finish = null;
  globalThis.AudioContext.prototype.decodeAudioData = function (bytes, ok) {
    log.decoded.push(bytes.byteLength);
    finish = () =>
      ok({
        sampleRate: rate,
        numberOfChannels: 1,
        length: opening.length,
        duration: 1,
        getChannelData: () => opening,
      });
  };
  const { e, options } = events();
  const sink = createWebAudioSegmentSink(options);
  const bytes = new Uint8Array([1, 2, 3]);
  sink.prepareStarter(bytes);
  sink.prepareStarter(bytes);
  assert.equal(log.decoded.length, 1, "decoded once");
  finish();
  await settle();
  finish = null;
  await sink.writeStarter(bytes);
  await settle();
  assert.equal(log.decoded.length, 1, "starting it did not decode again");
  assert.equal(e.playing, 1);
  assert.equal(sources.length, 1);
  assert.ok(Math.abs(sources[0].buffer.duration - 0.62) < 0.006);
});

test("pass 24: a prepared opening that cannot be decoded still fails when started", async () => {
  const { createWebAudioSegmentSink } = await load();
  installAudio({ decodeFails: true });
  const { options } = events();
  const sink = createWebAudioSegmentSink(options);
  const bytes = new Uint8Array([1, 2, 3]);
  sink.prepareStarter(bytes);
  await settle();
  await assert.rejects(sink.writeStarter(bytes));
});

for (const order of ["wait ends first", "answer queued first", "interrupted"]) {
  test("waiting clip reports the first scheduled reply exactly once: " + order, async () => {
    const { createWebAudioSegmentSink } = await load();
    const { sources } = installAudio();
    const { options } = events();
    const sink = createWebAudioSegmentSink(options);
    const heard = [];
    await sink.write(new Uint8Array(100));
    await sink.segmentEnd();
    sink.afterAcknowledgment((ms) => heard.push(ms));
    await settle();
    if (order === "wait ends first") sources[0].onended();
    assert.deepEqual(heard, []);
    await sink.writePcm(new Uint8Array(9600).fill(16));
    await sink.end();
    if (order !== "wait ends first") {
      assert.deepEqual(heard, []);
      const finishWait = sources[0].onended;
      if (order === "interrupted") sink.dispose();
      finishWait();
    }
    for (const source of sources.slice(1)) source.onended?.();
    assert.equal(heard.length, order === "interrupted" ? 0 : 1);
    if (heard.length) assert.ok(Number.isFinite(heard[0]));
    sink.dispose();
  });
}

test("silent PCM cannot report an answer, including after a waiting clip", async () => {
  for (const wait of [true, false]) {
    const { createWebAudioSegmentSink } = await load();
    const { sources } = installAudio();
    const { options } = events();
    const delays = [];
    const heard = (ms) => delays.push(ms);
    const sink = createWebAudioSegmentSink({
      ...options,
      onPlaying: wait ? options.onPlaying : heard,
    });
    if (wait) {
      await sink.write(new Uint8Array(100));
      await sink.segmentEnd();
      sink.afterAcknowledgment(heard);
      await settle();
      sources[0].onended();
    }
    await sink.writePcm(new Uint8Array(5760));
    await settle();
    assert.deepEqual(delays, []);
    const pcm = new Uint8Array(3840);
    pcm.fill(16, 480);
    await sink.writePcm(pcm);
    await sink.end();
    assert.equal(delays.length, 1);
    assert.ok(Math.abs(delays[0] - (wait ? 1660 : 130)) < 0.1, String(delays[0]));
    sink.dispose();
  }
});

test("recorded opening removes leading silence but counts the retained margin", async () => {
  const { createWebAudioSegmentSink } = await load();
  const { sources } = installAudio();
  globalThis.AudioContext.prototype.decodeAudioData = function (_bytes, ok) {
    const audio = this.createBuffer(1, 24000, 24000);
    audio.getChannelData(0).fill(0.25, 2400, 14400);
    ok(audio);
  };
  const { options } = events();
  const delays = [];
  const sink = createWebAudioSegmentSink({ ...options, onPlaying: (ms) => delays.push(ms) });
  await sink.writeStarter(new Uint8Array([1]));
  assert.equal(
    sources[0].buffer.getChannelData(0).findIndex((v) => v > 0),
    240,
  );
  assert.ok(Math.abs(sources[0].buffer.duration - 0.53) < 0.001);
  assert.ok(Math.abs(delays[0] - 10) < 0.01);
  sink.dispose();
});
