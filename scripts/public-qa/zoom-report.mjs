import { verifySetting } from "./setting-proof.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nativeZoom, routes, selected, textSizes, themes } from "./matrix.mjs";
import { artworkSummary } from "./coverage.mjs";

export function verifyZoomCase(proof, route, env) {
  const config = selected(env);
  assert.match(env.KOVA_BUILD_SHA, /^[a-f0-9]{40}$/);
  assert.equal(proof.sha, env.KOVA_BUILD_SHA);
  assert.equal(proof.route, route);
  assert.ok(themes.includes(proof.theme));
  assert.equal(proof.theme, env.KOVA_NATIVE_ZOOM);
  assert.deepEqual(proof.config, config);
  const expected = nativeZoom.flatMap((factor) => textSizes.map((percent) => [factor, percent]));
  assert.deepEqual(
    proof.rows.map((r) => [r.factor, r.percent]),
    expected,
  );
  const base = proof.rows.find((r) => r.factor === 1 && r.percent === 100);
  assert.ok(base.font > 0 && base.dpr > 0);
  for (const row of proof.rows) {
    const { factor, percent } = row;
    assert.ok(Math.abs(row.actual - factor) < 0.0005);
    assert.ok(Math.abs(row.dpr - base.dpr * factor) < 0.005);
    assert.ok(Math.abs(row.scale - 1) < 0.005);
    assert.ok(Math.abs(row.font - (base.font * percent) / 100) < 0.05);
    assert.ok(
      Math.abs(row.width - config.width / factor) < 2 &&
        Math.abs(row.height - config.height / factor) < 2,
    );
    verifySetting(row.interaction, route, {
      methods: ["mouse", "keyboard"],
      width: row.width,
      height: row.height,
      dpr: row.dpr,
      font: row.font,
      theme: proof.theme,
      motion: config.motion,
      mode: config.forced ? "forced" : "normal",
    });
    assert.equal(typeof row.mobile, "boolean");
    if (route !== "/" && row.width < 1024) assert.equal(row.mobile, true);
    const states = ["page"];
    if (row.mobile) states.push("open menu");
    if (route === "/contact-support") states.push("focused search", "search results");
    if (route === "/pricing#compare-plans") states.push("collapsed comparison");
    states.push("keyboard focus");
    assert.deepEqual(
      row.contrast.map((scan) => scan.state),
      states,
    );
    for (const scan of row.contrast) {
      assert.ok(Number.isSafeInteger(scan.passes) && scan.passes >= 0);
      assert.ok(Array.isArray(scan.manual));
    }
    assert.deepEqual(row.review, artworkSummary(row.artwork, route));
    for (const image of row.artwork) assert.ok(Math.abs(image.dpr - row.dpr) < 0.005);
  }
}

export function verifyZoomReport(report, env = process.env) {
  const config = selected(env);
  const titles = new Map(
    routes.map((route, i) => [
      [
        "Native zoom",
        config.profile,
        env.KOVA_NATIVE_ZOOM,
        config.motion,
        config.forced ? "forced" : "normal",
        i + 1,
        route,
      ].join(" "),
      route,
    ]),
  );
  assert.equal(titles.size, 50);
  assert.equal(report.stats.expected, titles.size);
  for (const key of ["unexpected", "skipped", "flaky"]) assert.equal(report.stats[key], 0);
  assert.deepEqual(report.errors, []);
  for (const spec of report.suites.flatMap((s) => s.specs)) {
    assert.ok(titles.has(spec.title), "Duplicate or unexpected zoom case " + spec.title);
    assert.equal(spec.tests.length, 1);
    const [test] = spec.tests;
    assert.equal(test.status, "expected");
    assert.equal(test.expectedStatus, "passed");
    assert.equal(test.results.length, 1);
    const [result] = test.results;
    assert.equal(result.status, "passed");
    const records = result.attachments.filter((item) => item.name === "native-zoom");
    assert.equal(records.length, 1);
    assert.equal(records[0].contentType, "application/json");
    const proof = JSON.parse(Buffer.from(records[0].body, "base64").toString("utf8"));
    verifyZoomCase(proof, titles.get(spec.title), env);
    titles.delete(spec.title);
  }
  assert.equal(titles.size, 0, "Missing zoom evidence: " + [...titles.keys()].slice(0, 4));
}
if (import.meta.main) verifyZoomReport(JSON.parse(readFileSync("zoom.json", "utf8")));
