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
      trusted: true, onTarget: true, blocked: true, input: "mouse",
      href, selected, filename: "kova-" + slug + ".jpg", download: true,
    };
    verifyHandoff(intent, href, "mouse");
    assert.throws(() => verifyHandoff({ ...intent, selected: "Different" }, href, "mouse"));
    const wrong = href.replace(slug, "unknown");
    assert.throws(() => verifyHandoff({ ...intent, href: wrong }, wrong, "mouse"));
  }
});
