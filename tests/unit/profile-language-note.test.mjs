import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const profile = readFileSync(
  new URL("../../src/components/ProfileSettings.tsx", import.meta.url),
  "utf8",
);

test("Profile points to the language picker instead of saying no other languages exist", () => {
  assert.doesNotMatch(profile, /Other interface languages are unavailable/);
  assert.doesNotMatch(profile, /<Input value="English"/);
  assert.match(
    profile,
    /Change the interface language in Appearance, under Language &amp; region\./,
  );
  assert.match(profile, /languageName\(document\.documentElement\.lang\)/);
});

test("the new Profile note is translated in every language", () => {
  for (const locale of ["ar", "de", "es", "fr", "ja", "ko", "pt-BR"]) {
    const labels = JSON.parse(
      readFileSync(new URL(`../../src/lib/app-labels/${locale}.json`, import.meta.url), "utf8"),
    );
    assert.ok(
      labels["Change the interface language in Appearance, under Language & region."]?.trim(),
      locale,
    );
  }
});
