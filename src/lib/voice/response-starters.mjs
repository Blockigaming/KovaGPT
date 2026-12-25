// These are exact answer openings, not independent waiting acknowledgments.
// Attribution openings are excluded until source activity can be verified.
export const RESPONSE_STARTERS = Object.freeze([
  Object.freeze({ id: "starter-01", text: "So, basically," }),
  Object.freeze({ id: "starter-02", text: "In simple terms," }),
  Object.freeze({ id: "starter-03", text: "In short," }),
  Object.freeze({ id: "starter-04", text: "To put it simply," }),
  Object.freeze({ id: "starter-05", text: "At its core," }),
  Object.freeze({ id: "starter-06", text: "The short answer is" }),
  Object.freeze({ id: "starter-07", text: "The main idea is" }),
  Object.freeze({ id: "starter-08", text: "The key point is" }),
  Object.freeze({ id: "starter-09", text: "The important thing is" }),
  Object.freeze({ id: "starter-10", text: "One way to think about it is" }),
  Object.freeze({ id: "starter-11", text: "A useful way to think about it is" }),
  Object.freeze({ id: "starter-12", text: "To give you an idea," }),
  Object.freeze({ id: "starter-13", text: "For example," }),
  Object.freeze({ id: "starter-14", text: "Here's the thing:" }),
  Object.freeze({ id: "starter-15", text: "Here's the basic idea:" }),
  Object.freeze({ id: "starter-16", text: "Here's how it works:" }),
  Object.freeze({ id: "starter-17", text: "Here's what that means:" }),
  Object.freeze({ id: "starter-18", text: "Here's why:" }),
  Object.freeze({ id: "starter-19", text: "Let's start with" }),
  Object.freeze({ id: "starter-20", text: "To start with," }),
  Object.freeze({ id: "starter-21", text: "First of all," }),
  Object.freeze({ id: "starter-22", text: "First," }),
  Object.freeze({ id: "starter-23", text: "Generally speaking," }),
  Object.freeze({ id: "starter-24", text: "Broadly speaking," }),
  Object.freeze({ id: "starter-25", text: "In general," }),
  Object.freeze({ id: "starter-26", text: "For the most part," }),
  Object.freeze({ id: "starter-27", text: "In most cases," }),
  Object.freeze({ id: "starter-28", text: "Typically," }),
  Object.freeze({ id: "starter-29", text: "Usually," }),
  Object.freeze({ id: "starter-30", text: "In practice," }),
  Object.freeze({ id: "starter-31", text: "In other words," }),
  Object.freeze({ id: "starter-32", text: "Put another way," }),
  Object.freeze({ id: "starter-33", text: "More specifically," }),
  Object.freeze({ id: "starter-34", text: "To be more specific," }),
  Object.freeze({ id: "starter-35", text: "To explain that," }),
  Object.freeze({ id: "starter-36", text: "To understand that," }),
  Object.freeze({ id: "starter-37", text: "The reason is" }),
  Object.freeze({ id: "starter-38", text: "The difference is" }),
  Object.freeze({ id: "starter-39", text: "The answer depends on" }),
  Object.freeze({ id: "starter-40", text: "It depends on" }),
  Object.freeze({ id: "starter-41", text: "A good example is" }),
  Object.freeze({ id: "starter-42", text: "One example is" }),
  Object.freeze({ id: "starter-43", text: "The first thing to know is" }),
  Object.freeze({ id: "starter-44", text: "The most important part is" }),
  Object.freeze({ id: "starter-45", text: "What matters here is" }),
  Object.freeze({ id: "starter-46", text: "What this means is" }),
  Object.freeze({ id: "starter-47", text: "As a general rule," }),
  Object.freeze({ id: "starter-48", text: "From a practical standpoint," }),
  Object.freeze({ id: "starter-49", text: "The easiest way to explain it is" }),
  Object.freeze({ id: "starter-50", text: "If you think about it," }),
]);

/**
 * Only uses words already present in the authorized answer; never inserts text.
 * The recorded opening an answer starts with, and the words after it. A short
 * remainder is accepted only when the caller allows it (minRemainder), because
 * the opening is already playing or was asked for by its exact recording.
 */
export function matchResponseStarter(text, { minRemainder = 12 } = {}) {
  if (typeof text !== "string") return null;
  const least = Number.isSafeInteger(minRemainder) && minRemainder > 0 ? minRemainder : 12;
  for (const entry of RESPONSE_STARTERS) {
    if (!text.startsWith(entry.text + " ")) continue;
    const remainder = text.slice(entry.text.length + 1).trim();
    if (remainder.length >= least && /[\p{L}\p{N}]/u.test(remainder)) return { entry, remainder };
  }
  return null;
}
