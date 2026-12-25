import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { load } from "js-yaml";
import { routes, textSizes } from "../../scripts/public-qa/matrix.mjs";
import { layoutScale, verifyZoomDesktop, zoomPlan } from "../../scripts/public-qa/zoom-plan.mjs";
import { verifyZoomCase } from "../../scripts/public-qa/zoom-report.mjs";
import { artworkSummary } from "../../scripts/public-qa/coverage.mjs";
import { artworkFixture, settingFixture } from "./public-artwork-fixtures.mjs";

test("Windows and macOS repeat the entire Linux tab-zoom matrix with independent evidence", () => {
  const { jobs } = load(readFileSync(".github/workflows/public-50-browser.yml", "utf8"));
  const desktop = jobs["desktop-zoom"];
  assert.ok(jobs["interaction-coverage"].needs.includes("desktop-zoom"));
  assert.equal(desktop.needs, "interaction-build");
  assert.equal(desktop["runs-on"], "${{ matrix.host.os }}");
  assert.equal(desktop.strategy["fail-fast"], false);
  const { host, ...matrix } = desktop.strategy.matrix;
  assert.deepEqual(host, [
    { os: "macos-15", system: "darwin" },
    { os: "windows-2025", system: "win32" },
  ]);
  assert.deepEqual(matrix, jobs["native-zoom"].strategy.matrix);
  assert.equal(desktop.env.KOVA_ZOOM_SYSTEM, "${{ matrix.host.system }}");
  assert.ok(desktop.steps.some((s) => s.run?.includes("node scripts/public-qa/zoom-report.mjs")));
  assert.ok(desktop.steps.some((s) => s.with?.name?.includes("zoom-${{ matrix.host.system }}-")));
  const cases = new Set();
  let settings = 0;
  for (const { system } of host)
    for (const profile of matrix.profile)
      for (const theme of matrix.theme)
        for (const mode of matrix.mode)
          for (const preference of matrix.preference) {
            if (matrix.exclude.some((x) => x.mode === mode && x.preference === preference))
              continue;
            const env = {
              KOVA_ZOOM_SYSTEM: system,
              MODE: mode,
              TARGET: profile + "-100",
              KOVA_NATIVE_ZOOM: theme,
              KOVA_ZOOM_PREFERENCE: preference,
              TEXT_SIZE: "100",
            };
            const { factors } = zoomPlan(env);
            settings += factors.length * textSizes.length * routes.length;
            cases.add(JSON.stringify(env));
            assert.throws(() => zoomPlan({ ...env, KOVA_ZOOM_SYSTEM: "macOS" }));
            assert.throws(() => zoomPlan({ ...env, KOVA_ZOOM_CHANNEL: "chrome" }));
          }
  assert.equal(cases.size, 160);
  assert.equal(settings, 595200);
});

test("Desktop proof requires the real host, browser platform, starting density and every text size", () => {
  for (const [system, runner, platform, initialDpr] of [
    ["darwin", "macOS", "MacIntel", 2],
    ["win32", "Windows", "Win32", 1],
  ]) {
    const env = {
      KOVA_ZOOM_SYSTEM: system,
      KOVA_BUILD_SHA: "c".repeat(40),
      MODE: "chromium_standard",
      TARGET: "desktop1280-100",
      KOVA_NATIVE_ZOOM: "light",
      TEXT_SIZE: "100",
    };
    const { config, mode, factors } = zoomPlan(env);
    const host = { system, runner, platform, initialDpr };
    const rows = factors.flatMap((factor) =>
      textSizes.map((percent) => {
        const dpr = initialDpr * factor,
          width = Math.round(config.width / factor),
          height = Math.round(config.height / factor);
        const artwork = artworkFixture("/").map((image) => ({
          ...image,
          dpr,
          densityShortfall: image.scale * dpr > 1.01,
        }));
        return {
          factor,
          actual: factor,
          percent,
          width,
          height,
          dpr,
          scale: 1,
          font: (16 * percent) / 100,
          mobile: false,
          artwork,
          review: artworkSummary(artwork, "/"),
          contrast: ["page", "keyboard focus"].map((state) => ({ state, passes: 1, manual: [] })),
          interaction: settingFixture("/", {
            width,
            height,
            dpr,
            theme: "light",
            motion: "standard",
            mode,
            percent,
            methods: ["mouse", "keyboard"],
          }),
        };
      }),
    );
    const proof = { host, config, mode, sha: env.KOVA_BUILD_SHA, route: "/", theme: "light", rows };
    verifyZoomCase(proof, "/", env);
    for (const change of [
      { host: undefined },
      { host: { ...host, runner: "Linux" } },
      { host: { ...host, system: "linux" } },
      { host: { ...host, platform: "Linux x86_64" } },
      { host: { ...host, initialDpr: 1.25 } },
      { rows: rows.slice(1) },
    ])
      assert.throws(() => verifyZoomCase({ ...proof, ...change }, "/", env));
  }
  assert.throws(() => verifyZoomDesktop(undefined, {}, 2));
  assert.equal(layoutScale("firefox", 1.7, 2), 30 / 18);
  assert.equal(layoutScale("firefox", 2.4, 2), 30 / 12);
  assert.equal(layoutScale("firefox", 0.8, 2), 30 / 38);
});
