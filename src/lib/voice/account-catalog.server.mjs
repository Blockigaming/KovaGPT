import { createHash } from "node:crypto";
import { readVoiceCatalog, VOICE_IDS_BY_PLAN } from "./catalog.server.mjs";

const CORE = ["jessica", "jarnathan", "lauren"];
const REQUIRED = VOICE_IDS_BY_PLAN.plus;
const FREE = VOICE_IDS_BY_PLAN.free;
const normalize = (value) => {
  const name = value.trim().toLowerCase();
  return name === "rodger" ? "roger" : name;
};
const labelFor = (id) => id[0].toUpperCase() + id.slice(1);
const PROVIDER_ID = /^[a-zA-Z0-9_-]{1,128}$/u;
const isProviderVoice = (voice) =>
  voice.category === "premade" ||
  (voice.category === "professional" && voice.sharing?.status === "copied");
const exclusionCategory = (voice) =>
  ["cloned", "generated", "professional"].includes(voice.category)
    ? voice.category
    : "unrecognized";

// Preserve reviewed voice identities. For a new named selection, require one
// unambiguous premade account voice with the exact name (or descriptive suffix).
// Only ElevenLabs-provided voices may be published. Personal clones, generated
// voices and owned professional voices remain excluded on every synchronization;
// a previously reviewed mapping cannot override that product requirement.
// Account inventory is fetched only by an explicit operator action.
export async function syncAccountVoiceCatalogWithReport(env, fetchImpl = fetch) {
  const key = env("ELEVENLABS_API_KEY");
  const existing = readVoiceCatalog(env, "pro");
  if (!key || !existing.valid || !CORE.every((id) => existing.entries.some((v) => v.id === id)))
    throw new Error("Existing key and all three reviewed core voice mappings are required");

  const byProvider = new Map();
  for (const entry of existing.entries) {
    if (byProvider.has(entry.providerVoiceId))
      throw new Error("Duplicate configured provider voice mapping");
    byProvider.set(entry.providerVoiceId, entry);
  }

  const found = new Map();
  const tokens = new Set();
  let next;
  for (let page = 0; ; page++) {
    if (page >= 100) throw new Error("Voice inventory pagination limit reached");
    const url = new URL("https://api.elevenlabs.io/v2/voices");
    url.searchParams.set("page_size", "100");
    url.searchParams.set("include_total_count", "false");
    if (next) url.searchParams.set("next_page_token", next);
    const response = await fetchImpl(url, {
      headers: { "xi-api-key": key, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error("ElevenLabs voice inventory HTTP " + response.status);
    const body = await response.json();
    if (!Array.isArray(body.voices) || typeof body.has_more !== "boolean")
      throw new Error("Invalid ElevenLabs inventory page");
    for (const voice of body.voices) {
      if (
        typeof voice?.voice_id !== "string" ||
        !PROVIDER_ID.test(voice.voice_id) ||
        typeof voice.name !== "string"
      )
        throw new Error("Invalid provider voice record");
      found.set(voice.voice_id, voice);
    }
    if (!body.has_more) break;
    next = body.next_page_token;
    if (typeof next !== "string" || !next || tokens.has(next))
      throw new Error("Incomplete or repeated voice inventory pagination");
    tokens.add(next);
  }

  const eligible = new Map();
  const excludedByCategory = {};
  for (const [providerVoiceId, voice] of found) {
    if (isProviderVoice(voice)) eligible.set(providerVoiceId, voice);
    else {
      const category = exclusionCategory(voice);
      excludedByCategory[category] = (excludedByCategory[category] ?? 0) + 1;
    }
  }
  const inventory = {
    discovered: found.size,
    eligible: eligible.size,
    excluded: found.size - eligible.size,
    excludedByCategory,
  };

  const namedByProvider = new Map();
  for (const id of REQUIRED) {
    const reviewed = existing.entries.filter((voice) => normalize(voice.id) === id);
    if (reviewed.length > 1) throw new Error("Ambiguous reviewed voice: " + id);
    let providerVoiceId = reviewed[0]?.providerVoiceId;
    if (providerVoiceId) {
      if (!found.has(providerVoiceId))
        throw new Error("Reviewed voice missing from account: " + id);
      if (!eligible.has(providerVoiceId))
        throw new Error("Reviewed voice is not an ElevenLabs-provided voice: " + id);
    } else {
      const matches = [...eligible.values()].filter(
        (voice) => voice.category === "premade" && normalize(voice.name.split(" - ")[0]) === id,
      );
      if (matches.length !== 1) throw new Error("Missing or ambiguous named account voice: " + id);
      providerVoiceId = matches[0].voice_id;
    }
    if (namedByProvider.has(providerVoiceId)) throw new Error("Named voice identity collision");
    namedByProvider.set(providerVoiceId, id);
  }

  const entries = Array.from(eligible, ([providerVoiceId, voice]) => {
    const old = byProvider.get(providerVoiceId);
    const named = namedByProvider.get(providerVoiceId);
    const fallbackId =
      "el-" + createHash("sha256").update(providerVoiceId).digest("hex").slice(0, 32);
    const id = named ?? old?.id ?? fallbackId;
    const allowedPlans = FREE.includes(id)
      ? ["free", "plus", "pro"]
      : REQUIRED.includes(id)
        ? ["plus", "pro"]
        : ["pro"];
    return {
      id,
      label: named ? labelFor(named) : (old?.label ?? voice.name.trim().slice(0, 80)),
      providerVoiceId,
      modelId: old?.modelId ?? "eleven_multilingual_v2",
      allowedPlans,
      showWhenLocked: old?.showWhenLocked ?? false,
    };
  });
  entries.sort((a, b) => {
    const rank = (id) => (REQUIRED.includes(id) ? REQUIRED.indexOf(id) : REQUIRED.length);
    return rank(a.id) - rank(b.id) || a.id.localeCompare(b.id);
  });
  const serialized = JSON.stringify(entries);
  const configured = (name) =>
    name === "KOVA_VOICE_CATALOG"
      ? serialized
      : name === "KOVA_VOICE_DEFAULT_ID"
        ? "jessica"
        : env(name);
  if (!readVoiceCatalog(configured, "pro").valid)
    throw new Error("Account inventory exceeds catalog bounds or contains invalid metadata");
  for (const [tier, count] of [
    ["free", FREE.length],
    ["plus", REQUIRED.length],
    ["pro", eligible.size],
  ]) {
    const available = readVoiceCatalog(configured, tier).entries.filter((voice) => voice.available);
    if (available.length !== count) throw new Error("Account voice tier coverage is incomplete");
  }
  return { entries, inventory };
}

// Preserve the operator library's original array-returning interface. The CLI
// uses the report-capable entry point so exclusions are visible without leaking
// the names or provider identities of personal voices.
export async function syncAccountVoiceCatalog(env, fetchImpl = fetch) {
  return (await syncAccountVoiceCatalogWithReport(env, fetchImpl)).entries;
}
