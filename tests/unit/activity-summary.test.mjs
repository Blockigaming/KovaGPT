import assert from "node:assert/strict";
import test from "node:test";
import { countLabel, searchSummary, tidyActivitySummary } from "../../src/lib/activity-summary.mjs";

test("Activity lines use singular and plural correctly", () => {
  assert.equal(countLabel(1, "result"), "1 result");
  assert.equal(countLabel(0, "calendar event"), "0 calendar events");
  assert.equal(
    searchSummary("Gmail", "invoice", 1, "result"),
    'Searched Gmail: "invoice" (1 result)',
  );
});

test("A search with no query does not show empty quotes", () => {
  assert.equal(searchSummary("Drive", "", 3, "file"), "Searched Drive (3 files)");
});

test("Older saved activity lines read correctly too", () => {
  assert.equal(
    tidyActivitySummary('Searched Gmail: "in:anywhere" (1 results)'),
    'Searched Gmail: "in:anywhere" (1 result)',
  );
  assert.equal(tidyActivitySummary('Searched Drive: "" (3 files)'), "Searched Drive (3 files)");
  assert.equal(tidyActivitySummary("Listed 0 calendar event(s)"), "Listed 0 calendar events");
  assert.equal(tidyActivitySummary("Listed 1 calendar event(s)"), "Listed 1 calendar event");
  assert.equal(tidyActivitySummary("Connected Google account"), "Connected Google account");
});
