import { groups } from "./paths.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routes, themes, configuration } from "./matrix.mjs";
import { artworkSummary, verifyBrand, verifyMedia } from "./coverage.mjs";

function attachment(result, name) {
  const items = result.attachments.filter((item) => item.name === name);
  assert.equal(items.length, 1, "Missing or repeated evidence for " + name);
  assert.equal(items[0].contentType, "application/json");
  return JSON.parse(Buffer.from(items[0].body, "base64").toString("utf8"));
}

// Match the actual Playwright outputs to this hosted runner, including the
// backend browser channel. A test count cannot identify duplicate routes.
export function verifyPlatform(report, env = process.env) {
  const { KOVA_BUILD_SHA: sha, KOVA_CHANNEL: channel, KOVA_PLATFORM: system, MODE, TARGET } = env;
  assert.match(sha, /^[a-f0-9]{40}$/);
  const { width, height, browserName, touch } = configuration(MODE, TARGET, 100);
  const expected = new Map();
  for (const [index, route] of routes.entries())
    for (const theme of themes)
      for (const motion of ["standard", "reduced"])
        expected.set(
          [system, channel || browserName, TARGET, index + 1, route, theme, motion].join(" "),
          { route, motion },
        );
  assert.equal(expected.size, 200);
  assert.deepEqual(report.errors, []);
  assert.equal(report.stats.expected, 200);
  for (const key of ["unexpected", "flaky", "skipped"]) assert.equal(report.stats[key], 0);
  for (const spec of report.suites.flatMap((s) => s.specs)) {
    const { title } = spec;
    const row = expected.get(title);
    assert.ok(row, "Unexpected or duplicate result " + title);
    expected.delete(title);
    assert.equal(spec.tests.length, 1);
    const [test] = spec.tests;
    assert.equal(test.expectedStatus, "passed");
    assert.equal(test.status, "expected");
    assert.equal(test.results.length, 1);
    const [result] = test.results;
    assert.equal(result.status, "passed");
    const visual = attachment(result, "platform-frames");
    assert.equal(visual.sha, sha);
    assert.equal(visual.title, title);
    verifyBrand(channel || "engine", visual.brands);
    const modes = browserName === "chromium" ? ["normal", "more", "forced"] : ["normal", "more"];
    assert.deepEqual(
      visual.frames.map((f) => [f.percent, f.mode]),
      [100, 125, 150, 200].flatMap((pct) => modes.map((m) => [pct, m])),
    );
    for (const frame of visual.frames) {
      assert.equal(frame.width, width);
      assert.equal(frame.height, height);
      assert.ok(frame.max - frame.min >= 20);
      assert.match(frame.sha256, /^[a-f0-9]{64}$/);
    }
    const proof = attachment(result, "platform-choices");
    assert.equal(proof.sha, sha);
    assert.equal(proof.title, title);
    assert.deepEqual(proof.review, artworkSummary(proof.images, row.route));
    const methods = touch ? ["touch", "mouse", "keyboard"] : ["mouse", "keyboard"];
    const required = (groups[row.route] ?? []).flatMap(([selector, names]) =>
      methods.flatMap((method) => names.map((label) => [selector, method, label])),
    );
    assert.deepEqual(
      proof.choices
        .map(({ selector, method, label }) => JSON.stringify([selector, method, label]))
        .sort(),
      required.map((row) => JSON.stringify(row)).sort(),
      "Missing, duplicate or unexpected selection on " + title,
    );
    if (row.route === "/features") {
      const art = attachment(result, "features-artwork");
      assert.equal(art.title, title);
      assert.equal(art.sha, sha);
      assert.deepEqual(
        art.layouts.map((l) => l.viewport),
        [
          { width, height },
          { width: 767, height: 940 },
          { width: 768, height: 940 },
        ],
      );
      for (const layout of art.layouts)
        assert.deepEqual(layout.review, artworkSummary(layout.images, row.route));
    }
    if (row.route === "/overview") {
      const media = attachment(result, "overview-media");
      assert.equal(media.title, title);
      assert.equal(media.sha, sha);
      assert.deepEqual(
        media.results.map((r) => r.method),
        touch ? ["touch", "mouse", "keyboard"] : ["mouse", "keyboard"],
      );
      for (const sample of media.results) verifyMedia(sample, row.motion);
    }
  }
  assert.equal(expected.size, 0, "Missing results for " + [...expected.keys()].slice(0, 4));
}
if (import.meta.main) verifyPlatform(JSON.parse(readFileSync("platform.json", "utf8")));
