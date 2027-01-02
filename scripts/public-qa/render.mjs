import { inspectArtwork } from "./artwork.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import sharp from "sharp";

// Use painted pixels in addition to the DOM. Keep small receipts for successful
// frames and let Playwright retain the screenshot when an assertion fails.
export async function inspectFrame(bytes, width, height) {
  const frame = sharp(bytes);
  const meta = await frame.metadata();
  assert.equal(meta.width, width);
  assert.equal(meta.height, height);
  const pixels = await frame
    .resize({ width: 192, height: 192, fit: "inside", withoutEnlargement: true })
    .greyscale()
    .raw()
    .toBuffer();
  const min = Math.min(...pixels),
    max = Math.max(...pixels);
  assert.ok(max - min >= 20, "Blank or nearly uniform viewport");
  return { width, height, min, max, sha256: createHash("sha256").update(bytes).digest("hex") };
}

export async function auditFrame(page, width, height) {
  const artwork = await page.evaluate(inspectArtwork);
  const report = await page.evaluate(async () => {
    const audit = await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      resultTypes: ["violations", "incomplete"],
    });
    return {
      violations: audit.violations.map((v) => ({
        rule: v.id,
        nodes: v.nodes.map((n) => [n.target, n.failureSummary]),
      })),
      manual: audit.incomplete.map((v) => ({ rule: v.id, targets: v.nodes.map((n) => n.target) })),
      checks: audit.passes.map((v) => v.id),
    };
  });
  assert.ok(report.checks.length, "Accessibility audit produced no passing rules");
  const image = await inspectFrame(
    await page.screenshot({ animations: "disabled", scale: "css", type: "png" }),
    width,
    height,
  );
  return { ...report, image: { ...image, artwork } };
}
