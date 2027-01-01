// Per-turn voice latency measurements. All times are monotonic milliseconds.
//   firstFeedback    end of user speech -> first audible audio of any kind
//   firstSubstantive end of user speech -> reply onset, including a prerecorded opening
//   firstGenerated   measured speech end -> first non-silent generated sample
//                    scheduled for output, including estimated device delay
//   interrupt        user starts talking over Kova -> playback silenced
// Stage breakdown (each from end of user speech):
//   endpoint         last microphone speech -> committed transcript
//   firstSegment     first signed answer segment received from the chat stream
//   firstAudioBytes  first answer audio bytes received from /api/speech
//   opening          a recorded answer opening was committed to play
//   continuation     first streamed audio of the answer after its opening
//   openingGap       silence between the opening and its continuation (not from start)
// Each record carries the turn's kind (direct, search, starter, wait) when known,
// so summary(kind) reports one question type.
// "End of user speech" is the last time the microphone carried speech before
// the transcript was committed, when that is known; otherwise the commit.
// Records stay in memory only and contain no text, audio or identifiers.
export const LATENCY_METRICS = Object.freeze([
  "firstFeedback",
  "firstSubstantive",
  "firstGenerated",
  "interrupt",
  "endpoint",
  "firstSegment",
  "firstAudioBytes",
  "opening",
  "continuation",
  // Estimated output time of the first buffer following a separate opening.
  "continuationScheduled",
  "openingGap",
]);
const METRICS = LATENCY_METRICS;

/** Nearest-rank percentile of a numeric list; null when empty. */
export function percentile(values, p) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(sorted.length, rank) - 1];
}

export function summarizeLatency(records, kind) {
  const out = {};
  const chosen = kind ? records.filter((record) => record.kind === kind) : records;
  for (const metric of METRICS) {
    const values = chosen.map((record) => record[metric]).filter(Number.isFinite);
    out[metric] = {
      count: values.length,
      p50: percentile(values, 50),
      p95: percentile(values, 95),
    };
  }
  return out;
}

export function createVoiceLatencyTracker({
  now = () => performance.now(),
  maxRecords = 200,
} = {}) {
  const records = [];
  // Keep whole attempts separately. The detailed event log can evict half
  // a turn, and an unsupported output path may have no events at all.
  const attempts = [];
  let turn = null;
  let heard = null;
  const record = (metric, value, speechModel) => {
    const entry = { [metric]: Math.max(0, Math.round(value * 10) / 10) };
    if (speechModel) entry.speechModel = speechModel;
    if (turn?.kind) entry.kind = turn.kind;
    // A turn's question type can be learned after its first measurement
    // (the endpoint); label() fills it in on every record of the turn.
    turn?.entries.push(entry);
    records.push(entry);
    if (records.length > maxRecords) records.shift();
  };
  return {
    /** The transcript was committed; `lastSpeechAt` is the true end of speech. */
    speechHeard({ lastSpeechAt, committedAt }) {
      heard = { lastSpeechAt, committedAt };
    },
    /** The user's speech ended; the clock for both response metrics starts here. */
    speechEnded(at = now()) {
      const known = heard;
      heard = null;
      const measured =
        known &&
        Number.isFinite(known.lastSpeechAt) &&
        Number.isFinite(known.committedAt) &&
        known.lastSpeechAt <= known.committedAt &&
        known.committedAt <= at &&
        at - known.lastSpeechAt < 10_000;
      const attempt = {};
      attempts.push(attempt);
      if (attempts.length > maxRecords) attempts.shift();
      turn = {
        attempt,
        start: measured ? known.lastSpeechAt : at,
        measured,
        feedback: false,
        substantive: false,
        interruptAt: null,
        stages: new Set(),
        entries: [],
      };
      if (measured) record("endpoint", known.committedAt - known.lastSpeechAt);
    },
    /** Clear the visible timing between sessions, retaining the aggregate history. */
    resetTurn() {
      turn = null;
      heard = null;
    },
    /** Only the decoded output boundary can establish generated speech. If
     * the microphone missed the end of speech, omit this sample entirely. */
    generated(delayMs, modelId) {
      if (
        !turn?.measured ||
        turn.stages.has("firstGenerated") ||
        !Number.isFinite(delayMs) ||
        delayMs < 0
      )
        return;
      turn.stages.add("firstGenerated");
      // Never retain arbitrary headers, voice fingerprints or account data.
      const model = ["eleven_v4_turbo", "eleven_v4", "eleven_flash_v2_5"].includes(modelId)
        ? modelId
        : undefined;
      const elapsed = now() - turn.start + delayMs;
      if (turn.attempt) turn.attempt.ms = elapsed;
      record("firstGenerated", elapsed, model);
    },
    /** Label the current turn's question type for per-type summaries. */
    label(kind) {
      if (!turn || typeof kind !== "string") return;
      turn.kind = kind;
      if (turn.attempt) turn.attempt.kind = kind;
      for (const entry of turn.entries) entry.kind = kind;
    },
    /** A measured duration that is not counted from end of speech. */
    measure(name, ms) {
      if (!turn || name === "firstGenerated" || !METRICS.includes(name) || !Number.isFinite(ms))
        return;
      record(name, ms);
    },
    /** A pipeline stage was reached for the current turn (recorded once). */
    stage(name, delayMs = 0) {
      if (!turn || name === "firstGenerated" || turn.stages.has(name) || !METRICS.includes(name))
        return;
      turn.stages.add(name);
      record(name, now() - turn.start + (Number.isFinite(delayMs) ? Math.max(0, delayMs) : 0));
    },
    /**
     * Call whenever audio becomes audible; `substantive` marks the real reply.
     * `delayMs` is how long until the sound actually leaves the speaker (the
     * scheduling lead plus the device's output latency), when the sink knows it.
     */
    audible({ substantive, delayMs = 0 }) {
      if (!turn) return;
      const at = now() + (Number.isFinite(delayMs) && delayMs > 0 ? Math.min(delayMs, 2000) : 0);
      if (!turn.feedback) {
        turn.feedback = true;
        record("firstFeedback", at - turn.start);
      }
      if (substantive && !turn.substantive) {
        turn.substantive = true;
        record("firstSubstantive", at - turn.start);
      }
    },
    interruptRequested(at = now()) {
      if (turn) turn.interruptAt = at;
      else
        turn = {
          start: at,
          feedback: true,
          substantive: true,
          interruptAt: at,
          stages: new Set(),
          entries: [],
        };
    },
    interruptSilenced() {
      if (!turn || turn.interruptAt === null) return;
      record("interrupt", now() - turn.interruptAt);
      turn.interruptAt = null;
    },
    currentTurn: () => Object.assign({}, ...(turn?.entries ?? [])),
    records: () => records.slice(),
    summary: (kind) => summarizeLatency(records, kind),
    generatedStats(kind) {
      const selected = kind ? attempts.filter((attempt) => attempt.kind === kind) : attempts;
      const values = selected.map((attempt) => attempt.ms).filter(Number.isFinite);
      return {
        turns: selected.length,
        measured: values.length,
        unmeasured: selected.length - values.length,
        under500: values.filter((ms) => ms < 500).length,
        atOrOver500: values.filter((ms) => ms >= 500).length,
        meanMs: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null,
        p95Ms: percentile(values, 95),
        maxMs: percentile(values, 100),
      };
    },
  };
}
