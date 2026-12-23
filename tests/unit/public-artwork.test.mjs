import test from "node:test";
import assert from "node:assert/strict";
import { inspectArtwork } from "../../scripts/public-qa/artwork.mjs";
import { artworkSummary } from "../../scripts/public-qa/coverage.mjs";
import { verifyDetail } from "../../scripts/public-qa/image-detail.mjs";

test("Image evidence distinguishes density shortfalls, fitted images, vector artwork and decode failures", async (t) => {
  const img = {
    src: "http://127.0.0.1:4189/images/sample.png",
    naturalWidth: 200,
    naturalHeight: 100,
    complete: true,
    decode: async () => {},
    closest: () => null,
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ width: 160, height: 45 }),
  };
  const nodes = [img];
  const env = {
    document: {
      querySelectorAll: (selector) => {
        assert.equal(selector, "img");
        return nodes;
      },
    },
    location: { pathname: "/features/images" },
    devicePixelRatio: 2,
    getComputedStyle: (el) => ({ objectFit: el.fit ?? "cover" }),
  };
  for (const [key, value] of Object.entries(env)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, key, before);
      else delete globalThis[key];
    });
  }
  const rows = await inspectArtwork();
  assert.deepEqual(artworkSummary(rows, "/features/images"), {
    checked: 1,
    shortfalls: ["/images/sample.png"],
  });
  assert.throws(() => artworkSummary([{ ...rows[0], densityShortfall: false }], "/"));
  assert.throws(() => artworkSummary(undefined, "/"));
  assert.throws(() => artworkSummary([], "/about"));
  nodes.push({ ...img, fit: "contain" }, { ...img, src: "http://127.0.0.1:4189/logo.svg" });
  const revealed = await inspectArtwork();
  assert.deepEqual(
    revealed.map((r) => r.densityShortfall),
    [true, false, false],
  );
  nodes.push({
    ...img,
    decode: async () => {
      throw Error("broken");
    },
  });
  await assert.rejects(inspectArtwork(), /DOM decode/);
});

test("PNG detail checks reject missing, smaller and blurred source artwork", () => {
  assert.throws(() => verifyDetail({}), /Missing public artwork/);
  const check = (width, energy) =>
    verifyDetail({ "apple-touch-icon.png": { width, height: 180, energy } });
  assert.throws(() => check(120, 20000), /Resolution reduced/);
  assert.throws(() => check(180, 1), /Image detail below reference/);
});
