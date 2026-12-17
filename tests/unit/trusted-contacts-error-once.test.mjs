import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync(
  new URL("../../src/routes/trusted-contacts.tsx", import.meta.url),
  "utf8",
);

test("Trusted contacts does not say 'not loaded yet' under a load error", () => {
  assert.match(
    page,
    /error \? null : \(\s*<p role="status"[^>]*>\s*Contacts have not loaded yet\./,
  );
});
