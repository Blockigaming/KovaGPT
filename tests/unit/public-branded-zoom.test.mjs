import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import { nativeZoom, routes, textSizes } from "../../scripts/public-qa/matrix.mjs";
import { stepZoom, workerDisplay } from "../../scripts/public-qa/branded-zoom.mjs";
import { zoomPlan } from "../../scripts/public-qa/zoom-plan.mjs";

test("each branded zoom worker must have its own hosted virtual display", () => {
  const env = {
    GITHUB_ACTIONS: "true",
    KOVA_ZOOM_RUNNER: "github-hosted",
    KOVA_ZOOM_DISPLAYS: ":0,:2",
  };
  assert.equal(workerDisplay(0, env), ":0");
  assert.equal(workerDisplay(1, env), ":2");
  assert.throws(() => workerDisplay(2, env));
  for (const change of [
    { GITHUB_ACTIONS: "false" },
    { KOVA_ZOOM_RUNNER: "self-hosted" },
    { KOVA_ZOOM_DISPLAYS: ":1,:1" },
    { KOVA_ZOOM_DISPLAYS: ":1,host:0" },
    { KOVA_ZOOM_DISPLAYS: undefined },
  ])
    assert.throws(() => workerDisplay(0, { ...env, ...change }));
});

test("browser keys reach every preset in order and reject missing or stuck zoom", async () => {
  const presets = [...nativeZoom, 1.2].sort((a, b) => a - b);
  let current = 1;
  const seen = [];
  for (const factor of nativeZoom) {
    current = await stepZoom(factor, current, async (key, at) => {
      seen.push(key);
      return presets[presets.indexOf(at) + (key === "ctrl+minus" ? -1 : 1)];
    });
    assert.equal(current, factor);
  }
  assert.deepEqual(seen, [...Array(7).fill("ctrl+minus"), ...Array(17).fill("ctrl+equal")]);
  for (const invalid of [0.9, 1, 1.25, NaN, undefined])
    await assert.rejects(stepZoom(1.1, 1, async () => invalid));
  await assert.rejects(stepZoom(0.9, 1, async () => 0.8));
  await assert.rejects(stepZoom(1.01, 1, async () => 1.01));
});

test("Chrome and Edge independently require the complete Chromium desktop zoom sweep and proof", () => {
  const { jobs } = load(readFileSync(".github/workflows/public-50-browser.yml", "utf8"));
  const branded = jobs["branded-zoom"];
  const native = jobs["native-zoom"].strategy.matrix;
  const matrix = branded.strategy.matrix;
  assert.ok(jobs["interaction-coverage"].needs.includes("branded-zoom"));
  assert.equal(branded.needs, "interaction-build");
  assert.equal(branded.strategy["fail-fast"], false);
  assert.equal(branded.env.KOVA_ZOOM_CHANNEL, "${{ matrix.channel }}");
  assert.equal(
    branded.steps.find((s) => s.run?.includes("node scripts/public-qa/zoom-report.mjs")).env
      .KOVA_ZOOM_RUNNER,
    "${{ runner.environment }}",
  );
  assert.ok(branded.steps.some((s) => s.with?.name?.includes("zoom-${{ matrix.channel }}")));
  assert.deepEqual(matrix, {
    ...native,
    mode: native.mode.filter((m) => !m.startsWith("firefox")),
    channel: ["chrome", "msedge"],
  });
  const cases = new Set();
  for (const channel of matrix.channel)
    for (const profile of matrix.profile)
      for (const theme of matrix.theme)
        for (const mode of matrix.mode)
          for (const preference of matrix.preference) {
            if (matrix.exclude.some((r) => r.mode === mode && r.preference === preference))
              continue;
            const env = {
              KOVA_ZOOM_CHANNEL: channel,
              KOVA_NATIVE_ZOOM: theme,
              MODE: mode,
              TARGET: profile + "-100",
              TEXT_SIZE: "100",
              KOVA_ZOOM_PREFERENCE: preference,
            };
            assert.deepEqual(zoomPlan(env).factors, nativeZoom);
            cases.add(JSON.stringify(env));
            assert.throws(() => zoomPlan({ ...env, KOVA_ZOOM_CHANNEL: "chromium" }));
            assert.throws(() => zoomPlan({ ...env, MODE: "firefox_standard" }));
          }
  assert.equal(cases.size, 96);
  assert.equal(cases.size * routes.length * textSizes.length * nativeZoom.length, 326400);
});
