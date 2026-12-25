import assert from "node:assert/strict";
import test from "node:test";
import { checkContrast, interactionContrast } from "../../scripts/public-qa/zoom-contrast.mjs";

function fixture(results) {
  const target = { isConnected: true };
  const axe = {
    version: "4.10.3",
    async run(root, options) {
      assert.equal(root, target);
      assert.deepEqual(options.runOnly.values, ["color-contrast"]);
      return { passes: [], incomplete: [], violations: [], ...results };
    },
  };
  const page = {
    evaluate(fn, arg) {
      const evaluate = Function("window", "document", "arg", "return (" + fn.toString() + ")(arg)");
      return evaluate({ axe }, target, arg);
    },
  };
  return { page, target };
}

test("a low-contrast action fails even alongside passing nodes", async () => {
  const { page, target } = fixture({
    passes: [{ nodes: [{}] }],
    violations: [{ nodes: [{ target: ["a"], failureSummary: "3.65 below 4.5" }] }],
  });
  await assert.rejects(checkContrast(page, "hover", target), /3.65 below 4.5/);
});

test("inconclusive colors remain manual and disconnected targets fail", async () => {
  const { page, target } = fixture({
    incomplete: [{ nodes: [{ target: ["button"] }] }],
  });
  assert.deepEqual(await checkContrast(page, "page"), {
    state: "page",
    passes: 0,
    manual: [["button"]],
    followUp: { nodes: [{ target: ["button"], status: "unavailable" }], additional: [] },
  });
  target.isConnected = false;
  await assert.rejects(checkContrast(page, "focus", target), /Missing contrast target/);
});

test("An increased-contrast failure or lost focus blocks the action and restores the original setting", async () => {
  for (const problem of ["contrast", "focus", "none"]) {
    let more = false;
    const target = { isConnected: true, matches: () => false, querySelectorAll: () => [] };
    const media = (q) => ({ matches: q === "(prefers-contrast: more)" && more });
    const axe = {
      version: "4.10.3",
      run: async () => ({
        passes: [{ nodes: [{}] }],
        incomplete: [],
        violations:
          more && problem === "contrast"
            ? [
                {
                  nodes: [
                    { target: ["button"], failureSummary: "insufficient increased contrast" },
                  ],
                },
              ]
            : [],
      }),
    };
    const page = {
      emulateMedia: async ({ contrast }) => {
        more = contrast === "more";
      },
      evaluate(fn, arg) {
        const call = Function(
          "window",
          "document",
          "matchMedia",
          "arg",
          "return (" + fn.toString() + ")(arg)",
        );
        return call(
          { axe },
          { activeElement: more && problem === "focus" ? null : target },
          media,
          arg,
        );
      },
    };
    const result = interactionContrast(page, "focus", target);
    if (problem === "none") {
      const scan = await result;
      assert.equal(scan.state, "focus");
      assert.deepEqual(scan.more, { state: "focus more", passes: 1, manual: [] });
    } else
      await assert.rejects(
        result,
        problem === "focus" ? /Lost focus/ : /insufficient increased contrast/,
      );
    assert.equal(more, false);
  }
});

test("Zoom requires all 68 settings per page with matching DPR, image, input and contrast results", async () => {
  const { verifyZoomCase } = await import("../../scripts/public-qa/zoom-report.mjs");
  const { nativeZoom, textSizes, selected } = await import("../../scripts/public-qa/matrix.mjs");
  const { artworkFixture, settingFixture } = await import("./public-artwork-fixtures.mjs");
  const { artworkSummary } = await import("../../scripts/public-qa/coverage.mjs");
  const env = {
    KOVA_BUILD_SHA: "f".repeat(40),
    KOVA_NATIVE_ZOOM: "light",
    MODE: "chromium_standard",
    TARGET: "desktop1280-100",
    TEXT_SIZE: "100",
  };
  const config = selected(env);
  const rows = nativeZoom.flatMap((factor) =>
    textSizes.map((percent) => {
      const artwork = artworkFixture("/").map((image) => ({
        ...image,
        dpr: factor,
        densityShortfall: 0.5 * factor > 1.01,
      }));
      return {
        factor,
        percent,
        actual: factor,
        dpr: factor,
        scale: 1,
        font: (16 * percent) / 100,
        width: Math.round(config.width / factor),
        height: Math.round(config.height / factor),
        interaction: settingFixture("/", {
          width: Math.round(config.width / factor),
          height: Math.round(config.height / factor),
          dpr: factor,
          theme: "light",
          motion: "standard",
          mode: "normal",
          percent,
          methods: ["mouse", "keyboard"],
        }),
        mobile: false,
        artwork,
        review: artworkSummary(artwork, "/"),
        contrast: ["page", "keyboard focus"].map((state) => ({ state, passes: 2, manual: [] })),
      };
    }),
  );
  const proof = {
    config,
    mode: "normal",
    sha: env.KOVA_BUILD_SHA,
    route: "/",
    theme: "light",
    rows,
  };
  assert.equal(rows.length, 68);
  verifyZoomCase(proof, "/", env);
  for (const [channel, brand] of [
    ["chrome", "Google Chrome"],
    ["msedge", "Microsoft Edge"],
  ]) {
    const brandedEnv = { ...env, KOVA_ZOOM_CHANNEL: channel };
    const branded = { ...proof, channel, brands: [{ brand, version: "142" }] };
    verifyZoomCase(branded, "/", brandedEnv);
    assert.throws(() => verifyZoomCase(proof, "/", brandedEnv));
    assert.throws(() => verifyZoomCase(branded, "/", env));
    assert.throws(() => verifyZoomCase({ ...branded, brands: [] }, "/", brandedEnv));
    assert.throws(() =>
      verifyZoomCase(
        { ...branded, channel: channel === "chrome" ? "msedge" : "chrome" },
        "/",
        brandedEnv,
      ),
    );
    assert.throws(() =>
      verifyZoomCase(
        {
          ...branded,
          brands: [
            {
              brand: brand === "Google Chrome" ? "Microsoft Edge" : "Google Chrome",
              version: "142",
            },
          ],
        },
        "/",
        brandedEnv,
      ),
    );
  }
  for (const mutate of [
    (p) => p.rows.pop(),
    (p) => (p.rows[0] = p.rows[1]),
    (p) => p.rows[0].contrast.pop(),
    (p) => delete p.rows[1].interaction,
    (p) => (p.rows[2].interaction = p.rows[3].interaction),
    (p) => p.rows[0].interaction.inputs.pop(),
    (p) => (p.rows[0].interaction.samples[1].dpr = 1),
    (p) => (p.rows[1].interaction.samples[0].reduced = true),
    (p) => (p.rows[1].interaction.inputs[1].header = "menu"),
    (p) => p.rows[3].interaction.inputs[0].links.pop(),
    (p) => p.rows[0].artwork.pop(),
    (p) => (p.rows[0].artwork[0].dpr = 0.4),
    (p) => (p.rows[0].width += 10),
    (p) => (p.rows[0].font += 2),
    (p) => (p.rows[0].actual = 1),
    (p) => (p.sha = "0".repeat(40)),
    (p) => (p.theme = "dark"),
  ]) {
    const bad = structuredClone(proof);
    mutate(bad);
    assert.throws(() => verifyZoomCase(bad, "/", env));
  }
});

test("Firefox zoom requires the requested tab factor, measured Gecko layout, and active contrast for all 84 settings", async () => {
  const { verifyZoomCase } = await import("../../scripts/public-qa/zoom-report.mjs");
  const { zoomPlan, layoutScale } = await import("../../scripts/public-qa/zoom-plan.mjs");
  const { textSizes } = await import("../../scripts/public-qa/matrix.mjs");
  const { settingFixture } = await import("./public-artwork-fixtures.mjs");
  const env = {
    KOVA_BUILD_SHA: "a".repeat(40),
    KOVA_NATIVE_ZOOM: "dark",
    KOVA_ZOOM_PREFERENCE: "more",
    MODE: "firefox_reduced",
    TARGET: "desktop1280-100",
    TEXT_SIZE: "100",
  };
  const { config, mode, factors } = zoomPlan(env);
  assert.equal(layoutScale("firefox", 1.7), 60 / 35);
  assert.equal(layoutScale("chromium", 1.1), 1.1);
  const rows = factors.flatMap((factor) =>
    textSizes.map((percent) => {
      const dpr = layoutScale("firefox", factor);
      const width = Math.round(1280 / dpr),
        height = Math.round(800 / dpr);
      const interaction = settingFixture("/", {
        width,
        height,
        dpr,
        theme: "dark",
        motion: "reduced",
        mode: "more",
        percent,
        methods: ["mouse", "keyboard"],
      });
      return {
        factor,
        percent,
        actual: factor,
        dpr,
        scale: 1,
        font: (16 * percent) / 100,
        width,
        height,
        interaction,
        mobile: false,
        artwork: interaction.images,
        review: interaction.review,
        contrast: ["page", "keyboard focus"].map((state) => ({ state, passes: 2, manual: [] })),
      };
    }),
  );
  const proof = { config, mode, sha: env.KOVA_BUILD_SHA, route: "/", theme: "dark", rows };
  assert.equal(rows.length, 84);
  verifyZoomCase(proof, "/", env);
  for (const mutate of [
    (p) => p.rows.shift(),
    (p) => (p.rows.find((row) => row.factor === 1.7).actual = 60 / 35),
    (p) => (p.rows.find((row) => row.factor === 1.7).dpr = 1.7),
    (p) => (p.rows[0].interaction.samples[0].more = false),
    (p) => (p.rows.at(-1).interaction.inputs[0].skip.visible = false),
    (p) => delete p.rows.at(-1).interaction.inputs[1].skip,
    (p) => (p.rows[11].interaction.inputs[0].skip.position = "static"),
    (p) => (p.mode = "normal"),
    (p) => (p.config.browserName = "chromium"),
  ]) {
    const altered = structuredClone(proof);
    mutate(altered);
    assert.throws(() => verifyZoomCase(altered, "/", env));
  }
  for (const change of [
    { TARGET: "phone390-100" },
    { TARGET: "desktop1280-200" },
    { MODE: "webkit_reduced" },
    { MODE: "forced_reduced" },
    { KOVA_ZOOM_PREFERENCE: "unsupported" },
    { TEXT_SIZE: "125" },
  ])
    assert.throws(() => zoomPlan({ ...env, ...change }), /Invalid native zoom/);
});
