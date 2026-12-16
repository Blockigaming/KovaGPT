// Live Voice answers questions about the user's own current time or date from
// the server clock in the browser-reported time zone. No model call or web
// search is needed for these, so the spoken answer can start immediately.
// Anything else (another city's time, time until an event, arithmetic on
// dates) is left to the model.

import {
  NEWS_TRIGGER,
  SEARCH_TRIGGER,
  isExplicitWebSearchRequest,
  shouldAutoResearch,
} from "../ai/search-policy.mjs";

const LEAD = String.raw`(?:(?:hey|hi|ok(?:ay)?|so|um+|uh+)[,\s]+)?(?:kova(?:gpt)?[,\s]+)?(?:(?:can|could) you (?:please )?tell me |(?:do|would) you know |please tell me |tell me )?`;
const TAIL = String.raw`(?:\s+(?:right now|now|today|currently|at the moment|please))*\s*[?.!]*`;

const TIME = new RegExp(
  "^" +
    LEAD +
    String.raw`(?:what(?:'s| is)? the (?:current )?time|what time is it|what time it is|the (?:current )?time|what(?:'s| is) the time)` +
    TAIL +
    "$",
  "iu",
);
const DATE = new RegExp(
  "^" +
    LEAD +
    String.raw`(?:what(?:'s| is)? (?:the )?(?:date|today's date|todays date)|what date is it|what date it is|what day is (?:it|today)|what day it is|what(?:'s| is) today|the date|today's date)` +
    TAIL +
    "$",
  "iu",
);

function normalize(text) {
  return String(text ?? "")
    .replace(/[’‘]/gu, "'")
    .replace(/\s+/gu, " ")
    .trim();
}

function validTimeZone(timeZone) {
  if (typeof timeZone !== "string" || !timeZone || timeZone.length > 64) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(0);
    return timeZone;
  } catch {
    return null;
  }
}

/** "time" | "date" | null for the user's own current time/date question. */
export function classifyClockQuestion(text) {
  const value = normalize(text);
  if (!value || value.length > 80) return null;
  if (TIME.test(value)) return "time";
  if (DATE.test(value)) return "date";
  return null;
}

/**
 * The spoken reply for a clock question, or null when the question needs the
 * model. Without a valid browser time zone there is no trustworthy local time.
 */
export function voiceClockAnswer(text, { timeZone, now = new Date() } = {}) {
  const kind = classifyClockQuestion(text);
  const zone = validTimeZone(timeZone);
  if (!kind || !zone) return null;
  if (kind === "time") {
    const time = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hour: "numeric",
      minute: "2-digit",
    }).format(now);
    return `It's ${time}.`;
  }
  const date = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(now);
  return `Today is ${date}.`;
}

/** A complete, canonical chat-completions SSE body carrying one fixed reply. */
export function fixedReplySse(content) {
  const frames = [
    { choices: [{ index: 0, delta: { role: "assistant", content } }] },
    {
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    },
  ];
  return frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join("") + "data: [DONE]\n\n";
}

// Connected-app tools add a non-streaming planning call before any answer
// text. A spoken turn only pays for that when it plausibly needs an app.
// Words that almost always mean the user's own apps:
const CONNECTOR_INTENT =
  /\b(?:calendar|meetings?|appointments?|e-?mail(?:s|ed)?|inbox|gmail|outlook|google (?:drive|docs?|sheets?|slides|calendar)|notion|slack|microsoft teams|github|jira|linear (?:issues?|tickets?)|asana|trello|hubspot|connectors?|connected apps?|my accounts?)\b/iu;
// Words that are often about school or the world ("What events led to the
// Revolution?", "linear equations", "musical notes"): they mean an app only with
// the user's own "my"/"our", or as a request to act ("Send a message to Sam").
const APP_WORD =
  /\b(?:schedule|events?|mail|drive|docs?|documents?|sheets?|spreadsheets?|slides|teams|contacts?|tasks?|to-?dos?|reminders?|files?|notes?|messages?|texts?|repl(?:y|ies)|app|apps)\b/iu;
const APP_ACTION =
  /^(?:(?:hey|hi|ok(?:ay)?|so)[,\s]+)?(?:kova(?:gpt)?[,\s]+)?(?:please\s+|(?:can|could|would|will) you\s+(?:please\s+)?)?(?:check|send|reply|draft|invite|remind|schedule|add|create|find|open|read|search|book|cancel|move|text|message|forward|share)\b/iu;
const OWN = /\b(?:my|our|mine)\b/iu;

// Questions about the user's own time that name no app ("What do I have going
// on tomorrow?", "Am I free Friday?") still need the calendar.
const PERSONAL_SCHEDULE =
  /\b(?:agenda|availability|upcoming|deadlines?|my (?:day|week|weekend|morning|afternoon|evening|plans?)|(?:do i have|have i got|is there anything|anything)\b[^?.!]*\b(?:going on|planned|on my plate|lined up|due|booked|today|tonight|tomorrow|this week|next week|this weekend)|(?:am i|are we) (?:free|busy|booked|available)|(?:what's|what is|whats) (?:on|going on|happening|planned)\b[^?.!]*\b(?:today|tonight|tomorrow|this week|next week|this weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/iu;

// "Anything in the news today?" is about the world, not the user's own day,
// unless the user says it is theirs ("Do I have a game tomorrow?").
const WORLD_TOPIC =
  /\b(?:news|headlines?|world|weather|forecast|temperature|scores?|games?|match|stocks?|markets?|prices?|tv|television|movies?|shows?|concerts?|in (?:the )?(?:city|town|area))\b/iu;

export function voiceNeedsConnectorTools(text) {
  const value = String(text ?? "");
  return (
    CONNECTOR_INTENT.test(value) ||
    (APP_WORD.test(value) && (OWN.test(value) || APP_ACTION.test(value.trim()))) ||
    /^(?:(?:hey|hi|ok(?:ay)?|so)[,\s]+)?(?:kova(?:gpt)?[,\s]+)?(?:please\s+)?remind me\b/iu.test(
      value.trim(),
    ) ||
    (PERSONAL_SCHEDULE.test(value) && (!WORLD_TOPIC.test(value) || /\b(?:i|my|me)\b/iu.test(value)))
  );
}

// A question about the past or a settled topic ("Tell me about the American
// Revolution", "Who was George Washington?", "When did Saratoga happen?") is
// answered from what the model already knows: a spoken turn does not wait on
// web research for it. Anything current, local or about a product ("Who won the
// Super Bowl?", "the nearest pharmacy", "the iPhone 17", this decade's events)
// still researches, as does an explicit request to search. So does news ("the
// war in Ukraine"), but not a war, attack or crisis of the past.
const SETTLED_TOPIC =
  /^(?:(?:hey|hi|ok(?:ay)?|so)[,\s]+)?(?:kova(?:gpt)?[,\s]+)?(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:tell me about|what do (?:we|you) know about|who (?:was|were)|what (?:was|were)|when (?:did|was|were)|where (?:is|are|was|were|did)|what happened (?:in|at|during|to|after|before|on))\b/iu;
const CURRENT_TOPIC =
  /\b(?:20[2-9]\d|current(?:ly)?|newest|interest rates?|inflation|earnings|announce(?:d|ment|ments)?|last (?:night|quarter|season|game|match|super bowl)|last\b[^?.!]*\b(?:win|wins|won|winners?|champions?|championship|title|time|election)\b|(?:this|next) season|playoffs?|super bowl|world series|stanley cup|nba finals|quarterback|roster|lineup|nearest|closest|near me|iphone|ipad|macbook|airpods|apple watch|playstation|ps5|xbox|switch 2|android|openai|chatgpt|gpt|anthropic|grok|xai|tesla|nintendo|samsung)\b/iu;
// Words that are current only when the question is not about the past: "open"
// and "hours" (a store today, not the Open Door Policy), "last" (the last game,
// not the last king of France), and product names that are also everyday words
// or names. Those count only when spoken as a name ("Windows", not "windows";
// "Claude" as the assistant, not Claude Monet).
const CURRENT_WORD = /\b(?:last|open|hours)\b/iu;
const CURRENT_NAME = /\b(?:Claude|Gemini|Windows|Galaxy|Pixel|Mac)\b/u;

// Words of the past and of school history. A war, attack or crisis with one of
// these ("the Revolutionary War", "the War of 1812") is history, not news.
// "Patriots" is left out: it is also a team whose games are current.
const HISTORICAL =
  /\b(?:1[0-9]\d\d|1[0-9]\d\ds|\d{1,3}(?:st|nd|rd|th) century|\d+\s*(?:bc|bce|ad|ce)|revolution(?:ary)?|civil war|world war|cold war|war of|colonists?|colonial|colonies|loyalists|founding fathers|continental|confederation|declaration of independence|ancient|medieval|centur(?:y|ies)|empire|dynasty)\b/iu;
// "Who is", "when will", "where can", "how much does" ask how things stand now.
const PRESENT_FACT =
  /^(?:(?:hey|hi|ok(?:ay)?|so)[,\s]+)?(?:kova(?:gpt)?[,\s]+)?(?:who (?:is|are)|what happened|when (?:is|will|does)|where (?:can)|how much does|compare)\b/iu;
// A product, game or version name with a number ("GTA 6", "iOS 26", "Pixel 10").
const NUMBERED_NAME = /\b(?:[A-Z]|i[A-Z])[\p{L}]*\s+\d+\b/u;

// Small talk with Kova itself ("How are you?", "Who are you?", "Can you hear
// me?"). It needs no research, no tools and no opening: the answer is short.
export const ABOUT_ASSISTANT =
  /^(?:(?:hey|hi|ok(?:ay)?|so)[,\s]+)?(?:kova(?:gpt)?[,\s]+)?(?:how (?:are|were) (?:you|ya)|how(?:'s| is| was) (?:your|it going|life|everything|things)|how have you been|who are you|what(?:'s| is) your name|what are you(?: doing| up to)?[?!.\s]*$|what do you (?:like|do for fun)|are you (?:there|ok(?:ay)?|real|listening|awake|alive|human|a robot|an ai)|can you hear me|do you (?:like|love|hate|remember)|where are you)(?:\b|$)/iu;

/** Whether a spoken turn runs optional web research before it answers. */
export function voiceShouldResearch(text, preference) {
  const value = String(text ?? "").trim();
  if (!shouldAutoResearch(value, preference) || ABOUT_ASSISTANT.test(value)) return false;
  if (isExplicitWebSearchRequest(value)) return true;
  // Judge the topic itself: the "happened" of "What happened at…" is not news.
  const settled = SETTLED_TOPIC.test(value);
  const topic = settled ? value.replace(SETTLED_TOPIC, "") : value;
  if (SEARCH_TRIGGER.test(topic) || CURRENT_TOPIC.test(topic)) return true;
  if (!settled && !HISTORICAL.test(value) && (CURRENT_WORD.test(topic) || CURRENT_NAME.test(topic)))
    return true;
  if (NEWS_TRIGGER.test(topic) && !HISTORICAL.test(topic)) return true;
  if (settled || HISTORICAL.test(value)) return false;
  // A present-tense fact may have changed since the model learned it. Other
  // questions ("How did the Revolutionary War start?", "What is DNA?") are
  // answered from what the model knows, unless they name a numbered product.
  return PRESENT_FACT.test(value) || NUMBERED_NAME.test(value);
}

/** Optional (not user-requested) research on a spoken turn gives up after this. */
export const VOICE_AUTO_RESEARCH_TIMEOUT_MS = 4_000;
