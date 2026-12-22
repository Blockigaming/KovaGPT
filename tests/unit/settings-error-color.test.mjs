import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("every Notifications error uses the error color", () => {
  const source = readFileSync(
    new URL("../../src/components/PwaSettings.tsx", import.meta.url),
    "utf8",
  );
  const alerts = [...source.matchAll(/<p role="alert" className="([^"]*)"/g)].map(
    (match) => match[1],
  );
  assert.ok(alerts.length >= 3);
  for (const className of alerts) assert.match(className, /\btext-destructive\b/);
});
