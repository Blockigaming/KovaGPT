#!/usr/bin/env node
// Private operator input, public audio only. Never log keys or provider IDs.
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { RESPONSE_STARTERS } from "../../src/lib/voice/response-starters.mjs";
import { planSpeechModel, planIncludesVoice } from "../../src/lib/voice/catalog.server.mjs";
const hash = (x) => createHash("sha256").update(x).digest("hex");
const FFMPEG = process.env.FFMPEG || "ffmpeg";
const mode = process.argv[2] ?? "--plan";
if (process.argv.length > 3 || !["--plan", "--verify", "--generate"].includes(mode))
  throw Error("Use --plan, --generate or --verify");
const bank = JSON.parse(await readFile("public/voice-acks/manifest.json", "utf8"));
const ids = Object.keys(bank);
if (ids.length !== 38 || RESPONSE_STARTERS.length !== 50) throw Error("Unexpected recording plan");
async function optional(path) {
  try {
    return await readFile(path);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    return null;
  }
}
const key = process.env.ELEVENLABS_API_KEY;
let catalog;
if (mode === "--generate") {
  if (!key?.startsWith("sk_")) throw Error("Key missing");
  const entries = JSON.parse(
    await readFile(homedir() + "/kova-private/kova-voice-catalog.json", "utf8"),
  );
  catalog = new Map(entries.map((v) => [v.id, v]));
  if (
    entries.length !== 38 ||
    ids.some(
      (id) =>
        !catalog.has(id) ||
        hash(catalog.get(id).providerVoiceId) !== bank[id]["starter-01"].voiceFingerprint,
    )
  )
    throw Error("Private catalog does not match reviewed voices");
}
if (
  mode !== "--plan" &&
  spawnSync(FFMPEG, ["-version"], { stdio: "ignore", timeout: 10000 }).status !== 0
)
  throw Error("FFmpeg unavailable");
function decodedDuration(bytes) {
  const result = spawnSync(
    FFMPEG,
    [
      "-v",
      "error",
      "-xerror",
      "-f",
      "mp3",
      "-i",
      "pipe:0",
      "-f",
      "s16le",
      "-ac",
      "1",
      "-ar",
      "16000",
      "pipe:1",
    ],
    { input: bytes, maxBuffer: 256 * 1024, timeout: 10000 },
  );
  const duration = Math.round((result.stdout?.byteLength ?? 0) / 32);
  if (result.status !== 0 || duration < 200 || duration > 5000)
    throw new Error("Acknowledgment must decode successfully and last 0.2 to 5 seconds");
  let peak = 0;
  for (let offset = 0; offset + 1 < result.stdout.length; offset += 2)
    peak = Math.max(peak, Math.abs(result.stdout.readInt16LE(offset)));
  if (peak < 128) throw new Error("Acknowledgment audio is effectively silent");
  return duration;
}

async function synthesize(voice, entry, modelId) {
  const response = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice.providerVoiceId)}?output_format=mp3_44100_128`,
    {
      method: "POST",
      headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({ text: entry.text, model_id: modelId }),
      redirect: "error",
      signal: AbortSignal.timeout(45000),
    },
  );
  if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== "audio/mpeg")
    throw new Error(voice.id + "/" + entry.id + ": invalid provider response " + response.status);
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Missing audio response");
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 256 * 1024) throw new Error("Oversized acknowledgment");
      chunks.push(value);
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  if (!total) throw new Error("Empty acknowledgment");
  const bytes = Buffer.concat(chunks);
  const durationMs = decodedDuration(bytes);

  return { bytes, durationMs };
}
const plan = [];
const hashes = new Set();
let verified = 0;
for (const tier of ["free", "pro"]) {
  const modelId = planSpeechModel(tier);
  for (const id of ids.filter((id) => planIncludesVoice(tier, id))) {
    const dir = "public/voice-openings/" + modelId + "/" + id;
    const manifest = dir + "/manifest.json";
    const current = await optional(manifest);
    const record = current ? JSON.parse(current.toString()) : { voiceId: id, clips: {} };
    if (
      record.voiceId !== id ||
      Object.keys(record.clips).some((k) => !RESPONSE_STARTERS.some((e) => e.id === k))
    )
      throw Error("Unexpected manifest");
    const voiceFingerprint = bank[id]["starter-01"].voiceFingerprint;
    for (const entry of RESPONSE_STARTERS) {
      const path = dir + "/" + entry.id + ".mp3";
      const bytes = await optional(path);
      const meta = record.clips[entry.id];
      if (!bytes && !meta) {
        plan.push({ modelId, id, entry, dir, path, record, manifest, voiceFingerprint });
        continue;
      }
      if (
        !bytes ||
        !meta ||
        meta.text !== entry.text ||
        meta.modelId !== modelId ||
        meta.provider !== "elevenlabs" ||
        meta.voiceFingerprint !== voiceFingerprint ||
        meta.bytes !== bytes.length ||
        meta.sha256 !== hash(bytes) ||
        hashes.has(meta.sha256) ||
        bytes.length > 262144 ||
        (mode !== "--plan" && decodedDuration(bytes) !== meta.durationMs)
      )
        throw Error("Invalid checkpoint " + path);
      hashes.add(meta.sha256);
      verified++;
    }
  }
}
const chars = plan.reduce((a, x) => a + x.entry.text.length, 0);
console.log({ verified, remaining: plan.length, characters: chars });
if (verified + plan.length !== 2150 || chars > 37582) throw Error("Unexpected budget");
if (mode === "--verify" && plan.length) throw Error("Incomplete bank");
if (mode !== "--generate") process.exit(0);
for (const { modelId, id, entry, dir, path, record, manifest, voiceFingerprint } of plan) {
  await mkdir(dir, { recursive: true });
  const { bytes, durationMs } = await synthesize(catalog.get(id), entry, modelId);
  const sha256 = hash(bytes);
  if (hashes.has(sha256)) throw Error("Duplicate audio " + path);
  hashes.add(sha256);
  record.clips[entry.id] = {
    modelId,
    provider: "elevenlabs",
    voiceFingerprint,
    text: entry.text,
    durationMs,
    bytes: bytes.length,
    sha256,
  };
  await writeFile(path, bytes, { flag: "wx" });
  await writeFile(manifest + ".tmp", JSON.stringify(record, null, 2) + "\n");
  await rename(manifest + ".tmp", manifest);
  console.log(++verified + "/2150", modelId, id, entry.id);
}
