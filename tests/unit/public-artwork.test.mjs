import test from "node:test";
import assert from "node:assert/strict";
import { inspectArtwork } from "../../scripts/public-qa/artwork.mjs";
import { artworkSummary } from "../../scripts/public-qa/coverage.mjs";
test("Features artwork rejects enlargement at desktop and the final single-column width", () => {
  const good = [
    ["ink-circle", 640, 470],
    ["ideas-in-motion", 1400, 400],
    ["pigment-bloom", 640, 476],
  ].map(([name, width, height]) => ({
    path: "/images/features/" + name + ".avif",
    width,
    height,
    cssWidth: width,
    cssHeight: height,
    scale: 1,
    scalable: false,
    fit: "cover",
    imageRendering: "auto",
    filters: [],
    dpr: 1,
    densityShortfall: false,
  }));
  assert.deepEqual(artworkSummary(good, "/features"), { checked: 3, shortfalls: [] });
  for (const [index, w, h] of [
    [0, 690.3, 460.2],
    [1, 1176, 405.5],
    [2, 690.3, 363.3],
  ]) {
    const images = structuredClone(good);
    const image = images[index];
    const scale = Math.max(w / image.width, h / image.height);
    Object.assign(image, { cssWidth: w, cssHeight: h, scale, densityShortfall: scale > 1.01 });
    assert.throws(() => artworkSummary(images, "/features"), /Enlarged Features artwork/);
    images.splice(index, 1);
    assert.throws(() => artworkSummary(images, "/features"), /Missing Features artwork/);
  }
});
import {
  detail,
  tileDetails,
  verifyTiles,
  verifyDetail,
  sourceImages,
  verifyCompiledImages,
} from "../../scripts/public-qa/image-detail.mjs";

test("Overview rejects a single blurred or colorless painting even when the whole atlas passes", async () => {
  const { default: sharp } = await import("sharp");
  const path = "public/images/overview/editorial-watercolors.avif";
  const tiles = await tileDetails(path);
  verifyTiles(tiles);
  assert.equal(Object.keys(tiles).length, 8);
  const region = { left: 0, top: 256, width: 768, height: 256 };
  const damaged = async (change) => {
    const input = await change(sharp(path).extract(region)).png().toBuffer();
    return sharp(path)
      .composite([{ input, left: region.left, top: region.top }])
      .png()
      .toBuffer();
  };
  const blurred = await damaged((img) => img.blur(2));
  assert.ok((await detail(blurred)).energy >= 622.478);
  const soft = await tileDetails(blurred);
  assert.throws(() => verifyTiles(soft), /Image detail below reference: create/);
  const gray = await tileDetails(await damaged((img) => img.greyscale()));
  assert.throws(() => verifyTiles(gray), /Image color below reference: create/);
  for (const name of Object.keys(tiles)) {
    const incomplete = structuredClone(tiles);
    delete incomplete[name];
    assert.throws(() => verifyTiles(incomplete));
  }
});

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
    getComputedStyle: (el) => ({
      objectFit: el.fit ?? "cover",
      imageRendering: el.rendering ?? "auto",
      filter: el.filter ?? "none",
    }),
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
  const initial = Object.getOwnPropertyDescriptor(globalThis, "visualViewport");
  Object.defineProperty(globalThis, "visualViewport", { value: { scale: 2 }, configurable: true });
  try {
    const [magnified] = await inspectArtwork();
    assert.equal(magnified.visualScale, 2);
    assert.equal(magnified.requiredWidth, 640);
    assert.equal(magnified.requiredHeight, 320);
    artworkSummary([magnified], "/features/images");
    for (const change of [
      { visualScale: 1 },
      { requiredWidth: 320 },
      { requiredHeight: 160 },
      { densityShortfall: false },
    ])
      assert.throws(() => artworkSummary([{ ...magnified, ...change }], "/features/images"));
  } finally {
    if (initial) Object.defineProperty(globalThis, "visualViewport", initial);
    else delete globalThis.visualViewport;
  }
  assert.deepEqual(artworkSummary(rows, "/features/images"), {
    checked: 1,
    shortfalls: ["/images/sample.png"],
  });
  assert.throws(() => artworkSummary([{ ...rows[0], densityShortfall: false }], "/"));
  assert.throws(() => artworkSummary(undefined, "/"));
  assert.throws(() => artworkSummary([], "/about"));
  for (const field of ["filters", "imageRendering"]) {
    const altered = structuredClone(rows);
    delete altered[0][field];
    assert.throws(() => artworkSummary(altered, "/features/images"), /Missing/);
  }
  img.filter = "drop-shadow(0px 1px 2px black) blur(0px)";
  img.parentElement = {
    filter: "invert(1)",
    parentElement: { filter: "blur(0.5px) contrast(0.9)" },
  };
  const softened = await inspectArtwork();
  assert.deepEqual(softened[0].filters, [img.filter, "invert(1)", "blur(0.5px) contrast(0.9)"]);
  assert.throws(() => artworkSummary(softened, "/features/images"), /CSS blur/);
  img.parentElement = null;
  assert.equal(artworkSummary(await inspectArtwork(), "/features/images").checked, 1);
  for (const rendering of ["pixelated", "crisp-edges"]) {
    img.rendering = rendering;
    const pixelated = await inspectArtwork();
    assert.throws(() => artworkSummary(pixelated, "/features/images"), /pixelated/);
  }
  img.rendering = "auto";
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

test("Each Overview painting must be present, aligned to its own cell and within source size", async (t) => {
  const subjects = [
    "models",
    "research",
    "create",
    "work",
    "voice",
    "workspace",
    "connections",
    "api",
  ];
  const nodes = subjects.map((subject, index) => {
    const tile = {
      dataset: { artwork: subject },
      getBoundingClientRect: () => ({ x: 0, y: 0, width: 508, height: 170 }),
    };
    return {
      src: "http://127.0.0.1:4189/images/overview/editorial-watercolors.avif",
      naturalWidth: 1536,
      naturalHeight: 1024,
      complete: true,
      decode: async () => {},
      closest: (selector) => (selector === ".overview-artwork" ? tile : null),
      getClientRects: () => [{}],
      getBoundingClientRect: () => ({
        x: -1 - (index % 2) * 510,
        y: -Math.floor(index / 2) * 170,
        width: 1020,
        height: 680,
      }),
    };
  });
  for (const [key, value] of Object.entries({
    document: { querySelectorAll: () => nodes },
    location: { pathname: "/overview" },
    devicePixelRatio: 2,
    getComputedStyle: () => ({ objectFit: "fill", imageRendering: "auto", filter: "none" }),
  })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, key, before);
      else delete globalThis[key];
    });
  }
  const rows = await inspectArtwork();
  assert.equal(artworkSummary(rows, "/overview").checked, 8);
  // WebKit can report the 3x rendered width instead of the atlas width.
  let decodes = 0;
  let bitmapWidth = 1536;
  const beforeBitmap = Object.getOwnPropertyDescriptor(globalThis, "createImageBitmap");
  try {
    t.mock.method(globalThis, "fetch", async () => new Response("atlas"));
    globalThis.createImageBitmap = async () => {
      decodes++;
      return { width: bitmapWidth, height: 1024, close() {} };
    };
    nodes[0].naturalWidth = 1530;
    assert.equal((await inspectArtwork()).length, 8);
    assert.equal(decodes, 1);
    bitmapWidth = 1530;
    await assert.rejects(inspectArtwork(), /Overview artwork models/);
  } finally {
    if (beforeBitmap) Object.defineProperty(globalThis, "createImageBitmap", beforeBitmap);
    else delete globalThis.createImageBitmap;
    nodes[0].naturalWidth = 1536;
  }
  const reduced = structuredClone(rows);
  Object.assign(reduced[0], {
    width: 1024,
    height: 680,
    scale: 1,
    requiredWidth: 2048,
    requiredHeight: 1360,
  });
  assert.throws(() => artworkSummary(reduced, "/overview"));
  Object.assign(nodes[0], { naturalWidth: 1024, naturalHeight: 680 });
  await assert.rejects(inspectArtwork(), /Overview artwork models/);
  Object.assign(nodes[0], { naturalWidth: 1536, naturalHeight: 1024 });
  assert.throws(() => artworkSummary(rows.slice(1), "/overview"));
  const last = nodes.pop();
  await assert.rejects(inspectArtwork(), /Missing one or more/);
  nodes.push(last);
  last.getBoundingClientRect = nodes[0].getBoundingClientRect;
  await assert.rejects(inspectArtwork(), /misaligned/);
  nodes[0].getBoundingClientRect = () => ({ x: -183.5, y: -60, width: 1750, height: 1162 });
  await assert.rejects(inspectArtwork(), /enlarged or misaligned Overview artwork models/);
});

test("Homepage cover crops must fit their actual decoded source on both axes", () => {
  const sample = {
    path: "/images/classroom-hero-restored.webp",
    width: 1485,
    height: 1059,
    cssWidth: 477.28125,
    cssHeight: 596.59375,
    scale: 596.59375 / 1059,
    scalable: false,
    dpr: 1,
    fit: "cover",
    imageRendering: "auto",
    filters: [],
    densityShortfall: false,
  };
  assert.equal(artworkSummary([sample], "/").checked, 1);
  assert.throws(() => artworkSummary([], "/"), /classroom/);
  const compact = {
    ...sample,
    path: "/images/classroom-hero-restored-768.webp",
    width: 768,
    height: 548,
    cssWidth: 358,
    cssHeight: 358 / 2.1,
    scale: 358 / 768,
    dpr: 1,
  };
  assert.equal(artworkSummary([compact], "/").checked, 1);
  const zoomed = { cssWidth: 643.333374, cssHeight: 306.34375, dpr: 1.5 };
  assert.throws(
    () =>
      artworkSummary(
        [{ ...compact, ...zoomed, scale: zoomed.cssWidth / compact.width, densityShortfall: true }],
        "/",
      ),
    /Higher resolution classroom/,
  );
  assert.equal(
    artworkSummary([{ ...sample, ...zoomed, scale: zoomed.cssWidth / sample.width }], "/").checked,
    1,
  );
  assert.throws(() => artworkSummary([{ ...compact, dpr: 2 }], "/"), /Higher resolution classroom/);
  assert.throws(
    () =>
      artworkSummary(
        [
          {
            ...compact,
            dpr: 2,
            visualScale: 2,
            requiredWidth: 1432,
            requiredHeight: Math.ceil(((548 * 358) / 768) * 4),
            densityShortfall: true,
          },
        ],
        "/",
      ),
    /Higher resolution classroom/,
  );
  assert.throws(
    () =>
      artworkSummary(
        [
          {
            ...sample,
            path: "/images/classroom-hero-restored-768.webp",
            width: 768,
            height: 548,
            scale: sample.cssHeight / 548,
            densityShortfall: true,
          },
        ],
        "/",
      ),
    /classroom/,
  );
});

test("All raster sources have reference floors and compiled images preserve their exact bytes", async () => {
  const sources = await sourceImages();
  assert.equal(Object.keys(sources).length, 72);
  const build = { ...sources };
  const extra = "assets/portrait-mode.jpg";
  delete build[extra];
  verifyCompiledImages(sources, build);
  for (const patch of [{ energy: 0 }, { width: 100 }, { height: 200 }]) {
    assert.throws(
      () => verifyCompiledImages({ ...sources, [extra]: { ...sources[extra], ...patch } }, build),
      /portrait-mode/,
    );
  }
  const required = "images/about/structure.webp";
  const unknown = { ...build, "images/unknown.png": build[required] };
  assert.throws(() => verifyCompiledImages(sources, unknown), /Unregistered compiled image/);
  assert.throws(
    () => verifyCompiledImages({ ...sources, ...unknown }, build),
    /Missing image detail reference/,
  );
  build[required] = { ...build[required], fileHash: "f".repeat(64) };
  assert.throws(() => verifyCompiledImages(sources, build), /Compiled artwork changed/);
  delete build[required];
  assert.throws(() => verifyCompiledImages(sources, build), /Missing public artwork/);
});

test("About uses decoded source bytes and still rejects an undersized resource", async (t) => {
  const src = "http://127.0.0.1:4189/images/about/vision.webp";
  const img = {
    src,
    complete: true,
    naturalWidth: 705,
    naturalHeight: 529,
    decode: async () => {},
    closest: () => null,
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ width: 352.609375, height: 264.453125 }),
  };
  let width = 1448,
    closed = 0;
  for (const [key, value] of Object.entries({
    document: { querySelectorAll: () => [img] },
    location: { pathname: "/fixture" },
    devicePixelRatio: 2,
    getComputedStyle: () => ({ objectFit: "cover", imageRendering: "auto", filter: "none" }),
    fetch: async (url) => {
      assert.equal(url, src);
      return { ok: true, blob: async () => new Blob(["test"]) };
    },
    createImageBitmap: async () => ({
      width,
      height: 1086,
      close() {
        closed++;
      },
    }),
  })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, key, before);
      else delete globalThis[key];
    });
  }
  assert.equal((await inspectArtwork())[0].width, 1448);
  width = 705;
  await assert.rejects(inspectArtwork(), /Undersized About artwork/);
  assert.equal(closed, 2);
});
