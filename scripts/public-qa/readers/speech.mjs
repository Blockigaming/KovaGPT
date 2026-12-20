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
