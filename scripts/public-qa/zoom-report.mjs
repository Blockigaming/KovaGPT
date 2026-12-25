import { zoomPlan, layoutScale, verifyZoomDesktop } from "./zoom-plan.mjs";
import { verifySetting } from "./setting-proof.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routes, textSizes, themes } from "./matrix.mjs";
import { artworkSummary, verifyBrand, verifyContrastScan } from "./coverage.mjs";

export function verifyZoomCase(proof, route, env) {
  const { config, mode, factors } = zoomPlan(env);
  assert.match(env.KOVA_BUILD_SHA, /^[a-f0-9]{40}$/);
  assert.equal(proof.sha, env.KOVA_BUILD_SHA);
  assert.equal(proof.channel, env.KOVA_ZOOM_CHANNEL);
  if (proof.channel) verifyBrand(proof.channel, proof.brands);
  assert.equal(proof.route, route);
  assert.ok(themes.includes(proof.theme));
  assert.equal(proof.theme, env.KOVA_NATIVE_ZOOM);
  assert.deepEqual(proof.config, config);
  assert.equal(proof.mode, mode);
  const expected = factors.flatMap((factor) => textSizes.map((percent) => [factor, percent]));
  assert.deepEqual(
    proof.rows.map((r) => [r.factor, r.percent]),
    expected,
  );
  const base = proof.rows.find((r) => r.factor === 1 && r.percent === 100);
  assert.ok(base.font > 0);
  verifyZoomDesktop(proof.host, env, base.dpr);
  for (const row of proof.rows) {
    const { factor, percent } = row;
    const scale = layoutScale(config.browserName, factor, base.dpr);
    assert.ok(Math.abs(row.actual - factor) < 0.0005);
    assert.ok(Math.abs(row.dpr - base.dpr * scale) < 0.005);
    assert.ok(Math.abs(row.scale - 1) < 0.005);
    assert.ok(Math.abs(row.font - (base.font * percent) / 100) < 0.05);
    assert.ok(
      Math.abs(row.width - config.width / scale) < 2 &&
        Math.abs(row.height - config.height / scale) < 2,
    );
    verifySetting(row.interaction, route, {
      methods: ["mouse", "keyboard"],
      width: row.width,
      height: row.height,
      dpr: row.dpr,
      font: row.font,
      theme: proof.theme,
      motion: config.motion,
      mode,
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
    for (const scan of row.contrast) verifyContrastScan(scan);
    assert.deepEqual(row.review, artworkSummary(row.artwork, route));
    for (const image of row.artwork) assert.ok(Math.abs(image.dpr - row.dpr) < 0.005);
  }
}

export function verifyZoomReport(report, env = process.env) {
  const { config, mode } = zoomPlan(env);
  const titles = new Map(
    routes.map((route, i) => [
      [
        "Native zoom",
        env.KOVA_ZOOM_CHANNEL ?? config.browserName,
        config.profile,
        env.KOVA_NATIVE_ZOOM,
        config.motion,
        mode,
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
  const contrast = {
    initiallyInconclusive: 0,
    measuredOnRecheck: 0,
    stillUnresolved: 0,
    additional: 0,
    possibleOverlap: 0,
  };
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
    for (const row of proof.rows)
      for (const scan of row.contrast) {
        if (!scan.followUp) continue;
        contrast.initiallyInconclusive += scan.manual.length;
        contrast.additional += scan.followUp.additional.length;
        for (const node of scan.followUp.nodes) {
          if (node.status === "pass") contrast.measuredOnRecheck++;
          else contrast.stillUnresolved++;
          if (node.hits < node.points) contrast.possibleOverlap++;
        }
      }
    titles.delete(spec.title);
  }
  assert.equal(titles.size, 0, "Missing zoom evidence: " + [...titles.keys()].slice(0, 4));
  return contrast;
}
if (import.meta.main) {
  const totals = verifyZoomReport(JSON.parse(readFileSync("zoom.json", "utf8")));
  console.log("Native zoom contrast follow-up", totals);
}
