#!/usr/bin/env node
// Owner-run only. Without --generate, print the exact work/character budget.
// --generate requires an explicit maximum and an existing ElevenLabs key.
// Existing clips with matching provenance are reused; legacy or missing clips
// are regenerated so their provider and selected-voice identity are recorded.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { VOICE_RECORDING_PLAN } from "../src/lib/voice/acknowledgments.mjs";
import { RESPONSE_STARTERS } from "../src/lib/voice/response-starters.mjs";
import {
  readVoiceCatalog,
  TTS_MODEL_IDS,
  STREAM_TTS_MODEL_IDS,
  VOICE_IDS_BY_PLAN,
} from "../src/lib/voice/catalog.server.mjs";

// ffmpeg decodes each clip to prove it plays. FFMPEG may name a binary that is
// not on PATH, such as a static build unpacked into a home directory.
const FFMPEG = process.env.FFMPEG || "ffmpeg";

const args = process.argv.slice(2);
const voices = args.filter((arg) => arg.startsWith("--voice="));
const limits = args.filter((arg) => arg.startsWith("--limit="));
const catalogs = args.filter((arg) => arg.startsWith("--catalog-file="));
const verify = args.includes("--verify");
const plans = args.filter((arg) => arg.startsWith("--plan="));
const tier = plans[0]?.slice("--plan=".length);
if (
  new Set(args).size !== args.length ||
  voices.length > 1 ||
  limits.length > 1 ||
  catalogs.length > 1 ||
  plans.length > 1 ||
  (plans.length > 0 && (voices.length > 0 || !["free", "plus", "pro"].includes(tier))) ||
  (verify && (args.includes("--generate") || limits.length > 0)) ||
  args.some(
    (arg) =>
      !["--generate", "--verify"].includes(arg) &&
      !plans.includes(arg) &&
      !voices.includes(arg) &&
      !limits.includes(arg) &&
      !catalogs.includes(arg),
  )
)
  throw new Error("Unknown or duplicate argument");
const generate = args.includes("--generate");
const selectedVoice = voices[0]?.slice("--voice=".length);
const limitText = limits[0]?.slice("--limit=".length);
const limit = limitText === undefined ? Infinity : Number(limitText);
if (
  (selectedVoice !== undefined && !/^[A-Za-z0-9_-]{1,64}$/u.test(selectedVoice)) ||
  (limitText !== undefined &&
    (!/^[1-9][0-9]*$/u.test(limitText) || !Number.isSafeInteger(limit) || limit > 1000))
)
  throw new Error("Invalid voice or batch limit");
const catalogPath = catalogs[0]?.slice("--catalog-file=".length);
if (catalogs.length && !catalogPath) throw new Error("Missing private catalog path");
const catalogJson = catalogPath ? await readFile(catalogPath, "utf8") : undefined;
const env = (name) =>
  name === "KOVA_VOICE_CATALOG" && catalogJson !== undefined ? catalogJson : process.env[name];
const catalog = readVoiceCatalog(env, tier ?? "pro");
if (!catalog.valid || !catalog.entries.length)
  throw new Error("Voice catalog is missing or invalid");
// A blank variable counts as unset, as the speech server treats it.
const model = process.env.KOVA_ACK_TTS_MODEL || "eleven_flash_v2_5";
const allowedModels = new Set([...TTS_MODEL_IDS, ...STREAM_TTS_MODEL_IDS]);
if (!allowedModels.has(model)) throw new Error("Invalid ElevenLabs model");
const overrideJson = process.env.KOVA_ACK_MODEL_OVERRIDES || "{}";
let modelOverrides;
try {
  if (overrideJson.length > 32768) throw new Error("oversize");
  const parsed = JSON.parse(overrideJson);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid");
  const configuredIds = new Set(catalog.entries.map((voice) => voice.id));
  const overrides = Object.entries(parsed);
  if (overrides.some(([id, modelId]) => !configuredIds.has(id) || !allowedModels.has(modelId)))
    throw new Error("unknown voice or model");
  modelOverrides = new Map(overrides);
} catch {
  throw new Error(
    "Invalid acknowledgment model overrides: use configured voice IDs and allowed models",
  );
}
// Waiting clips recovered from history keep their model; new ones for that
// voice are made in the same model so the bank stays consistent per voice.
const recoveredModel = (voice) => {
  const tally = new Map();
  for (const [id, meta] of Object.entries(manifest[voice.id] ?? {}))
    if (!starterIds.has(id) && meta?.recovered === "history" && allowedModels.has(meta.modelId))
      tally.set(meta.modelId, (tally.get(meta.modelId) ?? 0) + 1);
  return [...tally].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
};
const modelForVoice = (voice) => modelOverrides.get(voice.id) ?? recoveredModel(voice) ?? model;
const root = "public/voice-acks";
const manifestPath = root + "/manifest.json";
const readOptional = async (path) => {
  try {
    return await readFile(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
};
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const previous = await readOptional(manifestPath);
const manifest = previous ? JSON.parse(previous.toString("utf8")) : {};
const selected = catalog.entries.filter(
  (voice) => voice.available && (!selectedVoice || voice.id === selectedVoice),
);
const required = tier === "pro" ? VOICE_IDS_BY_PLAN.plus : VOICE_IDS_BY_PLAN[tier];
if (
  !selected.length ||
  (required && !required.every((id) => selected.some((voice) => voice.id === id))) ||
  (tier === "pro" && selected.length !== catalog.entries.length)
)
  throw new Error("Requested voice selection is missing from the configured catalog");
if (generate || verify) {
  const decoder = spawnSync(FFMPEG, ["-version"], { stdio: "ignore", timeout: 10000 });
  if (decoder.status !== 0)
    throw new Error("ffmpeg is required to verify playable MP3 audio (set FFMPEG to its path)");
}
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
const ordered = VOICE_RECORDING_PLAN;
const starterIds = new Set(RESPONSE_STARTERS.map((entry) => entry.id));
const starterModel =
  process.env.KOVA_STARTER_TTS_MODEL ||
  process.env.KOVA_VOICE_STREAM_TTS_MODEL ||
  "eleven_flash_v2_5";
if (!STREAM_TTS_MODEL_IDS.includes(starterModel))
  throw new Error("Invalid response starter streaming model");
const pending = [];
for (const voice of selected) {
  manifest[voice.id] ??= {};
  const seen = new Set();
  for (const entry of ordered) {
    const modelId = starterIds.has(entry.id) ? starterModel : modelForVoice(voice);
    const path = root + "/" + voice.id + "/" + entry.id + ".mp3";
    const bytes = await readOptional(path);
    const meta = manifest[voice.id][entry.id];
    const voiceFingerprint = hash(voice.providerVoiceId);
    if (
      bytes &&
      bytes.byteLength > 0 &&
      bytes.byteLength <= 256 * 1024 &&
      meta?.provider === "elevenlabs" &&
      // A clip recovered from history counts when it is in this voice's model
      // (which recovered clips set, unless an override names another).
      meta.modelId === modelId &&
      meta.voiceFingerprint === voiceFingerprint &&
      meta.text === entry.text &&
      meta.bytes === bytes.byteLength &&
      meta.sha256 === hash(bytes) &&
      Number.isSafeInteger(meta.durationMs) &&
      meta.durationMs >= 200 &&
      meta.durationMs <= 5000
    ) {
      if (verify) {
        if (decodedDuration(bytes) !== meta.durationMs)
          throw new Error("Recorded duration does not match decoded audio");
        if (seen.has(meta.sha256)) throw new Error("Duplicate recorded audio in one voice bank");
        seen.add(meta.sha256);
      }
      continue;
    }
    pending.push({ voice, entry, path, voiceFingerprint, modelId });
  }
}
const plan = pending.slice(0, limit);
const characters = plan.reduce((sum, { entry }) => sum + entry.text.length, 0);
const selectedModels = [...new Set([...selected.map(modelForVoice), starterModel])];
const charactersByModel = Object.fromEntries(selectedModels.map((modelId) => [modelId, 0]));
for (const { entry, modelId } of plan) charactersByModel[modelId] += entry.text.length;
console.log(
  JSON.stringify({
    provider: "elevenlabs",
    model: selectedModels.length === 1 ? selectedModels[0] : null,
    defaultModel: model,
    starterModel,
    voiceModels: selected.map((voice) => ({ id: voice.id, modelId: modelForVoice(voice) })),
    plan: tier ?? "configured",
    voices: selected.length,
    voiceNames: selected.map((voice) => voice.label),
    clipsPerVoice: ordered.length,
    targetClips: selected.length * ordered.length,
    reusableClips: selected.length * ordered.length - pending.length,
    verifiedClips: verify ? selected.length * ordered.length - pending.length : 0,
    clipsToGenerate: plan.length,
    remainingClips: pending.length - plan.length,
    characters,
    charactersByModel,
    generate,
  }),
);
if (verify && pending.length) throw new Error("Recording bank is incomplete");
const voiceManifest = (voice) =>
  JSON.stringify({ voiceId: voice.id, clips: manifest[voice.id] }, null, 2) + "\n";
const voiceManifestPath = (voice) => root + "/" + voice.id + "/manifest.json";
async function writeVoiceManifest(voice) {
  await mkdir(root + "/" + voice.id, { recursive: true });
  await writeFile(voiceManifestPath(voice), voiceManifest(voice));
}
if (verify) {
  if (tier === "pro") {
    const expectedVoices = selected.map((voice) => voice.id).sort();
    const publishedVoices = Object.keys(manifest).sort();
    const dirs = (await readdir(root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    if (
      JSON.stringify(expectedVoices) !== JSON.stringify(publishedVoices) ||
      JSON.stringify(expectedVoices) !== JSON.stringify(dirs)
    )
      throw new Error("Published voice banks must exactly match the reviewed Pro catalog");
  }
  const expected = ordered.map((entry) => entry.id + ".mp3").sort();
  for (const voice of selected) {
    const keys = Object.keys(manifest[voice.id]).sort();
    const names = await readdir(root + "/" + voice.id);
    const mp3s = names.filter((name) => name.endsWith(".mp3")).sort();
    if (
      JSON.stringify(mp3s) !== JSON.stringify(expected) ||
      JSON.stringify(keys.map((id) => id + ".mp3").sort()) !== JSON.stringify(expected)
    )
      throw new Error(
        "Voice bank must contain exactly the " +
          ordered.length +
          " planned recordings: " +
          voice.id,
      );
    const recorded = await readOptional(voiceManifestPath(voice));
    if (!recorded || recorded.toString("utf8") !== voiceManifest(voice))
      throw new Error("Missing or inconsistent per-voice manifest: " + voice.id);
  }
}
if (!generate) process.exit(0);
if (!plan.length) {
  // Recover a checkpoint interrupted after writing the shared manifest.
  for (const voice of selected) await writeVoiceManifest(voice);
  process.exit(0);
}
const maximum = Number(process.env.KOVA_ACK_GENERATION_MAX_CHARACTERS);
if (!Number.isSafeInteger(maximum) || maximum <= 0 || characters > maximum)
  throw new Error("Generation exceeds explicit character budget; run the preview first");
const key = process.env.ELEVENLABS_API_KEY;
if (!key) throw new Error("ELEVENLABS_API_KEY is required");
for (const { voice, entry, path, voiceFingerprint, modelId } of plan) {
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
  await mkdir(root + "/" + voice.id, { recursive: true });
  await writeFile(path, bytes);
  manifest[voice.id][entry.id] = {
    bytes: bytes.byteLength,
    durationMs,
    provider: "elevenlabs",
    modelId,
    voiceFingerprint,
    text: entry.text,
    sha256: hash(bytes),
  };
  // Checkpoint completed assets; restarting never repeats a verified clip.
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  await writeVoiceManifest(voice);
  console.log(voice.id + "/" + entry.id + ": " + bytes.byteLength + " bytes");
}
for (const voice of selected) await writeVoiceManifest(voice);
