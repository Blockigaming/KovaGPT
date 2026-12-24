import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import {
  shortcut,
  trajectory,
  twoFinger,
  verifyMagnification,
  verifyMagnificationPart,
} from "../../scripts/public-qa/native-magnify.mjs";
import { nativePages } from "../../scripts/public-qa/native-parts.mjs";
import { themes, textSizes } from "../../scripts/public-qa/matrix.mjs";
import { artworkFixture } from "./public-artwork-fixtures.mjs";
import { artworkSummary } from "../../scripts/public-qa/coverage.mjs";

const sha = "a".repeat(40);

function result(target, route = "/terms", theme = "light", percent = 100) {
  const desktop = target === "Mac";
  const width = desktop ? 1280 : 390;
  const origin = "http://127.0.0.1:4189";
  const path = route.split("#")[0];
  const base = {
    origin,
    path,
    layout: width,
    height: 800,
    visual: width,
    scale: 1,
    outer: width,
    dpr: 2,
    dark: theme === "dark",
    expanded: route.endsWith("#compare-plans"),
    agent: target === "Android" ? "Android Chrome/149" : "Version/27 Safari/605",
    font: (16 * percent) / 100,
    cssZoom: "1",
    overflow: 0,
    ready: true,
  };
  const frames = (desktop ? [0.85, 1, 1.15, 1.25, 1.5, 1.75, 2] : [3]).map((factor) => {
    const artwork = artworkFixture(route);
    return {
      ...base,
      layout: desktop ? Math.round(width / factor) : width,
      visual: width / factor,
      scale: desktop ? 1 : factor,
      artwork,
      review: artworkSummary(artwork, route),
      image: { width, height: 800, min: 20, max: 230, sha256: "b".repeat(64) },
    };
  });
  const skip = {
    before: origin + path,
    url: origin + path + "#main-content",
    focus: "main-content",
    events: [
      { type: "pointerdown", pointer: desktop ? "mouse" : "touch", trusted: true, onTarget: true },
      { type: "click", trusted: true, onTarget: true },
    ],
  };
  return {
    sha,
    target,
    route,
    theme,
    percent,
    defaultFont: 16,
    base,
    frames,
    reset: { ...base },
    skip,
  };
}
test("Safari shortcuts and independent synchronized touch sources drive zoom", () => {
  assert.throws(() => shortcut("a"));
  for (const key of ["0", "-", "="])
    assert.deepEqual(
      shortcut(key)[0].actions.map((a) => a.value),
      ["\uE03D", key, key, "\uE03D"],
    );
  const points = trajectory(390, 844);
  const pair = twoFinger(points);
  assert.notEqual(pair[0].id, pair[1].id);
  for (const finger of pair) {
    assert.equal(finger.parameters.pointerType, "touch");
    assert.equal(finger.actions[1].type, "pointerDown");
    assert.equal(finger.actions.at(-1).type, "pointerUp");
    assert.equal(finger.actions.filter((a) => a.type === "pointerMove").length, 13);
  }
  for (let i = 1; i < points.length; i++) {
    assert.ok(points[i][0].x < points[i - 1][0].x);
    assert.ok(points[i][1].x > points[i - 1][1].x);
    assert.ok(points[i][0].x > 0 && points[i][1].x < 390);
  }
});

test("Driver acknowledgement cannot stand in for magnification or a verified reset", () => {
  for (const target of ["Mac", "iPhone", "iPad", "Android"]) {
    verifyMagnification(result(target));
    for (const patch of [
      (r) => r.frames.pop(),
      (r) => (r.frames[0].cssZoom = "2"),
      (r) => (r.frames[0].visual -= 40),
      (r) => (r.reset.scale = 1.2),
      (r) => (r.frames[0].image.max = 21),
      (r) => (r.frames[0].dark = true),
      (r) => (r.skip.events[1].trusted = false),
      (r) => (r.frames.at(-1).overflow = 20),
      (r) => (r.frames[0].font = 17),
      (r) => (r.frames[0].image.sha256 = ""),
      (r) => (r.frames[0].scale = 1.05),
      (r) => (r.frames.length = 0),
      (r) => (r.frames[0].layout += 40),
    ]) {
      const row = result(target);
      patch(row);
      assert.throws(() => verifyMagnification(row));
    }
  }
});

test("Native magnification results cover all 50 states on all four hosts without cross-shard substitutions", () => {
  const { jobs } = load(readFileSync(".github/workflows/public-50-browser.yml", "utf8"));
  const job = jobs["native-magnification"];
  assert.deepEqual(job.strategy.matrix, jobs["native-shards"].strategy.matrix);
  assert.equal(job.env.KOVA_NATIVE_MAGNIFY, "true");
  assert.equal(job.needs, "interaction-build");
  assert.ok(jobs["interaction-coverage"].needs.includes("native-magnification"));
  assert.match(
    readFileSync("scripts/public-qa/native-run.sh", "utf8"),
    /node scripts\/public-qa\/native-magnify.mjs/,
  );
  let total = 0;
  for (const { device } of job.strategy.matrix.host)
    for (const part of job.strategy.matrix.part) {
      const rows = nativePages(device, part).flatMap(([, route]) =>
        themes.flatMap((theme) => textSizes.map((size) => result(device, route, theme, size))),
      );
      verifyMagnificationPart(rows, device, part, sha);
      total += rows.length;
      assert.throws(() => verifyMagnificationPart(rows.slice(1), device, part, sha));
      assert.throws(() => verifyMagnificationPart(rows.with(0, rows[1]), device, part, sha));
      assert.throws(() => verifyMagnificationPart(rows, device, part, "f".repeat(40)));
    }
  assert.equal(total, 1600);
});
