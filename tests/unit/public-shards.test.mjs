import { test } from "node:test";
import assert from "node:assert/strict";
import { joinReports } from "../../scripts/public-qa/join-shards.mjs";
import { verifyHandoff } from "../../scripts/public-qa/handoffs.mjs";

test("all four shards are required and failures survive joining", () => {
  const parts = Array.from({ length: 4 }, (_, i) => ({
    config: { shard: { current: i + 1, total: 4 } },
    stats: { expected: 50, skipped: 0, unexpected: 0, flaky: 0 },
    suites: [{ specs: [{ title: String(i) }] }],
    errors: [],
  }));
  assert.throws(() => joinReports(parts.slice(1)));
  assert.throws(() => joinReports(parts.with(2, parts[1])));
  parts[2].stats.unexpected++;
  parts[3].errors.push({ message: "broken fixture" });
  const result = joinReports(parts);
  assert.equal(result.stats.expected, 200);
  assert.equal(result.stats.unexpected, 1);
  assert.equal(result.suites.length, 4);
  assert.deepEqual(result.errors, parts[3].errors);
});

test("a sample download must match its selected preset, filename and local asset", () => {
  for (const selected of ["Origami", "Watercolor", "Interior design"]) {
    const slug = selected.toLowerCase().replaceAll(" ", "-");
    const href = "http://127.0.0.1:4189/assets/" + slug + "-BjYnqa8_.jpg";
    const intent = {
      trusted: true,
      onTarget: true,
      blocked: true,
      input: "mouse",
      href,
      selected,
      filename: "kova-" + slug + ".jpg",
      download: true,
    };
    verifyHandoff(intent, href, "mouse");
    assert.throws(() => verifyHandoff({ ...intent, selected: "Different" }, href, "mouse"));
    const wrong = href.replace(slug, "unknown");
    assert.throws(() => verifyHandoff({ ...intent, href: wrong }, wrong, "mouse"));
  }
});

test("Edge runs every full Chrome control configuration independently", async () => {
  const { load } = await import("js-yaml");
  const { readFileSync } = await import("node:fs");
  const jobs = load(readFileSync(".github/workflows/public-50-browser.yml", "utf8")).jobs;
  for (const motion of ["standard", "reduced"])
    for (const suffix of ["", "_pinch_a", "_pinch_b"]) {
      const key = motion + suffix;
      const expected = jobs["chromium_" + key];
      const edge = jobs["edge_" + key];
      assert.equal(edge.uses, expected.uses);
      assert.deepEqual(edge.with, { ...expected.with, edge: true });
      assert.ok(jobs["interaction-coverage"].needs.includes("edge_" + key));
    }
});

test("the image metric detects loss of fine detail without resizing", async () => {
  const { detail } = await import("../../scripts/public-qa/image-detail.mjs");
  const { default: sharp } = await import("sharp");
  const path = "public/images/about/structure.webp";
  const original = await detail(path);
  const blurred = await detail(await sharp(path).blur(3).png().toBuffer());
  assert.equal(original.width, blurred.width);
  assert.equal(original.height, blurred.height);
  assert.ok(blurred.energy < original.energy * 0.9);
});
