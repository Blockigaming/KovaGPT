// Live Voice answers questions about the user's own current time or date from
// the server clock in the browser-reported time zone. No model call or web
// search is needed for these, so the spoken answer can start immediately.
// Anything else (another city's time, time until an event, arithmetic on
// dates) is left to the model.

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
const CONNECTOR_INTENT =
  /\b(?:calendar|schedule|meeting|meetings|event|events|appointment|e-?mails?|inbox|mail|gmail|outlook|drive|docs?|documents?|sheets?|spreadsheets?|slides|notion|slack|teams|github|jira|linear|asana|trello|hubspot|contacts?|tasks?|to-?dos?|reminders?|remind|files?|notes?|messages?|send|reply|draft|invite|my account|my accounts|connected|connector|app|apps)\b/iu;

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
    (PERSONAL_SCHEDULE.test(value) && (!WORLD_TOPIC.test(value) || /\b(?:i|my|me)\b/iu.test(value)))
  );
}

/** Optional (not user-requested) research on a spoken turn gives up after this. */
export const VOICE_AUTO_RESEARCH_TIMEOUT_MS = 4_000;
