#!/usr/bin/env node
// Owner-run only. Recover recording-bank clips that were already generated on
// the ElevenLabs account, from its generation history, without new synthesis.
// Downloading history audio uses no characters. Clips it cannot find are left
// for scripts/generate-voice-acks.mjs, which then reports their exact budget.
//
//   node scripts/voice/recover-from-history.mjs --catalog-file=/private/catalog.json
//   node scripts/voice/recover-from-history.mjs --catalog-file=... --write
//
// Without --write it only reports how many clips history can supply.
// The API key is read from ELEVENLABS_API_KEY and never printed.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { VOICE_RECORDING_PLAN } from "../../src/lib/voice/acknowledgments.mjs";
import { RESPONSE_STARTERS } from "../../src/lib/voice/response-starters.mjs";
import {
  readVoiceCatalog,
  STREAM_TTS_MODEL_IDS,
  TTS_MODEL_IDS,
} from "../../src/lib/voice/catalog.server.mjs";

const args = process.argv.slice(2);
const catalogs = args.filter((arg) => arg.startsWith("--catalog-file="));
const write = args.includes("--write");
if (
  new Set(args).size !== args.length ||
  catalogs.length > 1 ||
  args.some((arg) => arg !== "--write" && !catalogs.includes(arg))
)
  throw new Error(
    "Usage: recover-from-history.mjs [--catalog-file=/private/catalog.json] [--write]",
  );
const catalogPath = catalogs[0]?.slice("--catalog-file=".length);
const catalogJson = catalogPath ? await readFile(catalogPath, "utf8") : undefined;
const env = (name) =>
  name === "KOVA_VOICE_CATALOG" && catalogJson !== undefined ? catalogJson : process.env[name];
const catalog = readVoiceCatalog(env, "pro");
if (!catalog.valid || !catalog.entries.length)
  throw new Error("Voice catalog is missing or invalid");
const key = process.env.ELEVENLABS_API_KEY;
if (!key) throw new Error("ELEVENLABS_API_KEY is required");
// The preview only counts history matches; ffmpeg is needed to verify downloads.
if (write && spawnSync("ffmpeg", ["-version"], { stdio: "ignore", timeout: 10000 }).status !== 0)
  throw new Error("ffmpeg is required to verify playable MP3 audio");

const root = "public/voice-acks";
const manifestPath = root + "/manifest.json";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const starterIds = new Set(RESPONSE_STARTERS.map((entry) => entry.id));
const waitModels = new Set([...TTS_MODEL_IDS, ...STREAM_TTS_MODEL_IDS]);
const allowed = (entry, modelId) =>
  starterIds.has(entry.id) ? STREAM_TTS_MODEL_IDS.includes(modelId) : waitModels.has(modelId);
const readOptional = async (path) => {
  try {
    return await readFile(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
};

async function api(path) {
  const response = await fetch("https://api.elevenlabs.io" + path, {
    headers: { "xi-api-key": key },
    redirect: "error",
    signal: AbortSignal.timeout(45000),
  });
  if (!response.ok) throw new Error("ElevenLabs history request failed: " + response.status);
  return response;
}

// Every TTS item for one voice, newest first, so the newest take of a line wins.
async function historyFor(providerVoiceId) {
  const items = [];
  let cursor = null;
  for (let page = 0; page < 100; page += 1) {
    const query = new URLSearchParams({
      page_size: "1000",
      voice_id: providerVoiceId,
      source: "TTS",
    });
    if (cursor) query.set("start_after_history_item_id", cursor);
    const body = await (await api("/v1/history?" + query)).json();
    items.push(...(Array.isArray(body.history) ? body.history : []));
    if (!body.has_more || !body.last_history_item_id) break;
    cursor = body.last_history_item_id;
  }
  return items;
}

function decodedDuration(bytes) {
  const result = spawnSync(
    "ffmpeg",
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
  if (result.status !== 0 || duration < 200 || duration > 5000) return null;
  let peak = 0;
  for (let offset = 0; offset + 1 < result.stdout.length; offset += 2)
    peak = Math.max(peak, Math.abs(result.stdout.readInt16LE(offset)));
  return peak < 128 ? null : duration;
}

async function download(item) {
  const response = await api("/v1/history/" + encodeURIComponent(item.history_item_id) + "/audio");
  const bytes = Buffer.from(await response.arrayBuffer());
  const signature =
    bytes.subarray(0, 3).toString("ascii") === "ID3" ||
    (bytes[0] === 255 && (bytes[1] & 224) === 224);
  if (!signature || !bytes.byteLength || bytes.byteLength > 256 * 1024) return null;
  const durationMs = decodedDuration(bytes);
  return durationMs ? { bytes, durationMs } : null;
}

const previous = await readOptional(manifestPath);
const manifest = previous ? JSON.parse(previous.toString("utf8")) : {};
const totals = { voices: 0, alreadyPresent: 0, foundInHistory: 0, recovered: 0, missing: 0 };
const perVoice = [];
for (const voice of catalog.entries.filter((entry) => entry.available)) {
  totals.voices += 1;
  manifest[voice.id] ??= {};
  const voiceFingerprint = hash(voice.providerVoiceId);
  const byText = new Map();
  for (const item of await historyFor(voice.providerVoiceId)) {
    if (item?.voice_id !== voice.providerVoiceId || typeof item.text !== "string") continue;
    const list = byText.get(item.text) ?? [];
    list.push(item);
    byText.set(item.text, list);
  }
  const seen = new Set(
    Object.values(manifest[voice.id])
      .map((meta) => meta?.sha256)
      .filter(Boolean),
  );
  const counts = { id: voice.id, present: 0, found: 0, recovered: 0, missing: 0 };
  for (const entry of VOICE_RECORDING_PLAN) {
    const path = root + "/" + voice.id + "/" + entry.id + ".mp3";
    const meta = manifest[voice.id][entry.id];
    const existing = await readOptional(path);
    if (
      existing &&
      meta?.text === entry.text &&
      meta.voiceFingerprint === voiceFingerprint &&
      meta.sha256 === hash(existing)
    ) {
      counts.present += 1;
      continue;
    }
    const candidates = (byText.get(entry.text) ?? []).filter((item) =>
      allowed(entry, item.model_id),
    );
    if (!candidates.length) {
      counts.missing += 1;
      continue;
    }
    counts.found += 1;
    if (!write) continue;
    let saved = false;
    for (const item of candidates) {
      const audio = await download(item);
      if (!audio) continue;
      const sha256 = hash(audio.bytes);
      if (seen.has(sha256)) continue;
      await mkdir(root + "/" + voice.id, { recursive: true });
      await writeFile(path, audio.bytes);
      manifest[voice.id][entry.id] = {
        bytes: audio.bytes.byteLength,
        durationMs: audio.durationMs,
        provider: "elevenlabs",
        modelId: item.model_id,
        voiceFingerprint,
        text: entry.text,
        sha256,
        recovered: "history",
      };
      seen.add(sha256);
      saved = true;
      break;
    }
    if (saved) counts.recovered += 1;
    else counts.missing += 1;
  }
  if (write) {
    // Checkpoint per voice; a rerun skips everything already recovered.
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
    await writeFile(
      root + "/" + voice.id + "/manifest.json",
      JSON.stringify({ voiceId: voice.id, clips: manifest[voice.id] }, null, 2) + "\n",
    );
  }
  totals.alreadyPresent += counts.present;
  totals.foundInHistory += counts.found;
  totals.recovered += counts.recovered;
  totals.missing += counts.missing;
  perVoice.push(counts);
}
console.log(
  JSON.stringify(
    { write, clipsPerVoice: VOICE_RECORDING_PLAN.length, ...totals, perVoice },
    null,
    2,
  ),
);
