import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../../src/routes/developers.authorize.tsx", import.meta.url),
  "utf8",
);
const missing = source.slice(source.indexOf("request_id ? ("));

test("an authorization link without a request shows the page's heading, a way back and the reason", () => {
  assert.match(missing, /<main[\s\S]*id="main-content"/);
  assert.match(missing, /<Link to="\/developers\/console"[\s\S]*Developer console[\s\S]*<\/Link>/);
  assert.match(missing, /<h1[^>]*>Connect an MCP client<\/h1>/);
  assert.match(missing, /role="alert"[^>]*>[\s\S]*Invalid authorization request/);
});
