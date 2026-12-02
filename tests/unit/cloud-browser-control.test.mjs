import assert from "node:assert/strict";
import test from "node:test";
import {
  parseCloudBrowserControl as parse,
  resolveCloudBrowserPath,
} from "../../src/lib/cloud-browser-control.ts";

test("Browserbase control accepts bounded viewport changes and same-frame pointer input", () => {
  const frame = "75361397-312d-4be8-8123-9f6de919b17a";
  for (const action of [
    { kind: "takeover" },
    { kind: "release" },
    { kind: "back" },
    { kind: "forward" },
    { kind: "reload" },
    { kind: "navigate", path: "/docs?view=guide" },
    { kind: "frame" },
    { kind: "frame", width: 320, height: 644 },
    { kind: "click", frame, x: 100, y: 20 },
    { kind: "scroll", frame, x: 100, y: 20, deltaX: 0, deltaY: 200 },
    { kind: "input", text: "public search" },
  ]) {
    assert.deepEqual(parse(action), action);
  }
});

test("Browserbase input rejects URLs, unknown actions, and oversized or malformed activity", () => {
  for (const action of [
    { kind: "navigate", url: "https://example.com" },
    { kind: "navigate", path: "https://other.example" },
    { kind: "navigate", path: "//other.example" },
    { kind: "navigate", path: "/\\other.example" },
    { kind: "navigate", path: "/\t/other.example" },
    { kind: "navigate", path: "/" + "x".repeat(2048) },
    { kind: "reload", ownerId: "another-principal" },
    { kind: "takeover", ownerId: "another-principal" },
    { kind: "frame", width: 1601, height: 644 },
    { kind: "frame", width: 320 },
    { kind: "click", frame: "unverified", x: 100, y: 20 },
    { kind: "input", text: "😊".repeat(800) },
    { kind: "key", key: "Control+L" },
  ]) {
    assert.equal(parse(action), null);
  }
});

test("address controls cannot change the authorized origin", () => {
  const origin = "https://example.com";
  assert.equal(
    resolveCloudBrowserPath(origin, "/docs?q=test")?.href,
    "https://example.com/docs?q=test",
  );
  for (const path of [
    "//other.example",
    "/\\other.example",
    "https://other.example/",
    "javascript:alert(1)",
  ])
    assert.equal(resolveCloudBrowserPath(origin, path), null);
  assert.equal(resolveCloudBrowserPath("http://example.com", "/"), null);
  assert.equal(resolveCloudBrowserPath("https://user:secret@example.com", "/"), null);
});
