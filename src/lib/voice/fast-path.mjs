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
  /\b(?:e-?mail(?:s|ed)?|inbox|gmail|google (?:drive|docs?|sheets?|slides|calendar)|notion|slack|microsoft teams|github|jira|linear (?:issues?|tickets?)|asana|trello|hubspot|connectors?|connected apps?|my accounts?)\b/iu;
// Calendar words are also history and school words ("the first meeting of the
// Continental Congress", "the Mayan calendar"). They mean the user's calendar
// when the user's own "my" is in the question or it is a request to act, and,
// outside a question about the past, when the user asks ("Do I have…"), it
// names a near day ("Any meetings tomorrow?") or someone ("the meeting with
// Alex"). "Me" alone is not enough ("Explain the Mayan calendar to me"). Outlook
// counts only as the app's name, not "the economic outlook".
const CALENDAR_WORD = /\b(?:calendar|meetings?|appointments?)\b/iu;
const CALENDAR_CONTEXT =
  /\b(?:i|we|any|today|tonight|tomorrow|upcoming|later|this (?:morning|afternoon|evening|week|weekend)|next (?:meeting|appointment|week|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|monday|tuesday|wednesday|thursday|friday|saturday|sunday|with)\b/iu;
// Words that are often about school or the world ("What events led to the
// Revolution?", "linear equations", "musical notes"): they mean an app only with
// the user's own "my"/"our", or as a request to act ("Send a message to Sam").
const APP_WORD =
  /\b(?:schedule|events?|mail|drive|docs?|documents?|sheets?|spreadsheets?|slides|teams|contacts?|tasks?|to-?dos?|reminders?|files?|notes?|messages?|texts?|repl(?:y|ies)|app|apps)\b/iu;
const APP_ACTION =
  /^(?:(?:hey|hi|ok(?:ay)?|so)[,\s]+)?(?:kova(?:gpt)?[,\s]+)?(?:please\s+|(?:can|could|would|will) you\s+(?:please\s+)?)?(?:check|send|reply|draft|invite|remind|schedule|add|create|find|open|read|search|book|cancel|move|text|message|forward|share)\b/iu;
const OWN = /\b(?:my|our|mine)\b/iu;

// Questions about the user's own time that name no app ("What do I have going
// on tomorrow?", "Am I free Friday?", "What's my next class?", "Any new
// messages?") still need their apps.
const PERSONAL_SCHEDULE =
  /\b(?:agenda|what(?:'s| is) due|(?:any|new|unread) (?:new |unread )?(?:messages?|texts?|notifications?)|(?:do i have|have i got) (?:any(?:thing)?|something|plans?|homework|practice|class(?:es)?|school|a (?:test|quiz|game|class))\b|(?:when(?:'s| is| are)|what time (?:is|are)|where(?:'s| is)) my (?:next |first )?(?:\w+ )?(?:class(?:es)?|practice|games?|tests?|quiz(?:zes)?|exams?|shifts?|flight|reservation|lesson)|my next (?:\w+ )?(?:class|practice|game|test|quiz|exam|shift|lesson)|my (?:homework|assignments?)|availability|upcoming|deadlines?|my (?:day|week|weekend|morning|afternoon|evening|plans?)|(?:do i have|have i got|is there anything|anything)\b[^?.!]*\b(?:going on|planned|on my plate|lined up|due|booked|after school|today|tonight|tomorrow|this week|next week|this weekend)|(?:am i|are we) (?:free|busy|booked|available)|(?:what's|what is|whats) (?:on|going on|happening|planned)\b[^?.!]*\b(?:today|tonight|tomorrow|this week|next week|this weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/iu;

// "Anything in the news today?" is about the world, not the user's own day,
// unless the user says it is theirs ("Do I have a game tomorrow?").
const WORLD_TOPIC =
  /\b(?:news|headlines?|world|weather|forecast|temperature|scores?|games?|match|stocks?|markets?|prices?|tv|television|movies?|shows?|concerts?|in (?:the )?(?:city|town|area))\b/iu;

// A request to remind, invite or send to someone needs the user's apps however
// politely it is asked ("Can you remind me about the game tonight?", "Could you
// invite Alex to lunch?", "Send Sam the score").
const REQUEST_LEAD = String.raw`^(?:(?:hey|hi|ok(?:ay)?|so)[,\s]+)?(?:kova(?:gpt)?[,\s]+)?(?:please\s+|(?:can|could|would|will) you\s+(?:please\s+)?)?`;
const ASKS_TO_REMIND_OR_INVITE = new RegExp(
  REQUEST_LEAD + String.raw`(?:remind me|set (?:a |an )?reminder|invite)\b`,
  "iu",
);
const SEND_TO = new RegExp(REQUEST_LEAD + String.raw`send (\S+)`, "iu");
// "Send Sam the score" names a person; "Send me a joke" does not.
const sendsToSomeone = (value) => {
  const name = SEND_TO.exec(value)?.[1] ?? "";
  return /^\p{Lu}/u.test(name) && name !== "I";
};

export function voiceNeedsConnectorTools(text) {
  // Read the way the browser plans it: straight apostrophes, single spaces.
  const value = normalize(text);
  return (
    CONNECTOR_INTENT.test(value) ||
    /\bOutlook\b/u.test(value) ||
    (CALENDAR_WORD.test(value) &&
      (OWN.test(value) ||
        APP_ACTION.test(value.trim()) ||
        (CALENDAR_CONTEXT.test(value) && !HISTORICAL.test(value)))) ||
    (APP_WORD.test(value) && (OWN.test(value) || APP_ACTION.test(value.trim()))) ||
    ASKS_TO_REMIND_OR_INVITE.test(value) ||
    sendsToSomeone(value) ||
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
  /\b(?:1[0-9]\d\d|1[0-9]\d\ds|\d{1,3}(?:st|nd|rd|th) century|\d+\s*(?:bc|bce|ad|ce)|revolution(?:ary)?|civil war|world war|cold war|war of|battles? of|colonists?|colonial|colonies|loyalists|founding fathers|continental|confederation|declaration of independence|ancient|medieval|centur(?:y|ies)|empire|dynasty)\b/iu;
// Present-tense questions research only when what they ask about changes:
// "Who is the CEO of Nvidia?" (not "Who is Zeus?"), "When is the next game?"
// (not "When is Christmas?"), "Where can I buy…" (not where the Liberty Bell
// is), "How much does it cost?" (not how much the Earth weighs).
const LEAD_IN = String.raw`^(?:(?:hey|hi|ok(?:ay)?|so)[,\s]+)?(?:kova(?:gpt)?[,\s]+)?(?:(?:can|could|would) you (?:please )?tell me |(?:do|would) you know |please tell me |tell me )?`;
const PRESENT_WHO = new RegExp(LEAD_IN + String.raw`who (?:is|are)\b`, "iu");
const CHANGING_ROLE =
  /\b(?:ceo|president|prime minister|chancellor|premier|coach|quarterback|pitcher|goalie|leader|head of|owner|chair(?:man|woman|person)?|governor|mayor|senators?|congress(?:man|woman)|representative|speaker of|secretary of|king|queen|pope|champions?|winners?|richest|best|top|number one|in charge|running for|leading|starting|captain|manager|host of|dating|married|engaged|playing for|signed|traded|ranked|favou?red|record holder)\b/iu;
const PRESENT_WHEN = new RegExp(LEAD_IN + String.raw`when (?:is|will|does|do|are)\b`, "iu");
const EVENT_WORD =
  /\b(?:next|games?|match|race|marathon|show|concert|tour|parade|festival|tournament|break|vacation|release|released|come out|coming out|launch|election|season|draft|premiere|sale|opens?|closes?|deadline|tickets?)\b/iu;
// Who owns what, who plays where and how much someone has change over time.
const CHANGING_FACT =
  /\b(?:net worth|how rich|salary|owns?|owned by|what team|which team|plays? for|traded)\b|\bwhere does\b[^?.!]*\bplay\b/iu;
const PRESENT_WHERE = new RegExp(
  LEAD_IN +
    String.raw`where can (?:i|we|you)\s+(?:buy|watch|stream|get|order|eat|rent|download|park|stay)\b`,
  "iu",
);
const PRESENT_COST = new RegExp(
  LEAD_IN +
    String.raw`how much (?:does|do)\b[^?.!]*\b(?:cost|costs|pay|paid|charge|charges|earn|earns|make|makes|worth|sell for|price)\b`,
  "iu",
);
const PRESENT_EVENT = new RegExp(LEAD_IN + String.raw`what happened\b`, "iu");
// A product, game or version name with a number ("GTA 6", "iOS 26", "Pixel 10"),
// but not a numbered part of a text or course ("Article 1", "Chapter 5").
const NUMBERED_NAME = /\b(?:[A-Z]|i[A-Z])[\p{L}]*\s+\d+\b/u;
const NUMBERED_PART =
  /\b(?:article|amendment|chapter|section|unit|lesson|page|psalm|room|apollo|problem|question|exercise|grade|level|part|book|act|scene|volume|verse|figure|table|step|day|week|year|number|period|class|module|quiz|test)\s+\d+\b/iu;
const numberedProduct = (value) =>
  NUMBERED_NAME.test(value.replace(new RegExp(NUMBERED_PART.source, "giu"), ""));

// A question about how the world works ("Where do penguins live?", "What causes
// weather?", "What is a stock?", "How does an election work?") is answered from
// what the model knows, even though one of its words ("live", "weather",
// "stock", "election") would start research in a question about today. It still
// researches when it names a time ("today", "this week", "now"), a current topic
// or product, or asks for a search.
const EVERGREEN = new RegExp(
  LEAD_IN +
    String.raw`(?:why (?:do|does|did|is|are|was|were|can|can't|would|don't|doesn't)\b|how (?:do|does|did|can|would) (?!much\b|many\b)\w|how (?:is|are|was|were) \w[^?.!]*\b(?:\w+ed|made|built|born|grown|known|chosen|done|written|run|held|taught|found|kept|sold|different|similar)\b|what (?:causes|caused|makes|made)\b|what (?:is|are|was|were) (?:a|an)\b|what does\b[^?.!]*\bmean\b|(?:explain|define|describe)\b|what(?:'s| is| are) the differences? between\b|how long (?:do|does|can|did)\b|where do\b[^?.!]*\b(?:live|come from|grow)\b|how do (?:you|i|we) (?:calculate|find|solve|work out|figure out)\b)`,
  "iu",
);
const TIME_ANCHOR =
  /\b(?:today|tonight|yesterday|tomorrow|this (?:week|month|year|season|weekend)|last (?:night|week|month|year)|latest|recent|recently|currently|right now|now|these days|lately|nowadays|breaking|trending|upcoming|next)\b/iu;
// "Why is Bitcoin down?" or "How are the Patriots doing?" asks how something
// stands now, not how the world works.
const CURRENT_STATE =
  /\b(?:is|are|was)\b[^?.!]*\b(?:down|up|doing|going|performing|trading|dropping|falling|rising|crashing|delayed|closed|cancell?ed|winning|losing|trending|busy|crowded|running|retired|sold out|shut down)\b|\b(?:is|are)\b[^?.!]*(?<!human )\bbeing \w+ed\b/iu;
// Weather, prices, stocks and scores change by the hour: a question about them
// is about how they stand now ("How is the weather?", "Why are gas prices so
// high?", "Why did Apple stock drop?") unless it asks what they are or how they
// work ("What causes weather?", "What is a stock?", "Why do prices go up?").
const NOW_TOPIC =
  /\b(?:weather|forecast|temperatures?|traffic|stocks?|shares?|prices?|gas|markets?|scores?|standings)\b/iu;
const GENERIC = new RegExp(
  String.raw`\b(?:what (?:causes|caused|makes)|what (?:is|are) (?:a|an)|differences? between|works?|mean|means|meaning)\b|` +
    LEAD_IN +
    String.raw`(?:why (?:do|does)|define|describe|explain (?:how|what|why)|how do (?:you|i|we) (?:calculate|find|solve|work out|figure out))\b`,
  "iu",
);
// "Why do stocks keep falling?" or "Why does gas cost so much?" asks about
// how they are going now, even though it starts like a general question.
const ONGOING = /\b(?:keeps?|kept|still|so (?:much|high|low|expensive|cheap))\b/iu;
const evergreen = (value) =>
  EVERGREEN.test(value) &&
  (!NOW_TOPIC.test(value) || (GENERIC.test(value) && !ONGOING.test(value))) &&
  !TIME_ANCHOR.test(value) &&
  !CURRENT_STATE.test(value) &&
  !CURRENT_TOPIC.test(value) &&
  !CURRENT_NAME.test(value) &&
  !numberedProduct(value);

// The time or date in another place ("What time is it in Tokyo?", "Tell me the
// local time in Rome", "Is it night in Sydney right now?"): the model is given
// the exact current time (voiceTimeContext), so no search is needed. "What's the
// date of the next game?" is not one.
const CLOCK_PLACE = String.raw`(?:over )?in [\p{L}\p{N} .,'-]+?`;
const CLOCK_NOW = String.raw`(?:\s+(?:right now|now|today|currently|there|over there))*`;
export const CLOCK_ELSEWHERE = new RegExp(
  LEAD_IN +
    String.raw`(?:(?:what(?:'s| is)? the|the) (?:current |local )?(?:time|date)|what (?:time|day|date) (?:is it|it is))` +
    CLOCK_NOW +
    `(?: ${CLOCK_PLACE})?` +
    CLOCK_NOW +
    String.raw`\s*[?.!]*$|` +
    LEAD_IN +
    String.raw`is it (?:day(?:time)?|night(?:time)?|morning|afternoon|evening|dark|light|late|early)(?: yet)?` +
    CLOCK_NOW +
    ` ${CLOCK_PLACE}` +
    CLOCK_NOW +
    String.raw`\s*[?.!]*$`,
  "iu",
);

// Other questions whose answer depends on the exact time ("How long until
// midnight?", "What time does the sun set in Paris?"). Only these get the clock
// in the prompt, because a line that changes every minute stops the provider
// from reusing its cached copy of the rest of the prompt.
const TIME_DEPENDENT =
  /\b(?:what time(?! (?:period|periods|era|eras|of (?:the )?year))|time zones?|local time|how (?:long|many (?:hours|minutes)) (?:until|till|before|is it until)|o'clock|midnight|noon)\b/iu;

/** True when a spoken question needs the exact current time to answer. */
export function voiceNeedsTimeContext(text) {
  const value = normalize(text);
  return CLOCK_ELSEWHERE.test(value) || TIME_DEPENDENT.test(value);
}

/** The exact current time for a spoken turn, so the model can convert it. */
export function voiceTimeContext(now = new Date()) {
  const stamp = now.toISOString().slice(0, 16).replace("T", " ");
  return `\n\nThe current time is ${stamp} UTC. When asked the time or date in a place, convert this time to that place's time zone.`;
}

// Small talk with Kova itself ("How are you?", "Who are you?", "Can you hear
// me?"). It needs no research, no tools and no opening: the answer is short.
// "How is everything going?" is small talk; "How was everything made?" is not.
export const ABOUT_ASSISTANT =
  /^(?:(?:hey|hi|ok(?:ay)?|so)[,\s]+)?(?:kova(?:gpt)?[,\s]+)?(?:how (?:are|were) (?:you|ya)|how(?:'s|s| is| was| are) (?:your|it going|(?:life|everything|things)(?: going)?(?: (?:with you|today|lately))?[?!.\s]*$)|how have you been|how do you (?:feel|know)(?! (?:if|when|whether|what|which|how|where|who)\b)|tell me about yourself|can i ask you|who are you|what (?:else )?can you (?:do|help (?:me )?with)[?!.\s]*$|who (?:made|created|built|designed|trained|programmed) you\b|who(?:'s| is) your (?:creator|maker|developer)\b|what(?:'s| is) (?:new|up|going on) with you\b|what(?:'s| is) your name|what(?:'s| is| are) your favou?rites?\b|do you have a favou?rite\b|what are you(?: doing| up to)?[?!.\s]*$|what do you (?:like|do for fun)|are you (?:there|ok(?:ay)?|real|listening|awake|alive|human|a robot|an ai)|can you hear me|do you (?:like|love|hate|remember)|where are you)(?:\b|$)/iu;

// "I'm sad today" or "I had a bad day" tells Kova how the user is. A search
// cannot help with that, and waiting on one would delay a caring reply.
const PERSONAL_STATEMENT =
  /^(?:(?:hey|hi|ok(?:ay)?|so|um+|uh+)[,\s]+)?(?:kova(?:gpt)?[,\s]+)?(?:i'?m|i am|i feel|i felt|i had|i was|i've been|i have been|today was|my day)\b/iu;
// "I was wondering if it will snow tomorrow" or "the game tonight" is a question
// said as a statement: it is judged like any other question.
const ASKS_OR_PLANS =
  /\b(?:what|who|when|where|which|why|how|if|whether|wonder(?:ing)?|curious|know|find|looking|search|need|want|tell|check|tonight|tomorrow|weekend|next)\b/iu;
// "Today" alone does not make such a statement a question about the world.
const WORLD_ASK =
  /\b(?:news|headlines?|breaking|who won|won|winning|scores?|weather|forecast|election|results|happened|happening|trending|latest)\b/iu;

/** Whether a spoken turn runs optional web research before it answers. */
export function voiceShouldResearch(text, preference) {
  // Read the way the browser plans it, so "I’m" and "I'm" are judged alike.
  const value = normalize(text);
  if (
    !shouldAutoResearch(value, preference) ||
    ABOUT_ASSISTANT.test(value) ||
    CLOCK_ELSEWHERE.test(value)
  )
    return false;
  if (isExplicitWebSearchRequest(value)) return true;
  // The user's own schedule or reminders ("Do I have any meetings tomorrow?")
  // come from their apps. A web search cannot answer it and would send a
  // private question to a search provider.
  if (voiceNeedsConnectorTools(value) && !NOW_TOPIC.test(value) && !WORLD_ASK.test(value))
    return false;
  if (evergreen(value)) return false;
  if (
    PERSONAL_STATEMENT.test(value) &&
    !value.includes("?") &&
    !ASKS_OR_PLANS.test(value) &&
    !NOW_TOPIC.test(value) &&
    !CURRENT_TOPIC.test(value) &&
    !WORLD_ASK.test(value)
  )
    return false;
  // Judge the topic itself: the "happened" of "What happened at…" is not news.
  const settled = SETTLED_TOPIC.test(value);
  const topic = settled ? value.replace(SETTLED_TOPIC, "") : value;
  // "Who won the Battle of Saratoga?" is history: its "who won" is not news.
  const past = HISTORICAL.test(value) && !TIME_ANCHOR.test(value);
  // "Where did Lincoln live?" asks where he lived, not for a live stream.
  const asked = settled ? topic.replace(/\blive\b/giu, "") : topic;
  if (CURRENT_TOPIC.test(topic) || (SEARCH_TRIGGER.test(asked) && !past)) return true;
  if (!settled && !HISTORICAL.test(value) && (CURRENT_WORD.test(topic) || CURRENT_NAME.test(topic)))
    return true;
  if (NEWS_TRIGGER.test(topic) && !HISTORICAL.test(topic)) return true;
  if (settled || HISTORICAL.test(value)) return false;
  // A present-tense fact that changes may differ from what the model learned.
  // Other questions ("How did the Revolutionary War start?", "What is DNA?",
  // "Who is Zeus?") are answered from what the model knows, unless they name a
  // numbered product. Traffic, prices or a place that may be closed right now
  // ("How's traffic on the Mass Pike?", "Is Trader Joe's closed?") change too.
  return (
    NOW_TOPIC.test(value) ||
    CURRENT_STATE.test(value) ||
    CHANGING_FACT.test(value) ||
    (PRESENT_WHO.test(value) && CHANGING_ROLE.test(value)) ||
    (PRESENT_WHEN.test(value) && EVENT_WORD.test(value)) ||
    PRESENT_WHERE.test(value) ||
    PRESENT_COST.test(value) ||
    PRESENT_EVENT.test(value) ||
    numberedProduct(value)
  );
}

/** Optional (not user-requested) research on a spoken turn gives up after this. */
export const VOICE_AUTO_RESEARCH_TIMEOUT_MS = 4_000;
