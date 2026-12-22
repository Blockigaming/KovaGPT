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
  for (const folder of ["images", "artwork", "assets"]) {
    for (const path of readdirSync(root + "/" + folder, { recursive: true })) {
      if (!/\.(webp|jpg|jpeg|avif)$/i.test(path)) continue;
      if (
        folder === "assets" &&
        !/^(origami|interior-design|comic-book|3d-render|cyberpunk|watercolor)-/.test(path)
      )
        continue;
      const name = folder + "/" + path.replace(/-[\w]{8}\.jpg$/, ".jpg");
      assert.ok(!rows[name], name);
      rows[name] = await detail(root + "/" + folder + "/" + path);
    }
  }
  return rows;
}

// Reference dimensions and minimum energy (90% of the decoded reference).
// These thresholds detect detail loss relative to the existing assets.
const floors = {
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
