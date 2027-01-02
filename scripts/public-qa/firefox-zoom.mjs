import { firefox } from "@playwright/test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The temporary extension can change zoom only on the top-level local preview.
// No downloads, external navigation, permanent extension or user profile.
function receive() {
  if (location.origin !== "http://127.0.0.1:4189" || window.top !== window) return;
  document.addEventListener("public-qa-zoom", async () => {
    const root = document.documentElement;
    try {
      const result = await browser.runtime.sendMessage(Number(root.dataset.qaZoom));
      root.dataset.qaZoomResult = JSON.stringify(result);
    } catch (error) {
      root.dataset.qaZoomResult = JSON.stringify({ error: String(error) });
    }
  });
}

function background(width, height, factors) {
  browser.runtime.onMessage.addListener(async (factor, sender) => {
    if (
      !sender.tab ||
      sender.frameId !== 0 ||
      new URL(sender.url).origin !== "http://127.0.0.1:4189" ||
      !factors.includes(factor)
    )
      throw Error("Unexpected zoom request");
    await browser.tabs.setZoom(sender.tab.id, factor);
    return { tab: sender.tab.id, level: await browser.tabs.getZoom(sender.tab.id) };
  });
  browser.windows.getCurrent().then((win) => browser.windows.update(win.id, { width, height }));
}

async function install(profile, extension) {
  // Port zero lets this disposable browser choose a free loopback port.
  const { ws_host, ws_port } = JSON.parse(
    readFileSync(join(profile, "WebDriverBiDiServer.json"), "utf8"),
  );
  assert.equal(ws_host, "127.0.0.1");
  assert.ok(Number.isInteger(ws_port) && ws_port > 0 && ws_port <= 65535);
  const channel = new WebSocket("ws://127.0.0.1:" + ws_port + "/session");
  try {
    await once(channel, "open", { signal: AbortSignal.timeout(15000) });
    let id = 0;
    const request = async (method, params) => {
      const reply = once(channel, "message", { signal: AbortSignal.timeout(15000) });
      channel.send(JSON.stringify({ id: ++id, method, params }));
      const response = JSON.parse((await reply)[0].data);
      assert.equal(response.id, id);
      assert.equal(response.type, "success", response.message || method);
      return response.result;
    };
    const session = await request("session.new", { capabilities: { alwaysMatch: {} } });
    assert.equal(session.capabilities.browserName, "firefox");
    const added = await request("webExtension.install", {
      extensionData: { type: "path", path: extension },
    });
    assert.ok(added.extension);
    await request("session.end", {});
  } finally {
    channel.close();
  }
}

export async function launchFirefoxZoom({ width, height }, factors) {
  const profile = mkdtempSync(join(tmpdir(), "public-firefox-profile-"));
  const extension = mkdtempSync(join(tmpdir(), "public-firefox-zoom-"));
  let context;
  const close = async () => {
    try {
      await context?.close();
    } finally {
      rmSync(extension, { recursive: true, force: true });
      rmSync(profile, { recursive: true, force: true });
    }
  };
  try {
    context = await firefox.launchPersistentContext(profile, {
      headless: true,
      viewport: null,
      acceptDownloads: false,
      serviceWorkers: "block",
      args: ["--remote-debugging-port=0", "--width=" + width, "--height=" + height],
      firefoxUserPrefs: { "browser.zoom.siteSpecific": false },
    });
    const page = context.pages()[0] ?? (await context.newPage());
    const [x, y] = await page.evaluate(() => [outerWidth - innerWidth, outerHeight - innerHeight]);
    writeFileSync(
      join(extension, "manifest.json"),
      JSON.stringify({
        manifest_version: 2,
        name: "Local preview zoom",
        version: "1.0",
        background: { scripts: ["background.js"] },
        content_scripts: [
          { matches: ["http://127.0.0.1/*"], js: ["receive.js"], run_at: "document_start" },
        ],
      }),
    );
    writeFileSync(
      join(extension, "background.js"),
      "(" +
        background.toString() +
        ")(..." +
        JSON.stringify([width + x, height + y, factors]) +
        ");",
    );
    writeFileSync(join(extension, "receive.js"), "(" + receive.toString() + ")();");
    await install(profile, extension);
    let tab;
    const setZoom = async (factor) => {
      assert.ok(factors.includes(factor));
      await page.evaluate((level) => {
        const root = document.documentElement;
        delete root.dataset.qaZoomResult;
        root.dataset.qaZoom = String(level);
        document.dispatchEvent(new Event("public-qa-zoom"));
      }, factor);
      await page.waitForFunction(() => !!document.documentElement.dataset.qaZoomResult, undefined, {
        timeout: 15000,
      });
      const measured = await page.evaluate(() => {
        const root = document.documentElement;
        const result = JSON.parse(root.dataset.qaZoomResult);
        delete root.dataset.qaZoom;
        delete root.dataset.qaZoomResult;
        return result;
      });
      assert.ok(!measured.error, measured.error);
      assert.ok(Number.isInteger(measured.tab));
      tab ??= measured.tab;
      assert.equal(measured.tab, tab);
      return measured.level;
    };
    return { context, page, setZoom, close };
  } catch (error) {
    await close();
    throw error;
  }
}
