import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { nativePages, verifyNativeSkip } from "./native-parts.mjs";
import { themes, textSizes } from "./matrix.mjs";
import { inspectFrame } from "./render.mjs";
import { artworkSummary } from "./coverage.mjs";
import {
  safari,
  android,
  nativeInput,
  nativeSkipLink,
  renderedPageReady,
} from "./native-browser.mjs";
import sharp from "sharp";

const origin = "http://127.0.0.1:4189";
const comparison = "details.pricing-detailed-comparison";
const meta = "\uE03D";

export function shortcut(character) {
  assert.ok(["=", "-", "0"].includes(character));
  return [
    {
      type: "key",
      id: "zoom",
      actions: [
        { type: "keyDown", value: meta },
        { type: "keyDown", value: character },
        { type: "keyUp", value: character },
        { type: "keyUp", value: meta },
      ],
    },
  ];
}

// Distinct touch sources move simultaneously, away from the centre and back.
// Both platforms use the same trajectory, in unscaled device viewport coordinates.
export function trajectory(width, height) {
  assert.ok(width >= 160 && height >= 160);
  const r = Math.min(width, height);
  const span = (step) => r * (0.08 + (0.28 * step) / 12);
  return Array.from({ length: 13 }, (_, step) =>
    [-1, 1].map((direction, id) => ({
      x: Math.round(width / 2 + direction * span(step)),
      y: Math.round(height * 0.46),
      id: id + 1,
    })),
  );
}

export function twoFinger(points) {
  return [0, 1].map((i) => ({
    type: "pointer",
    id: "zoom-finger-" + (i + 1),
    parameters: { pointerType: "touch" },
    actions: points
      .flatMap((pair, index) => {
        const { x, y } = pair[i];
        const move = { type: "pointerMove", origin: "viewport", x, y, duration: index ? 45 : 0 };
        return index ? [move] : [move, { type: "pointerDown", button: 0 }];
      })
      .concat([
        { type: "pause", duration: 200 },
        { type: "pointerUp", button: 0 },
      ]),
  }));
}

async function send(driver, actions) {
  try {
    await driver.performActions(actions);
  } finally {
    await driver.releaseActions();
  }
}
async function pinch(driver, points) {
  if (!driver.touchSession) return send(driver, twoFinger(points));
  const session = await driver.touchSession();
  try {
    for (const [i, touchPoints] of points.entries()) {
      await session.send("Input.dispatchTouchEvent", {
        type: i ? "touchMove" : "touchStart",
        touchPoints,
      });
      await sleep(45);
    }
    await sleep(200);
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await session.detach();
  }
}

function measure() {
  const root = document.documentElement;
  return {
    path: location.pathname,
    origin: location.origin,
    agent: navigator.userAgent,
    layout: innerWidth,
    height: innerHeight,
    outer: outerWidth,
    dpr: devicePixelRatio,
    visual: visualViewport.width,
    scale: visualViewport.scale,
    dark: root.classList.contains("dark"),
    font: parseFloat(getComputedStyle(root).fontSize),
    cssZoom: getComputedStyle(root).zoom || "1",
    overflow: root.scrollWidth - root.clientWidth,
    expanded: !!document.querySelector("details.pricing-detailed-comparison[open]"),
    ready:
      root.dataset.kovaHydration === "ready" &&
      document.fonts.status === "loaded" &&
      !document.querySelector("#route-error-title,#not-found-title"),
  };
}
async function until(driver, predicate, name, attempts = 35) {
  let row;
  for (let i = 0; i < attempts; i++) {
    row = await driver.evaluate(measure);
    if (row.ready && predicate(row)) return row;
    await sleep(150);
  }
  throw Error(name + " did not reach the requested state: " + JSON.stringify(row));
}
async function capture(driver, metrics, route) {
  const artwork = await driver.inspectImages();
  const bytes = await driver.screenshot();
  const { width, height } = await sharp(bytes).metadata();
  return {
    ...metrics,
    artwork,
    review: artworkSummary(artwork, route),
    image: await inspectFrame(bytes, width, height),
  };
}

export function verifyMagnification(row) {
  const { target, route, theme, percent, base, frames, reset } = row;
  const desktop = target === "Mac";
  assert.ok(["Mac", "Android", "iPhone", "iPad"].includes(target));
  assert.ok(themes.includes(theme) && textSizes.includes(percent));
  assert.ok(Math.abs(base.scale - 1) < 0.02 && Math.abs(base.visual - base.layout) < 3);
  assert.ok(row.defaultFont > 0 && Math.abs(base.font - (row.defaultFont * percent) / 100) < 0.05);
  assert.ok(frames.length > 0);
  for (const m of [base, ...frames, reset]) {
    assert.equal(m.origin, origin);
    assert.equal(m.path, route.split("#")[0]);
    assert.equal(m.agent, base.agent);
    assert.match(m.agent, target === "Android" ? /Android.*Chrome\// : /Version\/.+Safari\//);
    assert.equal(m.dark, theme === "dark");
    assert.equal(m.ready, true);
    assert.equal(m.expanded, route.endsWith("#compare-plans"));
    assert.equal(m.cssZoom, "1");
    assert.ok(Math.abs(m.font - base.font) < 0.05 && m.overflow <= 1 && m.height > 0 && m.dpr > 0);
    assert.ok(m.layout > 0 && m.visual > 0 && m.scale > 0);
    if (desktop) {
      assert.ok(
        base.outer > 0 && Math.abs(m.outer - base.outer) < 3,
        "Safari resized instead of zooming",
      );
      assert.ok(Math.abs(m.scale - 1) < 0.02 && Math.abs(m.visual - m.layout) < 3);
    } else {
      assert.ok(Math.abs(m.layout - base.layout) < 3 && Math.abs(m.dpr - base.dpr) < 0.005);
      assert.ok(Math.abs(m.visual * m.scale - base.visual) < 4, "Pinch geometry mismatch");
    }
  }
  for (const frame of frames) {
    assert.deepEqual(frame.review, artworkSummary(frame.artwork, route));
    assert.ok(
      frame.image.width > 0 && frame.image.height > 0 && frame.image.max - frame.image.min >= 20,
    );
    assert.match(frame.image.sha256, /^[a-f0-9]{64}$/);
  }
  if (desktop) {
    const levels = frames.map((f) => base.layout / f.layout);
    assert.ok(levels[0] < 1 && levels.at(-1) >= 1.98, "Safari zoom range was not exercised");
    assert.ok(levels.every((factor, i) => !i || factor > levels[i - 1] + 0.01));
    assert.ok(levels.some((f) => Math.abs(f - 1) < 0.01));
  } else {
    assert.equal(frames.length, 1);
    assert.ok(frames[0].scale >= 1.25, "Missing mobile magnification");
  }
  assert.ok(Math.abs(reset.layout - base.layout) < 3 && Math.abs(reset.scale - 1) < 0.02);
  verifyNativeSkip(row.skip, route, desktop ? "mouse" : "touch");
}
export async function magnifyPage(driver, target, route, theme, percent) {
  const input = nativeInput(driver, target === "Android");
  const path = route.split("#")[0];
  await driver.go(origin + path);
  await until(driver, (r) => r.path === path && r.dark === (theme === "dark"), "Hydration", 200);
  assert.ok(await driver.evaluate(renderedPageReady, { path, theme }));
  if (target === "Mac") await send(driver, shortcut("0"));
  const defaultFont = await driver.evaluate(() =>
    parseFloat(getComputedStyle(document.documentElement).fontSize),
  );
  if (percent !== 100)
    await driver.evaluate(
      (size) => document.documentElement.style.setProperty("font-size", size + "px", "important"),
      (defaultFont * percent) / 100,
    );
  const expanded = route.endsWith("#compare-plans");
  if (expanded) await input.clickLink(comparison + " > summary");
  const base = await until(
    driver,
    (r) =>
      Math.abs(r.scale - 1) < 0.02 &&
      r.expanded === expanded &&
      Math.abs(r.font - (defaultFont * percent) / 100) < 0.05,
    "Starting display",
  );
  const frames = [];
  if (target === "Mac") {
    try {
      await send(driver, shortcut("-"));
      let current = await until(driver, (r) => r.layout > base.layout + 2, "Safari Command-minus");
      for (let i = 0; i < 16; i++) {
        frames.push(await capture(driver, current, route));
        if (base.layout / current.layout >= 1.98) break;
        await send(driver, shortcut("="));
        current = await until(driver, (r) => r.layout < current.layout - 2, "Safari Command-plus");
      }
    } finally {
      await send(driver, shortcut("0"));
    }
  } else {
    const points = trajectory(
      base.visual,
      Math.min(base.height, await driver.evaluate(() => visualViewport.height)),
    );
    await pinch(driver, points);
    await until(driver, (r) => r.scale >= 1.25, "Native two-finger zoom");
    await sleep(350);
    frames.push(await capture(driver, await driver.evaluate(measure), route));
    await pinch(driver, [...points].reverse());
  }
  const reset = await until(
    driver,
    (r) => Math.abs(r.layout - base.layout) < 3 && Math.abs(r.scale - 1) < 0.02,
    "Restore native zoom",
  );
  const skip = await nativeSkipLink(input);
  return { target, route, theme, percent, base, defaultFont, frames, reset, skip };
}

export function verifyMagnificationPart(rows, target, part, sha) {
  assert.match(sha, /^[a-f0-9]{40}$/);
  assert.ok(Number.isInteger(part) && part >= 1 && part <= 10);
  const expected = new Set(
    nativePages(target, part).flatMap(([, route]) =>
      themes.flatMap((theme) => textSizes.map((size) => [route, theme, size].join(" "))),
    ),
  );
  assert.equal(expected.size, 40);
  for (const row of rows) {
    assert.equal(row.sha, sha);
    assert.equal(row.target, target);
    assert.ok(
      expected.delete([row.route, row.theme, row.percent].join(" ")),
      "Unexpected or duplicate magnification result",
    );
    verifyMagnification(row);
  }
  assert.equal(expected.size, 0, "Missing magnification results");
}
if (import.meta.main) {
  const { NATIVE_TARGET: target, NATIVE_PART, KOVA_BUILD_SHA: sha } = process.env;
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
  const part = Number(NATIVE_PART);
  const pages = nativePages(target, part);
  mkdirSync("native-evidence", { recursive: true });
  const report = "native-evidence/magnify.jsonl";
  writeFileSync(report, "");
  const rows = [],
    failures = [];
  const driver = target === "Android" ? await android() : await safari(target);
  try {
    await driver.go(origin + "/terms");
    for (const theme of themes) {
      await driver.evaluate((t) => localStorage.setItem("kova-theme-mode", t), theme);
      for (const [, route] of pages)
        for (const percent of textSizes) {
          let row;
          try {
            row = { sha, ...(await magnifyPage(driver, target, route, theme, percent)) };
            verifyMagnification(row);
            rows.push(row);
          } catch (error) {
            row = { ...row, sha, target, route, theme, percent, failure: error.message };
            console.error(route, theme, percent, error);
            failures.push(error);
          }
          appendFileSync(report, JSON.stringify(row) + "\n");
        }
    }
  } finally {
    await driver.close();
  }
  if (failures.length)
    throw new AggregateError(failures, "Native magnification could not be verified");
  verifyMagnificationPart(rows, target, part, sha);
  console.log("Verified", rows.length, "native magnification results on", target);
}
