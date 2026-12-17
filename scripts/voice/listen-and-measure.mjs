#!/usr/bin/env node
// Owner-run listening samples and provider latency for Live Voice.
//
// Reads ELEVENLABS_API_KEY from the environment and never prints it.
// Without --generate it only checks the plan's remaining characters and prints
// what a run would use. With --generate it makes a few short samples (well under
// 1,000 characters) and refuses to run if they would exceed the plan's remaining
// characters, so it cannot cause overage charges.
//
//   node scripts/voice/listen-and-measure.mjs --voice=Jessica
//   node scripts/voice/listen-and-measure.mjs --voice=Jessica --generate
//
// Output: WAV files in ./kova-voice-samples you can download and play, and a
// table of time-to-first-audio for each sample. Joined samples are built the
// same way the browser joins them: recorded opening (trailing silence trimmed to
// 20 ms), then the continuation synthesized with the opening as previous_text
// (leading silence trimmed to 20 ms), on one timeline with no added gap.
import { mkdir, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";

const API = "https://api.elevenlabs.io";
const RATE = 24000;
const MODEL = process.env.KOVA_VOICE_STREAM_TTS_MODEL || "eleven_flash_v2_5";
const args = process.argv.slice(2);
const voiceName = (args.find((a) => a.startsWith("--voice=")) ?? "--voice=Jessica").slice(8);
const generate = args.includes("--generate");
const key = process.env.ELEVENLABS_API_KEY;
if (!key) {
  console.error(
    "ELEVENLABS_API_KEY is not set. Set it in this shell without echoing it, then run again.",
  );
  process.exit(1);
}

const SAMPLES = [
  { name: "1-direct-time", text: "It's 9:12 PM." },
  { name: "2-direct-greeting", text: "Hi! What can I help you with?" },
  {
    name: "3-opening-history",
    opening: "So, basically,",
    text: "U.S. history is the story of how thirteen colonies became one country and kept changing it.",
  },
  {
    name: "4-opening-why",
    opening: "Here's why:",
    text: "the sky looks blue because air scatters blue sunlight more than red.",
  },
  {
    name: "5-opening-compare",
    opening: "The short answer is",
    text: "the iPad Pro is faster, but the MacBook Air is better for typing long essays.",
  },
];
const characters = SAMPLES.reduce(
  (sum, s) => sum + s.text.length + (s.opening ? s.opening.length : 0),
  0,
);

const headers = { "xi-api-key": key, "Content-Type": "application/json" };
const json = async (path) => {
  const response = await fetch(API + path, { headers, signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response.json();
};

const subscription = await json("/v1/user/subscription");
const remaining = subscription.character_limit - subscription.character_count;
console.log(`Plan: ${subscription.tier}`);
console.log(`Characters left this cycle: ${remaining.toLocaleString()}`);
console.log(`This run would use about: ${characters} characters (${SAMPLES.length} samples)`);
if (!generate) {
  console.log("Nothing generated. Add --generate to make the samples.");
  process.exit(0);
}
if (remaining < characters * 2) {
  console.error("Not enough characters left; stopping so no extra usage is billed.");
  process.exit(1);
}

const voices = await json("/v1/voices");
const voice = voices.voices.find(
  (v) => v.name.split(/\s+-\s+|\s+/u)[0].toLowerCase() === voiceName.toLowerCase(),
);
if (!voice) throw new Error(`No voice named ${voiceName} in this account`);

async function speak(text, previousText) {
  const started = performance.now();
  const response = await fetch(
    `${API}/v1/text-to-speech/${voice.voice_id}/stream?output_format=pcm_${RATE}`,
    {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify({
        text,
        model_id: MODEL,
        ...(previousText ? { previous_text: previousText } : {}),
      }),
    },
  );
  if (!response.ok) throw new Error(`speech returned ${response.status}`);
  const reader = response.body.getReader();
  const chunks = [];
  let firstByteMs = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (firstByteMs === null) firstByteMs = performance.now() - started;
    chunks.push(value);
  }
  const bytes = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  const samples = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
  return { samples: Int16Array.from(samples), firstByteMs, totalMs: performance.now() - started };
}

const loud = (s) => Math.abs(s) > 100;
const pad = Math.round(RATE * 0.02);
function trimEnd(samples) {
  let end = samples.length;
  while (end > 0 && !loud(samples[end - 1])) end--;
  return samples.subarray(0, Math.min(samples.length, end + pad));
}
function trimStart(samples) {
  let start = 0;
  while (start < samples.length && !loud(samples[start])) start++;
  return samples.subarray(Math.max(0, start - pad));
}
function wav(samples) {
  const data = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

await mkdir("kova-voice-samples", { recursive: true });
const rows = [];
for (const sample of SAMPLES) {
  if (!sample.opening) {
    const audio = await speak(sample.text);
    await writeFile(`kova-voice-samples/${sample.name}.wav`, wav(audio.samples));
    rows.push([sample.name, Math.round(audio.firstByteMs), "-"]);
    continue;
  }
  // The opening is prerecorded in production, so its time is not on the critical path.
  const opening = await speak(sample.opening);
  const rest = await speak(sample.text, sample.opening);
  const head = trimEnd(opening.samples);
  const tail = trimStart(rest.samples);
  const joined = new Int16Array(head.length + tail.length);
  joined.set(head);
  joined.set(tail, head.length);
  await writeFile(`kova-voice-samples/${sample.name}.wav`, wav(joined));
  const leadMs = Math.round((head.length / RATE) * 1000);
  const pauseMs = Math.round(rest.firstByteMs) - leadMs;
  rows.push([
    sample.name,
    Math.round(rest.firstByteMs),
    pauseMs <= 0
      ? `${leadMs} ms of opening covers it`
      : `${leadMs} ms of opening, then a ${pauseMs} ms pause`,
  ]);
}
console.log(
  "\nTime from request to first audio bytes (from this shell; speech only, not the chat model's time):",
);
for (const [name, ms, note] of rows)
  console.log(`  ${name.padEnd(20)} ${String(ms).padStart(5)} ms  ${note}`);
console.log(
  `\nSaved ${rows.length} WAV files in ./kova-voice-samples (model ${MODEL}, voice ${voiceName}).`,
);
