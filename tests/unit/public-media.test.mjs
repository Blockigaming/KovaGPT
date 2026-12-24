import { settingFixture, traceFixture } from "./public-artwork-fixtures.mjs";
import { artworkFixture } from "./public-artwork-fixtures.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import { assetPath, compareDownload, presets } from "../../scripts/public-qa/browser-media.mjs";
import {
  brandedConfigurations,
  verifyBrand,
  verifyMedia,
} from "../../scripts/public-qa/coverage.mjs";
import {
  requiredScenarios,
  switchbacks,
  extendSwitchback,
  groups,
} from "../../scripts/public-qa/paths.mjs";
import { sharedOutputs, expectedOutput } from "../../scripts/public-qa/group-output.mjs";
import {
  pointers,
  allConfigurations,
  targets,
  pinchGroups,
  textSizes,
} from "../../scripts/public-qa/matrix.mjs";

test("Branded forced colors require every ordinary target, pinch, motion and font scale", () => {
  const { jobs } = load(readFileSync(".github/workflows/public-50-browser.yml", "utf8"));
  const job = jobs["branded-forced"];
  assert.equal(job.uses, "./.github/workflows/public-50-interactions.yml");
  assert.equal(job.needs, "interaction-build");
  assert.ok(jobs["interaction-coverage"].needs.includes("branded-forced"));
  assert.equal(job.strategy["fail-fast"], false);
  const { channel, motion, group } = job.strategy.matrix;
  assert.deepEqual(channel, ["chrome", "msedge"]);
  assert.deepEqual(motion, ["standard", "reduced"]);
  assert.deepEqual(group, ["targets", "pinch_a", "pinch_b"]);
  assert.deepEqual(job.with, {
    chrome: "${{ matrix.channel == 'chrome' }}",
    edge: "${{ matrix.channel == 'msedge' }}",
    mode: "forced_${{ matrix.motion }}",
    targets: "${{ needs.interaction-build.outputs[matrix.group] }}",
  });
  const configs = allConfigurations();
  const full = brandedConfigurations(configs);
  assert.equal(full.length, 1728);
  const keys = full.filter((c) => c.forced).map((c) => c.key);
  const plan = motion.flatMap((m) =>
    group.flatMap((g) =>
      ({ targets, ...pinchGroups })[g].flatMap((t) =>
        textSizes.map((size) => "forced_" + m + "-" + t + "-" + size),
      ),
    ),
  );
  assert.deepEqual(keys.sort(), plan.sort());
  assert.throws(() => brandedConfigurations(configs.filter((c) => c.key !== keys[0])));
  const dup = configs.find((c) => c.key === keys[1]);
  assert.throws(() => brandedConfigurations(configs.map((c) => (c.key === keys[0] ? dup : c))));
});

test("All four matrices preserve their early reports until reconciliation", () => {
  const { jobs } = load(readFileSync(".github/workflows/public-50-interactions.yml", "utf8"));
  assert.deepEqual(jobs.interactive.needs, ["part1", "part2", "part3", "part4"]);
  for (const name of jobs.interactive.needs) {
    const upload = jobs[name].steps.find((step) => step.with?.name?.startsWith("shard-"));
    assert.ok(upload.with["retention-days"] >= 35);
    assert.equal(upload.with["if-no-files-found"], "error");
  }
});

test("Ordered paths include nested examples, directory filters, both plan states and both Library selectors", () => {
  const expected = {
    "/overview": [".public-example-options", ".overview-demo-tabs", ".overview-image-options"],
    "/features": [".feature-story-tabs", ".feature-category-rail"],
    "/pricing": [".pricing-plan-switch"],
    "/pricing#compare-plans": [".pricing-plan-switch"],
    "/use-cases": [".filters", ".demo .tabs"],
    "/resources/faq": [".kova-faq-cats"],
    "/features/library": [".library-layout", ".library-filters"],
  };
  for (const [route, selectors] of Object.entries(expected))
    assert.deepEqual(
      groups[route].filter(([key]) => sharedOutputs.has(key)).map(([key]) => key),
      selectors,
    );
  for (const [route, lists] of Object.entries(groups)) {
    for (const [selector, names] of lists) {
      names.forEach((name, i) => {
        const expected = expectedOutput(route, selector, i, name);
        assert.equal(expected.label, name);
        if (route.startsWith("/connections/")) assert.equal(expected.examples.length, 3);
      });
    }
  }
  assert.throws(() => expectedOutput("/features", ".unknown", 0, "All"));
  assert.throws(() => expectedOutput("/connections/github", "main [role=group]", 0, "Wrong"));
  const sizes = Object.values(groups)
    .flat()
    .map(([, names]) => names.length);
  assert.equal(sizes.length, 39);
  for (const [power, min] of [
    [1, 141],
    [2, 579],
    [3, 2721],
  ])
    assert.equal(
      sizes.reduce((total, n) => total + n ** power, 0),
      min,
    );
  assert.equal(
    sizes.reduce((total, n) => total + switchbacks(n).length, 0),
    438,
  );
});

test("An engine receipt or the opposite branded browser cannot satisfy a branded job", () => {
  const engine = { brand: "Chromium", version: "140" };
  const chrome = { brand: "Google Chrome", version: "140" };
  const edge = { brand: "Microsoft Edge", version: "140" };
  for (const [channel, expected, other] of [
    ["chrome", chrome, edge],
    ["msedge", edge, chrome],
  ]) {
    verifyBrand(channel, [engine, expected]);
    for (const invalid of [
      undefined,
      [engine],
      [other],
      [expected, other],
      [{ ...expected, version: "" }],
    ])
      assert.throws(() => verifyBrand(channel, invalid));
  }
});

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
    replay: {
      frames: 101,
      partial: 100,
      reduced: false,
      interrupted: true,
      length: 123,
      feedback: false,
      drift: 0,
    },
  };
  verifyMedia(fixture, "standard");
  assert.throws(() => verifyMedia(fixture, "reduced"));
  for (const mutate of [
    (x) => x.downloads.pop(),
    (x) => x.downloads.reverse(),
    (x) => (x.downloads[1].pixels = x.downloads[0].pixels),
    // WebKit can defer a seek-to-zero at EOF into the next play.
    (x) =>
      (x.playback.events = ["playing", "seeked", "pause", "playing", "seeked", "pause", "ended"]),
    (x) => x.playback.events.splice(4, 0, "seeked"),
    (x) => x.playback.events.splice(2, 1),
    (x) => x.playback.events.splice(1, 1),
    (x) => x.playback.events.pop(),
    (x) => (x.playback.digest = "wrong"),
    (x) => (x.replay.partial = 0),
    (x) => (x.replay.drift = 10),
    (x) => (x.replay.drift = undefined),
    (x) => (x.replay.interrupted = false),
  ]) {
    const bad = structuredClone(fixture);
    mutate(bad);
    assert.throws(() => verifyMedia(bad, "standard"));
  }
  const reduced = structuredClone(fixture);
  Object.assign(reduced.replay, { frames: 3, partial: 0, reduced: true, interrupted: false });
  assert.throws(() => verifyMedia(reduced, "reduced"));
  reduced.replay.feedback = true;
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
            interaction: settingFixture(route, {
              width: 390,
              height: 844,
              dpr: 2,
              theme,
              motion,
              mode,
              percent,
              methods: ["touch", "mouse", "keyboard"],
            }),
            height: 844,
            width: 390,
            max: 210,
            min: 64,
            sha256: "f".repeat(64),
          })),
        );
        const attachments = [
          attachment("platform-frames", {
            sha,
            title,
            base: 16,
            frames,
            brands: [{ brand: "Microsoft Edge", version: "140" }],
          }),
        ];
        const images = artworkFixture(route);
        const choices = (groups[route] ?? []).flatMap(([selector, names]) =>
          ["touch", "mouse", "keyboard"].flatMap((method) =>
            names.map((label) => ({ selector, method, label, trace: traceFixture(method) })),
          ),
        );
        attachments.push(
          attachment("platform-choices", {
            sha,
            title,
            images,
            choices,
            review: { checked: images.length, shortfalls: [] },
          }),
        );
        const reduced = motion === "reduced";
        if (route === "/features") {
          const layouts = [
            { width: 390, height: 844 },
            { width: 767, height: 940 },
            { width: 768, height: 940 },
          ].map((viewport) => ({ viewport, images, review: { checked: 3, shortfalls: [] } }));
          attachments.push(attachment("features-artwork", { sha, title, layouts }));
        }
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
                  feedback: reduced,
                  drift: 0,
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
    ...[
      (proof) => delete proof.interaction,
      (proof) => proof.interaction.choices.pop(),
      (proof) => (proof.interaction.choices[0].trace.clicked = false),
      (proof) => (proof.interaction.choices[0].trace.source = "unknown"),
      (proof) => proof.interaction.choices[0].trace.frames.pop(),
      (proof) => (proof.interaction.choices[0].trace.frames[1][0] = 10),
      (proof) => (proof.interaction.choices[0].trace.frames[1][3] = false),
      (proof) => (proof.interaction.choices[0].trace.frames[1][4] = 12),
      (proof) => proof.interaction.inputs[0].secondary.pop(),
      (proof) => (proof.interaction.choices[0] = proof.interaction.choices[1]),
      (proof) => (proof.interaction.samples[0].font = 16),
      (proof) => (proof.interaction.samples[1].forced = false),
      (proof) => proof.interaction.inputs.pop(),
      (proof) => proof.interaction.inputs[0].links.pop(),
      (proof) => (proof.interaction.inputs[1].links[0].trusted = false),
      (proof) => proof.interaction.images.pop(),
    ].map((change) => (list) => {
      const items = list.find((s) => s.title.includes(" /features ")).tests[0].results[0]
        .attachments;
      const row = JSON.parse(Buffer.from(items[0].body, "base64"));
      change(row.frames.at(-1));
      items[0] = attachment("platform-frames", row);
    }),
    ...[
      (proof) => proof.choices.pop(),
      (proof) => (proof.choices[0] = proof.choices[1]),
      (proof) => (proof.choices[0].method = "unknown"),
      (proof) => (proof.sha = "0".repeat(40)),
      (proof) => proof.images.pop(),
      (proof) => (proof.review.checked = 0),
    ].map((change) => (list) => {
      const items = list.find((s) => s.title.includes(" /features ")).tests[0].results[0]
        .attachments;
      const proof = JSON.parse(Buffer.from(items[1].body, "base64"));
      change(proof);
      items[1] = attachment("platform-choices", proof);
    }),
    (list) => list.pop(),
    (list) => (list[1] = list[0]),
    (list) => (list[0].tests[0].status = "flaky"),
    (list) => list[0].tests[0].results[0].attachments.pop(),
    (list) =>
      list.find((s) => s.title.includes("/overview ")).tests[0].results[0].attachments.pop(),
    (list) =>
      list.find((s) => s.title.includes(" /features ")).tests[0].results[0].attachments.pop(),
    (list) => {
      const items = list.find((s) => s.title.includes(" /features ")).tests[0].results[0]
        .attachments;
      const row = JSON.parse(Buffer.from(items[2].body, "base64"));
      row.layouts[1].viewport.width = 768;
      items[2] = attachment("features-artwork", row);
    },
    (list) => {
      const items = list[0].tests[0].results[0].attachments;
      const row = JSON.parse(Buffer.from(items[0].body, "base64"));
      row.brands = [{ brand: "Chromium", version: "140" }];
      items[0] = attachment("platform-frames", row);
    },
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

test("Use Cases checks the two-column limit and every filtered card", async () => {
  const { groupOutput } = await import("../../scripts/public-qa/group-output.mjs");
  const verify = Function(
    "document",
    "matchMedia",
    "getComputedStyle",
    "args",
    "return (" + groupOutput.toString() + ")(args)",
  );
  const check = (width, count, label = "All", wrong = false) => {
    const status = label === "All" ? "Showing " + count + " of 18 use cases" : count + " use cases";
    const nodes = (text) => ({ getClientRects: () => [{}], closest: () => null, innerText: text });
    const doc = {
      querySelectorAll: (selector) =>
        selector.includes("role=status")
          ? [nodes(status)]
          : Array.from({ length: count }, (_, i) => nodes(wrong && i === 1 ? "Other" : label)),
    };
    return verify(
      doc,
      (q) => {
        assert.equal(q, "(min-width: 768px) and (max-width: 1023px)");
        return { matches: width >= 768 && width <= 1023 };
      },
      () => ({ visibility: "visible" }),
      { selector: ".filters", label, index: label === "All" ? 0 : 1 },
    );
  };
  for (const width of [767, 768, 820, 1023, 1024]) {
    const count = width >= 768 && width <= 1023 ? 8 : 9;
    assert.equal(check(width, count), true);
    assert.equal(check(width, 17 - count), false);
    assert.equal(check(width, 6, "Work"), true);
    assert.equal(check(width, 6, "Work", true), false);
  }
});

test("Every distinct pair alternates in both directions for five and six actual selections", async () => {
  const config = allConfigurations()[0];
  let extra = 0;
  for (const [route, sets] of Object.entries(groups)) {
    const required = pointers
      .flatMap((input) => requiredScenarios(route, config, input))
      .filter(([, kind]) => kind === "alternation");
    const scheduled = [];
    for (const [selector, names] of sets) {
      const seen = new Set();
      for (const path of switchbacks(names.length)) {
        const activations = [...path];
        const trace = await extendSwitchback(path, async (index) => {
          activations.push(index);
          extra++;
        });
        if (!trace) {
          assert.equal(activations.length, 4);
          continue;
        }
        assert.equal(activations.length, 9);
        assert.deepEqual(trace, activations.slice(2));
        for (const start of [0, 1]) {
          const [a, b] = trace.slice(start);
          assert.notEqual(a, b);
          assert.deepEqual(trace.slice(start, start + 6), [a, b, a, b, a, b]);
          seen.add(a + "-" + b);
          for (const count of [5, 6]) {
            const key = JSON.stringify([
              selector,
              ...trace.slice(start, start + count).map((i) => names[i]),
            ]);
            for (const method of ["mouse", "keyboard", "touch"])
              scheduled.push([method, "alternation", key]);
          }
        }
      }
      assert.equal(seen.size, names.length * (names.length - 1));
    }
    assert.deepEqual(scheduled.map(JSON.stringify).sort(), required.map(JSON.stringify).sort());
  }
  assert.equal(extra, 1095);
  let steps = 0;
  await assert.rejects(
    extendSwitchback([0, 1, 1, 0], async () => {
      if (++steps === 3) throw Error("wrong output");
    }),
    /wrong output/,
  );
  assert.equal(steps, 3);
});
