import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../../src/routes/prompt-studio.tsx", import.meta.url), "utf8");

test("the folder filter sits with the saved prompts search, not in the new prompt form", () => {
  const filter = source.indexOf('aria-label="Filter prompt folder"');
  const save = source.indexOf('"Save prompt"');
  const savedHeading = source.indexOf("Saved prompts");
  const search = source.indexOf('placeholder="Search prompts"');
  const favorites = source.indexOf("Favorites only");
  assert.ok(filter > 0 && save > 0 && savedHeading > 0);
  assert.ok(filter > savedHeading, "filter should come after the Saved prompts heading");
  assert.ok(
    filter > search && filter < favorites,
    "filter should sit between search and favorites",
  );
});
