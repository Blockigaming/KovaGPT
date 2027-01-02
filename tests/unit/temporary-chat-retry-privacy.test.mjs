import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../../src/routes/index.tsx", import.meta.url), "utf8");

test("failed chat requests expose no toast callback that could replay a temporary prompt", () => {
  assert.doesNotMatch(source, /label: "Retry"/);
  assert.doesNotMatch(
    source,
    /send\(text, atts, retryTool, 0, nextConvId, priorMessages, userMsg\.id\)/,
  );
});
