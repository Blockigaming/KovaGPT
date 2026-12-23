import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { verifyPlayback } from "./coverage.mjs";
import { expect } from "@playwright/test";

const origin = "http://127.0.0.1:4189";
export const presets = ["Origami", "Watercolor", "Interior design"];
const slug = (label) => label.toLowerCase().replaceAll(" ", "-");
const hash = (buffer) => createHash("sha256").update(buffer).digest("hex");

export function assetPath(href, label) {
  assert.ok(presets.includes(label));
  const url = new URL(href);
  assert.equal(url.origin, origin);
  assert.equal(href, origin + url.pathname);
  assert.equal(url.username + url.password + url.search + url.hash, "");
  assert.match(url.pathname, new RegExp("^/assets/" + slug(label) + "-[a-zA-Z0-9_-]+\\.jpg$"));
  return "dist/client" + url.pathname;
}

export async function compareDownload(bytes, expected) {
  assert.ok(bytes.equals(expected), "Downloaded bytes differ from the compiled sample");
  const { data, info } = await sharp(bytes)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 512);
  assert.equal(info.height, 704);
  return { sha256: hash(bytes), pixels: hash(data), bytes: bytes.length };
}

async function panel(page, key, activate) {
  const details = page.locator('[data-product="' + key + '"] .overview-demo-disclosure');
  const toggle = details.locator(":scope > summary");
  const before = await details.evaluate((el) => el.open);
  if (!before) await activate(toggle);
  await expect(details).toHaveJSProperty("open", true);
  return async () => {
    if (!before) await activate(toggle);
    await expect(details).toHaveJSProperty("open", before);
  };
}

// Only the local preview, only these three samples. The separate handoff
// tests continue intercepting clicks and checking trusted activation.
export async function downloadSamples(page, activate) {
  const before = page.url();
  assert.equal(before, origin + "/overview");
  const close = await panel(page, "create", activate);
  const links = page.locator(".overview-image-download");
  const image = page.locator(".overview-image-stage img");
  const buttons = page.locator(".overview-image-options button");
  await expect(buttons).toHaveText(presets);
  const selected = await page.locator('.overview-image-options [aria-pressed="true"]').innerText();
  const results = [];
  for (const [i, label] of presets.entries()) {
    await activate(buttons.nth(i));
    await expect(buttons.nth(i)).toHaveAttribute("aria-pressed", "true");
    await expect(links).toHaveAttribute("download", "kova-" + slug(label) + ".jpg");
    const href = await links.evaluate((el) => el.href);
    const path = assetPath(href, label);
    const source = await image.evaluate(async (img) => {
      img.loading = "eager";
      await img.decode();
      return img.currentSrc;
    });
    assert.equal(source, href);
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 15000 }),
      activate(links),
    ]);
    try {
      assert.equal(download.url(), href);
      assert.equal(download.suggestedFilename(), "kova-" + slug(label) + ".jpg");
      assert.equal(await download.failure(), null);
      const bytes = await readFile(await download.path());
      const row = await compareDownload(bytes, await readFile(path));
      results.push({ label, ...row });
    } finally {
      await download.delete();
    }
    assert.equal(page.url(), before);
  }
  assert.equal(new Set(results.map((r) => r.pixels)).size, presets.length);
  await activate(buttons.nth(presets.indexOf(selected.trim())));
  await expect(page.locator('.overview-image-options [aria-pressed="true"]')).toHaveText(
    selected.trim(),
  );
  await close();
  return results;
}

export async function samplePlayback(page, activate) {
  // Capture the actual Blob without making a connect-src request to a blob URL.
  await page.evaluate(() => {
    if (window.qaAudioBlobs) return;
    const urls = new Map();
    window.qaAudioBlobs = urls;
    const create = URL.createObjectURL;
    URL.createObjectURL = function (object) {
      const url = create.call(this, object);
      if (object instanceof Blob) urls.set(url, object);
      return url;
    };
  });
  const close = await panel(page, "voice", activate);
  const audio = page.locator(".overview-audio-demo audio[controls]");
  await expect(audio).toHaveAccessibleName("Jessica voice sample");
  await expect(audio).toHaveAttribute("src", /^blob:http:\/\/127\.0\.0\.1:4189\//);
  await audio.scrollIntoViewIfNeeded();
  // Exercise the actual media pipeline, without needing speakers or a microphone.
  const result = await audio.evaluate(async (a) => {
    const src = a.src;
    if (!src.startsWith("blob:http://127.0.0.1:4189/")) throw Error("Unexpected audio source");
    const response = await fetch("/voice-acks/jessica/think.mp3", { redirect: "error" });
    if (!response.ok) throw Error("Missing sample audio");
    const buffer = await response.arrayBuffer();
    const current = await window.qaAudioBlobs.get(src).arrayBuffer();
    const data = new Uint8Array(current);
    if (
      current.byteLength !== buffer.byteLength ||
      !new Uint8Array(buffer).every((v, i) => v === data[i])
    )
      throw Error("Playing a different sample");
    const bytes = buffer.byteLength;
    const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", buffer))]
      .map((x) => x.toString(16).padStart(2, "0"))
      .join("");
    const decoded = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(buffer);
    if (!decoded.getChannelData(0).some((v) => Math.abs(v) > 0.01)) throw Error("Silent sample");
    const events = [];
    const recording = new AbortController();
    if (!a.paused || a.seeking || a.currentTime !== 0)
      throw Error("Sample did not start in a clean state");
    for (const name of ["playing", "pause", "seeked", "ended"])
      a.addEventListener(name, () => events.push(name), { signal: recording.signal });
    const until = (event) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("No audio " + event)), 10000);
        a.addEventListener(
          event,
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true },
        );
      });
    const original = a.muted;
    a.muted = true;
    try {
      await a.play();
      while (!a.currentTime) await until("timeupdate");
      const paused = until("pause");
      a.pause();
      await paused;
      if (!a.paused || a.ended || a.currentTime <= 0) throw Error("Could not pause playing audio");
      const seeked = until("seeked");
      a.currentTime = a.duration / 2;
      await seeked;
      if (Math.abs(a.currentTime - a.duration / 2) > 0.15) throw Error("Seek failed");
      await a.play();
      await until("ended");
      if (!a.ended || a.error || a.currentSrc !== src) throw Error("Playback failed");
      return { events, duration: a.duration, decoded: decoded.duration, bytes, digest };
    } finally {
      recording.abort();
      a.pause();
      // A seek to zero at EOF is deferred until the next play in WebKit.
      // Reset the element on the same verified blob without scheduling a seek.
      a.load();
      a.muted = original;
    }
  });
  assert.equal(result.digest, hash(await readFile("dist/client/voice-acks/jessica/think.mp3")));
  assert.ok(result.duration > 0 && Math.abs(result.duration - result.decoded) < 0.2);
  assert.equal(result.events.filter((e) => e === "playing").length, 2);
  for (const event of ["pause", "seeked", "ended"]) assert.ok(result.events.includes(event));
  // Fail the individual browser case as soon as the receipt is invalid.
  verifyPlayback(result);
  await close();
  return result;
}

// Observe the rendered response from a trusted replay click through completion.
// Reduced motion must never show a partial answer.
export async function replayExample(page, activate) {
  const details = page.locator("details.overview-example-disclosure");
  const summary = details.locator(":scope > summary");
  const initial = await details.evaluate((el) => el.open);
  if (!initial) await activate(summary);
  const root = details.locator(".overview-replay");
  await root.scrollIntoViewIfNeeded();
  await root.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
      ),
  );
  const copy = root.locator(".kova-response-copy-button");
  const text = root.locator(".overview-replay-text");
  await expect(copy).toBeVisible();
  const expected = await text.textContent();
  assert.ok(expected?.trim().length);
  const replay = root.getByRole("button", { name: "Replay example", exact: true });
  const finish = root.getByRole("button", { name: "Finish example", exact: true });
  const status = root.locator(".overview-replay-footer small [role=status]");
  const previous = await status.textContent();
  const reduced = await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  await replay.evaluate((button, expected) => {
    const root = button.closest(".overview-replay");
    const state = { clicked: false, frames: [], done: false };
    window.playbackTrace = state;
    button.addEventListener(
      "click",
      (event) => {
        state.clicked = event.isTrusted;
        const start = performance.now();
        function frame() {
          const text = root.querySelector(".overview-replay-text");
          const partial = text?.getAttribute("aria-hidden") === "true";
          const value = text?.textContent;
          const finish = root.querySelector(".overview-replay-actions button:nth-of-type(2)");
          const pos = finish?.getBoundingClientRect();
          const anchor = root.getBoundingClientRect();
          state.frames.push({
            partial,
            count: value?.length,
            prefix: typeof value === "string" && expected.startsWith(value),
            position:
              pos && pos.width > 0 && pos.height > 0
                ? [pos.left - anchor.left, pos.top - anchor.top]
                : null,
          });
          if ((!partial && state.frames.length >= 3) || performance.now() - start > 6000)
            state.done = true;
          else requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      },
      { once: true },
    );
  }, expected);
  await activate(replay);
  await page.waitForFunction(() => window.playbackTrace.done, undefined, { timeout: 10000 });
  const trace = await page.evaluate(() => window.playbackTrace);
  assert.equal(trace.clicked, true);
  assert.ok(
    trace.frames.every(({ prefix, count }, i, a) => prefix && (!i || count >= a[i - 1].count)),
    JSON.stringify(trace.frames.map((f) => [f.count, +f.partial])),
  );
  const partial = trace.frames.filter((f) => f.partial);
  if (reduced) assert.equal(partial.length, 0);
  else
    assert.ok(
      partial.some((f) => f.count > 0 && f.count < expected.length),
      "Replay never showed a partial answer",
    );
  assert.equal(trace.frames.at(-1).partial, false);
  await expect(text).toHaveText(expected);
  await expect(copy).toBeVisible();
  await expect(finish).toHaveCount(0);
  let interrupted = false;
  let feedback = false;
  let drift = 0;
  if (reduced) {
    await expect(status).toHaveAttribute("aria-atomic", "true");
    await expect(status).toBeVisible();
    await expect(status.locator(".sr-only")).toHaveText(expected);
    const current = await status.textContent();
    assert.notEqual(current, previous, "Instant replay must update the live region each time");
    assert.match(current.trim(), /^Example replayed( \d+ times)?\./);
    feedback = true;
  } else {
    assert.ok(partial.length >= 2 && partial.every((f) => f.position));
    for (const frame of partial)
      for (const axis of [0, 1])
        drift = Math.max(drift, Math.abs(frame.position[axis] - partial[0].position[axis]));
    assert.ok(drift <= 1, "Finish moved by " + drift + " CSS pixels during replay");
    await activate(replay);
    await expect(finish).toBeVisible({ timeout: 2000 });
    await finish.evaluate((button) => {
      window.playbackTrace.interrupted = false;
      button.addEventListener(
        "click",
        (event) => {
          window.playbackTrace.interrupted =
            event.isTrusted &&
            !!button
              .closest(".overview-replay")
              .querySelector(".overview-replay-text[aria-hidden=true]");
        },
        { capture: true, once: true },
      );
    });
    await activate(finish);
    interrupted = await page.evaluate(() => window.playbackTrace.interrupted);
    assert.equal(interrupted, true);
    await expect(finish).toHaveCount(0);
    await expect(replay).toBeFocused();
    await expect(text).toHaveText(expected);
    await expect(copy).toBeVisible();
  }
  if (!initial) await activate(summary);
  await expect(details).toHaveJSProperty("open", initial);
  return {
    reduced,
    frames: trace.frames.length,
    partial: partial.length,
    interrupted,
    feedback,
    drift,
    length: expected.length,
  };
}

export async function mediaEvidence(page, activate) {
  const downloads = await downloadSamples(page, activate);
  const playback = await samplePlayback(page, activate);
  const replay = await replayExample(page, activate);
  return { downloads, playback, replay };
}
