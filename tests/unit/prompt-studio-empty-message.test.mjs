import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../../src/routes/prompt-studio.tsx", import.meta.url), "utf8");

test("Prompt Studio says there are no saved prompts when none exist, not that none match", () => {
  assert.match(
    source,
    /items\.length === 0\s*\?\s*"No saved prompts yet\. Create a reusable prompt to begin\."/,
  );
  assert.match(source, /"No prompts match your search or filters\."/);
  assert.doesNotMatch(source, /No prompts match\. Create a reusable prompt/);
});

test("both Prompt Studio empty messages are translated in every locale", () => {
  for (const locale of ["ar", "de", "es", "fr", "ja", "ko", "pt-BR"]) {
    const labels = JSON.parse(
      readFileSync(new URL(`../../src/lib/app-labels/${locale}.json`, import.meta.url), "utf8"),
    );
    assert.ok(labels["No saved prompts yet. Create a reusable prompt to begin."], locale);
    assert.ok(labels["No prompts match your search or filters."], locale);
  }
});
