import assert from "node:assert/strict";
import { profiles, textSizes } from "../matrix.mjs";

export function readerSettings(env = process.env) {
  const text = Number(env.KOVA_READER_TEXT);
  const contrast = env.KOVA_READER_CONTRAST;
  assert.ok(textSizes.includes(text), "Unknown reader text size");
  assert.ok(["normal", "more", "forced"].includes(contrast), "Unknown reader contrast");
  if (contrast === "forced") {
    assert.equal(env.ENGINE, "chromium");
    assert.equal(env.KOVA_READER, "nvda");
    assert.ok(["chrome", "msedge"].includes(env.KOVA_CHANNEL));
  }
  return { text, contrast };
}

// Reapply media on the hydrated document. Firefox can replace the original
// browsing context during navigation. Leave the 100% author styles intact.
export async function applyReaderDisplay(page, browserName, { theme, motion, text, contrast }) {
  await page.emulateMedia({
    colorScheme: theme,
    reducedMotion: motion,
    contrast: contrast === "more" ? "more" : "no-preference",
    ...(browserName === "chromium"
      ? { forcedColors: contrast === "forced" ? "active" : "none" }
      : {}),
  });
  const baseFont = await page.evaluate(async (percent) => {
    await document.fonts.ready;
    const root = document.documentElement;
    const base = parseFloat(getComputedStyle(root).fontSize);
    if (percent !== 100)
      root.style.setProperty("font-size", (base * percent) / 100 + "px", "important");
    return base;
  }, text);
  assert.ok(Number.isFinite(baseFont) && baseFont > 0);
  const ready = await page.waitForFunction(
    (size) =>
      Math.abs(parseFloat(getComputedStyle(document.documentElement).fontSize) - size) < 0.05,
    (baseFont * text) / 100,
    { timeout: 10000 },
  );
  await ready.dispose();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  return baseFont;
}

export function sampleReaderDisplay() {
  return {
    width: innerWidth,
    height: innerHeight,
    dark: matchMedia("(prefers-color-scheme: dark)").matches,
    reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
    more: matchMedia("(prefers-contrast: more)").matches,
    forced: matchMedia("(forced-colors: active)").matches,
    font: parseFloat(getComputedStyle(document.documentElement).fontSize),
  };
}

export function verifyReaderDisplay({ profile, theme, motion, text, contrast, baseFont }, sample) {
  const [width, height] = profiles[profile];
  assert.ok(Number.isFinite(baseFont) && baseFont > 0);
  const { font, ...display } = sample;
  assert.deepEqual(display, {
    width,
    height,
    dark: theme === "dark",
    reduced: motion === "reduce",
    more: contrast === "more",
    forced: contrast === "forced",
  });
  assert.ok(
    Number.isFinite(font) && Math.abs(font - (baseFont * text) / 100) < 0.05,
    "Incorrect reader text scale",
  );
}
