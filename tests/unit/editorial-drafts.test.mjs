import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const drafts = JSON.parse(readFileSync("src/lib/editorial-drafts.json", "utf8"));

test("the approved archive contains exactly 100 unique written editorial drafts", () => {
  assert.equal(drafts.length, 100);
  assert.equal(new Set(drafts.map((item) => item.slug)).size, 100);
  assert.equal(new Set(drafts.map((item) => item.id)).size, 100);
  for (const item of drafts) {
    assert.match(item.slug, /^[a-z0-9-]+$/);
    assert.ok(item.body.length >= 2);
    assert.ok(item.body.every((paragraph) => paragraph.trim().length > 0));
    assert.equal(item.publishedAt, null);
    assert.equal(item.status, "draft");
    assert.equal(item.coverStatus, "approved");
    assert.match(item.cover, /gradient\(/);
    assert.doesNotMatch(item.cover, /url\(|[{};]/i);
    assert.ok(item.relatedPath.startsWith("/"));
  }
});

test("model covers occupy different rows and columns of the approved first page", () => {
  const indices = [26, 27, 28].map((id) => drafts.findIndex((item) => item.id === id));
  assert.ok(indices.every((index) => index >= 0 && index < 9));
  assert.equal(new Set(indices.map((index) => Math.floor(index / 3))).size, 3);
  assert.equal(new Set(indices.map((index) => index % 3)).size, 3);
  assert.equal(drafts[2].id, 3);
});
