import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { nativeZoom } from "./matrix.mjs";

const execute = promisify(execFile);

// Only send keyboard shortcuts to a fresh virtual display owned by this job.
// Playwright keeps parallelIndex stable even when replacing a failed worker.
export function workerDisplay(index, env = process.env) {
  assert.equal(env.GITHUB_ACTIONS, "true");
  assert.equal(env.KOVA_ZOOM_RUNNER, "github-hosted");
  const displays = env.KOVA_ZOOM_DISPLAYS?.split(",") ?? [];
  assert.equal(displays.length, 2);
  assert.equal(new Set(displays).size, 2);
  for (const display of displays) assert.match(display, /^:\d+$/);
  assert.ok(index === 0 || index === 1);
  return displays[index];
}

export async function stepZoom(target, current, press) {
  assert.ok(nativeZoom.includes(target));
  assert.ok(Number.isFinite(current) && current > 0);
  const direction = Math.sign(target - current);
  // Brands can insert extra presets. Never silently substitute the closest level.
  for (let i = 0; i < 32; i++) {
    if (Math.abs(current - target) < 0.0005) return current;
    const next = await press(direction > 0 ? "ctrl+equal" : "ctrl+minus", current);
    assert.ok(Number.isFinite(next) && (next - current) * direction > 0, "Zoom did not advance");
    assert.ok((next - target) * direction < 0.0005, "Requested zoom preset is unavailable");
    current = next;
  }
  throw Error("Zoom preset did not settle");
}

export async function focusZoomWindow(page, display) {
  const env = { ...process.env, DISPLAY: display };
  const x = async (...args) =>
    (await execute("xdotool", args, { env, timeout: 5000 })).stdout.trim();
  const name = "public-zoom-" + randomUUID();
  await page.bringToFront();
  await page.evaluate((title) => {
    document.title = title;
  }, name);
  const id = await x("search", "--sync", "--onlyvisible", "--name", name);
  assert.match(id, /^\d+$/, "Expected a single isolated browser window");
  await x("windowfocus", "--sync", id);
  return async (factor) => {
    await page.bringToFront();
    await page.waitForFunction(() => document.hasFocus(), null, { timeout: 5000 });
    return stepZoom(factor, await page.evaluate(() => devicePixelRatio), async (key, previous) => {
      assert.equal(await x("getwindowfocus"), id, "Browser lost keyboard focus");
      await x("key", "--clearmodifiers", key);
      await page.waitForFunction((dpr) => Math.abs(devicePixelRatio - dpr) > 0.0001, previous, {
        timeout: 5000,
      });
      return page.evaluate(() => devicePixelRatio);
    });
  };
}
