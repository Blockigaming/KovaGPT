import assert from "node:assert/strict";

// Screen readers can verbalize punctuation differently or split one phrase in several parts.
function spokenWords(value) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("&", "and")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

export function verifySpeech(phrases, name) {
  const wanted = spokenWords(name);
  assert.ok(wanted.length > 0, "Empty expected accessible name");
  assert.ok(
    Array.isArray(phrases) && phrases.length && phrases.every((s) => typeof s === "string"),
    "Missing screen reader output",
  );
  assert.ok(
    spokenWords(phrases.join(" ")).includes(wanted),
    "Screen reader did not announce " + JSON.stringify(name) + " in " + JSON.stringify(phrases),
  );
}

// A reader can speak the right link name while Enter leaves the user in
// navigation. Require the actual landmark, then a fresh spoken content stop.
export function verifyReaderSkip({ route, focusName, nextName, skip }) {
  assert.equal(focusName, "Skip to content");
  const before = new URL(skip.before);
  assert.equal(before.origin, "http://127.0.0.1:4189");
  assert.equal(before.pathname, route.split("#")[0]);
  assert.notEqual(before.hash, "#main-content");
  assert.equal(skip.after, new URL("#main-content", before).href);
  assert.equal(skip.landmark, "main#main-content");
  assert.equal(skip.insideMain, true);
  assert.equal(skip.comparison, route === "/pricing#compare-plans");
  assert.notEqual(skip.contentName, focusName);
  verifySpeech(skip.contentSpeech, skip.contentName);
  assert.equal(skip.resumeNextName, nextName);
  verifySpeech(skip.resumeNextSpeech, nextName);
  assert.equal(skip.resumeName, focusName);
  verifySpeech(skip.resumeSpeech, focusName);
}
