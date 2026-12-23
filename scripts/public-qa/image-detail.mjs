import assert from "node:assert/strict";
import sharp from "sharp";
import { readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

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
  for (const path of readdirSync(root, { recursive: true })) {
    if (!/\.(webp|jpg|jpeg|avif|png)$/i.test(path)) continue;
    const name = path.replace(/^(assets\/.+)-[\w-]{8}(\.[^.]+)$/, "$1$2");
    assert.ok(!rows[name], name);
    rows[name] = await detail(root + "/" + path);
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
  "images/overview/editorial-watercolors.avif": [1024, 680, 65.465],
  "artwork/learn-orbit.webp": [700, 611, 2081.36],
  "artwork/learn-ribbon.webp": [700, 441, 1537.624],
  "assets/3d-render.jpg": [512, 704, 76.121],
  "assets/comic-book.jpg": [512, 704, 5673.482],
  "assets/cyberpunk.jpg": [512, 704, 1248.215],
  "assets/interior-design.jpg": [512, 704, 1558.08],
  "assets/origami.jpg": [512, 704, 7.418],
  "assets/watercolor.jpg": [512, 704, 927.875],
};
export function verifyDetail(rows) {
  for (const [name, [width, height, energy]] of Object.entries(floors)) {
    const row = rows[name];
    assert.ok(row, "Missing public artwork: " + name);
    assert.ok(row.width >= width && row.height >= height, "Resolution reduced: " + name);
    assert.ok(row.energy >= energy, "Image detail below reference: " + name);
  }
}
if (import.meta.main) {
  const sha = process.env.KOVA_BUILD_SHA;
  assert.match(sha, /^[a-f0-9]{40}$/);
  const rows = await inventory("dist/client");
  writeFileSync(
    "image-detail.json",
    JSON.stringify({ sha, rows, manualVisualReview: true }, null, 2),
  );
  verifyDetail(rows);
  console.log("Verified image detail for", Object.keys(rows).length, "assets at", sha);
}
