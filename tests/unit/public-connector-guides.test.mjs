import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  loadPublicWebsitePage,
  PUBLIC_WEBSITE_INDEXABLE_PATHS,
} from "../../src/lib/public-website-paths.mjs";

test("each listed connector has a unique public guide with its own review entry", async () => {
  const directory = await loadPublicWebsitePage("/connections");
  const review = readFileSync(
    new URL("../../docs/public-destination-review.md", import.meta.url),
    "utf8",
  ).split("### Connector coverage")[1];
  const guides = Array.from(review.matchAll(/\x60(\/connections\/[^\x60]+)\x60 — (.+)/g));
  assert.ok(guides.length >= 38);
  const paths = guides.map(([, path]) => path);
  assert.equal(new Set(paths).size, paths.length);
  const expected = [...paths, "/connections/health"].sort();
  assert.deepEqual(directory.related.map(({ to }) => to).sort(), expected);
  assert.deepEqual(
    PUBLIC_WEBSITE_INDEXABLE_PATHS.filter((p) => p.startsWith("/connections/")).sort(),
    expected,
  );
  for (const [, path, status] of guides) {
    const page = await loadPublicWebsitePage(path);
    assert.equal(page?.path, path);
    assert.equal(page.availability, status, path);
    assert.ok(page.related.some((link) => link.to === "/apps"));
  }
});
