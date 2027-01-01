// Decides, from the user's words alone, how a live spoken answer opens:
//   direct  - simple question: speak the answer itself, no filler at all
//   search  - research will run: a "let me check" clip only if it is really slow
//   starter - a prerecorded opening ("So, basically,") the answer is built on,
//             played the moment it is safe so speech starts while the rest streams
//   wait    - longer work (drafting, apps): a waiting clip only on a real delay
// The browser and the server use the same rules, so an opening the browser plays
// is always the opening the model is told to continue.
import {
  ABOUT_ASSISTANT,
  classifyClockQuestion,
  voiceNeedsConnectorTools,
  voiceNeedsTimeContext,
  voiceShouldResearch,
} from "./fast-path.mjs";
import { RESPONSE_STARTERS } from "./response-starters.mjs";

const BY_ID = new Map(RESPONSE_STARTERS.map((entry) => [entry.id, entry]));
const ids = (...numbers) => numbers.map((n) => "starter-" + String(n).padStart(2, "0"));

// Each question shape lists only openings that read naturally before its answer.
// Attribution openings ("According to") are never prerecorded: a source must be real.
const FITS = Object.freeze({
  why: ids(18, 37, 1, 3, 4),
  // "Why does my stomach hurt?" may have many causes Kova cannot know, so no
  // opening that promises one definite reason ("The reason is").
  whyPersonal: ids(1, 3, 4),
  // "How does a refrigerator work?": a process.
  howWorks: ids(16, 15, 1, 2, 5, 4),
  // "How did the war start?", "How is paper made?": an account, not a mechanism.
  howExplain: ids(1, 3, 4, 2),
  howTo: ids(22, 21, 20, 43, 49),
  // "Explain photosynthesis": openings that introduce an explanation.
  explain: ids(1, 2, 4, 5, 7, 15, 12),
  // "What is the capital of France?" may be a plain fact, so only openings that
  // read naturally before one. Hedges ("Generally speaking,") never: they would
  // make a definite fact sound uncertain.
  what: ids(1, 3, 2, 4),
  // "Who wrote the Declaration?" is answered with a name: "In simple terms,"
  // cannot open it.
  who: ids(3, 6),
  compare: ids(38, 8, 6, 1),
  // Hedges ("It depends on", "For the most part,", "As a general rule,") are
  // never forced in front of advice, a safety question or a yes or no question:
  // "Is it safe to eat raw chicken?" needs a plain answer, not "It depends on".
  advice: ids(6, 9, 8, 45),
  yesNo: ids(6, 3),
  example: ids(41, 42, 13),
  // Anything else ("Tell me a joke", "I'm tired today") gets no forced opening:
  // no prerecorded phrase is sure to fit it, so a waiting clip covers a delay.
  general: [],
});

const GREETING =
  /^(?:hi|hello|hey|yo|sup|thanks|thank you|thx|ok(?:ay)?|cool|nice|great|yes|yeah|yep|no|nope|good (?:morning|afternoon|evening|night)|bye|goodbye|see you|stop|wait|continue|go on|never ?mind|got it|sure|what|huh|sorry)(?:\s+(?:kova(?:gpt)?|there|so much|you))*[!?.,\s]*$/iu;
// "What's 25 times 4?" or "What's 15 percent of 80?": a number, said at once.
const ARITHMETIC =
  /^(?:what(?:'s| is)\s+)?[-+]?\d[\d.,]*(?:\s*(?:[+*/x×÷-]|plus|minus|times|divided by|over|(?:%|percent) of)\s*[-+]?\d[\d.,]*)+\s*[?!.]?$/iu;
// Transcription can spell either operand out. Only classify a complete
// calculation here, never a request to explain it or a question about a name.
const NUMBER_WORD =
  /^(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)$/iu;
function spokenCalculation(q) {
  const terms = q
    .replace(/^(?:what(?:'s| is|s)|how much is) /iu, "")
    .replace(/[?!.]+$/u, "")
    .split(/ (?:plus|minus|times|multiplied by|divided by|over|percent of|[+*/×÷-]) /iu);
  if (terms.length < 2) return false;
  return terms.every((term) => {
    const number = term.replace(/^negative /iu, "");
    if (/^[-+]?\d[\d,]*(?:\.\d+)?$/u.test(number)) return true;
    return number
      .replace(/\b(hundred|thousand|million|billion) and /giu, "$1 ")
      .split(/[ -]/u)
      .every((word) => NUMBER_WORD.test(word));
  });
}
// "What's going on?" on its own is small talk, answered at once.
const SMALL_TALK =
  /^(?:(?:hey|so|okay|ok)[, ]+)?(?:kova(?:gpt)?[, ]+)?what(?:'s| is|s)? (?:going on|good|up|new)[?!.\s]*$/iu;
const LONG_TASK =
  /^(?:(?:can|could|would) you\s+|please\s+)?(?:write|draft|rewrite|summari[sz]e|translate|edit|proofread|format|brainstorm|compose|roleplay|imagine|pretend|create|draw|generate|code|implement|debug|make|plan|list)\b/iu;

// An introduction would break the requested format. Sensitive disclosures
// also need an answer written for the situation, without a stock transition.
const PLAIN_ANSWER =
  /\b(?:(?:no |without (?:an? )?|skip (?:the )?)(?:intro(?:duction)?|preamble|filler|explanation)|just (?:give me |say )?(?:the )?(?:answer|number|name|yes or no)|(?:answer|number|yes or no) only|(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+)[ -]words?|verbatim|no lead[ -]?in|(?:one|1)[ -]sentence|(?:only|just)(?: (?:reply|respond|answer) with)? (?:the |their |its )?(?:name|answer|number|symbol|word|result|letter|code|date|time|yes or no))\b/iu;
const SENSITIVE =
  /\b(?:suicid(?:e|al)|self[ -]?harm|(?:kill|hurt)(?:ing|ed)? (?:myself|yourself|himself|herself|themselves)|(?:can't|cannot|can not|struggling to|unable to)(?: \w+)? breathe|(?:isn't|not|stopped) breathing|choking|feel unsafe|pass(?:ed)? away|los(?:e|ing) (?:a|my|our) (?:parent|friend|child|partner|pet)|chest pain|chest (?:is )?hurt(?:s|ing)?|bleeding|overdos(?:e|ed|ing)|smell gas|died|dying|grieving|(?:my|our) (?:\w+ ){1,3}die|(?:i'm|i am|am i|i feel|do i feel) (?:so |very )?(?:sad|depressed|scared|terrified))\b/iu;

function normalize(text) {
  return String(text ?? "")
    .replace(/[’‘]/gu, "'")
    .replace(/\s+/gu, " ")
    .trim();
}

function shape(q) {
  const s = q
    .toLowerCase()
    .replace(/^(?:(?:hey|so|okay|ok|um+|uh+)[, ]+)?(?:kova(?:gpt)?[, ]+)?/u, "")
    // A polite request is planned by what it asks for: "Can you explain
    // photosynthesis?" is an explanation and "Can you tell me why..." a why
    // question, not yes or no questions.
    .replace(
      /^(?:(?:can|could|would) you (?:please )?|please )(?=(?:explain|describe|define|tell me|help me understand)\b)/u,
      "",
    )
    .replace(
      /^(?:tell me|do you know|i want to know|i wonder) (?=(?:why|how|what|who|where|when)\b)/u,
      "",
    );
  // Only an explicit request for an example can safely start with one.
  // "What does for example mean?" and "without examples" cannot.
  if (/\b(?:examples?|for instance)\b/u.test(s)) {
    if (
      /^(?:(?:can|could|would) you )?(?:give|show|tell)(?: me| us)? (?:an?|one|some|a few) examples? (?:of|for)\b|^what(?:'s| is| are) (?:an?|one|some|a few) examples? of\b/u.test(
        s,
      )
    )
      return "example";
    return "general";
  }
  if (/^why\b|\bwhy (?:is|are|do|does|did|would|can't|don't)\b/u.test(s))
    return /\b(?:my|mine|i|i'm|me)\b/u.test(s) ? "whyPersonal" : "why";
  if (/\b(?:difference between|differ|compared? (?:to|with)|vs\.?|versus|better than)\b/u.test(s))
    return "compare";
  // "How do you say hello in Spanish?" or "How do you think it began?" is not
  // a procedure: step openings ("First,") cannot fit it.
  if (/^how (?:do|can|would|should) (?:i|you|we) (?:say|spell|pronounce|think)\b/u.test(s))
    return "general";
  if (/^how (?:do|can|should) (?:i|you|we)\b|^how to\b|\bsteps? to\b/u.test(s)) return "howTo";
  if (/^how (?:does|do)\b|\bhow (?:does|do|did) .* work\b/u.test(s)) return "howWorks";
  if (/^how (?:did|is|are|was|were|can|could|has|have)\b/u.test(s)) return "howExplain";
  // "What do you think about cats?" asks an opinion and "What did you say?"
  // asks Kova to repeat itself: no recorded opening fits either.
  if (
    /^what (?:do|did) you think (?:about|of)\b|^what (?:did|do) you (?:just )?say\b|^what were you saying\b/u.test(
      s,
    )
  )
    return "general";
  // "Which planet is the biggest?" asks a fact; "Which phone is better?" or
  // "What should I eat?" asks for a recommendation, which "So, basically," or
  // "In simple terms," cannot open. A question about the past ("What did
  // Washington choose?") asks a fact.
  const recommends =
    /\b(?:better|best|worse|worst|good|great|should|recommend|suggest|suggestions?|ideas?|tips?|worth|prefer|choose|pick|buy)\b/u.test(
      s,
    ) && !/\b(?:did|was|were|had)\b/u.test(s);
  // "What's a good name for a dog?" or "What are some good books?" asks for a
  // list of picks: "The key point is" or "What matters here is" cannot open it.
  if (recommends && /\b(?:some|ideas?|names?|suggest|suggestions?)\b/u.test(s)) return "general";
  if (/^which\b/u.test(s) && !recommends) return "what";
  if (/^(?:what|whats|what's|which|who)\b/u.test(s) && recommends) return "advice";
  if (/^(?:should|which|would you recommend|is it (?:better|worth|ok|okay|safe|bad))\b/u.test(s))
    return "advice";
  if (/^(?:tell me about|explain|describe|define|meaning of)\b/u.test(s)) return "explain";
  if (/^who\b/u.test(s)) return "who";
  if (/^(?:what|who|whats|what's)\b/u.test(s)) return "what";
  // "Can you help me with...?" asks Kova to do something; no opening fits it.
  if (/^(?:can|could|will|would) you\b/u.test(s)) return "general";
  if (/^(?:is|are|does|do|did|can|could|will|would|was|were|has|have)\b/u.test(s)) return "yesNo";
  return "general";
}

/**
 * Plan the opening of a spoken answer from the user's transcript.
 * `webSearch` is the user's web-search preference when known (false = off).
 */
export function planVoiceOpening(text, { webSearch } = {}) {
  const q = normalize(text);
  if (!q || PLAIN_ANSWER.test(q) || SENSITIVE.test(q)) return { kind: "direct", starters: [] };
  // A complete calculation needs neither an opening nor a search for
  // products with digits in their names. Explanations still use the full plan.
  if (ARITHMETIC.test(q) || spokenCalculation(q)) return { kind: "direct", starters: [] };
  // The user's own clock is answered by the server with no search at all.
  if (classifyClockQuestion(q)) return { kind: "direct", starters: [] };
  // Anything the server will research is never "direct", which would silence
  // the waiting clip that covers the search ("What time is it in Paris now?").
  const research = voiceShouldResearch(q, webSearch);
  // A question that loads the user's apps waits on that planning call, so a
  // waiting clip may cover it ("What time is my practice?").
  const connectors = voiceNeedsConnectorTools(q);
  if (
    !research &&
    !connectors &&
    (voiceNeedsTimeContext(q) || GREETING.test(q) || SMALL_TALK.test(q) || ABOUT_ASSISTANT.test(q))
  )
    return { kind: "direct", starters: [] };
  const words = q.split(" ").length;
  if (connectors || LONG_TASK.test(q)) return { kind: "wait", starters: [] };
  if (research) return { kind: "search", starters: [] };
  const kind = shape(q);
  // Very short turns ("why?", "and then?") are answered directly and briefly,
  // but "Explain photosynthesis" asks for a whole explanation.
  if (words < 3 && kind !== "explain") return { kind: "direct", starters: [] };
  const fits = FITS[kind];
  if (!fits.length) return { kind: "wait", starters: [] };
  return { kind: "starter", starters: fits.map((id) => BY_ID.get(id)).filter(Boolean) };
}

/** Random choice that avoids recently heard openings; repeats only when nothing else fits. */
export function pickFresh(candidates, recent = [], random = Math.random) {
  if (!candidates.length) return null;
  const heard = new Set(recent);
  let pool = candidates.filter((entry) => !heard.has(entry.id));
  if (!pool.length) {
    const lastFew = new Set(recent.slice(-3));
    pool = candidates.filter((entry) => !lastFew.has(entry.id));
  }
  if (!pool.length) return null;
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
}

/** Accept only a known opening that fits the submitted transcript. */
export function openingFromId(value, transcript) {
  const entry = typeof value === "string" ? BY_ID.get(value) : null;
  if (!entry) return null;
  if (transcript !== undefined && !planVoiceOpening(transcript).starters.includes(entry))
    return null;
  return entry;
}

/** Server: the model continues an opening that is already being spoken. */
export function openingInstruction(entry) {
  return (
    `\n\nThis spoken reply has already started with the exact words "${entry.text}". ` +
    "Write only what comes next, continuing that same sentence naturally and grammatically so the two read as one answer. " +
    "Do not repeat those opening words, do not start a new unrelated sentence first, and keep the answer accurate."
  );
}

const LOWER_FIRST = new Set(
  "the a an it its it's this that these those there they their you your we our he she his her when if in on at for to of most many some each every one both people what how why because since as by with yes no not just basically essentially generally usually often all any more less".split(
    " ",
  ),
);
const letters = (value) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/**
 * Server: tidy the first words the model writes after an opening. Drops a
 * repeated opening and lowercases a common first word after a comma or a
 * mid-sentence opening ("In short, the..."). Returns null while more text is
 * needed to decide (call again with more, or with final=true).
 */
export function continueOpening(entry, head, final = false) {
  const text = head.replace(/^\s+/u, "");
  let rest = text;
  const target = letters(entry.text);
  let consumed = 0;
  let index = 0;
  while (index < rest.length && consumed < target.length) {
    const ch = rest[index].toLowerCase();
    if (/[\p{L}\p{N}]/u.test(ch)) {
      if (ch !== target[consumed]) break;
      consumed++;
    }
    index++;
  }
  // A prefix of the chosen opening is still ambiguous, including the
  // boundary between "First" and "Firstly". On a mismatch, a complete first
  // word is enough to release the text even for a long prerecorded opening.
  if (!final && index === rest.length) return null;
  // Drop a repeated opening only when it ends on a word boundary: "Firstly"
  // must never become "ly" after "First,".
  if (consumed === target.length && !/^[\p{L}\p{N}]/u.test(rest.slice(index)))
    rest = rest.slice(index).replace(/^[\s,:;.\-–—]+/u, "");
  // Wait for the first word after any repeated opening, not just the
  // opener's last separator. Otherwise a split token can change its casing.
  if (!final && !/\s/u.test(rest.slice(1))) return null;
  if (!entry.text.endsWith(":")) {
    const first = /^([\p{L}']+)/u.exec(rest)?.[1];
    if (first && first !== "I" && LOWER_FIRST.has(first.toLowerCase()))
      rest = first.toLowerCase() + rest.slice(first.length);
  }
  return rest;
}

/**
 * True when a reply says nothing after its recorded opening: it is empty, or it
 * is only the opening ("So, basically,"). Such a reply is not an answer.
 */
export function onlyOpening(content, openingText) {
  if (typeof content !== "string") return true;
  if (typeof openingText !== "string" || !openingText || !content.startsWith(openingText))
    return !content.trim();
  return !/[\p{L}\p{N}]/u.test(content.slice(openingText.length));
}

const plain = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const SAMPLE_TTL_MS = 30 * 60_000;
const SEAMLESS_GAP_MS = 100;
// A pause after an opening ("Here's why: ...") sounds like thinking; a longer
// one sounds broken, so the opening then waits for the server instead.
const NATURAL_PAUSE_MS = 500;
// How long a model the server honored an opening for stays trusted.
const HONORED_TTL_MS = 24 * 60 * 60_000;

/**
 * Records what the voice settings say live replies are spoken with, so a new
 * device knows its recorded openings match before its first reply. Anything
 * malformed is ignored.
 */
export function primeServerVoices(learner, speech) {
  if (
    !speech ||
    typeof speech !== "object" ||
    typeof speech.modelId !== "string" ||
    !/^[a-z0-9_]{1,64}$/u.test(speech.modelId) ||
    !Array.isArray(speech.voices) ||
    speech.voices.length > 256
  )
    return;
  for (const voice of speech.voices) {
    if (
      !voice ||
      typeof voice.id !== "string" ||
      !/^[A-Za-z0-9_-]{1,64}$/u.test(voice.id) ||
      typeof voice.fingerprint !== "string"
    )
      continue;
    learner.server({ voiceId: voice.id, modelId: speech.modelId, fingerprint: voice.fingerprint });
  }
}

/**
 * Browser memory of how recorded openings went on this device: which ones were
 * heard recently (so they are not repeated) and how long the streamed rest took.
 * It only ever chooses a safer moment to start an opening, or stops using them
 * when joins are not seamless, so the waiting clips take over instead.
 */
export function createOpeningLearner({
  storage,
  key = "kova.voice.openings.v1",
  now = Date.now,
} = {}) {
  let loaded = null;
  const HASH = /^[a-f0-9]{64}$/u;
  // Read lazily: nothing touches storage until a voice turn needs it.
  const read = () => {
    if (loaded) return loaded;
    loaded = { recent: {}, samples: [], servers: {}, honored: {} };
    try {
      // Keep only the parts that have the expected shape, so damaged memory
      // (another version, an edit by hand) can never throw during a voice turn.
      const saved = JSON.parse(storage?.getItem(key) ?? "null");
      if (plain(saved))
        loaded = {
          recent: plain(saved.recent) ? saved.recent : {},
          samples: Array.isArray(saved.samples)
            ? saved.samples
                .filter((sample) => plain(sample) && Number.isFinite(sample.at))
                .slice(-24)
            : [],
          servers: plain(saved.servers)
            ? Object.fromEntries(Object.entries(saved.servers).filter(([, value]) => plain(value)))
            : {},
          honored: plain(saved.honored)
            ? Object.fromEntries(
                Object.entries(saved.honored).filter(([, at]) => Number.isFinite(at)),
              )
            : {},
        };
    } catch {
      // Unreadable memory only means starting fresh.
    }
    return loaded;
  };
  const save = () => {
    const state = read();
    try {
      storage?.setItem(key, JSON.stringify(state));
    } catch {
      // Private browsing or a full quota: keep working from memory.
    }
  };
  // A sample dated ahead of the clock (the clock was set back) is not recent.
  const live = () =>
    read().samples.filter((sample) => {
      const age = now() - sample.at;
      return age >= 0 && age < SAMPLE_TTL_MS;
    });
  const rough = (mode, limit = SEAMLESS_GAP_MS) =>
    live()
      .filter((sample) => sample.mode === mode && Number.isFinite(sample.gapMs))
      .slice(-4)
      .filter((sample) => sample.gapMs > limit).length >= 2;
  return {
    recent(voiceId) {
      const list = read().recent[voiceId];
      return Array.isArray(list) ? list.slice() : [];
    },
    remember(voiceId, id) {
      if (typeof voiceId !== "string" || typeof id !== "string") return;
      read().recent[voiceId] = [...this.recent(voiceId), id].slice(-15);
      save();
    },
    record({ mode, leadMs, gapMs }) {
      if (!["begin", "stream", "segment"].includes(mode)) return;
      const sample = { at: now(), mode };
      if (Number.isFinite(leadMs)) sample.leadMs = Math.round(leadMs);
      if (Number.isFinite(gapMs)) sample.gapMs = Math.round(gapMs);
      const state = read();
      state.samples = [...state.samples, sample].slice(-24);
      save();
    },
    /** False once even the safest start keeps leaving audible gaps. */
    enabled() {
      return !rough("segment");
    },
    /** What the server last synthesized this voice with (model and voice hash). */
    server({ voiceId, modelId, fingerprint } = {}) {
      if (
        typeof voiceId !== "string" ||
        typeof modelId !== "string" ||
        !HASH.test(fingerprint ?? "")
      )
        return;
      const state = read();
      const known = state.servers[voiceId];
      if (known?.modelId === modelId && known?.fingerprint === fingerprint) return;
      state.servers = { ...state.servers, [voiceId]: { modelId, fingerprint } };
      save();
    },
    /**
     * The answer started; it either began with the planned opening or not.
     * Remembers the scopes (the chat model) under which the server honored an
     * opening, with when. Only then may one start before the server confirms
     * it, because a custom Kova, a skill or an unapproved model never honors one.
     */
    answered(scope, honored) {
      if (typeof scope !== "string" || !scope) return;
      const state = read();
      const others = Object.entries(state.honored).filter(([key]) => key !== scope);
      state.honored = Object.fromEntries(honored ? [...others, [scope, now()]].slice(-8) : others);
      save();
    },
    /**
     * The earliest start that recent turns show will join without a long pause.
     * An opening starts before the server answers only when its recording was
     * made with the voice and model the server uses now, and the server honored
     * one for this model in the last day; otherwise the server decides. With no
     * turns measured yet it starts at once, and the measured turns decide after.
     */
    commitAt(durationMs, { voiceId, scope, clip } = {}) {
      const known = typeof voiceId === "string" ? read().servers[voiceId] : null;
      if (
        !known ||
        !clip ||
        known.modelId !== clip.modelId ||
        known.fingerprint !== clip.voiceFingerprint
      )
        return "segment";
      const leads = live()
        .filter((sample) => Number.isFinite(sample.leadMs))
        .slice(-3)
        .map((sample) => sample.leadMs);
      const honoredAt =
        typeof scope === "string" && Object.hasOwn(read().honored, scope)
          ? read().honored[scope]
          : null;
      if (
        Number.isFinite(honoredAt) &&
        // A time ahead of the clock (the clock was set back) is not trusted.
        honoredAt <= now() &&
        now() - honoredAt < HONORED_TTL_MS &&
        Number.isFinite(durationMs) &&
        leads.every((leadMs) => leadMs - durationMs <= NATURAL_PAUSE_MS) &&
        !rough("begin", NATURAL_PAUSE_MS)
      )
        return "begin";
      if (!rough("stream")) return "stream";
      return "segment";
    },
  };
}
