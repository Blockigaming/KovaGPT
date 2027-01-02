import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import sharp from "sharp";
import { profiles, themes } from "../../scripts/public-qa/matrix.mjs";
import {
  captureViewport,
  profilePages,
  verifyProfilePart,
  verifyProfileImage,
  verifyProfileRow,
} from "../../scripts/public-qa/native-safari-profiles.mjs";

import { expectedSecondary } from "../../scripts/public-qa/secondary-controls.mjs";
import { linkFixture } from "./public-artwork-fixtures.mjs";
import { PUBLIC_WEBSITE_FOOTER } from "../../src/lib/public-website-footer.mjs";
import { artworkFixture } from "./public-artwork-fixtures.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { nativePages, verifyNative } from "../../scripts/public-qa/native-parts.mjs";

import { groups, transitions, switchbacks, triples } from "../../scripts/public-qa/paths.mjs";
import { nativeInput } from "../../scripts/public-qa/native-browser.mjs";
import { expectedNativeSupport } from "../../scripts/public-qa/native-support.mjs";
import { expectedNativeAccount } from "../../scripts/public-qa/native-account.mjs";
import { expectedScenarios } from "../../scripts/public-qa/native-scenarios.mjs";
import { verifyPresets } from "../../scripts/public-qa/native-groups.mjs";
import { includeReview, reviewTotals } from "../../scripts/public-qa/coverage.mjs";

function sample(route, theme, percent, pointer) {
  const link = (path) => ({
    href: "http://127.0.0.1:4189" + path,
    trusted: true,
    intercepted: true,
    onTarget: true,
  });
  const artwork = artworkFixture(route);
  const before =
    "http://127.0.0.1:4189" +
    route.split("#")[0] +
    (route === "/changelog" ? "?category=All&page=1" : "");
  return {
    skip: {
      before,
      url: before + "#main-content",
      focus: "main-content",
      events: [
        { type: "pointerdown", pointer, trusted: true, onTarget: true },
        { type: "click", trusted: true, onTarget: true },
      ],
    },
    width: 390,
    height: 844,
    layout: { clientWidth: 390, desktopHeader: false, tabletCards: false },
    overflow: 0,
    dpr: 2,
    text: { base: 16, percent, start: (16 * percent) / 100, end: (16 * percent) / 100 },
    artwork,
    review: { checked: artwork.length, shortfalls: [] },
    navigation: {
      header: (route === "/"
        ? ["/"]
        : [
            "/",
            "/",
            "/about",
            "/features",
            "/use-cases",
            "/business",
            "/pricing",
            "/download",
            "/review",
            "/",
          ]
      ).map(link),
      footer: [
        link("/"),
        ...PUBLIC_WEBSITE_FOOTER.flatMap((g) => g.links.map((item) => link(item.to))),
      ],
      compact: true,
      toggles: PUBLIC_WEBSITE_FOOTER.flatMap((g) => [
        [g.label, true],
        [g.label, false],
      ]),
    },
    touch: 1,
    image: { sha256: "a".repeat(64) },
    secondary: expectedSecondary(route, 390),
    scenarios: expectedScenarios(route),
    support: expectedNativeSupport(route, pointer),
    account: expectedNativeAccount(route, { theme, percent, pointer }),
    nativeControls: [
      ...linkFixture(route),
      { selector: "main summary", open: false, restored: true },
    ],
    nativeGroups: (groups[route] ?? []).map(([selector, names]) => {
      const pairs = [0, ...transitions(names.length)];
      const sequences = triples(names.length);
      const alternating = switchbacks(names.length)
        .filter(([a, b]) => a < b)
        .map(([a, b]) => [b, a, b, a, b, a, b]);
      return {
        selector,
        names,
        presets: selector === ".overview-image-options" ? presetFixture() : [],
        comparisonRestored: route === "/pricing#compare-plans" ? true : undefined,
        outputs:
          names.length ** 2 +
          sequences.length +
          4 * switchbacks(names.length).length +
          5 * alternating.length +
          2,
        returns: switchbacks(names.length),
        alternating,
        pairs: pairs.slice(1).map((_, i) => pairs.slice(i, i + 2)),
        sequences: sequences.slice(2).map((_, i) => sequences.slice(i, i + 3)),
      };
    }),
  };
}

const sha = "a".repeat(40);
const nativeFixture = (target, part) =>
  nativePages(target, part).flatMap(([i, route]) =>
    ["light", "dark"].flatMap((theme) =>
      [100, 125, 150, 200].map((percent) => ({
        percent,
        target,
        theme,
        sha,
        page: i + 1,
        route,
        state: sample(
          route,
          theme,
          percent,
          ["iPhone", "iPad"].includes(target) ? "touch" : "mouse",
        ),
        touchState: sample(route, theme, percent, "touch"),
      })),
    ),
  );

for (const target of ["Mac", "Android", "iPhone", "iPad"]) {
  test(target + " requires 50 unique pages in both themes at four text sizes on one commit", () => {
    const read = (part) => nativeFixture(target, part);
    verifyNative(target, sha, read);
    for (const key of target === "Android" ? ["state", "touchState"] : ["state"]) {
      for (const [route, field] of [
        ["/help", "support"],
        ["/features/reasoning", "account"],
      ]) {
        assert.throws(() =>
          verifyNative(target, sha, (part) => {
            const rows = read(part);
            const match = rows.find((row) => row.route === route);
            if (match) delete match[key][field];
            return rows;
          }),
        );
      }
      for (const mutate of [
        (s) => delete s.skip,
        (s) => (s.skip.focus = ""),
        (s) => (s.skip.before += "?page=2"),
        (s) => (s.skip.url = "https://example.test/#main-content"),
        (s) => (s.skip.events[0].pointer = "pen"),
        (s) => (s.skip.events[1].trusted = false),
        (s) => (s.skip.events[1].onTarget = false),
        (s) => s.text.end++,
        (s) => s.text.start++,
        (s) => s.text.percent++,
        (s) => (s.overflow = 2),
        (s) => s.secondary.push(42),
        (s) => delete s.scenarios,
        (s) => s.nativeGroups[0].outputs--,
        (s) => s.navigation.footer.pop(),
        (s) => (s.navigation.header[0].href = "http://127.0.0.1:4189/other"),
        (s) => (s.navigation.footer[0].trusted = false),
        (s) => s.navigation.toggles.pop(),
        (s) => delete s.artwork,
        (s) => s.review.checked++,

        (s) => s.nativeGroups[0].sequences.pop(),
        (s) => s.nativeGroups[0].returns.pop(),
        (s) => s.nativeGroups[0].alternating.pop(),
        (s) => (s.nativeGroups[0].alternating[0][2] = s.nativeGroups[0].alternating[0][1]),
        (s) => s.nativeGroups[0].returns[0].reverse().pop(),
        (s) => s.nativeGroups[0].pairs.reverse(),
        (s) => (s.nativeControls[0].trusted = false),
        (s) => s.nativeControls.splice(0),
        (s) => (s.nativeControls[0].href = "http://127.0.0.1:4189/other"),
        (s) => delete s.image.sha256,
      ]) {
        let changed = false;
        assert.throws(() =>
          verifyNative(target, sha, (part) => {
            const rows = read(part);
            const row = rows.find((r) => r[key].nativeGroups.length);
            if (row) {
              mutate(row[key]);
              changed = true;
            }
            return rows;
          }),
        );
        assert.ok(changed);
      }
    }
    assert.equal(nativePages(target, 0).length, 50);
    assert.throws(() =>
      verifyNative(target, sha, (part) => read(part).filter((row) => row.percent !== 150)),
    );
    assert.throws(() => verifyNative(target, sha, (part) => read(part).slice(1)));
    assert.throws(() => verifyNative(target, sha, (part) => [...read(part), read(part)[0]]));
    assert.throws(() => verifyNative(target, "b".repeat(40), read));
    assert.throws(() => verifyNative(target, sha, () => [{ ...read(1)[0], failure: "error" }]));
    assert.throws(() => nativePages(target, 11));
  });
}

test("Android activation follows the selected pointer for groups, links and disclosures", () => {
  const driver = { identity: { browser: "Chrome" }, click: () => "mouse", tap: () => "touch" };
  for (const touch of [true, false]) {
    const input = nativeInput(driver, touch);
    assert.equal(input.click(), touch ? "touch" : "mouse");
    assert.equal(input.clickLink(), touch ? "touch" : "mouse");
  }
  assert.throws(() => nativeInput({ ...driver, tap: undefined }, true));
});

test("Channel totals retain manual and blocked handoffs and contrast evidence", () => {
  const manual = new Set(),
    blocked = new Set();
  for (const channel of ["engine", "chrome", "msedge"]) {
    const totals = reviewTotals();
    const row = {
      actions: 8,
      scenarios: 3,
      disabled: 1,
      handoffs: 2,
      pinchZooms: 5,
      contrast: { scans: 4, measured: 12, inconclusive: 1, empty: 0 },
      moreContrast: { scans: 4, measured: 10, inconclusive: 3, empty: 0 },
    };
    const r = {
      channel,
      cases: [row],
      tests: 3,
      destinations: 7,
      visits: 4,
      manual: [channel + " manual"],
      blocked: [channel + " blocked"],
    };
    assert.throws(() => includeReview(totals, r, manual, blocked, "wrong"));
    includeReview(totals, r, manual, blocked, channel);
    assert.equal(totals.actions, 8);
    assert.equal(totals.handoffs, 2);
    assert.deepEqual(totals.contrast, row.contrast);
    assert.deepEqual(totals.moreContrast, row.moreContrast);
    assert.equal(totals.pinchZooms, 5);
    assert.ok(manual.has(channel + " manual"));
    assert.ok(blocked.has(channel + " blocked"));
  }
});

function presetFixture() {
  return ["Origami", "Watercolor", "Interior design"].map((name) => {
    const slug = name.toLowerCase().replaceAll(" ", "-");
    const href = "http://127.0.0.1:4189/assets/" + slug + "-ab_Cd123.jpg";
    return {
      name,
      href,
      source: href,
      filename: "kova-" + slug + ".jpg",
      trusted: true,
      intercepted: true,
      onTarget: true,
    };
  });
}

test("native preset downloads must match the selected local image and be intercepted", () => {
  verifyPresets(presetFixture());
  for (const change of [
    (rows) => rows.pop(),
    (rows) => rows.reverse(),
    (rows) => (rows[1].filename = rows[0].filename),
    (rows) => (rows[1].source = rows[0].href),
    (rows) => (rows[0].source = rows[0].href = "https://example.test/assets/origami-abcd.jpg"),
    (rows) => (rows[2].trusted = false),
    (rows) => (rows[1].intercepted = false),
  ]) {
    const rows = presetFixture();
    change(rows);
    assert.throws(() => verifyPresets(rows));
  }
});

test("native scenarios pin category pages, restored results and all article handoffs", () => {
  const { steps, articles } = expectedScenarios("/changelog");
  assert.equal(steps.length, 45);
  assert.equal(new Set(steps.map((step) => step.category + "/" + step.page)).size, 29);
  assert.equal(articles.length, 100);
  assert.equal(new Set(articles.map((a) => a.href)).size, 100);
  assert.equal(steps.at(-1).category, "All");
  assert.equal(steps.at(-1).page, 1);
  const faq = expectedScenarios("/resources/faq").steps;
  assert.equal(faq.length, 42);
  assert.equal(faq.filter((step) => step.empty).length, 6);
  assert.equal(faq.filter((step) => step.query && step.rows[0]?.[1]).length, 6);
  assert.equal(faq.at(-1).rows.length, 23);
  assert.deepEqual(
    expectedScenarios("/", "supabase").steps.map((step) => step.label ?? step.ready),
    ["Use a password instead", "Show password", "Hide password", "Show password", true],
  );
  assert.deepEqual(
    expectedScenarios("/", "kova").steps.map((step) => step.label),
    ["Create an account", "Log in", "Create an account"],
  );
  assert.deepEqual(
    expectedScenarios("/legal").steps.map((step) => step.links.length),
    [1, 9, 0, 9],
  );
  for (const route of ["/pricing", "/pricing#compare-plans"]) {
    const steps = expectedScenarios(route).steps;
    assert.deepEqual(
      steps.filter((step) => step.open).map((step) => step.rows.length),
      [16, 3, 1, 0, 16, 16],
    );
    assert.equal(steps.at(-1).open, route.includes("#"));
  }
});

test("native report rejects dropped article activations and partial search evidence", () => {
  for (const [targetRoute, change] of [
    ["/changelog", (state) => state.scenarios.articles.pop()],
    ["/changelog", (state) => (state.scenarios.articles[41].trusted = false)],
    ["/changelog", (state) => state.scenarios.steps[2].cards.reverse()],
    ["/resources/faq", (state) => state.scenarios.steps[1].rows.pop()],
    ["/legal", (state) => state.scenarios.steps.pop()],
    ["/", (state) => state.scenarios.steps.splice(1, 1)],
    ["/pricing", (state) => state.scenarios.steps[2].rows.splice(1, 1)],
    ["/overview", (state) => state.nativeGroups.find((item) => item.presets.length).presets.pop()],
  ]) {
    let changed = false;
    assert.throws(() =>
      verifyNative("Mac", sha, (part) => {
        const rows = nativeFixture("Mac", part);
        const row = rows.find((row) => row.route === targetRoute);
        if (row) {
          change(row.state);
          changed = true;
        }
        return rows;
      }),
    );
    assert.ok(changed);
  }
});

function safariFixture(profile, part) {
  const [width, height] = profiles[profile];
  return profilePages(profile, part).flatMap(([i, route]) =>
    themes.map((theme) => {
      const state = sample(route, theme, 100, "mouse");
      const dimensions = { width, height, theme, framed: true };
      if (width > 1024 && route === "/")
        state.navigation.header.push({
          ...state.navigation.header[0],
          href: "http://127.0.0.1:4189/overview",
        });
      if (width >= 1024 && route !== "/") state.navigation.header.shift();
      if (width >= 768) Object.assign(state.navigation, { compact: false, toggles: [] });
      Object.assign(state, dimensions, {
        layout: {
          clientWidth: width,
          desktopHeader: width >= 1024,
          tabletCards: width >= 768 && width < 1024,
        },
        afterInteractions: { ...dimensions },
        image: { width, height, min: 20, max: 250, sha256: "b".repeat(64) },
        url: "http://127.0.0.1:4189" + route,
        agent: "Mozilla/5.0 Version/26.0 Safari/605.1.15",
        secondary: expectedSecondary(route, width),
        actions: [
          ...(route !== "/" && width < 1024 ? ["open and close navigation"] : []),
          ...(route === "/contact-support" ? ["search, clear and return focus"] : []),
          ...(route === "/" ? ["focus sign-in email"] : []),
          ...(route === "/pricing#compare-plans" ? ["open and close comparison"] : []),
        ],
      });
      return {
        sha,
        theme,
        route,
        page: i + 1,
        profile,
        state,
        environment: {
          requested: { browserName: "safari", platformName: "mac" },
          browser: "Safari",
          version: "26.0",
          platform: "macOS",
        },
      };
    }),
  );
}

test("Safari retains exact viewports while independently checking scrollbar-sensitive layouts", () => {
  const useCases = (profile) => safariFixture(profile, 1).find((row) => row.route === "/use-cases");
  const row = useCases("tablet1024");
  const { state } = row;
  state.layout.clientWidth = 1009;
  // With a scrollbar included in media queries, all nine desktop links are required.
  verifyProfileRow(row, "tablet1024", sha);
  state.layout.desktopHeader = false;
  state.layout.tabletCards = true;
  assert.throws(() => verifyProfileRow(row, "tablet1024", sha));
  state.actions.unshift("open and close navigation");
  state.secondary = [18, 8];
  assert.throws(() => verifyProfileRow(row, "tablet1024", sha));
  state.navigation.header.unshift({ ...state.navigation.header[0] });
  verifyProfileRow(row, "tablet1024", sha);
  for (const mutate of [
    (s) => (s.layout.clientWidth = 1024),
    (s) => (s.layout.clientWidth = 1025),
    (s) => (s.layout.desktopHeader = true),
    (s) => (s.navigation.header[1].trusted = false),
    (s) => (s.secondary = [18, 9]),
    (s) => (s.width = 1009),
    (s) => s.actions.shift(),
    (s) => delete s.layout,
  ]) {
    const bad = structuredClone(row);
    mutate(bad.state);
    assert.throws(() => verifyProfileRow(bad, "tablet1024", sha));
  }
  const narrow = useCases("tablet768");
  narrow.state.layout = { clientWidth: 753, desktopHeader: false, tabletCards: false };
  assert.throws(() => verifyProfileRow(narrow, "tablet768", sha));
  narrow.state.secondary = [18, 9];
  verifyProfileRow(narrow, "tablet768", sha);
});

test("Safari CSS viewport receipts require all 1,800 exact cases with native interaction evidence", () => {
  const seen = new Set();
  for (const profile of Object.keys(profiles)) {
    for (let part = 1; part <= 5; part++) {
      const rows = safariFixture(profile, part);
      assert.equal(verifyProfilePart(rows, profile, part, sha), 20);
      for (const row of rows) seen.add([row.profile, row.page, row.theme].join("/"));
    }
  }
  assert.equal(seen.size, 1800);
  assert.throws(() => profilePages("invented", 1));
  assert.throws(() => profilePages("phone390", 0));
  const rows = safariFixture("phone390", 2);
  for (const bad of [
    rows.slice(1),
    [rows[0], ...rows.slice(0, -1)],
    safariFixture("phone390", 1),
  ]) {
    assert.throws(() => verifyProfilePart(bad, "phone390", 2, sha));
  }
  const example = rows.find((row) => row.route === "/features/reasoning");
  for (const mutate of [
    (row) => (row.sha = "b".repeat(40)),
    (row) => (row.profile = "phone375"),
    (row) => (row.route = "/"),
    (row) => (row.environment.browser = "WebKit"),
    (row) => (row.environment.platform = "iOS"),
    (row) => row.state.width++,
    (row) => row.state.height--,
    (row) => delete row.state.theme,
    (row) => (row.state.framed = false),
    (row) => row.state.afterInteractions.width--,
    (row) => (row.state.afterInteractions.theme = "dark"),
    (row) => row.state.actions.pop(),
    (row) => row.state.nativeGroups[0].sequences.pop(),
    (row) => row.state.account.pop(),
    (row) => row.state.image.height--,
    (row) => (row.state.image.min = 250),
    (row) => (row.failure = "timeout"),
  ]) {
    const row = structuredClone(example);
    mutate(row);
    assert.throws(() => verifyProfileRow(row, "phone390", sha));
  }
});

test("Safari aggregation compares the full frame PNG and measured size against its receipt", async () => {
  const bytes = await sharp({
    create: { width: 320, height: 700, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  const proof = {
    sha256: createHash("sha256").update(bytes).digest("hex"),
    width: 320,
    height: 700,
  };
  await verifyProfileImage(bytes, proof);
  await assert.rejects(verifyProfileImage(bytes.subarray(0, -1), proof));
  await assert.rejects(verifyProfileImage(bytes, { ...proof, width: 375 }));
  await assert.rejects(verifyProfileImage(bytes, { ...proof, sha256: "0".repeat(64) }));
});

test("A Safari frame larger than its window retains every pixel at the original scale", async () => {
  // Three by three CSS pixels, a two by two viewport and a Retina capture.
  // Each second tile overlaps the first, just as the parent scroll clamps.
  const original = Buffer.from(Array.from({ length: 6 * 6 * 3 }, (_, i) => i));
  let left = 0;
  let top = 0;
  const png = await captureViewport(
    {
      async evaluate(_fn, point) {
        if (!point) return [2, 2];
        left = Math.min(1, point.x);
        top = Math.min(1, point.y);
        return { left: point.x - left, top: point.y - top };
      },
      async screenshot() {
        return sharp(original, { raw: { width: 6, height: 6, channels: 3 } })
          .extract({ left: left * 2, top: top * 2, width: 4, height: 4 })
          .png()
          .toBuffer();
      },
    },
    3,
    3,
  );
  assert.deepEqual(await sharp(png).removeAlpha().raw().toBuffer(), original);
});

test("Safari profile shards and their verifier are mandatory alongside the native device jobs", () => {
  const jobs = load(readFileSync(".github/workflows/public-50-browser.yml", "utf8")).jobs;
  const shards = jobs["safari-profile-shards"];
  assert.equal(shards["runs-on"], "macos-15");
  assert.equal(shards.strategy["fail-fast"], false);
  assert.match(
    shards.strategy.matrix.profile,
    /fromJSON\(needs\.interaction-build\.outputs\.profiles\)/,
  );
  assert.deepEqual(shards.strategy.matrix.part, [1, 2, 3, 4, 5]);
  assert.equal(shards.env.NATIVE_TARGET, "Mac");
  assert.match(shards.env.KOVA_SAFARI_PROFILE, /matrix\.profile/);
  assert.match(shards.env.NATIVE_PART, /matrix\.part/);
  assert.ok(shards.steps.some((step) => step.run === "bash scripts/public-qa/native-run.sh"));
  assert.ok(
    shards.steps.some((step) =>
      /safari-profile-.*matrix\.profile.*matrix\.part/.test(step.with?.name),
    ),
  );
  const gate = jobs["safari-profiles"];
  assert.equal(gate.needs, "safari-profile-shards");
  assert.ok(
    gate.steps.some(
      (step) => step.run === "node scripts/public-qa/native-safari-profiles.mjs verify",
    ),
  );
  assert.ok(jobs["interaction-coverage"].needs.includes("safari-profiles"));
  assert.ok(jobs["interaction-coverage"].needs.includes("native-browser"));
  const dispatch = readFileSync("scripts/public-qa/native-run.sh", "utf8");
  assert.match(
    dispatch,
    /if .*KOVA_SAFARI_PROFILE.*\n.*NATIVE_TARGET.*Mac.*\n\s+node scripts\/public-qa\/native-safari-profiles.mjs/,
  );
});

test("homepage discovery is hidden through 1024px and requires trusted activation above it", async () => {
  const { verifyNavigationLinks } = await import("../../scripts/public-qa/native-navigation.mjs");
  const { navigation } = sample("/", "light", 100, "touch");
  verifyNavigationLinks(navigation, "/", 1024);
  assert.throws(() => verifyNavigationLinks(navigation, "/", 1025));
  const link = { ...navigation.header[0], href: "http://127.0.0.1:4189/overview" };
  navigation.header.push(link);
  verifyNavigationLinks(navigation, "/", 1025);
  assert.throws(() => verifyNavigationLinks(navigation, "/", 1024));
  link.trusted = false;
  assert.throws(() => verifyNavigationLinks(navigation, "/", 1025));
});
