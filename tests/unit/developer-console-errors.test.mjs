import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { developerConsoleErrorText } from "../../src/lib/developer-console-errors.mjs";

test("known developer error codes read as plain sentences", () => {
  const text = developerConsoleErrorText(
    { error: { code: "developer_storage_unavailable", message: "developer storage unavailable" } },
    "fallback",
  );
  assert.doesNotMatch(text, /developer storage unavailable/);
  assert.match(text, /^[A-Z].*\.$/);
});

test("a message that only spells out an unknown code falls back", () => {
  assert.equal(
    developerConsoleErrorText(
      { error: { code: "developer_new_thing", message: "developer new thing" } },
      "Try again.",
    ),
    "Try again.",
  );
});

test("a real sentence from the server is kept, and a missing body falls back", () => {
  const message = "Your signed-in account changed. Reload the developer console.";
  assert.equal(
    developerConsoleErrorText({ error: { code: "developer_principal_conflict", message } }, "x"),
    message,
  );
  assert.equal(developerConsoleErrorText(null, "Could not load."), "Could not load.");
  assert.match(developerConsoleErrorText({ error: "developer_rate_limit" }, "x"), /Wait a moment/);
});

test("the console uses the plain text and lines up its limit fields", () => {
  const source = readFileSync("src/routes/developers.console.tsx", "utf8");
  assert.ok((source.match(/developerConsoleErrorText\(/g)?.length ?? 0) >= 6);
  assert.doesNotMatch(source, /(?:value|result)\.error\?\.message/);
  assert.match(source, /<label key=\{String\(label\)\} className="flex flex-col justify-end">/);
});
