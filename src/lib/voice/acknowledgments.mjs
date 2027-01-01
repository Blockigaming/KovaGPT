// Short pre-generated clips ("Let me check that.") that cover genuine delays.
// Clips are static files generated once per configured voice by
// scripts/generate-voice-acks.mjs, so no provider call happens during a turn.
import { ACK_TRANSITIONS } from "./acknowledgment-transitions.mjs";
import { RESPONSE_STARTERS } from "./response-starters.mjs";

export const ACK_KINDS = Object.freeze({
  search: { id: "check", text: "Let me check that." },
  reasoning: { id: "think", text: "Let me think about that." },
  generic: { id: "moment", text: "Give me a moment." },
});
// Each delay category has its original clip and contextual alternatives. Keep the
// original IDs stable for deployed assets and older clients.
export const ACK_VARIANTS = Object.freeze({
  search: Object.freeze([
    ACK_KINDS.search,
    { id: "look-more", text: "Let me look more into that." },
    { id: "check-details", text: "I'll check a few more details." },
    { id: "dig-deeper", text: "Let me dig a little deeper." },
    { id: "look-closer", text: "I'll take a closer look." },
    { id: "check-sources", text: "Let me check the sources." },
    { id: "verify-details", text: "I'll verify those details." },
    { id: "look-that-up", text: "Let me look that up." },
    { id: "find-details", text: "I'll look for more details." },
    { id: "check-information", text: "Let me check that information." },
    { id: "compare-sources", text: "I'll compare the sources." },
    { id: "check-latest", text: "Let me look for the latest information." },
    { id: "investigate", text: "I'll look into it further." },
    { id: "find-context", text: "Let me find some more context." },
    { id: "check-evidence", text: "I'll check the available evidence." },
    { id: "double-check", text: "Let me double-check that." },
    { id: "look-for-answer", text: "I'll look for a reliable answer." },
    { id: "check-record", text: "Let me check what's available." },
    { id: "review-results", text: "I'm reviewing the results." },
    { id: "find-out-more", text: "Let me find out a little more." },
    { id: "verify-information", text: "I'll try to verify that." },
    ...ACK_TRANSITIONS.search,
  ]),
  reasoning: Object.freeze([
    ACK_KINDS.reasoning,
    { id: "work-through", text: "Let me work through that." },
    { id: "consider", text: "I'm considering the details." },
    { id: "think-through", text: "Let me think this through." },
    { id: "break-down", text: "Let me break that down." },
    { id: "weigh-options", text: "I'm weighing the options." },
    { id: "consider-approach", text: "Let me consider the best approach." },
    { id: "put-together", text: "Let me put that together." },
    { id: "work-out", text: "I'll work that out." },
    { id: "sort-details", text: "Let me sort through the details." },
    { id: "connect-points", text: "I'm connecting the pieces." },
    { id: "think-carefully", text: "Let me think carefully about that." },
    { id: "check-reasoning", text: "Let me check my reasoning." },
    { id: "consider-possibilities", text: "I'm considering a few possibilities." },
    { id: "make-sense", text: "Let me make sense of that." },
    { id: "review-options", text: "Let me review the options." },
    { id: "look-at-pieces", text: "I'll look at each part." },
    { id: "work-through-details", text: "I'm working through the details." },
    { id: "think-next-step", text: "Let me think about the next step." },
    { id: "organize-answer", text: "I'm organizing the answer." },
    ...ACK_TRANSITIONS.reasoning,
  ]),
  generic: Object.freeze([
    ACK_KINDS.generic,
    { id: "one-moment", text: "One moment." },
    { id: "working", text: "I'm working on it." },
    { id: "just-moment", text: "Just a moment." },
    { id: "one-sec", text: "One second." },
    { id: "give-second", text: "Give me a second." },
    { id: "short-moment", text: "A moment, please." },
    { id: "still-working", text: "I'm still working on that." },
    { id: "on-it", text: "I'm on it." },
    { id: "preparing-reply", text: "I'm preparing the reply." },
    { id: "putting-reply-together", text: "I'm putting the reply together." },
    { id: "little-more-time", text: "I need a little more time." },
    { id: "not-quite-ready", text: "The answer isn't ready quite yet." },
    { id: "working-answer", text: "I'm working on an answer." },
    { id: "taking-moment", text: "This is taking a moment." },
    { id: "getting-answer-ready", text: "I'm getting the answer ready." },
    { id: "continue-working", text: "I'm continuing to work on it." },
    { id: "moment-longer", text: "This needs another moment." },
    ...ACK_TRANSITIONS.generic,
  ]),
});
// The 259-entry phrase bank remains available for future curation. Each voice
// records the same balanced set of 100 complete, context-specific utterances.
const phraseGroups = Object.values(ACK_VARIANTS);
export const ACK_RECORDING_PLAN = Object.freeze(
  Array.from({ length: 34 }, (_, index) => phraseGroups.map((group) => group[index]))
    .flat()
    .slice(0, 100),
);
export const VOICE_RECORDING_PLAN = Object.freeze([...ACK_RECORDING_PLAN, ...RESPONSE_STARTERS]);
const RECORDING_IDS = new Set(ACK_RECORDING_PLAN.map((entry) => entry.id));

// Reserve the initial response window for generated speech. If a genuine
// delay persists, a complete acknowledgment may play without being cut off.
export const ACK_DELAYS_MS = Object.freeze({ search: 1200, reasoning: 1200, generic: 1500 });
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/u;
const SEARCH_TOOLS = new Set(["search_web", "web_search", "read_source", "compare_sources"]);

/** Do not claim to search because of arbitrary tool activity or a finished search. */
export function classifyVoiceDelay(delta) {
  if (delta?.kind !== "activity" || delta.status !== "running") return null;
  return SEARCH_TOOLS.has(delta.tool) ? "search" : null;
}

export function ackClipUrl(voiceId, kind, variant = 0) {
  const entry = Object.hasOwn(ACK_VARIANTS, kind) ? ACK_VARIANTS[kind][variant] : undefined;
  if (!entry || !SAFE_ID.test(voiceId ?? "")) return null;
  return `/voice-acks/${voiceId}/${entry.id}.mp3`;
}

/**
 * Decides when, and which, acknowledgment plays. At most one per turn, never
 * once real speech has been dispatched, and the most specific known reason
 * (search, then reasoning) wins before the delay expires.
 */
export function createAcknowledgmentPolicy({ delays = ACK_DELAYS_MS } = {}) {
  let kind = "generic";
  let settled = false;
  // Why the policy settled: only a recorded opening that then failed to play
  // can hand the wait back to a waiting clip.
  let closedFor = null;
  return {
    /** Milliseconds after end of speech at which the clip for the known reason is due. */
    get delayMs() {
      return delays[kind];
    },
    /** A search/tool step or extended reasoning was detected for this turn. */
    reason(next) {
      if (settled) return;
      if (next === "search" || (next === "reasoning" && kind !== "search")) kind = next;
    },
    /** Real reply audio is being dispatched; no acknowledgment may start any more. */
    realSpeechStarted() {
      settled = true;
      closedFor ??= "speech";
    },
    /** A simple question is answered directly: no waiting clip this turn. */
    suppress() {
      settled = true;
      closedFor = "direct";
    },
    /** A recorded opening could not be played: the wait is silent again. */
    reopen() {
      if (closedFor !== "speech") return;
      settled = false;
      closedFor = null;
    },
    /** Delay expired with nothing audible. Returns the kind once, else null. */
    due() {
      if (settled) return null;
      settled = true;
      closedFor = "played";
      return kind;
    },
  };
}

/**
 * In-memory cache of the static clips. A missing clip is remembered and
 * skipped; a download lost to the network is tried again on a later turn.
 */
export function createAckCache({
  fetchImpl = fetch,
  useManifest = false,
  random = Math.random,
} = {}) {
  const clips = new Map();
  // Recently heard clip ids per voice. A clip is not heard again until several
  // others have played; with too few recordings the clip is skipped, not repeated.
  const served = new Map();
  const inventories = new Map();
  const synthesis = new Map();
  const requests = new Map();
  // Recorded openings whose file was missing or did not match its manifest.
  // They are not offered again on this page, since every pick would fall back
  // to synthesizing the whole first sentence. A download lost to the network
  // is not remembered, so the next turn tries it again.
  const readyStarters = new Map();
  const awaitingSpeech = new Set();
  const unusableStarters = new Set();
  const openingBanks = new Map();
  const openingRoot = (voiceId) => {
    const model = synthesis.get(voiceId)?.modelId;
    return model === "eleven_v4" || model === "eleven_v4_turbo"
      ? "/voice-openings/" + model + "/" + voiceId
      : null;
  };
  const starterUrl = (voiceId, entry) =>
    (openingRoot(voiceId) ?? "/voice-acks/" + voiceId) + "/" + entry.id + ".mp3";
  let legacyRequest;
  // A recording list lost to the network or a passing server error is asked for
  // again on a later turn; a missing or unreadable list is final for the page.
  const RETRY = Symbol("retry");
  const readInventory = async (url, maximum) => {
    let body;
    try {
      const response = await fetchImpl(url, { credentials: "same-origin", priority: "low" });
      if (!response.ok) return response.status >= 500 ? RETRY : null;
      body = await response.text();
    } catch {
      return RETRY;
    }
    if (body.length > maximum) return null;
    try {
      const value = JSON.parse(body);
      return value && typeof value === "object" && !Array.isArray(value) ? value : null;
    } catch {
      return null;
    }
  };
  const discoverOpenings = async (voiceId) => {
    const root = openingRoot(voiceId);
    if (!useManifest || !root || !SAFE_ID.test(voiceId)) return;
    if (!openingBanks.has(root)) {
      const state = {};
      openingBanks.set(root, state);
      state.ready = readInventory(root + "/manifest.json", 128 * 1024).then((value) => {
        if (value === RETRY) openingBanks.delete(root);
        else if (value?.voiceId === voiceId) state.clips = value.clips;
      });
    }
    await openingBanks.get(root).ready;
  };
  const discover = (voiceId) => {
    if (!useManifest || !SAFE_ID.test(voiceId ?? "")) return Promise.resolve();
    if (!requests.has(voiceId)) {
      const request = (async () => {
        // Start after the request is in the cache, so a failure can clear it.
        await null;
        const retryLater = () => {
          if (requests.get(voiceId) === request) requests.delete(voiceId);
        };
        // Fetch just the chosen voice's recordings, not the entire account.
        const value = await readInventory("/voice-acks/" + voiceId + "/manifest.json", 128 * 1024);
        if (value === RETRY) return retryLater();
        if (value?.voiceId === voiceId && value.clips && typeof value.clips === "object") {
          inventories.set(voiceId, value.clips);
          return;
        }
        // Older releases have only a shared manifest for the original voices.
        const shared = (legacyRequest ??= readInventory(
          "/voice-acks/manifest.json",
          2 * 1024 * 1024,
        ));
        const legacy = await shared;
        if (legacy === RETRY) {
          if (legacyRequest === shared) legacyRequest = undefined;
          return retryLater();
        }
        if (legacy && Object.hasOwn(legacy, voiceId)) inventories.set(voiceId, legacy[voiceId]);
      })().catch(() => undefined);
      requests.set(voiceId, request);
    }
    return requests.get(voiceId);
  };
  const available = (voiceId, kind) => {
    if (!useManifest) return ACK_VARIANTS[kind].map((_, index) => index);
    const inventory = inventories.get(voiceId);
    // Keep the original same-voice clip available for old deployments. New
    // alternatives are eligible only when the generated asset is in the manifest.
    return ACK_VARIANTS[kind].flatMap((entry, index) => {
      if (index === 0) return [index];
      if (!RECORDING_IDS.has(entry.id)) return [];
      const meta = inventory && Object.hasOwn(inventory, entry.id) ? inventory[entry.id] : null;
      return meta?.provider === "elevenlabs" &&
        meta.text === entry.text &&
        Number.isSafeInteger(meta.bytes) &&
        meta.bytes > 0 &&
        meta.bytes <= 256 * 1024 &&
        /^[a-f0-9]{64}$/u.test(meta.sha256 ?? "") &&
        /^[a-f0-9]{64}$/u.test(meta.voiceFingerprint ?? "")
        ? [index]
        : [];
    });
  };
  const load = (voiceId, kind, variant = 0) => {
    const url = ackClipUrl(voiceId, kind, variant);
    if (!url) return Promise.resolve(null);
    if (!clips.has(url)) {
      const request = (async () => {
        // Start after the request is in the cache, so a failure can clear it.
        await null;
        let response;
        let bytes;
        try {
          response = await fetchImpl(url, { credentials: "same-origin", priority: "low" });
          if (!response.ok && response.status >= 500) throw new Error("server unavailable");
          if (
            !response.ok ||
            response.headers.get("content-type")?.split(";", 1)[0] !== "audio/mpeg"
          )
            return null;
          bytes = new Uint8Array(await response.arrayBuffer());
        } catch {
          // Lost connection or a passing server error: try again next turn.
          if (clips.get(url) === request) clips.delete(url);
          return null;
        }
        if (!bytes.byteLength || bytes.byteLength > 256 * 1024) return null;
        const entry = ACK_VARIANTS[kind][variant];
        const meta = inventories.get(voiceId)?.[entry.id];
        if (meta?.provider === "elevenlabs" && meta.bytes !== bytes.byteLength) return null;
        // Verified recordings carry decoded duration; legacy files use 128 kbps.
        const durationMs =
          Number.isSafeInteger(meta?.durationMs) &&
          meta.durationMs >= 200 &&
          meta.durationMs <= 5000
            ? meta.durationMs
            : Math.round((bytes.byteLength / 16000) * 1000);
        return { bytes, durationMs, text: entry.text };
      })().catch(() => null);
      clips.set(url, request);
    }
    return clips.get(url);
  };
  const starterMeta = (voiceId, entry) => {
    const root = openingRoot(voiceId);
    const meta = (root ? openingBanks.get(root)?.clips : inventories.get(voiceId))?.[entry?.id];
    const current = synthesis.get(voiceId);
    if (
      current &&
      (current.modelId !== meta?.modelId || current.fingerprint !== meta?.voiceFingerprint)
    )
      return null;
    return meta?.provider === "elevenlabs" &&
      meta.text === entry.text &&
      ["eleven_flash_v2_5", "eleven_v4", "eleven_v4_turbo"].includes(meta.modelId) &&
      /^[a-f0-9]{64}$/u.test(meta.sha256 ?? "") &&
      /^[a-f0-9]{64}$/u.test(meta.voiceFingerprint ?? "") &&
      Number.isSafeInteger(meta.bytes) &&
      meta.bytes > 0 &&
      meta.bytes <= 256 * 1024 &&
      Number.isSafeInteger(meta.durationMs) &&
      meta.durationMs >= 200 &&
      meta.durationMs <= 5000
      ? meta
      : null;
  };
  return {
    // Filter before prefetch and before choosing a phrase for the chat prompt.
    server({ voiceId, modelId, fingerprint }) {
      if (SAFE_ID.test(voiceId ?? "")) synthesis.set(voiceId, { modelId, fingerprint });
    },
    /** True when this voice's verified recording of the opening is known to exist. */
    hasStarter(voiceId, entry) {
      return Boolean(
        useManifest &&
        RESPONSE_STARTERS.some(
          (candidate) => candidate.id === entry?.id && candidate.text === entry.text,
        ) &&
        starterMeta(voiceId, entry) &&
        !unusableStarters.has(starterUrl(voiceId, entry)),
      );
    },
    // The manifest alone does not guarantee that the audio is ready.
    starterReady(voiceId, entry) {
      return this.hasStarter(voiceId, entry) && readyStarters.has(starterUrl(voiceId, entry));
    },
    // The live player can use only recordings already downloaded and verified
    // for this exact voice and model. Never enqueue a download from that path.
    peekStarter(voiceId, entry) {
      if (!this.hasStarter(voiceId, entry)) return null;
      return readyStarters.get(starterUrl(voiceId, entry)) ?? null;
    },
    async getStarter(voiceId, entry) {
      if (!useManifest || !SAFE_ID.test(voiceId ?? "")) return null;
      const ready = this.peekStarter(voiceId, entry);
      if (ready) return ready;
      if (
        !RESPONSE_STARTERS.some(
          (candidate) => candidate.id === entry?.id && candidate.text === entry.text,
        )
      )
        return null;
      await Promise.all([discover(voiceId), discoverOpenings(voiceId)]);
      const meta = starterMeta(voiceId, entry);
      if (!meta) return null;
      const url = starterUrl(voiceId, entry);
      if (unusableStarters.has(url)) return null;
      if (!clips.has(url)) {
        const unusable = () => {
          unusableStarters.add(url);
          return null;
        };
        const request = (async () => {
          // Start after the request is in the cache, so a failure can clear it.
          await null;
          let response;
          let bytes;
          try {
            response = await fetchImpl(url, { credentials: "same-origin", priority: "low" });
            if (!response.ok && response.status >= 500) throw new Error("server unavailable");
            if (
              !response.ok ||
              response.headers.get("content-type")?.split(";", 1)[0] !== "audio/mpeg"
            )
              return unusable();
            bytes = new Uint8Array(await response.arrayBuffer());
          } catch {
            // Lost connection or a passing server error: try again next turn.
            if (clips.get(url) === request) clips.delete(url);
            return null;
          }
          if (bytes.byteLength !== meta.bytes) return unusable();
          const digest = await crypto.subtle.digest("SHA-256", bytes);
          const hash = [...new Uint8Array(digest)]
            .map((byte) => byte.toString(16).padStart(2, "0"))
            .join("");
          if (hash !== meta.sha256) return unusable();
          const clip = {
            bytes,
            durationMs: meta.durationMs,
            text: entry.text,
            modelId: meta.modelId,
            voiceFingerprint: meta.voiceFingerprint,
          };
          readyStarters.set(url, clip);
          return clip;
        })().catch(() => null);
        clips.set(url, request);
      }
      return clips.get(url);
    },
    async get(voiceId, kind) {
      if (!ackClipUrl(voiceId, kind)) return null;
      // Inventory discovery is not on the critical path for the first clip.
      // Before it resolves, play the original rather than guessing asset URLs.
      void discover(voiceId);
      const variants = available(voiceId, kind);
      const recent = served.get(voiceId) ?? [];
      const window = Math.min(8, Math.max(3, variants.length - 1));
      const heard = new Set(recent.slice(-window));
      const pool = variants.filter((index) => !heard.has(ACK_VARIANTS[kind][index].id));
      // Random order among fresh clips; at most two downloads on the delay path.
      const tries = [];
      while (pool.length && tries.length < 2) {
        const at = Math.min(pool.length - 1, Math.floor(random() * pool.length));
        tries.push(pool.splice(at, 1)[0]);
      }
      if (!tries.includes(0) && !heard.has(ACK_VARIANTS[kind][0].id)) tries.push(0);
      for (const variant of tries) {
        const clip = await load(voiceId, kind, variant);
        if (!clip) continue;
        served.set(voiceId, [...recent, ACK_VARIANTS[kind][variant].id].slice(-12));
        return clip;
      }
      return null;
    },
    // Existing downloads can finish. First audio, failure or cancellation
    // releases this turn without unblocking a newer one sharing the cache.
    deferPrefetchUntil(ready) {
      awaitingSpeech.add(ready);
      const release = () => awaitingSpeech.delete(ready);
      void ready.then(release, release);
    },
    /** Download the given recorded openings in the background, two at a time. */
    async prefetchStarters(voiceId, entries) {
      const queue = [...entries];
      const worker = async () => {
        while (queue.length) {
          while (awaitingSpeech.size) await Promise.allSettled(awaitingSpeech);
          if (queue.length) await this.getStarter(voiceId, queue.shift()).catch(() => null);
        }
      };
      await Promise.all([worker(), worker()]);
    },
    /** Warm the three original clips and discover recorded alternatives in parallel. */
    warm: (voiceId) =>
      Promise.all([
        discover(voiceId),
        discoverOpenings(voiceId),
        ...Object.keys(ACK_KINDS).map((kind) => load(voiceId, kind)),
      ]),
  };
}
