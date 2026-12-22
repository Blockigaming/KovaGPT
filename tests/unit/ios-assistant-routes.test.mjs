import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isIOSAssistantPath } from "../../src/lib/kova-native.ts";

const cases = JSON.parse(
  readFileSync(new URL("../native/ios/assistant-routes.json", import.meta.url), "utf8"),
);
test("iOS allows actual assistant and account destinations", () => {
  for (const path of cases.allow) assert.equal(isIOSAssistantPath(path), true, path);
});
test("iOS rejects marketing, checkout and unknown destinations", () => {
  for (const path of cases.deny) assert.equal(isIOSAssistantPath(path), false, path);
});
test("native shell advertises the current app layout marker", () => {
  const source = readFileSync(
    new URL("../../ios/KovaChat/KovaChatWebView.swift", import.meta.url),
    "utf8",
  );
  assert.match(source, /KovaGPTNative\/iOS KovaGPTApp\/1\.0/);
});
