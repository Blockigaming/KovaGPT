import assert from "node:assert/strict";
import sharp from "sharp";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const atlas = "images/overview/editorial-watercolors.avif";
// The atlas has two columns and four rows. Each pair is 90% of that
// illustration's reference luminance energy and average RGB channel range.
const tileFloors = {
  models: [554.878, 71.091],
  research: [867.804, 27.354],
  create: [379.759, 77.087],
  work: [617.375, 45.775],
  voice: [331.78, 46.195],
  workspace: [986.192, 35.783],
  connections: [574.23, 66.965],
  api: [438.945, 78.678],
};

export async function tileDetails(source) {
  const { width: w, height: h } = await sharp(source).metadata();
  assert.ok(
    w >= 1536 && h >= 1024 && w % 2 === 0 && h % 4 === 0,
    "Invalid Overview atlas dimensions",
  );
  const width = w / 2,
    height = h / 4;
  const tiles = {};
  for (const [i, name] of Object.keys(tileFloors).entries()) {
    const tile = await sharp(source)
      .extract({ width, height, left: (i % 2) * width, top: Math.floor(i / 2) * height })
      .png()
      .toBuffer();
    const rgb = await sharp(tile).removeAlpha().toColourspace("srgb").raw().toBuffer();
    assert.equal(rgb.length, width * height * 3);
    let range = 0;
    for (let j = 0; j < rgb.length; j += 3) {
      const r = rgb[j],
        g = rgb[j + 1],
        b = rgb[j + 2];
      range += Math.max(r, g, b) - Math.min(r, g, b);
    }
    tiles[name] = { ...(await detail(tile)), colorRange: range / (width * height) };
  }
  return tiles;
}

export function verifyTiles(tiles) {
  assert.deepEqual(Object.keys(tiles).sort(), Object.keys(tileFloors).sort());
  for (const [name, [energy, color]] of Object.entries(tileFloors)) {
    const tile = tiles[name];
    assert.ok(tile.width >= 768 && tile.height >= 256, "Resolution reduced: " + name);
    assert.ok(
      Number.isFinite(tile.energy) && tile.energy >= energy,
      "Image detail below reference: " + name,
    );
    assert.ok(
      Number.isFinite(tile.colorRange) && tile.colorRange >= color,
      "Image color below reference: " + name,
    );
    assert.match(tile.pixelHash, /^[a-f0-9]{64}$/);
  }
}

// High-frequency luminance energy is a regression indicator, not visual approval.
export async function detail(source) {
  const {
    data,
    info: { width, height },
  } = await sharp(source).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true });
  let sum = 0;
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const lap = 4 * data[i] - data[i - 1] - data[i + 1] - data[i - width] - data[i + width];
      sum += lap * lap;
    }
  return {
    width,
    height,
    energy: sum / ((width - 2) * (height - 2)),
    pixelHash: createHash("sha256").update(data).digest("hex"),
  };
}
export async function inventory(root) {
  const rows = {};
  for (const file of readdirSync(root, { recursive: true })) {
    const path = file.replaceAll("\\", "/");
    if (!/\.(webp|jpg|jpeg|avif|png)$/i.test(path)) continue;
    const name = path.replace(/^(assets\/.+)-[\w-]{8}(\.[^.]+)$/, "$1$2");
    assert.ok(!rows[name], name);
    const bytes = readFileSync(root + "/" + path);
    rows[name] = await detail(bytes);
    rows[name].fileHash = createHash("sha256").update(bytes).digest("hex");
    if (name === atlas) rows[name].tiles = await tileDetails(root + "/" + path);
  }
  return rows;
}

// Reference dimensions and minimum energy (90% of the decoded reference).
// These thresholds detect detail loss relative to the existing assets.
const floors = {
  "apple-touch-icon.png": [180, 180, 17749.486],
  "email-logo.png": [256, 256, 12445.685],
  "favicon.png": [256, 256, 12445.685],
  "kova-favicon-20260807.png": [64, 64, 11539.027],
  "kova-logo.png": [1024, 1024, 568.684],
  "kova-touch-icon-20260807.png": [180, 180, 4156.911],
  "kova-touch-icon-white-v1.png": [180, 180, 1785.717],
  "assets/android-health-connect.png": [192, 192, 1520.786],
  "assets/apple-health.png": [192, 192, 4807.881],
  "assets/calendly.png": [192, 136, 3054.329],
  "assets/canva.png": [192, 192, 1470.658],
  "assets/custom-mcp.png": [192, 192, 4081.385],
  "assets/etoro.png": [192, 192, 1708.711],
  "assets/gamma.png": [180, 180, 689.13],
  "assets/granola.png": [192, 192, 7458.907],
  "assets/hyperframes-heygen.png": [192, 192, 191.91],
  "assets/interactive-brokers.png": [192, 192, 196.587],
  "assets/meltwater.png": [180, 180, 145.239],
  "assets/outlook-calendar.png": [192, 182, 824.013],
  "assets/plaid.png": [180, 180, 1398.432],
  "assets/tana.png": [180, 180, 711.235],
  "assets/webull.png": [180, 180, 967.466],
  "connectors/canva-poster.jpg": [800, 1000, 548.025],
  "connectors/canva-presentation.jpg": [900, 691, 387.826],
  "images/classroom-original.png": [164, 117, 1548.455],
  "images/connector-tint-dither.png": [128, 128, 402930.14],
  "og/code.jpg": [1200, 640, 1398.095],
  "og/home.jpg": [1200, 640, 348.763],
  "og/images.jpg": [1200, 640, 597.893],
  "og/kova-share-v2.jpg": [1200, 630, 520.739],
  "og/modes.jpg": [1200, 640, 780.821],
  "og/pricing.jpg": [1200, 640, 1368.362],
  "og/writer.jpg": [1200, 640, 402.725],

  "images/classroom-hero-restored-768.webp": [768, 548, 634.29],
  "images/classroom-hero-restored.webp": [1485, 1059, 267.947],
  "images/classroom-hero.webp": [1312, 936, 2.595],
  "images/about/future.webp": [1536, 236, 149.691],
  "images/about/structure.webp": [1536, 760, 172.469],
  "images/about/vision.webp": [1448, 1086, 707.745],
  "images/features/ideas-in-motion.avif": [1400, 400, 155.226],
  "images/features/ink-circle.avif": [640, 470, 185.248],
  "images/features/pigment-bloom.avif": [640, 476, 37.235],
  "images/overview/editorial-watercolors.avif": [1536, 1024, 622.478],
  "artwork/learn-orbit.webp": [700, 611, 2081.36],
  "artwork/learn-ribbon.webp": [700, 441, 1537.624],
  "assets/3d-render.jpg": [512, 704, 76.121],
  "assets/comic-book.jpg": [512, 704, 5673.482],
  "assets/cyberpunk.jpg": [512, 704, 1248.215],
  "assets/interior-design.jpg": [512, 704, 1558.08],
  "assets/origami.jpg": [512, 704, 7.418],
  "assets/watercolor.jpg": [512, 704, 927.875],
};
// Some preset and connector files are inline or only used in other builds.
// Check them at source without making them required public downloads.
const additionalSources = {
  "assets/action-figure.jpg": [512, 704, 1346.552],
  "assets/action-shot.jpg": [512, 704, 426.573],
  "assets/anime.jpg": [512, 704, 1492.692],
  "assets/app-icon.jpg": [512, 704, 25.516],
  "assets/blueprint.jpg": [512, 704, 1365.078],
  "assets/bobblehead.jpg": [512, 704, 1265.685],
  "assets/disco-mode.jpg": [512, 704, 1487.353],
  "assets/ghibli.jpg": [512, 704, 404.041],
  "assets/handwritten.jpg": [512, 704, 1477.046],
  "assets/isometric.jpg": [512, 704, 736.303],
  "assets/line-drawing.jpg": [512, 704, 878.696],
  "assets/logo-mark.jpg": [512, 704, 220.75],
  "assets/low-poly.jpg": [512, 704, 416.883],
  "assets/oil-painting.jpg": [512, 704, 389.778],
  "assets/pixel-art.jpg": [512, 704, 396.901],
  "assets/pop-art.jpg": [512, 704, 1179.256],
  "assets/portrait-mode.jpg": [512, 704, 72.193],
  "assets/sticker-pack.jpg": [512, 704, 644.126],
  "assets/vintage-poster.jpg": [512, 704, 634.106],
  "assets/oura.png": [180, 180, 1837.467],
  "assets/sp-global.png": [192, 192, 841.769],
};

function checkMinimums(rows, limits) {
  for (const [name, [width, height, energy]] of Object.entries(limits)) {
    const row = rows[name];
    assert.ok(row, "Missing public artwork: " + name);
    assert.ok(row.width >= width && row.height >= height, "Resolution reduced: " + name);
    assert.ok(row.energy >= energy, "Image detail below reference: " + name);
    if (name === atlas) verifyTiles(row.tiles);
  }
}
export function verifyDetail(rows) {
  checkMinimums(rows, floors);
}

export async function sourceImages() {
  const sources = await inventory("public");
  for (const [path, row] of Object.entries(await inventory("src/assets"))) {
    const key = "assets/" + path.split("/").at(-1);
    assert.ok(!sources[key], "Ambiguous raster source " + key);
    sources[key] = row;
  }
  return sources;
}

export function verifySources(sources) {
  const limits = { ...floors, ...additionalSources };
  checkMinimums(sources, limits);
  for (const name of Object.keys(sources))
    assert.ok(Object.hasOwn(limits, name), "Missing image detail reference for " + name);
}

export function verifyCompiledImages(sources, rows) {
  verifySources(sources);
  verifyDetail(rows);
  // The build copies these files without transcoding. Comparing bytes also
  // catches transparency or palette changes invisible in the luminance score.
  for (const [name, row] of Object.entries(rows)) {
    assert.ok(Object.hasOwn(sources, name), "Unregistered compiled image " + name);
    assert.match(row.fileHash, /^[a-f0-9]{64}$/);
    assert.equal(row.fileHash, sources[name].fileHash, "Compiled artwork changed: " + name);
  }
}

if (import.meta.main) {
  const sha = process.env.KOVA_BUILD_SHA;
  assert.match(sha, /^[a-f0-9]{40}$/);
  const sources = await sourceImages();
  const rows = await inventory("dist/client");
  writeFileSync(
    "image-detail.json",
    JSON.stringify({ sha, rows, sources, manualVisualReview: true }, null, 2),
  );
  verifyCompiledImages(sources, rows);
  console.log("Verified raster sources", Object.keys(sources).length);
  console.log("Verified image detail for", Object.keys(rows).length, "assets at", sha);
}
