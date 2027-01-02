import { PUBLIC_WEBSITE_FOOTER } from "../../src/lib/public-website-footer.mjs";
import assert from "node:assert/strict";
import { mainTargets, modelArticles, requiredScenarios } from "./paths.mjs";
import { verifyHandoff } from "./handoffs.mjs";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync, appendFileSync } from "node:fs";
import {
  allConfigurations,
  register,
  manualPath,
  routes,
  themes,
  pointers,
  methodsFor,
  tiers,
  selected,
} from "./matrix.mjs";

const { paths, unlinked } = register(readFileSync("docs/public-destination-review.md", "utf8"));
const pages = routes.flatMap((route, i) =>
  themes.flatMap((theme) =>
    pointers.map((input) => ({
      route,
      theme,
      input,
      file: i + 1 + "-" + theme + "-" + input + ".json",
      title: "Controls " + (i + 1) + " " + route + " " + theme + " " + input,
    })),
  ),
);
const titles = [
  ...pages.map((p) => p.title),
  "Independent destination register",
  ...themes.flatMap((t) =>
    [...pointers, "keyboard"].map((m) => "Support request fixture " + t + " " + m),
  ),
  ...themes.flatMap((t) =>
    tiers.flatMap((tier) =>
      ["direct", "resume"].flatMap((m) =>
        [...pointers, "keyboard"].map((method) =>
          ["Account fixture", t, tier, m, method].join(" "),
        ),
      ),
    ),
  ),
];
const destinationKeys = themes.flatMap((theme) => paths.map((path) => theme + ":" + path));
function exact(actual, expected) {
  assert.equal(actual.length, expected.length);
  assert.deepEqual([...actual].sort(), [...expected].sort());
}

export function verifyPlaywright(report) {
  const { stats } = report;
  assert.equal(stats.expected, titles.length);
  for (const key of ["skipped", "flaky", "unexpected"]) assert.equal(stats[key], 0);
  assert.deepEqual(report.errors, []);
  const specs = report.suites.flatMap((s) => s.specs);
  exact(
    specs.map((s) => s.title),
    titles,
  );
  for (const spec of specs) {
    assert.equal(spec.tests.length, 1);
    const test = spec.tests[0];
    assert.equal(test.expectedStatus, "passed");
    assert.equal(test.status, "expected");
    assert.deepEqual(
      test.results.map((r) => r.status),
      ["passed"],
    );
  }
}

function identity(report, sha, config) {
  assert.equal(report.sha, sha);
  assert.deepEqual(report.config, config);
  assert.equal(report.browserName, config.browserName);
}

// A matching count and action hash alone do not prove discovery was complete.
// Check the independently pinned page actions and all directed transitions.
export function verifyPaths(r, config, route, input, buildMode) {
  const normal = r.actions.slice(r.specialActions);
  for (const method of methodsFor(config, input)) {
    const actual = new Set(
      normal.filter((a) => a.completed && a.method === method).map((a) => a.mainTarget),
    );
    for (const target of mainTargets[route])
      assert.ok(actual.has(target), route + " missing " + method + " action " + target);
  }
  if (route === "/modes") {
    const articles = normal.filter((a) => a.reader);
    exact(
      articles.map((a) => a.method + a.mainTarget),
      methodsFor(config, input).flatMap((method) => modelArticles.map((hash) => method + hash)),
    );
    for (const article of articles) {
      assert.equal(article.kind, "link");
      assert.equal(article.completed, true);
      assert.equal(article.destination, "http://127.0.0.1:4189/modes" + article.mainTarget);
      assert.deepEqual(article.reader, {
        examples: ["Lite", "Medium", "High", "Extra High", "Max", "Ultra"],
        pricingReturn: true,
        breadcrumb: true,
        allModels: true,
      });
    }
  }
  const expected = requiredScenarios(route, config, input, buildMode);
  const kinds = new Set(expected.map(([, kind]) => kind));
  const observed = r.actions
    .slice(0, r.specialActions)
    .filter((a) => kinds.has(a.kind) && a.completed)
    .map((a) => [a.method, a.kind, a.key]);
  exact(
    observed.map((row) => JSON.stringify(row)),
    expected.map((row) => JSON.stringify(row)),
  );
  for (const action of r.actions
    .slice(0, r.specialActions)
    .filter((a) => a.kind === "image-chat")) {
    assert.deepEqual(action.click, {
      trusted: true,
      input: action.method,
      href: "http://127.0.0.1:4189/",
    });
    assert.equal(action.back, "http://127.0.0.1:4189" + route);
  }
  const activations = (key) =>
    normal
      .filter((a) => a.activation === key && a.completed && a.method === "keyboard")
      .map((a) => JSON.stringify([a.key, a.state]));
  exact(activations("Space"), activations("Enter"));
  return observed.length;
}

const legalDocuments = new Set(["/privacy", "/terms", "/refund"]);

function verifyNavigation({ route, input, outsideDismissal, skipToMenu, drawerExit }, config) {
  assert.deepEqual(
    drawerExit,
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
          restored: config.width < 1024 ? config.width : 820,
        },
  );
  assert.equal(skipToMenu, route !== "/" && config.width < 1024 ? input : null);
  assert.deepEqual(
    outsideDismissal,
    route !== "/" && config.width < 1024 ? { trusted: true, pointer: input, footer: true } : null,
  );
}

export function verifyHelpPagination(items, method) {
  const answers = items.filter((a) => a.kind === "answer").length;
  const expected = [];
  for (const activation of method === "keyboard" ? ["Enter", "Space"] : [method])
    for (let count = 24; count < answers; count += 24)
      expected.push([activation, "Show more answers after " + count]);
  const steps = items.filter((a) => a.kind === "pagination");
  assert.deepEqual(
    steps.map((a) => [a.activation, a.key]),
    expected,
  );
}

export function verifyContrastScan(scan) {
  assert.ok(Number.isSafeInteger(scan.passes) && scan.passes >= 0);
  assert.ok(Array.isArray(scan.manual));
  if (!scan.manual.length) {
    assert.equal(scan.followUp, undefined);
    return;
  }
  assert.ok(Array.isArray(scan.followUp?.nodes), "Missing scoped contrast follow-up");
  const { nodes, additional } = scan.followUp;
  assert.equal(nodes.length, scan.manual.length);
  assert.deepEqual(
    nodes.map((n) => n.target),
    scan.manual,
  );
  assert.ok(Array.isArray(additional));
  for (const target of [...scan.manual, ...additional])
    assert.ok(Array.isArray(target) && target.length > 0);
  for (const node of nodes) {
    if (node.status === "unavailable") {
      assert.equal(node.points, undefined);
      assert.equal(node.hits, undefined);
      continue;
    }
    assert.ok(["pass", "incomplete", "unmeasured"].includes(node.status));
    assert.ok(Number.isSafeInteger(node.points) && node.points >= 0);
    assert.ok(Number.isSafeInteger(node.hits) && node.hits >= 0 && node.hits <= node.points);
  }
}

// Preserve every inconclusive measurement in the detailed report and
// propagate its count to the final receipt. An empty scope is not a pass.
export function contrastEvidence(actions, increased = false) {
  const counts = { scans: 0, measured: 0, inconclusive: 0, empty: 0 };
  const add = (scan, state) => {
    if (increased) {
      scan = scan?.more;
      state += " more";
    }
    assert.equal(scan?.state, state, "Missing " + state + " contrast evidence");
    verifyContrastScan(scan);
    counts.scans++;
    counts.measured += scan.passes;
    counts.inconclusive += scan.manual.length + (scan.followUp?.additional.length ?? 0);
    if (!scan.passes && !scan.manual.length) counts.empty++;
  };
  for (const action of actions) {
    if (action.kind === "selection-contrast") add(action.contrast, "selection");
    if (action.focus) add(action.focusContrast, "focus");
    if (action.hover) add(action.hoverContrast, "hover");
  }
  return counts;
}

export function artworkSummary(rows, route) {
  assert.ok(Array.isArray(rows), "Missing image inventory");
  const shortfalls = new Set();
  for (const r of rows) {
    assert.ok(typeof r.path === "string" && r.path.length > 0);
    for (const k of ["width", "height", "dpr"]) assert.ok(Number.isFinite(r[k]) && r[k] > 0);
    for (const k of ["cssWidth", "cssHeight", "scale"])
      assert.ok(Number.isFinite(r[k]) && r[k] >= 0);
    assert.equal(typeof r.scalable, "boolean");
    assert.ok(
      ["auto", "smooth", "high-quality"].includes(r.imageRendering),
      "Missing or pixelated image rendering on " + r.path,
    );
    assert.ok(Array.isArray(r.filters), "Missing image filter evidence on " + r.path);
    for (const filter of r.filters) {
      assert.ok(typeof filter === "string" && filter.length > 0);
      for (const [, radius] of filter.matchAll(/\bblur\(([^)]*)\)/gi)) {
        assert.match(radius.trim(), /^0(?:\.0+)?(?:px)?$/, "CSS blur on " + r.path + ": " + filter);
      }
    }
    const ratios = [r.cssWidth / r.width, r.cssHeight / r.height];
    const scale =
      r.fit === "contain"
        ? Math.min(...ratios)
        : r.fit === "scale-down"
          ? Math.min(1, ...ratios)
          : r.fit === "none"
            ? 1
            : Math.max(...ratios);
    assert.ok(Math.abs(r.scale - scale) < 1e-6);
    const visualScale = r.visualScale ?? 1;
    assert.ok(Number.isFinite(visualScale) && visualScale > 0);
    const demand = scale * r.dpr * visualScale;
    if (r.visualScale !== undefined) {
      assert.equal(r.requiredWidth, Math.ceil(r.width * demand));
      assert.equal(r.requiredHeight, Math.ceil(r.height * demand));
    }
    assert.equal(r.densityShortfall, !r.scalable && demand > 1.01);
    if (r.path === "/images/classroom-hero-restored-768.webp")
      assert.ok(r.dpr < 2 && demand <= 1.01, "Higher resolution classroom artwork available");
    if (r.densityShortfall) shortfalls.add(r.path);
  }
  if (route === "/overview") {
    const subjects = new Set();
    for (const row of rows.filter((r) => r.subject)) {
      assert.equal(row.path, "/images/overview/editorial-watercolors.avif");
      assert.ok(
        row.width >= 1536 &&
          row.height >= 1024 &&
          row.cssWidth <= row.width + 0.5 &&
          row.cssHeight <= row.height + 0.5,
      );
      subjects.add(row.subject);
    }
    exact(
      [...subjects],
      ["models", "research", "create", "work", "voice", "workspace", "connections", "api"],
    );
  }
  if (route === "/") {
    const classroom = rows.filter((r) =>
      /^\/images\/classroom-hero-restored(?:-768)?\.webp$/.test(r.path),
    );
    assert.ok(
      classroom.length &&
        classroom.every((r) => !r.scalable && r.cssWidth > 0 && r.cssHeight > 0 && r.scale <= 1.01),
      "Missing or enlarged classroom artwork",
    );
  }
  if (route === "/about") {
    for (const name of ["vision", "structure", "future"])
      assert.ok(rows.some((r) => r.path === "/images/about/" + name + ".webp" && r.width >= 1400));
  }
  if (route === "/features") {
    for (const [name, width, height] of [
      ["ink-circle", 640, 470],
      ["ideas-in-motion", 1400, 400],
      ["pigment-bloom", 640, 476],
    ]) {
      const images = rows.filter((r) => r.path === "/images/features/" + name + ".avif");
      assert.ok(images.length, "Missing Features artwork " + name);
      for (const r of images) {
        assert.ok(!r.scalable && r.width >= width && r.height >= height);
        assert.ok(
          r.cssWidth > 0 &&
            r.cssHeight > 0 &&
            r.cssWidth <= r.width + 0.5 &&
            r.cssHeight <= r.height + 0.5,
          "Enlarged Features artwork " + name,
        );
      }
    }
  }
  for (const row of rows)
    if (!row.scalable)
      assert.ok(row.scale <= 1.01, "Raster enlarged beyond its source at CSS size: " + row.path);
  return { checked: rows.length, shortfalls: [...shortfalls] };
}

export function verifyPage(r, sha, config, route, theme, input) {
  artworkSummary(r.artwork, route);
  for (const image of r.artwork) {
    assert.ok(Math.abs(image.dpr - config.dpr) < 0.005, "Different artwork device density");
    assert.ok(Number.isFinite(image.visualScale) && image.visualScale > 0, "Missing artwork zoom");
  }
  if (config.pinch > 100 && r.artwork.length)
    assert.ok(
      r.artwork.some((image) => Math.abs(image.visualScale - config.pinch / 100) < 0.005),
      "Artwork was never measured at the requested pinch zoom",
    );
  verifyPaths(r, config, route, input);
  assert.ok(pointers.includes(input));
  assert.equal(r.input, input);
  identity(r, sha, config);
  assert.equal(r.route, route);
  assert.equal(r.theme, theme);
  assert.equal(r.environment.dark, theme === "dark");
  assert.equal(r.environment.reduce, config.motion === "reduced");
  assert.equal(r.environment.iphone, config.iphone);
  assert.equal(r.environment.forced, config.forced);
  if (config.browserName === "firefox") {
    assert.deepEqual(r.environment.screen, [config.width, config.height]);
  }
  assert.ok(Math.abs(r.environment.dpr - config.dpr) < 0.005);
  if (config.pinch > 100) {
    assert.ok(Math.abs(r.environment.scale - config.pinch / 100) < 0.005);
    for (const action of r.actions.slice(r.specialActions))
      assert.ok(Math.abs(action.scale - config.pinch / 100) < 0.005);
  }
  assert.equal(r.reloaded, true);
  assert.deepEqual(
    r.pinch,
    input === "touch" && config.touch && config.pinch === 100 && config.browserName === "chromium"
      ? [125, 150, 200, 300, 400]
      : [],
  );
  assert.ok(r.keyboard.length > 0);
  assert.ok(r.reverseKeyboard.length > 0);
  assert.equal(r.navigationChecked, true);
  verifyNavigation(r, config);
  assert.equal(r.footer, 1);
  assert.ok(["links", "accordion"].includes(r.footerMode));
  const switches = r.actions.filter((a) => a.kind === "footer-switch");
  const required =
    r.footerMode === "links"
      ? []
      : methodsFor(config, input).flatMap((method) =>
          PUBLIC_WEBSITE_FOOTER.flatMap((_, from) =>
            PUBLIC_WEBSITE_FOOTER.map((_, to) => method + " " + from + "/" + to),
          ),
        );
  exact(
    switches.map((a) => a.method + " " + a.key),
    required,
  );
  assert.ok(r.accessibilityTreeSize > 0);
  assert.ok(r.actions.every((a) => [input, "keyboard"].includes(a.method)));
  for (const event of [
    "keydown",
    input === "touch" ? "touchstart" : "mousedown",
    "pointer-" + input,
  ])
    assert.ok(r.inputs.includes(event));
  assert.deepEqual(r.issues, []);
  assert.equal(r.done, true);
  assert.ok(r.discovered > 0 && Number.isInteger(r.specialActions) && r.specialActions >= 0);
  assert.equal(r.actions.length, r.discovered + r.specialActions);
  assert.ok(r.actions.every((a) => a.completed === true && a.kind));
  contrastEvidence(r.actions);
  contrastEvidence(r.actions, true);
  for (const a of r.actions.slice(0, r.specialActions)) {
    if (a.kind !== "example-handoff") continue;
    const [product, target] = JSON.parse(a.key);
    assert.equal(a.manual, true);
    verifyHandoff(a.handoff, a.destination, a.method);
    assert.equal(a.handoff.download, product === "create");
    if (a.handoff.download) assert.ok(Number.isSafeInteger(a.sampleBytes) && a.sampleBytes > 4);
    else assert.equal(a.destination, target);
  }
  for (const a of r.actions.slice(r.specialActions)) {
    if (a.method === "mouse") assert.equal(a.hover, true);
    if (a.kind === "handoff-only" || a.manual || a.handoff) {
      assert.equal(a.kind, "handoff-only");
      assert.equal(a.manual, true);
      verifyHandoff(a.handoff, a.destination, a.method);
    }
  }
  const skip = r.actions.slice(r.specialActions).filter((a) => a.skipFocus === true);
  assert.equal(skip.length, 1, route + " must transfer keyboard focus to main");
  assert.equal(skip[0].method, "keyboard");
  assert.equal(skip[0].kind, "link");
  assert.equal(skip[0].focus, true);
  assert.equal(
    skip[0].destination,
    "http://127.0.0.1:4189" + route.split("#")[0] + "#main-content",
  );
  const back = r.actions.slice(r.specialActions).filter((a) => a.backToTop === true);
  exact(
    back.map((a) => a.method),
    legalDocuments.has(route) ? [input, "keyboard"] : [],
  );
  for (const link of back) {
    assert.notEqual(link.skipFocus, true);
    assert.equal(link.kind, "link");
    assert.equal(link.focus, true);
    assert.equal(link.destination, skip[0].destination);
    assert.equal(link.mainTarget, "#main-content");
  }
  const ids = r.actions
    .slice(r.specialActions)
    .map((a) => JSON.stringify([a.key, a.value, a.state, a.method]));
  assert.equal(new Set(ids).size, r.discovered);
  assert.equal(createHash("sha256").update(ids.sort().join("\n")).digest("hex"), r.actionIds);
  for (const method of methodsFor(config, input)) {
    const items = r.actions.filter((a) => a.method === method);
    assert.ok(items.length);
    const count = (kind) => items.filter((a) => a.kind === kind).length;
    for (const target of mainTargets[route]) {
      if (!["kovagpt://open", "mailto:support@kovagpt.com", "/api/health"].includes(target))
        continue;
      const url = new URL(target, "http://127.0.0.1:4189").href;
      assert.ok(
        items.some(
          (a) => a.mainTarget === target && a.kind === "handoff-only" && a.destination === url,
        ),
      );
    }
    if (route === "/overview") {
      assert.equal(count("local-media"), 1);
      verifyMedia(
        items.find((a) => a.kind === "local-media"),
        config.motion,
      );
      assert.equal(count("quiz"), 6);
      assert.equal(count("gallery"), 11);
    }
    if (route === "/features/library") assert.equal(count("library"), 10);
    if (route === "/contact-support") assert.ok(count("support-answer") >= 1000);
    if (route === "/help") {
      assert.ok(count("answer") >= 1000);
      verifyHelpPagination(items, method);
    }
  }
}

export function verifyPlayback(playback) {
  assert.match(playback.digest, /^[a-f0-9]{64}$/);
  assert.ok(
    playback.bytes > 0 &&
      playback.duration > 0 &&
      Math.abs(playback.duration - playback.decoded) < 0.2,
  );
  assert.deepEqual(
    playback.events.filter((e) => e !== "pause"),
    ["playing", "seeked", "playing", "ended"],
  );
  assert.ok(
    playback.events.indexOf("pause") > 0 &&
      playback.events.indexOf("pause") < playback.events.indexOf("seeked"),
  );
}

export function verifyMedia({ downloads, playback, replay }, motion) {
  assert.deepEqual(
    downloads.map((x) => x.label),
    ["Origami", "Watercolor", "Interior design"],
  );
  for (const item of downloads) {
    assert.match(item.sha256, /^[a-f0-9]{64}$/);
    assert.match(item.pixels, /^[a-f0-9]{64}$/);
    assert.ok(item.bytes > 4);
  }
  assert.equal(new Set(downloads.map((x) => x.pixels)).size, 3);
  verifyPlayback(playback);
  assert.equal(replay.reduced, motion === "reduced");
  assert.ok(replay.length > 0 && replay.frames >= 3 && replay.partial < replay.frames);
  assert.equal(replay.interrupted, !replay.reduced);
  assert.equal(replay.feedback, replay.reduced);
  assert.ok(Number.isFinite(replay.drift) && replay.drift >= 0 && replay.drift <= 1);
  if (replay.reduced) assert.equal(replay.partial, 0);
  else assert.ok(replay.partial >= 2);
}

export function verifyDestinations(d, sha, config) {
  identity(d, sha, config);
  assert.deepEqual(d.failures, []);
  exact(
    d.results.map((x) => x.theme + ":" + x.path),
    destinationKeys,
  );
  for (const x of d.results) {
    assert.equal(!!x.manual, manualPath(x.path));
    if (x.manual) continue;
    assert.ok(x.http >= 200 && x.http < 300);
    const url = new URL(x.final);
    assert.equal(url.origin, "http://127.0.0.1:4189");
    if (x.path === "/images") assert.equal(x.final, "http://127.0.0.1:4189/");
    assert.equal(!!x.redirectReview, x.final !== new URL(x.path, url.origin).href);
  }
}

const read = (file) => JSON.parse(readFileSync(file, "utf8"));
// A run label or a Chrome/ user-agent substring cannot distinguish Edge,
// Chrome and Chromium. Require the branded browser's own client hints.
export function verifyBrand(channel, brands) {
  if (channel === "engine") return;
  assert.ok(["chrome", "msedge"].includes(channel));
  const expected = channel === "chrome" ? "Google Chrome" : "Microsoft Edge";
  assert.ok(Array.isArray(brands), "Missing browser identity");
  const selected = brands.filter((b) => ["Google Chrome", "Microsoft Edge"].includes(b.brand));
  assert.deepEqual(
    selected.map((b) => b.brand),
    [expected],
  );
  assert.match(selected[0].version, /^[1-9][0-9]*$/);
}

export function brandedConfigurations(configs) {
  const all = configs.filter((c) => c.browserName === "chromium");
  const standard = all.filter((c) => !c.forced);
  const forced = all.filter((c) => c.forced);
  assert.equal(standard.length, 864);
  assert.equal(forced.length, 864);
  for (const list of [standard, forced]) {
    assert.equal(list.length * pages.length, 172800);
    assert.equal(new Set(list.map((c) => c.key)).size, list.length);
  }
  exact(
    forced.map((c) => c.key),
    standard.map((c) => c.key.replace(/^chromium_/, "forced_")),
  );
  return all;
}

function collect(sha, config) {
  const channel =
    process.env.KOVA_FULL_EDGE === "true"
      ? "msedge"
      : process.env.KOVA_FULL_CHROME === "true"
        ? "chrome"
        : "engine";
  verifyPlaywright(read("control-results.json"));
  const dir = "public-interactions/";
  exact(readdirSync(dir), [...pages.map((p) => p.file), "destinations.json"]);
  const d = read(dir + "destinations.json");
  verifyDestinations(d, sha, config);
  const manual = new Set(unlinked),
    blocked = new Set();
  for (const x of d.results)
    if (x.manual || x.redirectReview) manual.add(x.path + " -> " + (x.final || "manual"));
  const cases = pages.map(({ route, theme, file, input }) => {
    const r = read(dir + file);
    verifyPage(r, sha, config, route, theme, input);
    verifyBrand(channel, r.environment.brands);
    for (const a of r.actions) {
      if (a.expected) manual.add(route + " -> " + a.expected + " -> " + a.destination);
      if (a.manual) manual.add(route + " -> " + a.destination);
    }
    for (const b of r.blocked) blocked.add(route + " " + b);
    const artwork = artworkSummary(r.artwork, route);
    for (const path of artwork.shortfalls)
      manual.add(route + " " + theme + " image density review " + path);
    return {
      route,
      theme,
      input,
      ...(channel === "engine" ? {} : { brands: r.environment.brands }),
      artwork,
      outsideDismissal: r.outsideDismissal,
      skipToMenu: r.skipToMenu,
      drawerExit: r.drawerExit,
      ...(route === "/modes"
        ? {
            articleExamples: r.actions.reduce(
              (sum, a) => sum + (a.reader?.examples.length ?? 0),
              0,
            ),
          }
        : {}),
      ...(legalDocuments.has(route)
        ? { backToTop: r.actions.filter((a) => a.backToTop).map((a) => a.method) }
        : {}),
      skipFocus: r.actions.some((a) => a.skipFocus === true),
      pinchZooms: r.pinch.length,
      actions: r.actions.length,
      scenarios: verifyPaths(r, config, route, input),
      disabled: r.disabled.length,
      handoffs: r.actions.filter((a) => a.manual).length,
      contrast: contrastEvidence(r.actions),
      moreContrast: contrastEvidence(r.actions, true),
      actionIds: r.actionIds,
    };
  });
  const receipt = {
    channel,
    sha,
    config,
    cases,
    tests: titles.length,
    destinations: d.results.length,
    visits: d.results.filter((x) => !x.manual).length,
    manual: [...manual],
    blocked: [...blocked],
  };
  writeFileSync("receipt.json", JSON.stringify(receipt));
}

export function verifyReceipt(r, sha, config) {
  assert.equal(r.sha, sha);
  assert.deepEqual(r.config, config);
  assert.equal(r.tests, titles.length);
  assert.equal(r.destinations, destinationKeys.length);
  assert.equal(r.visits, 2 * paths.filter((path) => !manualPath(path)).length);
  exact(
    r.cases.map((c) => c.route + " " + c.theme + " " + c.input),
    pages.map((p) => p.route + " " + p.theme + " " + p.input),
  );
  for (const c of r.cases) {
    verifyBrand(r.channel, c.brands);
    assert.ok(Number.isSafeInteger(c.artwork.checked) && c.artwork.checked >= 0);
    assert.ok(
      Array.isArray(c.artwork.shortfalls) && c.artwork.shortfalls.length <= c.artwork.checked,
    );
    if (c.route === "/") assert.ok(c.artwork.checked >= 1);
    if (c.route === "/about" || c.route === "/features") assert.ok(c.artwork.checked >= 3);
    if (c.route === "/overview") assert.ok(c.artwork.checked >= 8);
    for (const path of c.artwork.shortfalls)
      assert.ok(r.manual.includes(c.route + " " + c.theme + " image density review " + path));
    verifyNavigation(c, config);
    assert.equal(c.skipFocus, true);
    if (legalDocuments.has(c.route)) exact(c.backToTop, [c.input, "keyboard"]);
    if (c.route === "/modes")
      assert.equal(
        c.articleExamples,
        modelArticles.length * 6 * methodsFor(config, c.input).length,
      );
    const required = requiredScenarios(c.route, config, c.input);
    const scenarios = required.length;
    const minimumHandoffs =
      required.filter(([, kind]) => kind === "example-handoff").length +
      (["/status", "/contact", "/download"].includes(c.route)
        ? methodsFor(config, c.input).length
        : 0);
    assert.ok(c.handoffs >= minimumHandoffs && c.handoffs <= c.actions);
    for (const counts of [c.contrast, c.moreContrast]) {
      for (const key of ["scans", "measured", "inconclusive", "empty"])
        assert.ok(Number.isSafeInteger(counts[key]) && counts[key] >= 0);
      // Every page has a focused skip link in addition to the selection scans.
      assert.ok(counts.scans > required.filter(([, k]) => k === "selection-contrast").length);
      assert.ok(counts.empty <= counts.scans);
      assert.ok(counts.measured + counts.inconclusive + counts.empty >= counts.scans);
    }
    assert.equal(c.contrast.scans, c.moreContrast.scans);
    assert.equal(c.scenarios, scenarios);
    assert.ok(
      Number.isSafeInteger(c.actions) &&
        c.actions >= scenarios + mainTargets[c.route].length * methodsFor(config, c.input).length,
    );
    assert.equal(
      c.pinchZooms,
      c.input === "touch" &&
        config.touch &&
        config.pinch === 100 &&
        config.browserName === "chromium"
        ? 5
        : 0,
    );
    assert.match(c.actionIds, /^[0-9a-f]{64}$/);
    for (const n of [c.handoffs, c.disabled]) assert.ok(Number.isSafeInteger(n) && n >= 0);
  }
}
export function verifyKeys(names) {
  exact(
    names,
    allConfigurations().map((c) => "controls-" + c.key),
  );
}
export function reviewTotals() {
  return {
    configurations: 0,
    states: 0,
    actions: 0,
    scenarios: 0,
    handoffs: 0,
    disabled: 0,
    registered: 0,
    visits: 0,
    fixtureTests: 0,
    pinchZooms: 0,
    contrast: { scans: 0, measured: 0, inconclusive: 0, empty: 0 },
    moreContrast: { scans: 0, measured: 0, inconclusive: 0, empty: 0 },
  };
}

export function includeReview(totals, r, manual, blocked, channel) {
  assert.equal(r.channel, channel);
  assert.ok(Array.isArray(r.manual) && Array.isArray(r.blocked));
  totals.configurations++;
  totals.states += r.cases.length;
  totals.registered += r.destinations;
  totals.visits += r.visits;
  totals.fixtureTests += r.tests - r.cases.length - 1;
  for (const row of r.cases) {
    for (const k of ["actions", "scenarios", "handoffs", "disabled", "pinchZooms"])
      totals[k] += row[k];
    for (const k of Object.keys(totals.contrast)) totals.contrast[k] += row.contrast[k];
    for (const k of Object.keys(totals.moreContrast)) totals.moreContrast[k] += row.moreContrast[k];
  }
  for (const x of r.manual) manual.add(x);
  for (const x of r.blocked) blocked.add(x);
}

function reconcile(sha) {
  const configs = allConfigurations();
  const errors = [],
    manual = new Set(unlinked),
    blocked = new Set();
  const totals = reviewTotals();
  const branded = { chrome: reviewTotals(), msedge: reviewTotals() };
  try {
    verifyKeys(readdirSync("evidence"));
  } catch {
    errors.push("Missing or unexpected artifacts");
  }
  for (const c of configs) {
    try {
      const r = read("evidence/controls-" + c.key + "/receipt.json");
      verifyReceipt(r, sha, c);
      includeReview(totals, r, manual, blocked, "engine");
    } catch (e) {
      errors.push(c.key + " " + e.message.slice(0, 200));
    }
  }
  const chrome = brandedConfigurations(configs);
  totals.chromeStates = 0;
  try {
    exact(
      readdirSync("chrome-evidence"),
      chrome.map((c) => "chrome-controls-" + c.key),
    );
  } catch {
    errors.push("Missing or unexpected Chrome artifacts");
  }
  for (const c of chrome) {
    try {
      const r = read("chrome-evidence/chrome-controls-" + c.key + "/receipt.json");
      assert.equal(r.channel, "chrome");
      verifyReceipt(r, sha, c);
      includeReview(branded.chrome, r, manual, blocked, "chrome");
      totals.chromeStates += r.cases.length;
    } catch (e) {
      errors.push("Chrome " + c.key + " " + e.message.slice(0, 200));
    }
  }
  assert.equal(chrome.length, 1728);
  if (totals.chromeStates !== 345600) errors.push("Incomplete Chrome reviews");
  totals.edgeStates = 0;
  try {
    exact(
      readdirSync("edge-evidence"),
      chrome.map((c) => "edge-controls-" + c.key),
    );
  } catch {
    errors.push("Missing or unexpected Edge artifacts");
  }
  for (const c of chrome) {
    try {
      const r = read("edge-evidence/edge-controls-" + c.key + "/receipt.json");
      assert.equal(r.channel, "msedge");
      verifyReceipt(r, sha, c);
      includeReview(branded.msedge, r, manual, blocked, "msedge");
      totals.edgeStates += r.cases.length;
    } catch (e) {
      errors.push("Edge " + c.key + " " + e.message.slice(0, 200));
    }
  }
  assert.equal(chrome.length, 1728);
  if (totals.edgeStates !== 345600) errors.push("Incomplete Edge reviews");
  for (const [channel, reviews] of Object.entries(branded)) {
    const expected = chrome.filter((c) => c.touch && c.pinch === 100).length * 500;
    if (reviews.pinchZooms !== expected) errors.push(channel + " incomplete pinch checks");
  }
  const jobs = JSON.parse(process.env.JOB_RESULTS);
  for (const [job, { result }] of Object.entries(jobs))
    if (result !== "success") errors.push(job + " " + result);
  const message =
    "Verified " +
    totals.configurations +
    "/" +
    configs.length +
    " configurations and " +
    totals.states +
    "/" +
    configs.length * pages.length +
    " engine reviews plus " +
    totals.chromeStates +
    "/345600 Google Chrome reviews plus " +
    totals.edgeStates +
    "/345600 Microsoft Edge reviews at " +
    sha +
    ". " +
    totals.actions +
    " engine actions include " +
    totals.scenarios +
    " required scenario steps and " +
    totals.handoffs +
    " intercepted handoffs. Interaction contrast measured " +
    totals.contrast.measured +
    " nodes, with " +
    totals.contrast.inconclusive +
    " inconclusive nodes and " +
    totals.contrast.empty +
    " scans without applicable text. " +
    totals.moreContrast.scans +
    " increased-contrast checks measured " +
    totals.moreContrast.measured +
    " nodes with " +
    totals.moreContrast.inconclusive +
    " inconclusive nodes. " +
    totals.pinchZooms +
    " mobile visual zoom and focus checks. " +
    totals.visits +
    " actual local visits out of " +
    totals.registered +
    " engine destination entries. " +
    Object.entries(branded)
      .map(
        ([channel, reviews]) =>
          channel +
          ": " +
          reviews.actions +
          " actions, " +
          reviews.handoffs +
          " intercepted handoffs, " +
          reviews.contrast.measured +
          " measured and " +
          reviews.contrast.inconclusive +
          " inconclusive contrast nodes, " +
          reviews.moreContrast.scans +
          " increased-contrast scans with " +
          reviews.moreContrast.inconclusive +
          " inconclusive nodes. ",
      )
      .join("") +
    errors.length +
    " coverage errors. Manual and external review remains separate. Batch 3 is on hold.";
  writeFileSync(
    "interaction-summary.json",
    JSON.stringify(
      {
        sha,
        totals,
        branded,
        errors,
        manual: [...manual],
        blockedRequests: [...blocked],
        batch3: "hold",
      },
      null,
      2,
    ),
  );
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + "\n");
  console.log(message);
  if (errors.length || totals.states !== 467200 || totals.pinchZooms !== 112000)
    process.exitCode = 1;
}
if (import.meta.main) {
  const sha = process.env.KOVA_BUILD_SHA;
  assert.match(sha, /^[0-9a-f]{40}$/);
  if (process.argv[2] === "collect") collect(sha, selected());
  else if (process.argv[2] === "reconcile") reconcile(sha);
  else throw Error("Expected collect or reconcile");
}
