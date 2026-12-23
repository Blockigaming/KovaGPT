import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import { assetPath, compareDownload, presets } from "../../scripts/public-qa/browser-media.mjs";
import { verifyMedia } from "../../scripts/public-qa/coverage.mjs";
import { requiredScenarios, switchbacks, groups } from "../../scripts/public-qa/paths.mjs";
import { pointers, allConfigurations } from "../../scripts/public-qa/matrix.mjs";

test("Local downloads must match the selected file, name, dimensions and bytes", async () => {
  const url = "http://127.0.0.1:4189/assets/origami-i_Y4q8.jpg";
  assert.equal(assetPath(url, "Origami"), "dist/client/assets/origami-i_Y4q8.jpg");
  for (const bad of [
    url.replace("127.0.0.1", "example.org"),
    url + "?",
    url + "?key=a",
    url + "#fragment",
    url.replace("origami", "watercolor"),
    url.replace("assets", "other"),
    url.replace("jpg", "html"),
  ]) {
    assert.throws(() => assetPath(bad, "Origami"));
  }
  const file = await sharp({ create: { width: 512, height: 704, channels: 3, background: "red" } })
    .jpeg()
    .toBuffer();
  const row = await compareDownload(file, file);
  assert.equal(row.bytes, file.length);
  assert.match(row.sha256, /^[a-f0-9]{64}$/);
  await assert.rejects(compareDownload(file, Buffer.from("wrong")));
  const small = await sharp(file).resize(256).jpeg().toBuffer();
  await assert.rejects(compareDownload(small, small));
  await assert.rejects(compareDownload(Buffer.from("broken"), Buffer.from("broken")));
});

test("Every configuration requires all three media input paths and complete receipts", () => {
  for (const config of allConfigurations()) {
    const inputs = pointers
      .flatMap((input) => requiredScenarios("/overview", config, input))
      .filter(([, kind]) => kind === "local-media")
      .map(([method]) => method);
    assert.deepEqual(inputs.sort(), ["keyboard", "mouse", "touch"]);
  }
  const fixture = {
    downloads: presets.map((label, i) => ({
      label,
      bytes: 500,
      sha256: String(i).repeat(64),
      pixels: String(i).repeat(64),
    })),
    playback: {
      events: ["playing", "pause", "seeked", "playing", "pause", "ended"],
      duration: 1.92,
      decoded: 1.92,
      bytes: 31807,
      digest: "a".repeat(64),
    },
    replay: { frames: 101, partial: 100, reduced: false, interrupted: true, length: 123 },
  };
  verifyMedia(fixture, "standard");
  assert.throws(() => verifyMedia(fixture, "reduced"));
  for (const mutate of [
    (x) => x.downloads.pop(),
    (x) => x.downloads.reverse(),
    (x) => (x.downloads[1].pixels = x.downloads[0].pixels),
    (x) => x.playback.events.splice(2, 1),
    (x) => x.playback.events.splice(1, 1),
    (x) => x.playback.events.pop(),
    (x) => (x.playback.digest = "wrong"),
    (x) => (x.replay.partial = 0),
    (x) => (x.replay.interrupted = false),
  ]) {
    const bad = structuredClone(fixture);
    mutate(bad);
    assert.throws(() => verifyMedia(bad, "standard"));
  }
  const reduced = structuredClone(fixture);
  Object.assign(reduced.replay, { frames: 3, partial: 0, reduced: true, interrupted: false });
  verifyMedia(reduced, "reduced");
  reduced.replay.partial = 1;
  assert.throws(() => verifyMedia(reduced, "reduced"));
});

test("Every choice has a four-step return through every different sibling", () => {
  const config = allConfigurations()[0];
  for (const [route, sets] of Object.entries(groups)) {
    const checks = pointers.flatMap((input) => requiredScenarios(route, config, input));
    for (const [selector, names] of sets) {
      const sequences = switchbacks(names.length);
      const expected = [];
      for (const [i, a] of names.entries())
        for (const [j, b] of names.entries()) {
          if (i === j) continue;
          expected.push([i, j, j, i]);
          const path = JSON.stringify([selector, a, b, b, a]);
          assert.deepEqual(
            checks
              .filter(([, kind, key]) => kind === "switchback" && key === path)
              .map(([m]) => m)
              .sort(),
            ["keyboard", "mouse", "touch"],
          );
        }
      assert.deepEqual(sequences, expected);
    }
  }
});

test("Render receipts require a separate increased-contrast frame for each text size", () => {
  const { jobs } = load(readFileSync(".github/workflows/public-50-browser.yml", "utf8"));
  const scripts = Object.values(jobs)
    .flatMap((job) => job.steps ?? [])
    .map((s) => s.run ?? "");
  assert.ok(
    scripts.some(
      (s) =>
        s.includes('page.emulateMedia({contrast:"more"})') &&
        s.includes('matchMedia("(prefers-contrast: more)")') &&
        s.includes("expect.soft(more.violations).toEqual([])"),
    ),
  );
  assert.ok(
    scripts.some((s) => s.includes("frames.filter(f=>!f.contrast)") && s.includes('"more-"+n')),
  );
});

test("Hosted platform receipts require 200 unique cases at the current commit with every frame and media path", async () => {
  const { verifyPlatform } = await import("../../scripts/public-qa/platform-report.mjs");
  const { routes, themes } = await import("../../scripts/public-qa/matrix.mjs");
  const sha = "b".repeat(40);
  const env = {
    MODE: "chromium_standard",
    TARGET: "phone390-100",
    KOVA_PLATFORM: "linux",
    KOVA_BUILD_SHA: sha,
    KOVA_CHANNEL: "msedge",
  };
  const specs = [];
  const attachment = (name, value) => ({
    name,
    contentType: "application/json",
    body: Buffer.from(JSON.stringify(value)).toString("base64"),
  });
  for (const [index, route] of routes.entries())
    for (const theme of themes)
      for (const motion of ["standard", "reduced"]) {
        const title = ["linux", "msedge", env.TARGET, index + 1, route, theme, motion].join(" ");
        const frames = [100, 125, 150, 200].flatMap((percent) =>
          ["normal", "more", "forced"].map((mode) => ({
            percent,
            mode,
            height: 844,
            width: 390,
            max: 210,
            min: 64,
            sha256: "f".repeat(64),
          })),
        );
        const attachments = [attachment("platform-frames", { sha, title, frames })];
        const reduced = motion === "reduced";
        if (route === "/overview")
          attachments.push(
            attachment("overview-media", {
              sha,
              title,
              results: ["touch", "mouse", "keyboard"].map((method) => ({
                method,
                downloads: presets.map((label, i) => ({
                  label,
                  bytes: 500,
                  sha256: String(i).repeat(64),
                  pixels: String(i).repeat(64),
                })),
                playback: {
                  events: ["playing", "pause", "seeked", "playing", "pause", "ended"],
                  duration: 1.92,
                  decoded: 1.92,
                  bytes: 31807,
                  digest: "a".repeat(64),
                },
                replay: {
                  frames: 101,
                  partial: reduced ? 0 : 100,
                  reduced,
                  interrupted: !reduced,
                  length: 123,
                },
              })),
            }),
          );
        specs.push({
          title,
          tests: [
            {
              status: "expected",
              expectedStatus: "passed",
              results: [{ status: "passed", attachments }],
            },
          ],
        });
      }
  const report = {
    errors: [],
    stats: { expected: 200, unexpected: 0, flaky: 0, skipped: 0 },
    suites: [{ specs }],
  };
  verifyPlatform(report, env);
  for (const mutate of [
    (list) => list.pop(),
    (list) => (list[1] = list[0]),
    (list) => (list[0].tests[0].status = "flaky"),
    (list) => list[0].tests[0].results[0].attachments.pop(),
    (list) =>
      list.find((s) => s.title.includes("/overview ")).tests[0].results[0].attachments.pop(),
    (list) => {
      const items = list[0].tests[0].results[0].attachments;
      const row = JSON.parse(Buffer.from(items[0].body, "base64"));
      row.frames.pop();
      items[0] = attachment("platform-frames", row);
    },
  ]) {
    const bad = structuredClone(report);
    mutate(bad.suites[0].specs);
    assert.throws(() => verifyPlatform(bad, env));
  }
  assert.throws(() => verifyPlatform(report, { ...env, KOVA_BUILD_SHA: "a".repeat(40) }));
  assert.throws(() => verifyPlatform(report, { ...env, KOVA_CHANNEL: "chrome" }));
});
