import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync("public/worklets/voice-pcm.js", "utf8");

function processor(inputRate, frameMs, prefix) {
  let Processor;
  const context = {
    Number,
    Math,
    Int16Array,
    Float32Array,
    AudioWorkletProcessor: class {
      constructor() {
        this.port = {
          posted: [],
          postMessage: (buffer) => this.port.posted.push(new Int16Array(buffer)),
        };
      }
    },
    registerProcessor: (_name, value) => {
      Processor = value;
    },
  };
  vm.runInNewContext(source, context);
  return new Processor(
    inputRate ? { processorOptions: { inputRate, frameMs, prefix } } : undefined,
  );
}

function feed(node, rate, seconds, frequency, amplitude) {
  const total = Math.round(rate * seconds);
  for (let start = 0; start < total; start += 128) {
    const block = new Float32Array(Math.min(128, total - start));
    for (let i = 0; i < block.length; i++)
      block[i] = amplitude * Math.sin((2 * Math.PI * frequency * (start + i)) / rate);
    node.process([[block]]);
  }
}

const rms = (chunks) => {
  let sum = 0;
  let count = 0;
  for (const chunk of chunks)
    for (const value of chunk) {
      sum += (value / 32768) ** 2;
      count++;
    }
  return Math.sqrt(sum / count);
};

test("16 kHz input passes through as 100 ms chunks of 16-bit PCM", () => {
  const node = processor(16000);
  feed(node, 16000, 1, 440, 0.5);
  assert.equal(node.port.posted.length, 10);
  assert.ok(node.port.posted.every((chunk) => chunk.length === 1600));
  assert.ok(Math.abs(rms(node.port.posted) - 0.5 / Math.SQRT2) < 0.01);
});

for (const rate of [44100, 48000]) {
  test(`${rate} Hz input is resampled to 16 kHz with speech kept`, () => {
    const node = processor(rate);
    feed(node, rate, 2, 300, 0.5);
    // Two seconds at 16 kHz is 32,000 samples (within one for rounding).
    const samples = node.port.posted.length * 1600 + node.offset;
    assert.ok(Math.abs(samples - 32000) <= 1, String(samples));
    // A speech-band tone keeps its level.
    assert.ok(Math.abs(rms(node.port.posted) - 0.5 / Math.SQRT2) < 0.03);
  });
}

test("content far above the speech band is damped when resampling", () => {
  const node = processor(48000);
  feed(node, 48000, 1, 15000, 0.5);
  assert.ok(rms(node.port.posted) < 0.2);
});

test("an input with no channels (Firefox's silent audio) is sent as timed silence", () => {
  const node = processor(44100);
  // One second of 128-frame render blocks with no input channels.
  for (let i = 0; i < Math.ceil(44100 / 128); i++) node.process([[]]);
  const samples = node.port.posted.reduce((total, chunk) => total + chunk.length, 0);
  assert.equal(node.port.posted.length, 10);
  assert.ok(Math.abs(samples - 16000) <= 1600);
  assert.ok(node.port.posted.every((chunk) => chunk.every((value) => value === 0)));
});

for (const rate of [16000, 44100, 48000]) {
  test(`live capture at ${rate} Hz delivers 40 ms frames without changing any samples`, () => {
    const original = processor(rate);
    const live = processor(rate, 40);
    for (const node of [original, live]) feed(node, rate, 2, 440, 0.5);
    const samples = (node) => [
      ...node.port.posted.flatMap((frame) => [...frame]),
      ...node.buffer.subarray(0, node.offset),
    ];
    assert.ok(live.port.posted.length >= 49);
    assert.ok(live.port.posted.every((chunk) => chunk.length === 640));
    assert.deepEqual(samples(live), samples(original));
  });
}

for (const rate of [16000, 44100, 48000]) {
  test(`a partial cold-start frame joins live speech sample-for-sample at ${rate} Hz`, () => {
    const input = Float32Array.from(
      { length: rate },
      (_, i) => 0.4 * Math.sin((2 * Math.PI * 270 * i) / rate),
    );
    const boundary = Math.round(rate * 0.513);
    const reference = processor(rate, 40);
    reference.process([[input]]);
    const cold = processor(rate, 40, [input.slice(0, 1237), input.slice(1237, boundary)]);
    cold.process([[input.slice(boundary)]]);
    assert.deepEqual(cold.port.posted, reference.port.posted);
    assert.deepEqual(cold.buffer, reference.buffer);
    assert.equal(cold.offset, reference.offset);
  });
}
