// Verify the committed recording assets without contacting a paid provider.
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { VOICE_RECORDING_PLAN } from "../../src/lib/voice/acknowledgments.mjs";
import { RESPONSE_STARTERS } from "../../src/lib/voice/response-starters.mjs";
import {
  STREAM_TTS_MODEL_IDS,
  TTS_MODEL_IDS,
  VOICE_IDS_BY_PLAN,
} from "../../src/lib/voice/catalog.server.mjs";

const STARTER_IDS = new Set(RESPONSE_STARTERS.map((entry) => entry.id));
const SAFE_ID = /^[a-zA-Z0-9_-]{1,64}$/u;
const SHA = /^[a-f0-9]{64}$/u;
const MODELS = new Set([...TTS_MODEL_IDS, ...STREAM_TTS_MODEL_IDS]);
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const readJson = async (file) => JSON.parse(await readFile(file, "utf8"));

export async function verifyRecordingBank(root = "public/voice-acks") {
  const manifest = await readJson(join(root, "manifest.json"));
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest))
    throw new Error("Invalid recording bank manifest");
  const ids = Object.keys(manifest).sort();
  if (
    ids.length > 256 ||
    !ids.every((id) => SAFE_ID.test(id)) ||
    !VOICE_IDS_BY_PLAN.plus.every((id) => ids.includes(id))
  )
    throw new Error("The recording bank must include all fifteen required Plus voices");
  const dirs = (await readdir(root, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  if (!same(ids, dirs)) throw new Error("Voice directories and manifest disagree");

  const names = VOICE_RECORDING_PLAN.map((entry) => entry.id).sort();
  const expectedFiles = names.map((name) => name + ".mp3").sort();
  const fingerprints = new Set();
  let clips = 0;
  let totalBytes = 0;
  for (const id of ids) {
    const bank = manifest[id];
    const keys = Object.keys(bank).sort();
    if (!same(keys, names)) throw new Error("Incomplete or extra recordings: " + id);
    const individual = await readJson(join(root, id, "manifest.json"));
    if (individual.voiceId !== id || !same(individual.clips, bank))
      throw new Error("Per-voice manifest disagrees: " + id);
    const files = (await readdir(join(root, id))).filter((name) => name.endsWith(".mp3")).sort();
    if (!same(files, expectedFiles)) throw new Error("MP3 inventory disagrees: " + id);

    const voiceFingerprints = new Set();
    const models = new Set();
    const starterModels = new Set();
    const audio = new Set();
    for (const entry of VOICE_RECORDING_PLAN) {
      const meta = bank[entry.id];
      const bytes = await readFile(join(root, id, entry.id + ".mp3"));
      const signature =
        bytes.subarray(0, 3).toString("ascii") === "ID3" ||
        (bytes[0] === 255 && (bytes[1] & 224) === 224);
      if (
        meta?.provider !== "elevenlabs" ||
        !MODELS.has(meta.modelId) ||
        (STARTER_IDS.has(entry.id) && !STREAM_TTS_MODEL_IDS.includes(meta.modelId)) ||
        meta.text !== entry.text ||
        !SHA.test(meta.voiceFingerprint ?? "") ||
        !SHA.test(meta.sha256 ?? "") ||
        !Number.isSafeInteger(meta.durationMs) ||
        meta.durationMs < 200 ||
        meta.durationMs > 5000 ||
        !signature ||
        bytes.byteLength === 0 ||
        bytes.byteLength > 256 * 1024 ||
        meta.bytes !== bytes.byteLength ||
        meta.sha256 !== hash(bytes) ||
        audio.has(meta.sha256)
      )
        throw new Error("Invalid or duplicate recording: " + id + "/" + entry.id);
      voiceFingerprints.add(meta.voiceFingerprint);
      (STARTER_IDS.has(entry.id) ? starterModels : models).add(meta.modelId);
      audio.add(meta.sha256);
      clips++;
      totalBytes += bytes.byteLength;
    }
    const fingerprint = voiceFingerprints.values().next().value;
    if (
      voiceFingerprints.size !== 1 ||
      models.size !== 1 ||
      starterModels.size !== 1 ||
      fingerprints.has(fingerprint)
    )
      throw new Error("Inconsistent or shared voice identity: " + id);
    fingerprints.add(fingerprint);
  }
  return { voices: ids.length, clips, totalBytes, clipsPerVoice: VOICE_RECORDING_PLAN.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(JSON.stringify(await verifyRecordingBank()));
}
