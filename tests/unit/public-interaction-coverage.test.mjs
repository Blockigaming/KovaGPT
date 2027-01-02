import { firefoxZoom, zoomPlan } from "../../scripts/public-qa/zoom-plan.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { load } from "js-yaml";
import {
  mainTargets,
  modelArticles,
  requiredScenarios,
  transitions,
  triples,
  groups,
} from "../../scripts/public-qa/paths.mjs";
import { connectorExamples } from "../../scripts/public-qa/examples.mjs";
import { verifyHandoff } from "../../scripts/public-qa/handoffs.mjs";
import {
  allConfigurations,
  configuration,
  modes,
  profiles,
  routes,
  targets,
  pinchGroups,
  textSizes,
  nativeZoom,
  themes,
  pointers,
  methodsFor,
  primaryPointer,
  register,
  manualPath,
} from "../../scripts/public-qa/matrix.mjs";
import {
  verifyKeys,
  verifyPaths,
  contrastEvidence,
  verifyPage,
  verifyHelpPagination,
  verifyDestinations,
  verifyReceipt,
  verifyPlaywright,
} from "../../scripts/public-qa/coverage.mjs";

const read = (file) => readFileSync(file, "utf8");
const configs = allConfigurations();
const sha = "1".repeat(40);
const config = configs[0];

test("Every numbered approval has an exact route and both themes", () => {
  const lines = read("docs/public-page-approvals.md").split(/\r?\n/);
  const entries = lines.filter((line) => /^\| 0(?:[0-4]\d|50)\s/.test(line));
  assert.equal(entries.length, 50);
  for (const [i, line] of entries.entries()) {
    assert.equal(Number(line.split("|")[1].trim().slice(0, 3)), i + 1);
    const route = i < 25 ? line.split("|")[2].trim() : line.split("\x60")[1];
    assert.equal(routes[i], route + (i === 12 ? "#compare-plans" : ""));
  }
  assert.deepEqual(themes, ["light", "dark"]);
  assert.equal(new Set(routes).size, 50);
});

test("All hosted frames and native zoom levels require input, page links and visible selection outcomes", async () => {
  const { pageLinks } = await import("../../scripts/public-qa/setting-proof.mjs");
  const { expectedSecondary } = await import("../../scripts/public-qa/secondary-controls.mjs");
  const jobs = load(read(".github/workflows/public-50-browser.yml")).jobs;
  const hosts = jobs["platform-review"].strategy.matrix.host;
  const zoom = jobs["native-zoom"].strategy.matrix;
  const selections = routes.flatMap((route) => (groups[route] ?? []).flatMap(([, names]) => names));
  assert.equal(selections.length, 141);
  assert.equal(routes.flatMap(pageLinks).length, 150);
  assert.equal(routes.flatMap((route) => expectedSecondary(route, 390)).length, 36);
  assert.deepEqual(expectedSecondary("/use-cases", 820), [18, 8]);
  assert.deepEqual(expectedSecondary("/use-cases", 1024), [18, 9]);
  assert.deepEqual(
    expectedSecondary("/changelog", 390),
    [2, 1, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
  );
  assert.deepEqual(expectedSecondary("/features", 390), [2, 3, 4, 3, 2, 1]);
  assert.deepEqual(expectedSecondary("/getting-started", 390), [2, 3, 4, 5, 6, 5, 4, 3, 2, 1]);
  for (const part of ["platform", "zoom"]) {
    const job = jobs[part === "zoom" ? "native-zoom" : "platform-review"];
    assert.ok(
      job.steps.some((step) =>
        step.run?.includes("node scripts/public-qa/" + part + "-report.mjs"),
      ),
    );
    const runner = read("tests/e2e/public-" + part + "-audit.mjs");
    const loop = runner.indexOf(
      part === "zoom" ? "for (const percent of textSizes)" : "for (const mode of browserName",
    );
    const interact = runner.indexOf("await exerciseSetting(");
    const record = runner.indexOf(part === "zoom" ? "rows.push(" : "frames.push(");
    assert.ok(loop > 0 && loop < interact && interact < record);
  }
  let frames = 0,
    activations = 0;
  for (const host of hosts)
    for (const profile of Object.keys(profiles)) {
      const { touch } = configuration(host.engine + "_standard", profile + "-100", 100);
      const variants = (host.engine === "chromium" ? 3 : 2) * textSizes.length * themes.length * 2;
      frames += variants * routes.length;
      activations += variants * (touch ? 3 : 2) * selections.length;
    }
  assert.equal(frames, 532800);
  assert.equal(activations, 4173600);
  const counts = { chromium: 0, firefox: 0 };
  const cases = new Set();
  for (const profile of zoom.profile)
    for (const theme of zoom.theme)
      for (const mode of zoom.mode)
        for (const preference of zoom.preference) {
          if (zoom.exclude.some((row) => row.mode === mode && row.preference === preference))
            continue;
          const plan = zoomPlan({
            MODE: mode,
            TARGET: profile + "-100",
            TEXT_SIZE: "100",
            KOVA_NATIVE_ZOOM: theme,
            KOVA_ZOOM_PREFERENCE: preference,
          });
          const key = [profile, theme, plan.config.browserName, plan.config.motion, plan.mode].join(
            " ",
          );
          assert.ok(!cases.has(key));
          cases.add(key);
          counts[plan.config.browserName] += plan.factors.length * textSizes.length;
        }
  assert.equal(cases.size, 80);
  assert.equal(counts.chromium * routes.length, 163200);
  assert.equal(counts.firefox * routes.length, 134400);
  assert.equal((counts.chromium + counts.firefox) * 2 * selections.length, 1678464);
});

test("The actual workflows schedule the full independent product and gate every mode", () => {
  const main = load(read(".github/workflows/public-50-browser.yml")).jobs;
  const jobs = load(read(".github/workflows/public-50-interactions.yml")).jobs;
  const called = jobs.interactive;
  const gate = main["interaction-coverage"];
  const checkout = gate.steps.find((step) => step.uses?.startsWith("actions/checkout@"));
  const files = checkout.with["sparse-checkout"].trim().split("\n");
  for (const path of [
    "docs/public-destination-review.md",
    "scripts/public-qa",
    "src/lib/public-website-footer.mjs",
  ])
    assert.ok(files.includes(path), "The final verifier requires " + path);
  assert.deepEqual(textSizes, [100, 125, 150, 200]);
  assert.deepEqual(Object.keys(called.strategy.matrix), ["target"]);
  assert.deepEqual(called.needs, ["part1", "part2", "part3", "part4"]);
  for (const [index, name] of called.needs.entries()) {
    const shard = jobs[name];
    assert.deepEqual(shard.strategy.matrix, {
      part: [index + 1],
      target: called.strategy.matrix.target,
      text: textSizes,
    });
    assert.equal(shard.strategy["fail-fast"], false);
    assert.equal(shard.env.TEXT_SIZE, "${{ matrix.text }}");
    assert.ok(shard.steps.some((step) => step.run?.includes('--shard="${{ matrix.part }}/4"')));
  }
  assert.equal(called.strategy["fail-fast"], false);
  assert.match(called.strategy.matrix.target, /fromJSON\(inputs.targets\)/);
  assert.equal(Object.keys(profiles).length, 18);
  assert.equal(targets.length, 38);
  assert.equal(modes.length, 8);
  assert.equal(configs.length, 2336);
  assert.deepEqual(pointers, ["mouse", "touch"]);
  for (const config of configs) {
    assert.deepEqual(pointers.flatMap((i) => methodsFor(config, i)).sort(), [
      "keyboard",
      "mouse",
      "touch",
    ]);
    assert.equal(primaryPointer(config), config.touch ? "touch" : "mouse");
  }
  assert.equal(called.strategy["max-parallel"], 1);
  const groups = Object.values(pinchGroups);
  assert.deepEqual(
    groups.map((g) => g.length),
    [35, 35],
  );
  const touchOnly = Object.keys(profiles).filter((name) => !name.startsWith("desktop"));
  assert.deepEqual(
    groups.flat().sort(),
    touchOnly.flatMap((name) => [125, 150, 200, 300, 400].map((z) => name + "-" + z)).sort(),
  );
  assert.ok(targets.length * textSizes.length <= 256);
  const expected = [];
  for (const engine of ["chromium", "firefox", "webkit", "forced"])
    for (const motion of ["standard", "reduced"]) {
      const mode = engine + "_" + motion;
      assert.equal(main[mode].uses, "./.github/workflows/public-50-interactions.yml");
      assert.equal(main[mode].with.mode, mode);
      assert.ok(gate.needs.includes(mode));
      const mobileZoom = engine === "chromium" || engine === "forced";
      for (const key of ["targets", ...(mobileZoom ? ["pinch_a", "pinch_b"] : [])]) {
        const job = key === "targets" ? mode : mode + "_" + key;
        assert.equal(main[job].uses, main[mode].uses);
        assert.equal(main[job].with.mode, mode);
        assert.equal(main[job].with.targets, "${{ needs.interaction-build.outputs." + key + " }}");
        assert.ok(gate.needs.includes(job));
      }
      for (const [profile, [w, h]] of Object.entries(profiles)) {
        const desktop = profile.startsWith("desktop");
        for (const zoom of desktop || mobileZoom ? [100, 125, 150, 200, 300, 400] : [100])
          for (const text of [100, 125, 150, 200]) {
            const row = configuration(mode, profile + "-" + zoom, text);
            assert.equal(row.width, desktop ? Math.floor((w * 100) / zoom) : w);
            assert.equal(row.pinch, desktop ? 100 : zoom);
            assert.equal(row.height, desktop ? Math.floor((h * 100) / zoom) : h);
            assert.equal(row.touch, !desktop);
            assert.equal(row.forced, engine === "forced");
            assert.equal(row.motion, motion);
            assert.equal(row.browserName, engine === "forced" ? "chromium" : engine);
            assert.equal(row.iphone, engine === "webkit" && /^(phone|wide)/.test(profile));
            expected.push("controls-" + mode + "-" + profile + "-" + zoom + "-" + text);
          }
      }
    }
  verifyKeys(expected);
  assert.throws(() => verifyKeys(expected.slice(1)));
  assert.throws(() => verifyKeys([...expected.slice(1), expected[1]]));
  assert.throws(() => configuration("webkit_standard", "phone320-400", 100));
  assert.throws(() => configuration("chromium_standard", "phone320-100", 99));
});

test("Page evidence rejects dropped actions, duplicates, and stale browser settings", () => {
  const actions = ["touch", "keyboard"].flatMap((method) =>
    mainTargets["/terms"].map((key) => ({
      key,
      mainTarget: key,
      method,
      state: [],
      value: null,
      completed: true,
      kind: "link",
    })),
  );
  for (const method of ["touch", "keyboard"])
    actions.push({
      key: "Back to top",
      method,
      kind: "link",
      state: [],
      value: null,
      completed: true,
      focus: true,
      focusContrast: {
        state: "focus",
        passes: 1,
        manual: [],
        more: { state: "focus more", passes: 1, manual: [] },
      },
      destination: "http://127.0.0.1:4189/terms#main-content",
      mainTarget: "#main-content",
      backToTop: true,
    });
  actions.push({
    key: "Skip to content",
    method: "keyboard",
    kind: "link",
    state: [],
    value: null,
    completed: true,
    destination: "http://127.0.0.1:4189/terms#main-content",
    focus: true,
    focusContrast: {
      state: "focus",
      passes: 1,
      manual: [],
      more: { state: "focus more", passes: 1, manual: [] },
    },
    skipFocus: true,
  });
  const ids = actions.map((a) => JSON.stringify([a.key, a.value, a.state, a.method])).sort();
  const good = {
    sha,
    config,
    route: "/terms",
    artwork: [],
    theme: "light",
    browserName: "chromium",
    reloaded: true,
    pinch: [125, 150, 200, 300, 400],
    environment: { dark: false, reduce: false, forced: false, iphone: false, dpr: 2 },
    keyboard: ["toggle"],
    reverseKeyboard: ["toggle"],
    navigationChecked: true,
    skipToMenu: "touch",
    drawerExit: {
      tab: true,
      searchEscape: false,
      reopen: "touch",
      desktop: 1024,
      restored: config.width,
    },
    outsideDismissal: { trusted: true, pointer: "touch", footer: true },
    footer: 1,
    footerMode: "links",
    accessibilityTreeSize: 100,
    input: "touch",
    inputs: ["keydown", "touchstart", "pointer-touch"],
    issues: [],
    done: true,
    discovered: actions.length,
    specialActions: 0,
    actionIds: createHash("sha256").update(ids.join("\n")).digest("hex"),
    actions,
  };
  const check = (value) => verifyPage(value, sha, config, "/terms", "light", "touch");
  check(good);
  assert.throws(() =>
    check({ ...good, actions: actions.map((a) => ({ ...a, focusContrast: undefined })) }),
  );
  const firefox = configuration("firefox_reduced", "phone320-100", 100);
  const fox = {
    ...good,
    browserName: "firefox",
    config: firefox,
    pinch: [],
    environment: { ...good.environment, reduce: true, screen: [320, 700] },
  };
  const checkFox = (report) => verifyPage(report, sha, firefox, "/terms", "light", "touch");
  checkFox(fox);
  for (const patch of [{ dpr: 1 }, { screen: [1366, 768] }, { reduce: false }, { dark: true }])
    assert.throws(() => checkFox({ ...fox, environment: { ...fox.environment, ...patch } }));
  const mag = configuration("chromium_standard", "phone320-400", 100);
  const scaled = {
    ...good,
    config: mag,
    environment: { ...good.environment, scale: 4 },
    pinch: [],
    actions: good.actions.map((a) => ({ ...a, scale: 4 })),
  };
  const verifyScaled = (value) => verifyPage(value, sha, mag, "/terms", "light", "touch");
  verifyScaled(scaled);
  assert.throws(() =>
    verifyScaled({ ...scaled, environment: { ...scaled.environment, scale: 1 } }),
  );
  assert.throws(() =>
    verifyScaled({
      ...scaled,
      actions: [scaled.actions[0], { ...scaled.actions[1], scale: 2 }, ...scaled.actions.slice(2)],
    }),
  );
  for (const patch of [
    { sha: "old" },
    { config: configs[1] },
    { theme: "dark" },
    { environment: { ...good.environment, reduce: true } },
    { issues: ["blocked"] },
    { done: false },
    { keyboard: [] },
    { inputs: ["keydown"] },
    { inputs: ["keydown", "mousedown", "pointer-mouse"] },
    { input: "mouse" },
    { navigationChecked: false },
    { drawerExit: null },
    { drawerExit: { ...good.drawerExit, tab: false } },
    { drawerExit: { ...good.drawerExit, reopen: "mouse" } },
    { drawerExit: { ...good.drawerExit, desktop: 1023 } },
    { drawerExit: { ...good.drawerExit, restored: 1024 } },
    { skipToMenu: undefined },
    { skipToMenu: null },
    { skipToMenu: "mouse" },
    { outsideDismissal: undefined },
    { outsideDismissal: null },
    { outsideDismissal: { ...good.outsideDismissal, footer: false } },
    { outsideDismissal: { ...good.outsideDismissal, trusted: false } },
    { outsideDismissal: { ...good.outsideDismissal, pointer: "mouse" } },
    { footer: 0 },
    { footerMode: "accordion" },
    { footerMode: undefined },
    { reverseKeyboard: [] },
    { accessibilityTreeSize: 0 },
    { reloaded: false },
    { pinch: [125, 150, 200, 300] },
    { pinch: [125, 150, 200, 300, 300] },
    { actions: actions.slice(1) },
    { actions: actions.with(-2, { ...actions.at(-2), skipFocus: true }) },
    { actions: actions.with(-3, { ...actions.at(-3), backToTop: false }) },
    { actions: actions.with(-2, { ...actions.at(-2), backToTop: false }) },
    { actions: actions.with(-2, { ...actions.at(-2), focus: false }) },
    {
      actions: actions.with(-3, { ...actions.at(-3), destination: "http://127.0.0.1:4189/terms" }),
    },
    { actions: [...actions.slice(0, -1), { ...actions.at(-1), skipFocus: false }] },
    { actions: [...actions.slice(0, -1), { ...actions.at(-1), focus: false }] },
    {
      actions: [
        ...actions.slice(0, -1),
        { ...actions.at(-1), destination: "http://127.0.0.1:4189/help#main-content" },
      ],
    },
    { actions: [actions[1], actions[1], ...actions.slice(2)] },
    { actions: [actions[0], { ...actions[1], completed: false }, ...actions.slice(2)] },
    { actionIds: "wrong" },
  ]) {
    assert.throws(() => check({ ...good, ...patch }));
  }
});

test("Destination entries must reconcile exactly and cannot masquerade as manual", () => {
  const { paths } = register(read("docs/public-destination-review.md"));
  const results = themes.flatMap((theme) =>
    paths.map((path) =>
      manualPath(path)
        ? { theme, path, manual: true }
        : path === "/images"
          ? { theme, path, http: 200, final: "http://127.0.0.1:4189/", redirectReview: true }
          : { theme, path, http: 200, final: new URL(path, "http://127.0.0.1:4189").href },
    ),
  );
  const check = (items) =>
    verifyDestinations(
      { sha, browserName: config.browserName, config, failures: [], results: items },
      sha,
      config,
    );
  check(results);
  assert.equal(results.filter((r) => r.path === "/images").length, 2);
  for (const url of ["http://127.0.0.1:4189/images", "http://127.0.0.1:4189/library"])
    assert.throws(() =>
      check(
        results.map((r) =>
          r.path === "/images" ? { ...r, final: url, redirectReview: !url.endsWith("/images") } : r,
        ),
      ),
    );
  assert.throws(() => check(results.slice(1)));
  assert.throws(() => check([results[1], ...results.slice(1)]));
  for (const patch of [
    { manual: true },
    { http: 404 },
    { final: "https://example.invalid/" },
    { final: "http://127.0.0.1:4189/elsewhere" },
  ])
    assert.throws(() => check([{ ...results[0], ...patch }, ...results.slice(1)]));
  const cases = routes.flatMap((route) =>
    themes.flatMap((theme) =>
      pointers.map((input) => ({
        route,
        input,
        theme,
        actions:
          mainTargets[route].length * methodsFor(config, input).length +
          requiredScenarios(route, config, input).length,
        scenarios: requiredScenarios(route, config, input).length,
        contrast: { scans: 100, measured: 98, inconclusive: 1, empty: 1 },
        moreContrast: { scans: 100, measured: 99, inconclusive: 1, empty: 0 },
        skipToMenu: route === "/" ? null : input,
        drawerExit:
          route === "/"
            ? null
            : {
                tab: true,
                searchEscape: [
                  "/legal",
                  "/features",
                  "/resources/faq",
                  "/resources/supported-languages",
                  "/resources/supported-countries",
                ].includes(route),
                reopen: input,
                desktop: 1024,
                restored: config.width,
              },
        outsideDismissal: route === "/" ? null : { trusted: true, pointer: input, footer: true },
        artwork: {
          checked:
            route === "/overview"
              ? 8
              : ["/about", "/features"].includes(route)
                ? 3
                : route === "/"
                  ? 1
                  : 0,
          shortfalls: [],
        },
        skipFocus: true,
        ...(["/privacy", "/terms", "/refund"].includes(route)
          ? { backToTop: [input, "keyboard"] }
          : {}),
        ...(route === "/modes" ? { articleExamples: 42 * methodsFor(config, input).length } : {}),
        pinchZooms: input === "touch" ? 5 : 0,
        actionIds: "a".repeat(64),
        handoffs:
          (route === "/overview"
            ? 5
            : ["/status", "/contact", "/download"].includes(route)
              ? 1
              : 0) * methodsFor(config, input).length,
        disabled: 0,
      })),
    ),
  );
  const good = {
    sha,
    config,
    cases,
    channel: "engine",
    tests: 243,
    destinations: results.length,
    visits: results.filter((x) => !x.manual).length,
  };
  verifyReceipt(good, sha, config);
  for (const patch of [
    { channel: undefined },
    { channel: "chrome" },
    { channel: "msedge" },
    ...["/", "/features", "/overview"].map((path) => ({
      cases: cases.map((c) =>
        c.route === path ? { ...c, artwork: { ...c.artwork, checked: c.artwork.checked - 1 } } : c,
      ),
    })),
    { cases: cases.map((c) => (c.route === "/overview" ? { ...c, moreContrast: undefined } : c)) },
    {
      cases: cases.map((c) =>
        c.route === "/overview" ? { ...c, moreContrast: { ...c.moreContrast, scans: 99 } } : c,
      ),
    },
    { cases: cases.map((c) => (c.route === "/overview" ? { ...c, handoffs: c.handoffs - 1 } : c)) },
    { cases: cases.map((c) => (c.route === "/download" ? { ...c, handoffs: 0 } : c)) },
    {
      cases: cases.map((c) =>
        c.route === "/features/images" ? { ...c, contrast: { ...c.contrast, scans: 1 } } : c,
      ),
    },
    { cases: cases.map((c) => (c.route === "/overview" ? { ...c, contrast: undefined } : c)) },
    { tests: 242 },
    { cases: cases.map((c) => (c.route === "/privacy" ? { ...c, backToTop: ["keyboard"] } : c)) },
    {
      cases: cases.map((c) =>
        c.route === "/modes" ? { ...c, articleExamples: c.articleExamples - 1 } : c,
      ),
    },
    { cases: [{ ...cases[0], drawerExit: undefined }, ...cases.slice(1)] },
    {
      cases: cases.map((c) =>
        c.route === "/legal" ? { ...c, drawerExit: { ...c.drawerExit, searchEscape: false } } : c,
      ),
    },
    { cases: cases.map((c) => (c.route === "/" ? { ...c, drawerExit: cases[0].drawerExit } : c)) },
    { cases: [{ ...cases[0], skipToMenu: null }, ...cases.slice(1)] },
    { cases: [{ ...cases[0], skipToMenu: cases[1].skipToMenu }, ...cases.slice(1)] },
    { cases: [{ ...cases[0], skipFocus: false }, ...cases.slice(1)] },
    { cases: [{ ...cases[0], outsideDismissal: null }, ...cases.slice(1)] },
    { cases: [{ ...cases[0], outsideDismissal: cases[1].outsideDismissal }, ...cases.slice(1)] },
    {
      cases: cases.map((c) =>
        c.route === "/" ? { ...c, outsideDismissal: cases[0].outsideDismissal } : c,
      ),
    },
    { cases: [{ ...cases[0], scenarios: 1 }, ...cases.slice(1)] },
    { cases: [{ ...cases[0], actions: 1 }, ...cases.slice(1)] },
    { cases: [{ ...cases[0], pinchZooms: 4 }, ...cases.slice(1)] },
    { visits: 0 },
    { sha: "wrong" },
    { cases: [cases[1], ...cases.slice(1)] },
  ])
    assert.throws(() => verifyReceipt({ ...good, ...patch }, sha, config));
  assert.throws(() => verifyPlaywright({ stats: { expected: 243, skipped: 1 } }));
});

test("Hosted Windows, macOS and Linux browser jobs must complete for each screen", () => {
  const jobs = load(read(".github/workflows/public-50-browser.yml")).jobs;
  const deployment = jobs["platform-review"];
  const hosts = deployment.strategy.matrix.host;
  assert.deepEqual(hosts.map((h) => h.system + "/" + (h.channel || h.engine)).sort(), [
    "darwin/chrome",
    "darwin/chromium",
    "darwin/firefox",
    "darwin/msedge",
    "darwin/webkit",
    "linux/chrome",
    "linux/chromium",
    "linux/firefox",
    "linux/msedge",
    "linux/webkit",
    "win32/chrome",
    "win32/chromium",
    "win32/firefox",
    "win32/msedge",
  ]);
  assert.equal(deployment.needs, "interaction-build");
  assert.equal(deployment.strategy["fail-fast"], false);
  assert.match(
    deployment.strategy.matrix.profile,
    /fromJSON\(needs.interaction-build.outputs.profiles\)/,
  );
  assert.ok(jobs["interaction-coverage"].needs.includes("platform-review"));
  assert.equal(hosts.length * Object.keys(profiles).length, 252);
  assert.ok(deployment.steps.some((step) => step.run?.includes("s.expected!==200")));
  const old = load(read(".github/workflows/public-destination-review.yml")).jobs[
    "browser-evidence"
  ];
  assert.match(old.if, /ci\/public-001-050-cross-browser/);
  assert.match(old.if, /public-pages-batch-2-026-050/);
});
test("Firefox restores the selected viewport and media after each replacement document", async () => {
  const { restoreDisplay } = await import("../../scripts/public-qa/display.mjs");
  const calls = [];
  const browserPage = {
    evaluate: async (predicate) => {
      assert.match(String(predicate), /document.readyState/);

      calls.push("ready");
      return "complete";
    },
    setViewportSize: async (size) => calls.push(size),
    emulateMedia: async (media) => calls.push(media),
  };
  const viewport = { width: 320, height: 700 };
  for (const name of ["chromium", "webkit"])
    await restoreDisplay(browserPage, name, viewport, "dark", "reduce");
  assert.deepEqual(calls, []);
  await assert.rejects(
    () =>
      restoreDisplay({ evaluate: async () => "loading" }, "firefox", viewport, "dark", "reduce"),
    /still loading/,
  );
  await restoreDisplay(browserPage, "firefox", viewport, "dark", "reduce");
  await restoreDisplay(browserPage, "firefox", viewport, "light", "no-preference");
  assert.deepEqual(calls, [
    "ready",
    viewport,
    { colorScheme: "dark", reducedMotion: "reduce" },
    "ready",
    viewport,
    { colorScheme: "light", reducedMotion: "no-preference" },
  ]);
});

test("Ready sign-in providers reach full contrast on their first enabled frame", () => {
  const css = read("src/components/public/public-website.css");
  const rule = css.match(/\.public-sign-in > button\[data-provider-state\]\s*\{([^}]+)\}/)?.[1];
  assert.ok(rule);
  assert.doesNotMatch(rule, /transition\s*:[^;]*(?:opacity|\ball\b)/);
  assert.match(css, /button\[data-provider-state="available"\]:enabled\s*\{\s*opacity:\s*1;/);
});

test("Chromium and Firefox tab zoom cover all desktop sizes, themes, motion and supported color settings", () => {
  const jobs = load(read(".github/workflows/public-50-browser.yml")).jobs;
  const job = jobs["native-zoom"];
  assert.ok(jobs["interaction-coverage"].needs.includes("native-zoom"));
  assert.equal(job.strategy["fail-fast"], false);
  assert.deepEqual(
    job.strategy.matrix.profile,
    Object.keys(profiles).filter((k) => k.startsWith("desktop")),
  );
  assert.deepEqual(job.strategy.matrix.theme, themes);
  assert.deepEqual(job.strategy.matrix.mode, [
    "chromium_standard",
    "chromium_reduced",
    "forced_standard",
    "forced_reduced",
    "firefox_standard",
    "firefox_reduced",
  ]);
  assert.deepEqual(job.strategy.matrix.preference, ["normal", "more"]);
  assert.deepEqual(job.strategy.matrix.exclude, [
    { mode: "forced_standard", preference: "more" },
    { mode: "forced_reduced", preference: "more" },
  ]);
  assert.equal(job.env.KOVA_ZOOM_PREFERENCE, "${{ matrix.preference }}");
  assert.ok(job.steps.some((step) => step.with?.name?.includes("matrix.preference")));
  assert.deepEqual(
    firefoxZoom.map((n) => Math.round(n * 100)),
    [
      30, 33, 50, 67, 75, 80, 90, 100, 110, 120, 125, 133, 150, 170, 175, 200, 240, 250, 300, 400,
      500,
    ],
  );
  assert.deepEqual(
    nativeZoom.map((n) => Math.round(100 * n)),
    [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500],
  );
  assert.equal(
    4 * themes.length * 6 * routes.length * nativeZoom.length * textSizes.length,
    163200,
  );
  assert.ok(job.steps.some((step) => step.run?.includes("s.expected!==50")));
});

test("The shared browser preview rejects truncated transfers and stale files of equal size", async () => {
  const { compareAsset } = await import("../../scripts/public-qa/assets.mjs");
  const expected = Buffer.from("body {}");
  const check = (text, length) =>
    compareAsset(
      "/assets/site.css",
      new Response(text, { headers: { "content-length": String(length) } }),
      expected,
    );
  await check(expected, expected.length);
  await assert.rejects(check(expected, expected.length + 18), /advertised/);
  await assert.rejects(check("body", expected.length), /differs/);
  await assert.rejects(check("html {}", expected.length), /differs/);
  const jobs = load(read(".github/workflows/public-50-browser.yml")).jobs;
  assert.ok(
    jobs["interaction-build"].steps.some((s) =>
      s.run?.includes("node scripts/public-qa/assets.mjs"),
    ),
  );
});

test("Require a genuine Firefox reload with an OK document and no retries", async () => {
  const { reloadDocument } = await import("../../scripts/public-qa/display.mjs");
  let method,
    armed,
    status = 200,
    kind = "reload",
    count = 0;
  const response = { ok: () => status === 200, status: () => status };
  const page = {
    reload: async () => {
      method = "automation";
      return response;
    },
    waitForLoadState: async (state) => assert.equal(state, "load"),
    waitForNavigation: async (options) => {
      assert.equal(options.waitUntil, "domcontentloaded");
      armed = true;
      return response;
    },
    evaluate: async (fn) => {
      if (String(fn).includes("location.reload")) {
        assert.ok(armed);
        armed = false;
        method = "document";
        count++;
      }
      if (String(fn).includes("getEntriesByType")) return kind;
    },
  };
  for (const engine of ["chromium", "webkit"]) {
    assert.equal(await reloadDocument(page, engine), response);
    assert.equal(method, "automation");
  }
  assert.equal(await reloadDocument(page, "firefox"), response);
  assert.equal(method, "document");
  kind = "navigate";
  await assert.rejects(reloadDocument(page, "firefox"), /Expected a Firefox reload/);
  status = 503;
  await assert.rejects(reloadDocument(page, "firefox"), /response 503/);
  assert.equal(count, 3);
});

test("Reader jobs require all screens and actual speech from each supported hosted pairing", async () => {
  const workflow = load(read(".github/workflows/public-50-browser.yml"));
  const { jobs } = workflow;
  const caller = jobs["screen-reader"];
  assert.ok(jobs["interaction-coverage"].needs.includes("screen-reader"));
  assert.equal(caller.needs, "interaction-build");
  assert.equal(caller.uses, "./.github/workflows/public-50-readers.yml");
  assert.ok(workflow.on.pull_request.paths.includes(caller.uses.slice(2)));
  assert.equal(caller.strategy["fail-fast"], false);
  assert.deepEqual(caller.strategy.matrix, { text: [100, 125, 150, 200] });
  assert.deepEqual(caller.with, {
    profiles: "${{ needs.interaction-build.outputs.profiles }}",
    text: "${{ matrix.text }}",
  });
  const readers = load(read(caller.uses)).jobs.speech;
  assert.equal(readers.strategy["fail-fast"], false);
  assert.equal(readers.strategy.matrix.profile, "${{ fromJSON(inputs.profiles) }}");
  const hosts = readers.strategy.matrix.host;
  const baseline = [
    "ubuntu-26.04/orca/firefox",
    "windows-2025/nvda/chrome",
    "windows-2025/nvda/firefox",
    "windows-2025/nvda/msedge",
  ];
  assert.deepEqual(
    hosts.map((h) => [h.os, h.reader, h.channel || h.engine, h.contrast].join("/")).sort(),
    baseline
      .flatMap((key) =>
        ["normal", "more", ...(key.endsWith("/firefox") ? [] : ["forced"])].map(
          (c) => key + "/" + c,
        ),
      )
      .sort(),
  );
  assert.equal(readers.env.KOVA_READER_TEXT, "${{ inputs.text }}");
  assert.equal(readers.env.KOVA_READER_CONTRAST, "${{ matrix.host.contrast }}");
  assert.equal(readers.env.PROFILE, "${{ matrix.profile }}");
  const artifact = readers.steps.find((s) => s.uses?.startsWith("actions/upload-artifact@"));
  assert.equal(
    artifact.with.name,
    "reader-${{ matrix.host.reader }}-${{ matrix.host.channel || matrix.host.engine }}-${{ matrix.profile }}-${{ inputs.text }}-${{ matrix.host.contrast }}",
  );
  const jobsPerSize = hosts.length * Object.keys(profiles).length;
  assert.equal(jobsPerSize, 180);
  assert.equal(jobsPerSize * textSizes.length * routes.length * themes.length * 2, 144000);
  assert.ok(
    readers.steps.some((step) =>
      step.run?.includes("s.expected!==200 || s.skipped || s.flaky || s.unexpected"),
    ),
  );
  const { verifySpeech } = await import("../../scripts/public-qa/readers/speech.mjs");
  verifySpeech(["heading level 1", "Question", "what's next"], "Question what’s next");
  verifySpeech(["Search support edit"], "Search support");
  for (const bad of [[], [""], ["heading"], ["Search contacts"], [null]])
    assert.throws(() => verifySpeech(bad, "Search support"));
  assert.throws(() => verifySpeech(["link"], ""));
});

test("Rendered evidence rejects incorrect dimensions, blank frames and missing checks", async () => {
  const { inspectFrame } = await import("../../scripts/public-qa/render.mjs");
  const { default: sharp } = await import("sharp");
  const solid = sharp({ create: { width: 320, height: 700, channels: 3, background: "black" } });
  const blank = await solid.clone().png().toBuffer();
  await assert.rejects(inspectFrame(blank, 320, 700), /uniform/);
  const bar = await sharp({ create: { width: 100, height: 38, channels: 3, background: "white" } })
    .png()
    .toBuffer();
  const pixels = await solid
    .composite([{ input: bar }])
    .png()
    .toBuffer();
  await assert.rejects(inspectFrame(pixels, 375, 700));
  await assert.rejects(inspectFrame(pixels, 320, 812));
  const shot = await inspectFrame(pixels, 320, 700);
  assert.equal(shot.sha256, createHash("sha256").update(pixels).digest("hex"));
  const jobs = load(read(".github/workflows/public-50-browser.yml")).jobs;
  const audit = jobs.review.steps.find((s) => s.run?.includes("public-50.spec.ts")).run;
  assert.match(audit, /frames.push\(\{percent,image,manual,checks\}\)/);
  assert.match(audit, /forced=await auditFrame/);
  assert.match(audit, /reflow=await auditFrame/);
  const gate = jobs["complete-coverage"].steps.at(-1).run;
  assert.ok(gate.includes("expectedFrames") && gate.includes("frames:[]"));
});

test("Native tests keep simulator identities distinct and never fall back to a physical device", async () => {
  const { safariTarget } = await import("../../scripts/public-qa/native-browser.mjs");
  const jobs = load(read(".github/workflows/public-50-browser.yml")).jobs;
  const native = jobs["native-shards"];
  assert.equal(jobs["native-browser"].needs, "native-shards");
  assert.ok(jobs["interaction-coverage"].needs.includes("native-browser"));
  assert.equal(native.strategy["fail-fast"], false);
  const { host, part } = native.strategy.matrix;
  assert.deepEqual(
    host.map((h) => h.device),
    ["iPhone", "iPad", "Mac", "Android"],
  );
  assert.deepEqual(part, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(host.slice(2), [
    { os: "macos-15", device: "Mac" },
    { os: "ubuntu-24.04", device: "Android" },
  ]);
  assert.equal(host.length * part.length, 40);
  assert.deepEqual(safariTarget("Mac"), { browserName: "safari", platformName: "mac" });
  const udid = "11111111-2222-3333-4444-555555555555";
  for (const target of ["iPad", "iPhone"]) {
    assert.equal(native.strategy.matrix.host.find((h) => h.device === target).os, "xcode-27");
    const caps = safariTarget(target, udid);
    assert.equal(caps["safari:useSimulator"], true);
    assert.equal(caps["safari:deviceType"], target);
    assert.equal(caps["safari:deviceUDID"], udid);
    assert.throws(() => safariTarget(target));
  }
  assert.throws(() => safariTarget("Other", udid));
});

test("A hydrated loading heading cannot serve as public home screen evidence", async () => {
  const { renderedPageReady } = await import("../../scripts/public-qa/native-browser.mjs");
  const requested = { path: "/", theme: "light" };
  const visible = { getClientRects: () => [{}], closest: () => null };
  const elements = new Map([["main h1", visible]]);
  const doc = {
    documentElement: { dataset: { kovaHydration: "ready" } },
    defaultView: { getComputedStyle: () => ({ colorScheme: "light" }) },
    fonts: { status: "loaded" },
    querySelector: (key) => elements.get(key),
  };
  assert.equal(renderedPageReady(requested, doc), false);
  elements.set("main h1#public-home-title", visible);
  assert.equal(renderedPageReady(requested, doc), false);
  elements.set("#public-sign-in-email", visible);
  assert.equal(renderedPageReady(requested, doc), true);
  for (const blocker of [
    '.public-sign-in [data-provider-state="pending"]',
    'dialog[aria-label="Checking account"][open]',
  ]) {
    elements.set(blocker, visible);
    assert.equal(renderedPageReady(requested, doc), false);
    elements.delete(blocker);
    assert.equal(renderedPageReady(requested, doc), true);
  }
  elements.set("main h1#public-home-title", { ...visible, closest: () => ({}) });
  assert.equal(renderedPageReady(requested, doc), false);
  assert.equal(renderedPageReady({ path: "/help", theme: "dark" }, doc), false);
  doc.fonts.status = "loading";
  assert.equal(renderedPageReady({ path: "/help", theme: "light" }, doc), false);
});

test("High-contrast mode keeps system text on actions and nested button labels", () => {
  const home = read("src/components/public/public-website.css");
  const shell = read("src/components/public/public-foundation.css");
  for (const css of [home, shell]) assert.doesNotMatch(css, /forced-color-adjust:\s*none/);
  const buttons = home.slice(home.lastIndexOf("@media (forced-colors: active)"));
  assert.match(buttons, /\.public-home-launch > span/);
  assert.match(buttons, /\.public-primary/);
  assert.match(buttons, /background:\s*ButtonFace/);
  assert.match(buttons, /color:\s*ButtonText/);
  const states = shell.slice(shell.lastIndexOf("@media (forced-colors: active)"));
  assert.match(states, /a\[href\]\s*\{\s*color:\s*LinkText/);
  assert.match(states, /color:\s*ButtonText/);
  assert.match(states, /color:\s*inherit/);
  assert.match(states, /color:\s*GrayText/);
});

test("Document format names remain legible without their colored tiles", () => {
  const css = read("src/components/public/files-showcase.css");
  const labels = css.slice(css.lastIndexOf("@media (forced-colors: active)"));
  assert.match(labels, /\.files-format-name\s*\{\s*color:\s*CanvasText/);
  assert.match(labels, /background:\s*Canvas\s*!important/);
  assert.doesNotMatch(labels, /forced-color-adjust:\s*none/);
});

test("The GitHub demo follows a light high-contrast canvas, including inline status text", () => {
  const css = read("src/components/public/github-connection-showcase.css");
  const code = css.slice(css.lastIndexOf("@media (forced-colors: active)"));
  assert.match(code, /\.gh-window\s*\{\s*background:\s*Canvas/);
  assert.match(
    code,
    /\.gh-window :is\(\.gh-row, \.gh-source, code, span\)\s*\{\s*color:\s*CanvasText !important/,
  );
  assert.doesNotMatch(code, /forced-color-adjust:\s*none/);
});

test("Page-specific actions and example changes cannot disappear with the DOM", () => {
  assert.deepEqual(Object.keys(mainTargets), routes);
  assert.deepEqual(Object.keys(connectorExamples), routes.slice(35));
  for (const route of routes) {
    assert.ok(mainTargets[route].length);
    assert.equal(new Set(mainTargets[route]).size, mainTargets[route].length);
  }
  for (const [route, examples] of Object.entries(connectorExamples)) {
    assert.equal(Object.keys(examples).length, 3);
    const samples = Object.values(examples).flat();
    assert.equal(samples.length, 9);
    assert.equal(new Set(samples.map(([question]) => question)).size, 9, route);
    assert.ok(samples.every(([q, a]) => q.length > 5 && a.length > 5));
  }
  for (const list of Object.values(groups))
    for (const [, names] of list) {
      const n = names.length;
      assert.equal(new Set(names).size, n);
      for (let first = 0; first < n; first++) {
        const edges = new Set();
        let from = first;
        const path = transitions(n, first);
        assert.equal(path.length, n * n);
        for (const to of path) {
          assert.ok(Number.isInteger(to) && to >= 0 && to < n);
          edges.add(from + ":" + to);
          from = to;
        }
        assert.equal(from, first);
        assert.equal(edges.size, n * n);
        const sequence = triples(n, first);
        assert.equal(sequence.length, n ** 3 + 2);
        assert.deepEqual(sequence.slice(0, 2), [first, first]);
        assert.deepEqual(sequence.slice(-2), [first, first]);
        const all = new Set(sequence.slice(2).map((_, i) => sequence.slice(i, i + 3).join("/")));
        for (let a = 0; a < n; a++)
          for (let b = 0; b < n; b++)
            for (let c = 0; c < n; c++) assert.ok(all.has([a, b, c].join("/")));
      }
    }
  assert.throws(() => transitions(0));
  assert.throws(() => transitions(3, 3));
  assert.throws(() => triples(0));
  assert.throws(() => triples(3, 3));
});
test("A footer duplicate, stale preview, one missing input or an untested Space key cannot satisfy evidence", () => {
  const route = "/connections/github";
  const shots = requiredScenarios(route, config, "touch").map(([method, kind, key]) => ({
    method,
    kind,
    key,
    completed: true,
  }));
  assert.equal(shots.filter((a) => a.kind === "transition").length, 18);
  assert.equal(shots.filter((a) => a.kind === "triple").length, 54);
  assert.equal(shots.filter((a) => a.kind === "selection-contrast").length, 6);
  const links = ["touch", "keyboard"].flatMap((method) =>
    mainTargets[route].map((mainTarget) => ({ method, mainTarget, completed: true })),
  );
  const buttons = ["Enter", "Space"].map((activation) => ({
    key: "button",
    state: ["false"],
    activation,
    method: "keyboard",
    completed: true,
  }));
  const actions = [...shots, ...links, ...buttons];
  const check = (rows) =>
    verifyPaths({ actions: rows, specialActions: shots.length }, config, route, "touch");
  assert.equal(shots.filter((a) => a.kind === "switchback").length, 12);
  for (const length of [5, 6])
    assert.equal(
      shots.filter((a) => a.kind === "alternation" && JSON.parse(a.key).length === length + 1)
        .length,
      12,
    );
  assert.equal(check(actions), 114);
  for (let i = 0; i < actions.length; i++) {
    assert.throws(() =>
      check(actions.map((row, n) => (i === n ? { ...row, completed: false } : row))),
    );
  }
  assert.throws(() => check([shots[1], ...actions.slice(1)]));
  assert.throws(() =>
    check(
      actions.map((a) =>
        a.mainTarget === "/apps" ? { ...a, mainTarget: undefined, footer: true } : a,
      ),
    ),
  );
  assert.throws(() =>
    check(actions.map((a) => (a.activation === "Space" ? { ...a, state: ["true"] } : a))),
  );
  assert.ok(
    requiredScenarios("/features", config, "touch").some(
      ([, kind, key]) => kind === "chapters" && key === "gesture",
    ),
  );
  assert.ok(
    requiredScenarios(
      "/features",
      configuration("firefox_reduced", "phone375-100", 125),
      "mouse",
    ).some(([, kind, key]) => kind === "chapters" && key === "gesture"),
  );
});

test("WebKit compatibility clicks advance only once and genuine input still works", async () => {
  const { createHookHarness, elements, loadUiModule, text } =
    await import("../helpers/ui-state-harness.mjs");
  const hooks = createHookHarness();
  const { FeaturesDirectory } = loadUiModule("src/components/public/FeaturesDirectory.tsx", {
    react: hooks.react,
    "@tanstack/react-router": { Link: "Link" },
    "lucide-react": { ChevronLeft: "Left", ChevronRight: "Right", Search: "Search", X: "X" },
    "@/lib/public-website-catalog.mjs": { PUBLIC_WEBSITE_PAGE_BY_PATH: new Map() },
    "./PublicShell": { PublicShell: "PublicShell" },
    "./PublicSections": { PublicAction: "PublicAction" },
    "./about-page.css": {},
    "./features-directory.css": {},
  });
  const render = () => hooks.render(FeaturesDirectory, { item: { related: [] } });
  const chapter = () => text(elements(render(), (n) => n.props.id === "features-statement")[0]);
  const node = { disabled: false };
  const next = () => elements(render(), (n) => n.props["aria-label"] === "Next chapter")[0].props;
  const touch = {
    pointerType: "touch",
    isPrimary: true,
    pointerId: 0,
    currentTarget: node,
    clientX: 50,
    clientY: 50,
  };
  const click = { currentTarget: node, detail: 1, nativeEvent: { pointerType: "mouse" } };
  const second = "Make the unfamiliar feel clearer.";
  const third = "Give your ideas somewhere to grow.";
  next().onPointerDown(touch);
  next().onPointerUp(touch);
  assert.equal(chapter(), second);
  next().onClick(click);
  assert.equal(chapter(), second);
  next().onPointerDown({ ...touch, pointerId: 1 });
  next().onPointerCancel();
  next().onPointerUp({ ...touch, pointerId: 1 });
  assert.equal(chapter(), second);
  next().onPointerDown(touch);
  next().onPointerUp({ ...touch, clientX: 75 });
  assert.equal(chapter(), second);
  next().onPointerDown(touch);
  next().onPointerUp(touch);
  assert.equal(chapter(), third);
  // No compatibility click arrived. A real mouse press must work immediately.
  next().onPointerDown({ ...touch, pointerType: "mouse", pointerId: 1 });
  next().onClick(click);
  assert.equal(chapter(), "Bring your work together.");
  const previous = () =>
    elements(render(), (n) => n.props["aria-label"] === "Previous chapter")[0].props;
  previous().onPointerDown(touch);
  previous().onPointerUp(touch);
  assert.equal(chapter(), third);
  previous().onClick({ ...click, detail: 0 });
  assert.equal(chapter(), second);

  // Android synthesizes the click after pointerup. The final step must not
  // disable its DOM target before that click or move it as the copy reflows.
  const first = "Intelligence that moves ideas forward.";
  previous().onPointerDown(touch);
  previous().onPointerUp(touch);
  assert.equal(chapter(), first);
  assert.equal(previous()["aria-disabled"], true);
  assert.equal(previous().tabIndex, -1);
  assert.equal(previous().disabled, false);
  previous().onClick(click);
  assert.equal(previous().disabled, true);
  previous().onClick({ ...click, detail: 0 });
  assert.equal(chapter(), first);
  for (const heading of [second, third, "Bring your work together."]) {
    next().onPointerDown(touch);
    next().onPointerUp(touch);
    assert.equal(next().disabled, false);
    next().onClick(click);
    assert.equal(chapter(), heading);
    const stage = elements(render(), (n) => n.props.className === "feature-story-stage")[0];
    const copies = stage.props.children;
    assert.equal(copies.length, 4);
    assert.equal(copies.filter((c) => c.props["aria-hidden"] === true).length, 3);
    assert.equal(elements(stage, (n) => n.props.id === "features-statement").length, 1);
  }
  assert.equal(next().disabled, true);
  assert.equal(next()["aria-disabled"], true);
  assert.equal(next().tabIndex, -1);
  for (const heading of [third, second, first]) {
    // Firefox can dispatch the compatibility click before React renders
    // the result of the preceding pointerup. Use the same handler closure.
    const handlers = previous();
    handlers.onPointerDown(touch);
    handlers.onPointerUp(touch);
    handlers.onClick(click);
    assert.equal(chapter(), heading);
  }
  assert.equal(previous().disabled, true);
});

test("iOS simulator uses native touch and rejects intercepted or untrusted activation", async () => {
  const { simulatorTap } = await import("../../scripts/public-qa/native-browser.mjs");
  const selector = "#support";
  const run = async ({
    covered = false,
    wrong = false,
    mouse = false,
    trusted = true,
    lostRelease = false,
  } = {}) => {
    const listeners = {};
    const target = {
      scrollIntoView(options) {
        assert.equal(options.block, "center");
      },
      getBoundingClientRect: () => ({ left: 4, top: 8, width: 51, height: 40 }),
      contains: (node) => node === target,
      localName: "input",
    };
    const doc = {
      querySelector: (s) => (s === selector ? target : null),
      elementFromPoint: () => (covered ? {} : target),
      addEventListener: (type, listener) => {
        listeners[type] = listener;
      },
    };
    const win = {};
    const evaluate = (fn, ...args) =>
      Function(
        "document",
        "window",
        "args",
        "return (" + fn.toString() + ")(...args)",
      )(doc, win, args);
    return simulatorTap(
      evaluate,
      async ({ actions }) => {
        assert.equal(actions.length, 1);
        const [finger] = actions;
        assert.equal(finger.parameters.pointerType, "touch");
        assert.deepEqual(
          finger.actions.map((a) => a.type),
          ["pointerMove", "pointerDown", "pause", "pointerUp"],
        );
        assert.deepEqual(finger.actions[0], {
          type: "pointerMove",
          duration: 0,
          origin: "viewport",
          x: 29,
          y: 28,
        });
        assert.equal(finger.actions.filter((a) => a.type === "pointerMove").length, 1);
        assert.equal(finger.actions.at(-1).type, "pointerUp");
        assert.deepEqual(finger.actions.slice(1, 4), [
          { type: "pointerDown", button: 0 },
          { type: "pause", duration: 90 },
          { type: "pointerUp", button: 0 },
        ]);
        for (const type of ["pointerdown", "click"]) {
          if (lostRelease && type === "click") break;
          listeners[type]({
            type,
            pointerType: mouse ? "mouse" : "touch",
            isTrusted: trusted,
            target,
            composedPath: () => (wrong ? [] : [target]),
            clientX: 29,
            clientY: 28,
          });
        }
        if (!trusted) {
          assert.deepEqual(win.__kovaNativeTap, []);
          throw Error("untrusted events ignored");
        }
      },
      selector,
    );
  };
  assert.equal((await run()).events.length, 2);
  await assert.rejects(run({ covered: true }), /Obstructed tap/);
  await assert.rejects(run({ wrong: true }), /No trusted tap/);
  await assert.rejects(run({ mouse: true }), /No trusted tap/);
  await assert.rejects(run({ trusted: false }), /untrusted events ignored/);
  // The iPad simulator recorded only pointerdown in states 001 and 008.
  await assert.rejects(run({ lostRelease: true }), /No trusted tap.*pointerdown/);
});

test("state 008 requires both directions of the account switch for every input and configuration", () => {
  for (const c of configs) {
    const hosted = pointers
      .flatMap((input) => requiredScenarios("/", c, input, "supabase"))
      .filter(([, kind]) => kind === "account-password");
    assert.deepEqual(
      hosted.map(([method, , label]) => method + " " + label).sort(),
      ["mouse", "keyboard", "touch"]
        .flatMap((method) =>
          ["Use a password instead", "Show password", "Hide password", "Back"].map(
            (label) => method + " " + label,
          ),
        )
        .sort(),
    );
    const rows = pointers
      .flatMap((input) => requiredScenarios("/", c, input, "kova"))
      .filter(([, kind]) => kind === "account-mode");
    assert.deepEqual(
      rows.map(([method, , label]) => method + " " + label).sort(),
      ["mouse", "keyboard", "touch"]
        .flatMap((method) => [method + " Create an account", method + " Log in"])
        .sort(),
    );
  }
  const methods = methodsFor(config, "touch");
  const targets = methods.flatMap((method) =>
    mainTargets["/"].map((mainTarget) => ({ method, mainTarget, completed: true })),
  );
  for (const mode of ["supabase", "kova", "dual"]) {
    const switches = requiredScenarios("/", config, "touch", mode).map(([method, kind, key]) => ({
      method,
      kind,
      key,
      completed: true,
    }));
    const check = (rows) =>
      verifyPaths(
        { actions: [...rows, ...targets], specialActions: rows.length },
        config,
        "/",
        "touch",
        mode,
      );
    assert.equal(check(switches), mode === "supabase" ? 8 : 4);
    for (let i = 0; i < switches.length; i++)
      assert.throws(() => check(switches.filter((_, j) => j !== i)));
    assert.throws(() => check(switches.map((row) => ({ ...row, completed: false }))));
  }
});

test("state 024 requires each model's examples and return links for each input", () => {
  assert.equal(modelArticles.length, 7);
  const route = "/modes";
  const reader = {
    examples: ["Lite", "Medium", "High", "Extra High", "Max", "Ultra"],
    pricingReturn: true,
    breadcrumb: true,
    allModels: true,
  };
  for (const input of pointers) {
    const special = requiredScenarios(route, config, input).map(([method, kind, key]) => ({
      method,
      kind,
      key,
      completed: true,
    }));
    const normal = methodsFor(config, input).flatMap((method) =>
      mainTargets[route].map((mainTarget) => ({
        method,
        mainTarget,
        completed: true,
        ...(modelArticles.includes(mainTarget)
          ? { kind: "link", destination: "http://127.0.0.1:4189/modes" + mainTarget, reader }
          : {}),
      })),
    );
    const check = (rows) =>
      verifyPaths(
        { actions: [...special, ...rows], specialActions: special.length },
        config,
        route,
        input,
      );
    assert.equal(check(normal), special.length);
    for (const [i, article] of normal.entries()) {
      if (!article.reader) continue;
      for (const patch of [
        { reader: undefined },
        { reader: { ...reader, examples: reader.examples.slice(1) } },
        { reader: { ...reader, examples: Array(6).fill("Lite") } },
        { reader: { ...reader, breadcrumb: false } },
        { reader: { ...reader, pricingReturn: false } },
        { reader: { ...reader, allModels: false } },
        { destination: "http://127.0.0.1:4189/modes" },
      ])
        assert.throws(() => check(normal.with(i, { ...article, ...patch })));
      assert.throws(() => check([...normal, article]));
    }
  }
});

test("Android Chrome requires trusted taps on every expected phone control in order", async () => {
  const { verifyAndroidTaps } = await import("../../scripts/public-qa/native-browser.mjs");
  const menu = 'button[aria-controls="public-mobile-navigation"]';
  const comparison = "details.pricing-detailed-comparison > summary";
  const tap = (selector) => ({
    selector,
    events: ["pointerdown", "click"].map((type) => ({
      type,
      pointer: "touch",
      trusted: true,
      onTarget: true,
    })),
  });
  let count = 0;
  for (const [i, route] of routes.entries()) {
    const selectors = {
      1: [menu, menu, 'input[aria-label="Search support"]', 'button[aria-label="Clear search"]'],
      8: [".public-home-launch"],
      13: [comparison, menu, menu, comparison],
    }[i + 1] ?? [menu, menu];
    const state = {
      agent: "Android Chrome/130",
      width: 412,
      layout: { clientWidth: 412, desktopHeader: false, tabletCards: false },
      touch: 5,
      taps: selectors.map(tap),
    };
    const verify = (changes) => verifyAndroidTaps(route, { ...state, ...changes });
    verify();
    count += state.taps.length;
    for (let j = 0; j < state.taps.length; j++) {
      assert.throws(() => verify({ taps: state.taps.filter((_, k) => k !== j) }));
    }
    assert.throws(() => verify({ taps: [...state.taps, tap(menu)] }));
    assert.throws(() => verify({ taps: [tap("#wrong"), ...state.taps.slice(1)] }));
    for (const change of [
      { pointer: "mouse" },
      { trusted: false },
      { onTarget: false },
      { type: "click" },
    ]) {
      const taps = structuredClone(state.taps);
      Object.assign(taps[0].events[0], change);
      assert.throws(() => verify({ taps }));
    }
    const missingClick = structuredClone(state.taps);
    missingClick[0].events.pop();
    assert.throws(() => verify({ taps: missingClick }));
  }
  assert.equal(count, 103);
});

test("state 007 requires both policy search clear paths with mouse, touch and keyboard", () => {
  const route = "/legal";
  const keys = ["match", "clear", "empty", "restore"];
  for (const c of configs) {
    const required = pointers
      .flatMap((input) => requiredScenarios(route, c, input))
      .filter(([, kind]) => kind === "policy-search");
    assert.deepEqual(
      required.map(([method, , key]) => method + " " + key).sort(),
      ["keyboard", "mouse", "touch"]
        .flatMap((method) => keys.map((key) => method + " " + key))
        .sort(),
    );
  }
  for (const input of pointers) {
    const normal = methodsFor(config, input).flatMap((method) =>
      mainTargets[route].map((mainTarget) => ({ mainTarget, method, completed: true })),
    );
    const special = requiredScenarios(route, config, input).map(([method, kind, key]) => ({
      method,
      kind,
      key,
      completed: true,
    }));
    const verify = (rows) =>
      verifyPaths(
        { actions: [...rows, ...normal], specialActions: rows.length },
        config,
        route,
        input,
      );
    assert.equal(verify(special), special.length);
    assert.throws(() => verify([]));
    for (let i = 0; i < special.length; i++)
      assert.throws(() => verify(special.filter((_, j) => i !== j)));
  }
});

test("Android waits for fonts started by layout and still rejects lost readiness", async () => {
  const { checkRoute, playwrightDriver, renderedPageReady } =
    await import("../../scripts/public-qa/native-browser.mjs");
  const log = [];
  const fonts = {
    status: "loaded",
    get ready() {
      assert.equal(this.status, "loading");
      log.push("fonts");
      return Promise.resolve().then(() => {
        this.status = "loaded";
      });
    },
  };
  const frame = (resolve) => {
    if (log.at(-1) === "load") fonts.status = "loading";
    log.push("frame");
    resolve();
  };
  const driver = playwrightDriver(
    {
      goto: async () => ({ ok: () => true }),
      evaluate: (fn) => {
        assert.equal(fn, renderedPageReady);
        log.push("ready");
        return log.length === 1;
      },
      waitForLoadState: async (state) => {
        log.push(state);
      },
      waitForFunction: async (fn) => {
        const probe = Function(
          "document",
          "requestAnimationFrame",
          "return (" + fn.toString() + ")()",
        );
        assert.equal(await probe({ fonts }, frame), true);
      },
    },
    { browser: "Chrome" },
  );
  await assert.rejects(checkRoute(driver, "/privacy", "dark"), /Page changed before measurement/);
  assert.deepEqual(log, ["ready", "load", "frame", "fonts", "frame", "ready"]);
});

test("SafariDriver discovery waits only for the requested booted simulator", async () => {
  const { openSafariSession, safariTarget } =
    await import("../../scripts/public-qa/native-browser.mjs");
  const missing = new Error(
    "Could not create a session: Could not find any session hosts that match the requested capabilities.",
  );
  for (const device of ["iPhone", "iPad"]) {
    const caps = safariTarget(device, "11111111-2222-3333-4444-555555555555");
    const requests = [];
    const pauses = [];
    const response = await openSafariSession(
      async (path, request) => {
        requests.push([path, structuredClone(request)]);
        if (requests.length === 1) throw missing;
        return { sessionId: "found" };
      },
      caps,
      (ms) => pauses.push(ms),
    );
    assert.equal(response.sessionId, "found");
    assert.deepEqual(pauses, [5000]);
    assert.deepEqual(
      requests,
      Array(2).fill(["/session", { capabilities: { alwaysMatch: caps } }]),
    );
    let attempts = 0;
    await assert.rejects(
      openSafariSession(
        async () => {
          attempts++;
          throw missing;
        },
        caps,
        () => {},
      ),
      missing,
    );
    assert.equal(attempts, 13);
    await assert.rejects(
      openSafariSession(
        async () => {
          throw Error("invalid capability");
        },
        caps,
        () => assert.fail(),
      ),
      /invalid capability/,
    );
  }
  await assert.rejects(
    openSafariSession(
      async () => {
        throw missing;
      },
      safariTarget("Mac"),
      () => assert.fail(),
    ),
    missing,
  );
});

test("A missing mobile navigation toggle fails simulator evidence at every compact width", async () => {
  const { verifyMobileTaps } = await import("../../scripts/public-qa/native-browser.mjs");
  const tap = (selector) => ({
    selector,
    events: ["pointerdown", "click"].map((type) => ({
      type,
      pointer: "touch",
      trusted: true,
      onTarget: true,
    })),
  });
  const menu = tap('button[aria-controls="public-mobile-navigation"]');
  for (const width of [320, 390, 744, 820, 1023, 1024, 1032])
    for (const route of routes) {
      const taps = route === "/" ? [tap(".public-home-launch")] : width < 1024 ? [menu, menu] : [];
      if (route === "/contact-support")
        taps.push(
          tap('input[aria-label="Search support"]'),
          tap('button[aria-label="Clear search"]'),
        );
      if (route === "/pricing#compare-plans") {
        const summary = tap("details.pricing-detailed-comparison > summary");
        taps.unshift(summary);
        taps.push(summary);
      }
      const layout = {
        clientWidth: width,
        desktopHeader: width >= 1024,
        tabletCards: width >= 768 && width < 1024,
      };
      verifyMobileTaps(route, { width, layout, taps });
      for (let i = 0; i < taps.length; i++)
        assert.throws(() =>
          verifyMobileTaps(route, { width, layout, taps: taps.filter((_, j) => i !== j) }),
        );
    }
});

test("State 010 requires actual keyboard navigation in all three milestone selectors", () => {
  const route = "/overview";
  for (const c of configs) {
    assert.deepEqual(
      pointers
        .flatMap((input) => requiredScenarios(route, c, input))
        .filter(([, kind]) => kind === "milestone-keys"),
      ["1", "2", "3"].map((key) => ["keyboard", "milestone-keys", key]),
    );
  }
  const input = primaryPointer(config);
  const special = requiredScenarios(route, config, input).map(([method, kind, key]) => ({
    method,
    kind,
    key,
    completed: true,
  }));
  const actions = methodsFor(config, input).flatMap((method) =>
    mainTargets[route].map((mainTarget) => ({ method, mainTarget, completed: true })),
  );
  const verify = (rows) =>
    verifyPaths(
      { actions: [...rows, ...actions], specialActions: rows.length },
      config,
      route,
      input,
    );
  assert.equal(verify(special), special.length);
  for (let i = 0; i < special.length; i++)
    assert.throws(() => verify(special.filter((_, j) => i !== j)));
});

test("Every hosted reader report must contain all 200 matching speech attachments at the upload path", async () => {
  const { verifyReaderReport } = await import("../../scripts/public-qa/readers/verify-report.mjs");
  const job = load(read(".github/workflows/public-50-readers.yml")).jobs.speech;
  const command = job.steps.find((s) =>
    s.run?.includes("scripts/public-qa/readers/playwright.config.mjs"),
  ).run;
  assert.match(command, /PLAYWRIGHT_JSON_OUTPUT_FILE=reader\.json /);
  assert.match(command, /node scripts\/public-qa\/readers\/verify-report\.mjs/);
  assert.ok(job.steps.some((s) => s.with?.path?.split("\n").includes("reader.json")));
  for (const text of textSizes)
    for (const { reader, channel, engine, contrast } of job.strategy.matrix.host) {
      const profile = "phone412",
        browser = channel || engine;
      const env = {
        KOVA_BUILD_SHA: sha,
        PROFILE: profile,
        ENGINE: engine,
        KOVA_CHANNEL: channel,
        KOVA_READER: reader,
        KOVA_READER_TEXT: String(text),
        KOVA_READER_CONTRAST: contrast,
      };
      const specs = [];
      for (const [index, route] of routes.entries())
        for (const theme of themes)
          for (const motion of ["reduce", "no-preference"]) {
            const title = [
              reader,
              browser,
              profile,
              index + 1,
              route,
              theme,
              motion,
              text,
              contrast,
            ].join(" ");
            const snapshot = {
              width: profiles[profile][0],
              height: profiles[profile][1],
              dark: theme === "dark",
              reduced: motion === "reduce",
              font: (16 * text) / 100,
              more: contrast === "more",
              forced: contrast === "forced",
            };
            const record = {
              sha,
              reader,
              profile,
              system: reader === "nvda" ? "win32" : "linux",
              route,
              theme,
              motion,
              browser,
              text,
              contrast,
              baseFont: 16,
              beforeHeading: snapshot,
              beforeTraversal: snapshot,
              afterTraversal: snapshot,
              heading: "Sample heading",
              headingSpeech: ["Sample", "heading"],
              focusName: "Skip to content",
              focusSpeech: ["Skip to content link"],
              nextName: "Second",
              nextSpeech: ["Second link"],
              reverseName: "Skip to content",
              reverseSpeech: ["Skip to content link"],
              skip: {
                before: "http://127.0.0.1:4189" + route.split("#")[0],
                after: "http://127.0.0.1:4189" + route.split("#")[0] + "#main-content",
                landmark: "main#main-content",
                insideMain: true,
                comparison: route === "/pricing#compare-plans",
                contentName: "Help",
                contentSpeech: ["Help link"],
                resumeNextName: "Second",
                resumeNextSpeech: ["Second link"],
                resumeName: "Skip to content",
                resumeSpeech: ["Skip to content link"],
              },
              traversal: {
                count: 3,
                controls: [
                  { index: 0, name: "Skip to content", speech: ["Skip to content link"] },
                  { index: 1, name: "Second", speech: ["Second link"] },
                  { index: 2, name: "Help", speech: ["Help link"] },
                ],
              },
            };
            const attachment = {
              name: "speech",
              contentType: "application/json",
              body: Buffer.from(JSON.stringify(record)).toString("base64"),
            };
            specs.push({
              title,
              tests: [
                {
                  status: "expected",
                  expectedStatus: "passed",
                  results: [{ status: "passed", attachments: [attachment] }],
                },
              ],
            });
          }
      const report = {
        stats: { expected: 200, skipped: 0, flaky: 0, unexpected: 0 },
        errors: [],
        suites: [{ specs }],
      };
      verifyReaderReport(report, env);
      const check = (replacement) =>
        verifyReaderReport({ ...report, suites: [{ specs: replacement }] }, env);
      assert.throws(() => check(specs.slice(1)));
      assert.throws(() => check([specs[1], ...specs.slice(1)]));
      const attachments = specs[0].tests[0].results[0].attachments;
      const original = attachments.pop();
      assert.throws(() => verifyReaderReport(report, env));
      const data = JSON.parse(Buffer.from(original.body, "base64").toString());
      for (const change of [
        { sha: "old" },
        { route: "/other" },
        { profile: "tablet820" },
        { system: "unknown" },
        { text: text === 100 ? 150 : 100 },
        { contrast: contrast === "normal" ? "more" : "normal" },
        { baseFont: 0 },
        { beforeHeading: undefined },
        { beforeHeading: { ...data.beforeHeading, font: data.beforeHeading.font + 1 } },
        { beforeTraversal: { ...data.beforeTraversal, more: !data.beforeTraversal.more } },
        { afterTraversal: { ...data.afterTraversal, forced: !data.afterTraversal.forced } },
        { afterTraversal: { ...data.afterTraversal, width: data.afterTraversal.width - 1 } },
        { headingSpeech: [] },
        { focusSpeech: ["Wrong label"] },
        { nextSpeech: [] },
        { nextName: "Example", nextSpeech: ["Example link"] },
        { reverseName: "Second", reverseSpeech: ["Second link"] },
        { reverseSpeech: ["Wrong label"] },
        { skip: undefined },
        { skip: { ...data.skip, insideMain: false } },
        { skip: { ...data.skip, contentSpeech: ["Skip to content"] } },
        { skip: { ...data.skip, resumeSpeech: ["Skip to content, stale announcement"] } },
        { traversal: undefined },
        { traversal: { count: 3, controls: data.traversal.controls.toReversed() } },
        { traversal: { count: 1, controls: [] } },
        { traversal: { count: 2, controls: Array(2).fill(data.traversal.controls[0]) } },
        { traversal: { count: 1, controls: [{ index: 0, name: "Help", speech: ["About"] }] } },
      ]) {
        attachments[0] = {
          ...original,
          body: Buffer.from(JSON.stringify({ ...data, ...change })).toString("base64"),
        };
        assert.throws(() => verifyReaderReport(report, env));
      }
    }
});

test("Xcode 27 opens the booted simulator in the selected Device Hub before Safari", () => {
  const runner = read("scripts/public-qa/native-run.sh");
  assert.ok(runner.includes("xcode_contents=/Applications/Xcode_27.0.app/Contents"));
  assert.ok(runner.includes('driver_version="$(/usr/bin/safaridriver --version)"'));
  assert.ok(runner.includes('[[ "$driver_version" == "Included with Safari 27.0"* ]]'));
  assert.ok(runner.includes('[[ "$sdk" == 27.0 ]]'));
  assert.ok(!runner.includes("Xcode_27.2"));
  const steps = [
    'sudo xcode-select --switch "$xcode_contents/Developer"',
    'xcrun simctl bootstatus "$SIM_UDID" -b',
    'hub="$xcode_contents/Applications/DeviceHub.app"',
    'test -d "$hub"',
    'open -a "$hub" "devices://manage/select?id=$SIM_UDID"',
    'xcrun simctl launch "$SIM_UDID" com.apple.mobilesafari',
  ];
  let previous = -1;
  for (const step of steps) {
    const index = runner.indexOf(step);
    assert.ok(index > previous, step);
    previous = index;
  }
  assert.ok(!runner.includes("Simulator.app"));
});

test("Help requires every pagination step with each pointer and both keyboard keys", () => {
  const answers = Array.from({ length: 73 }, () => ({ kind: "answer" }));
  for (const method of ["mouse", "touch", "keyboard"]) {
    const keys = method === "keyboard" ? ["Enter", "Space"] : [method];
    const steps = keys.flatMap((activation) =>
      [24, 48, 72].map((count) => ({
        kind: "pagination",
        activation,
        key: "Show more answers after " + count,
      })),
    );
    const check = (rows) => verifyHelpPagination([...rows, ...answers], method);
    check(steps);
    for (const [index, step] of steps.entries()) {
      assert.throws(() => check(steps.filter((_, i) => i !== index)));
      assert.throws(() => check([...steps, step]));
      assert.throws(() => check(steps.with(index, { ...step, activation: "wrong" })));
    }
    const full = steps.filter((a) => a.key !== "Show more answers after 72");
    verifyHelpPagination([...full, ...answers.slice(0, 72)], method);
  }
});

test("Public control labels and fills switch contrast palettes together", () => {
  const css = read("src/components/public/public-foundation.css");
  const selector = '[data-public-shell] :is(a, button, summary, [role="button"], [role="tab"])';
  assert.ok(css.includes(selector));
  const rule = css.split(selector).at(-1).split("}")[0];
  const transitions = rule
    .match(/transition-property:([^;]+)!important/)[1]
    .split(",")
    .map((name) => name.trim());
  for (const name of ["all", "color", "background", "background-color"])
    assert.ok(!transitions.includes(name));
  for (const name of ["opacity", "transform"]) assert.ok(transitions.includes(name));
});

test("Native zoom requires trusted mouse events on the intended target", () => {
  const audit = read("tests/e2e/public-zoom-audit.mjs");
  assert.match(audit, /measured.width < 1024\) await expect\(menu\).toBeVisible/);
  assert.match(audit, /await zoomClick\(menu\)/);
  assert.match(audit, /await expect\(drawer\).toBeVisible/);
  assert.match(audit, /await expect\(drawer\).toBeHidden/);
  assert.match(audit, /await expect\(box\).toBeFocused/);
  const css = read("src/components/public/public-website.css");
  assert.match(
    css,
    /body:has\(\[data-public-shell\], \.public-website\[data-kova-account-entry\]\)/,
  );
  assert.match(audit, /const before = await headerTop\(\)/);
  assert.match(audit, /await expect\(first\).toHaveAttribute\("href", "#main-content"\)/);
  assert.match(css, /a\.sr-only\[href="#main-content"\]:focus\s*\{\s*position: fixed/);
  assert.match(audit, /expect\(await headerTop\(\)\).toBeCloseTo\(before/);
  const helper = read("scripts/public-qa/zoom-pointer.mjs");
  assert.match(helper, /await locator\.click\(\)/);
  assert.match(helper, /event\.isTrusted/);
  assert.match(helper, /event\.composedPath\(\).includes\(el\)/);
  assert.doesNotMatch(helper, /dispatchEvent|force: true/);
});

test("Selection, hover and focus receipts distinguish manual and empty contrast scans", () => {
  const actions = [
    {
      kind: "selection-contrast",
      contrast: {
        state: "selection",
        passes: 3,
        manual: [[".badge"]],
        followUp: {
          nodes: [{ target: [".badge"], status: "incomplete", points: 9, hits: 8 }],
          additional: [],
        },
      },
    },
    { hover: true, hoverContrast: { state: "hover", passes: 0, manual: [] } },
    { focus: true, focusContrast: { state: "focus", passes: 1, manual: [] } },
  ];
  assert.deepEqual(contrastEvidence(actions), { scans: 3, measured: 4, inconclusive: 1, empty: 1 });
  assert.throws(() => contrastEvidence(actions, true), /Missing selection more/);
  const extra = structuredClone(actions);
  extra[0].contrast.followUp.additional.push([".child"]);
  assert.equal(contrastEvidence(extra).inconclusive, 2);
  delete extra[0].contrast.followUp;
  assert.throws(() => contrastEvidence(extra), /Missing scoped contrast follow-up/);
  const more = structuredClone(actions);
  for (const [i, key] of ["contrast", "hoverContrast", "focusContrast"].entries()) {
    const scan = more[i][key];
    scan.more = { ...scan, state: scan.state + " more" };
  }
  assert.deepEqual(contrastEvidence(more, true), {
    scans: 3,
    measured: 4,
    inconclusive: 1,
    empty: 1,
  });
  for (const [i, key] of ["contrast", "hoverContrast", "focusContrast"].entries()) {
    const bad = structuredClone(more);
    bad[i][key].more.state = bad[i][key].state;
    assert.throws(() => contrastEvidence(bad, true));
  }
  for (const [index, key] of ["contrast", "hoverContrast", "focusContrast"].entries()) {
    for (const patch of [
      undefined,
      { state: "wrong", passes: 1, manual: [] },
      { ...actions[index][key], passes: -1 },
      { ...actions[index][key], manual: null },
    ]) {
      const copy = structuredClone(actions);
      copy[index][key] = patch;
      assert.throws(() => contrastEvidence(copy));
    }
  }
});

test("Handoffs require trusted activation, the same reviewed destination and blocked navigation", () => {
  const destination = "https://kovagpt.com/privacy";
  const intent = {
    href: destination,
    input: "mouse",
    target: "_blank",
    rel: ["noopener", "noreferrer"],
    download: false,
    blocked: true,
    trusted: true,
    onTarget: true,
  };
  verifyHandoff(intent, destination, "mouse");
  for (const patch of [
    { input: "keyboard" },
    { target: "_self" },
    { rel: ["noopener"] },
    { download: true },
    { blocked: false },
    { trusted: false },
    { onTarget: false },
    { href: "https://kovagpt.com/developers/docs" },
  ])
    assert.throws(() => verifyHandoff({ ...intent, ...patch }, destination, "mouse"));
  for (const href of [
    "http://kovagpt.com/privacy",
    "https://kovagpt.com.example.invalid/privacy",
    "https://user@kovagpt.com/privacy",
    "mailto:support@kovagpt.com?bcc=x",
    "kovagpt://other",
    "http://127.0.0.1:4189/terms",
  ])
    assert.throws(() => verifyHandoff({ ...intent, href }, href, "mouse"));
  for (const href of [
    "mailto:support@kovagpt.com",
    "kovagpt://open",
    "http://127.0.0.1:4189/api/health",
    "http://127.0.0.1:4189/assets/origami-AB12.jpg",
  ])
    verifyHandoff(
      { ...intent, href, input: "touch", download: href.endsWith(".jpg") },
      href,
      "touch",
    );
});

test("USB phone preflight rejects CI, simulators, networked devices and stale previews", async () => {
  const { verifyLabPhone } = await import("../../scripts/public-qa/physical-android.mjs");
  const env = { KOVA_BUILD_SHA: sha, KOVA_TEST_PHONE: "AB1234" };
  const phone = {
    serial: "AB1234",
    transport: "usb:1-2",
    qemu: "",
    bootQemu: "0",
    model: "Test phone",
    hardware: "mobile",
    android: "15",
    airplane: "1",
    wifi: "0",
  };
  assert.deepEqual(verifyLabPhone(env, sha, phone), {
    browser: "Chrome",
    transport: "USB",
    model: "Test phone",
    android: "15",
    labPhone: true,
  });
  for (const change of [
    { CI: "true" },
    { GITHUB_ACTIONS: "true" },
    { KOVA_TEST_PHONE: undefined },
    { KOVA_TEST_PHONE: "different" },
  ])
    assert.throws(() => verifyLabPhone({ ...env, ...change }, sha, phone));
  assert.throws(() => verifyLabPhone(env, "0".repeat(40), phone));
  for (const change of [
    { transport: "local" },
    { qemu: "1" },
    { bootQemu: "1" },
    { hardware: "ranchu" },
    { model: "sdk_gphone64" },
    { wifi: "1" },
    { airplane: "0" },
  ])
    assert.throws(() => verifyLabPhone(env, sha, { ...phone, ...change }));
  assert.throws(() =>
    verifyLabPhone({ ...env, KOVA_TEST_PHONE: "emulator-5554" }, sha, {
      ...phone,
      serial: "emulator-5554",
    }),
  );
});

test("Google Chrome must repeat every standard and reduced Chromium control sweep", () => {
  const jobs = load(read(".github/workflows/public-50-browser.yml")).jobs;
  const chrome = configs.filter((c) => c.browserName === "chromium" && !c.forced);
  assert.equal(chrome.length, 864);
  assert.equal(chrome.length * routes.length * themes.length * pointers.length, 172800);
  for (const motion of ["standard", "reduced"])
    for (const suffix of ["", "_pinch_a", "_pinch_b"]) {
      const name = "chrome_" + motion + suffix;
      const original = jobs["chromium_" + motion + suffix];
      assert.equal(jobs[name].uses, original.uses);
      assert.deepEqual(jobs[name].with, { ...original.with, chrome: true });
      assert.ok(jobs["interaction-coverage"].needs.includes(name));
    }
});

test("About artwork has sufficient real source pixels", async () => {
  const { default: sharp } = await import("sharp");
  for (const name of ["vision", "future", "structure"]) {
    const img = sharp("public/images/about/" + name + ".webp");
    const { width, height } = await img.metadata();
    assert.ok(width >= 1400 && height >= 230, name);
    const stats = await img.stats();
    assert.ok(
      stats.channels.some((channel) => channel.stdev > 12),
      name,
    );
  }
});

test("Mac Safari rejects off-target Terms clicks and sends one hit-tested mouse action", async () => {
  const { macLinkClick } = await import("../../scripts/public-qa/native-browser.mjs");
  const anchor = {
    scrollIntoView() {},
    getBoundingClientRect: () => ({ left: 120, top: 410, width: 60, height: 24 }),
    contains: (entry) => entry === anchor,
    localName: "a",
  };
  const listeners = {};
  let covered = false,
    wrong = true,
    calls = 0;
  const doc = {
    querySelector: () => anchor,
    elementFromPoint: () => (covered ? null : anchor),
    addEventListener: (type, cb) => {
      listeners[type] = cb;
    },
  };
  const win = {};
  const evaluate = (fn, ...args) =>
    Function(
      "document",
      "window",
      "args",
      "return (" + fn.toString() + ")(...args)",
    )(doc, win, args);
  const click = () =>
    macLinkClick(
      evaluate,
      ({ actions: [mouse] }) => {
        calls++;
        assert.equal(mouse.parameters.pointerType, "mouse");
        assert.deepEqual(mouse.actions[0], {
          type: "pointerMove",
          duration: 0,
          origin: "viewport",
          x: 150,
          y: 422,
        });
        assert.deepEqual(
          mouse.actions.map((a) => a.type),
          ["pointerMove", "pointerDown", "pause", "pointerUp"],
        );
        for (const type of ["pointerdown", "click"])
          listeners[type]({
            type,
            pointerType: "mouse",
            isTrusted: true,
            target: anchor,
            composedPath: () => (wrong ? [] : [anchor]),
            clientX: 150,
            clientY: 422,
          });
      },
      'a[href="/terms"]',
    );
  await assert.rejects(click(), /No trusted tap/);
  wrong = false;
  assert.equal((await click()).events.length, 2);
  covered = true;
  await assert.rejects(click(), /Obstructed tap/);
  assert.equal(calls, 2);
});

test("All four image entry points require direct trusted navigation to chat and Back for each input", () => {
  for (const [route, keys] of [
    ["/getting-started", ["prompt"]],
    ["/features/images", ["intro", "principles", "closing"]],
  ]) {
    if (route === "/features/images")
      assert.deepEqual(mainTargets[route], ["/", "/library", "/pricing", "/help/plans"]);
    for (const c of [config, configuration("firefox_reduced", "desktop1280-100", 200)]) {
      for (const input of pointers) {
        const special = requiredScenarios(route, c, input).map(([method, kind, key]) => ({
          method,
          kind,
          key,
          completed: true,
          ...(kind === "image-chat"
            ? {
                click: {
                  trusted: true,
                  input: method,
                  href: "http://127.0.0.1:4189/",
                },
                back: "http://127.0.0.1:4189" + route,
              }
            : {}),
        }));
        const launches = special.filter((x) => x.kind === "image-chat");
        assert.deepEqual(
          launches.map((x) => [x.method, x.key]),
          methodsFor(c, input).flatMap((m) => keys.map((k) => [m, k])),
        );
        const normal = methodsFor(c, input).flatMap((method) =>
          mainTargets[route].map((mainTarget) => ({ method, completed: true, mainTarget })),
        );
        const check = (rows) =>
          verifyPaths(
            { actions: [...rows, ...normal], specialActions: rows.length },
            c,
            route,
            input,
          );
        assert.equal(check(special), special.length);
        for (const a of launches) {
          assert.throws(() => check(special.filter((x) => x !== a)));
          for (const patch of [
            { click: { ...a.click, trusted: false } },
            { click: { ...a.click, input: a.method === "touch" ? "mouse" : "touch" } },
            { click: { ...a.click, href: a.click.href + "images" } },
            { back: "http://127.0.0.1:4189/" },
            { completed: false },
          ])
            assert.throws(() => check(special.map((x) => (x === a ? { ...a, ...patch } : x))));
        }
      }
    }
  }
});
