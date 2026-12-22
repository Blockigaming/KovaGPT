import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const inbox = readFileSync(new URL("../../src/routes/inbox.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../../src/styles/inbox.css", import.meta.url), "utf8");

test("Inbox loading and connection error messages are padded like the other Inbox states", () => {
  assert.match(
    inbox,
    /<p role="status" className="kova-inbox-empty">\s*Checking mail connections…/,
  );
  assert.match(
    inbox,
    /<p role="alert" className="kova-inbox-error">\s*Mail connection status is unavailable/,
  );
  assert.match(css, /\.kova-inbox-empty,\s*\.kova-inbox-error\s*\{\s*padding: 24px;/);
});
