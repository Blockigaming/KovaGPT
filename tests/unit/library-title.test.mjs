import assert from "node:assert/strict";
import test from "node:test";
import { loadUiModule } from "../helpers/ui-state-harness.mjs";

const { libraryTitleFromResponse } = loadUiModule("src/lib/library-title.ts", {});

test("Library titles for saved replies drop Markdown markers", () => {
  assert.equal(
    libraryTitleFromResponse("_Request failed (HTTP 502)_"),
    "Request failed (HTTP 502)",
  );
  assert.equal(libraryTitleFromResponse("**Short answer:** it works."), "Short answer: it works.");
  assert.equal(libraryTitleFromResponse("## Plan\nShip it."), "Plan Ship it.");
  assert.equal(
    libraryTitleFromResponse("See [the docs](https://example.com) now."),
    "See the docs now.",
  );
  assert.equal(libraryTitleFromResponse("Run `npm test` first."), "Run npm test first.");
  assert.equal(libraryTitleFromResponse("> *Quoted* line"), "Quoted line");
});

test("Library titles keep ordinary text, snake_case words and arithmetic", () => {
  assert.equal(
    libraryTitleFromResponse("Rename file_name_here today."),
    "Rename file_name_here today.",
  );
  assert.equal(
    libraryTitleFromResponse("17 × 23 = 391, since 17 × 20 = 340."),
    "17 × 23 = 391, since 17 × 20…",
  );
  assert.equal(
    libraryTitleFromResponse(
      "I can’t access your Gmail because your Google account isn’t connected yet.",
    ),
    "I can’t access your Gmail because your Google account isn’t…",
  );
  assert.equal(
    libraryTitleFromResponse("I’m Kova Argon 4.6, built by Kova."),
    "I’m Kova Argon 4.6, built by Kova.",
  );
  assert.equal(libraryTitleFromResponse("2*3*4 is 24."), "2*3*4 is 24.");
  assert.equal(libraryTitleFromResponse("```js\nx\n```"), "Saved code response");
  assert.equal(libraryTitleFromResponse("a".repeat(1201)), "Saved writing draft");
  assert.equal(libraryTitleFromResponse("**"), "**");
});
