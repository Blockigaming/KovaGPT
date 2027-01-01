import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import {
  shortcut,
  trajectory,
  zoomFrame,
  pinch,
  twoFinger,
  verifyMagnification,
  verifyMagnificationPart,
} from "../../scripts/public-qa/native-magnify.mjs";
import { nativePages } from "../../scripts/public-qa/native-parts.mjs";
import { appleDestination, channel } from "../../scripts/public-qa/apple-input.mjs";
import { serveZoom } from "../../scripts/public-qa/apple-magnify.mjs";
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
    client: width,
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
      client: desktop ? Math.round(width / factor) : width,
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

test("Pinch and reset share one Android session and send both fingers at every step", async () => {
  let sessions = 0;
  const events = [];
  const driver = {
    touchSession: async () => {
      sessions++;
      return {
        send: async (method, payload) => {
          assert.equal(method, "Input.dispatchTouchEvent");
          events.push(payload);
        },
      };
    },
  };
  const points = trajectory(390, 844);
  for (const path of [points, points.toReversed()]) {
    await pinch(driver, path, async () => {});
    assert.deepEqual(events.splice(0), [
      ...path.map((touchPoints, i) => ({ type: i ? "touchMove" : "touchStart", touchPoints })),
      { type: "touchEnd", touchPoints: [] },
    ]);
  }
  assert.equal(sessions, 1);
  const direction = [];
  const apple = { pinch: async (open) => direction.push(open) };
  await pinch(apple, points);
  await pinch(apple, points.toReversed());
  assert.deepEqual(direction, [true, false]);
});
test("Android accepts legacy computed root zoom only with an independent DPR and CSS length calibration", () => {
  const row = result("Android");
  for (const frame of [row.base, ...row.frames, row.reset]) {
    frame.cssZoom = "2.625";
    frame.dpr = 2.625;
    frame.reference = { zoom: "2.625", width: 100, dpr: 2.625, inline: "" };
  }
  verifyMagnification(row);
  for (const bad of [{ zoom: "1" }, { width: 200 }, { dpr: 2 }, { inline: "2.625" }]) {
    const invalid = structuredClone(row);
    Object.assign(invalid.frames[0].reference, bad);
    assert.throws(() => verifyMagnification(invalid));
  }
  const missing = structuredClone(row);
  delete missing.frames[0].reference;
  assert.throws(() => verifyMagnification(missing));
  const invalid = result("Mac");
  Object.assign(invalid.base, {
    cssZoom: "2",
    reference: { zoom: "2", dpr: 2, width: 100, inline: "" },
  });
  assert.throws(() => verifyMagnification(invalid));
});

test("Mac zoom measures visible client width but still requires the layout to change", () => {
  const row = result("Mac");
  for (const m of [row.base, ...row.frames, row.reset]) {
    m.client = m.layout - 11;
    m.visual = m.client;
  }
  verifyMagnification(row);
  for (const bad of [{ visual: 1280 }, { client: 1281 }, { client: 1024, visual: 1024 }]) {
    const invalid = structuredClone(row);
    Object.assign(invalid.base, bad);
    assert.throws(() => verifyMagnification(invalid));
  }
  for (const m of row.frames) Object.assign(m, { layout: 1280, client: 1269, visual: 1269 });
  assert.throws(() => verifyMagnification(row));
});

test("Safari test targets remain bound to the selected emulator, and a lost runner fails the channel", async () => {
  const udid = "aaaa1111-aaaa-bbbb-cccc-123456789abc";
  assert.equal(appleDestination("iPad", udid), "platform=iOS Simulator,id=" + udid);
  assert.equal(appleDestination("iPhone", udid), "platform=iOS Simulator,id=" + udid);
  assert.equal(appleDestination("Mac"), "platform=macOS");
  assert.throws(() => appleDestination("iPhone", "invalid"));
  const wire = channel();
  wire.fail(Error("lost driver"));
  await assert.rejects(wire.read(10), /lost driver/);
  assert.throws(() => wire.reply(""), /lost driver/);
});

test("Apple measurement adapter retrieves only loopback pages and static assets without credentials", async () => {
  const wire = channel();
  const calls = [];
  const fetchPage = async (url, options) => {
    calls.push([url, options]);
    return new Response("<html><head></head><body>Built page</body></html>", {
      headers: { "Content-Type": "text/html" },
    });
  };
  const get = async (url, method = "GET", host = "127.0.0.1:4189") => {
    const res = {
      code: 200,
      headers: {},
      writeHead(status) {
        this.code = status;
        return this;
      },
      setHeader(name, value) {
        this.headers[name] = value;
      },
      end(body) {
        this.body = body;
      },
    };
    await serveZoom({ headers: { host, cookie: "other-site" }, method, url }, res, wire, fetchPage);
    return res;
  };
  for (const args of [
    ["/api/chat"],
    ["/_serverFn/file.js"],
    ["//bad.invalid/index.html"],
    ["/terms", "POST"],
    ["/terms", "GET", "bad.invalid"],
    ["/terms?token=example"],
    [wire.path, "POST"],
  ])
    assert.equal((await get(...args)).code, 403);
  assert.equal(calls.length, 0);
  const page = await get("/terms");
  assert.match(page.body, /<script src="\/__native_zoom_measure.js"><\/script>/);
  assert.match(page.body, /<body>Built page<\/body>/);
  assert.match(page.headers["Content-Security-Policy"], /connect-src 'self'/);
  assert.equal(calls[0][0], "http://127.0.0.1:4192/terms");
  assert.equal(calls[0][1].redirect, "error");
  assert.equal(calls[0][1].headers, undefined);
  assert.equal((await get("/images/overview/editorial-watercolors.avif")).code, 200);
  assert.equal((await get("/manifest.webmanifest")).code, 200);
  assert.equal((await get("/offline.html")).code, 200);
  assert.equal(calls.length, 4);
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

test("Android captures the visible surface without reapplying a zoom clip", async () => {
  const driver = {
    touchSession: async () => ({
      async send(method, options) {
        if (method === "Input.dispatchTouchEvent") return;
        assert.equal(method, "Page.captureScreenshot");
        assert.deepEqual(options, {
          format: "png",
          fromSurface: true,
          captureBeyondViewport: false,
        });
        return { data: Buffer.from("frame").toString("base64") };
      },
    }),
  };
  await assert.rejects(zoomFrame(driver), /Missing Android pinch session/);
  await pinch(driver, trajectory(390, 844), async () => {});
  assert.equal((await zoomFrame(driver)).toString(), "frame");
});
