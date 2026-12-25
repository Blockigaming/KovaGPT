// SafariDriver confines W3C actions to page content. Real browser zoom needs
// Safari's own UI. Run a single XCTest process per shard, and measure each
// resulting frame from the actual application document in the active tab.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { appleInput, channel } from "./apple-input.mjs";
import { skipSelector, verifiedTap } from "./native-browser.mjs";
import { routes } from "./matrix.mjs";
import { inspectArtwork } from "./artwork.mjs";

const origin = "http://127.0.0.1:4189";
const preview = "http://127.0.0.1:4192";
const pages = new Set(routes.map((route) => route.split("#")[0]));
const bootstrap = "/__native_zoom_measure.js";

// The page can return measurements. Only the local test process can issue
// commands. Each response contains one self-contained measurement function.
function connect(path) {
  document.currentScript.remove();
  async function report(data) {
    const response = await fetch(path, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      body: JSON.stringify(data),
    });
    if (!response.ok) throw Error("Native measurement channel closed");
    const code = await response.blob();
    if (!code.size) return;
    const script = document.createElement("script");
    const url = URL.createObjectURL(new Blob([code], { type: "application/javascript" }));
    script.src = url;
    script.onload = () => URL.revokeObjectURL(url);
    document.head.appendChild(script);
  }
  window.__kovaZoomMeasure = async function (fn, args) {
    document.currentScript.remove();
    try {
      const value = await fn(...args);
      await report({ value });
    } catch (error) {
      await report({ failure: String(error) });
    }
  };
  addEventListener("load", () => report({ url: location.href }), { once: true });
}

export async function serveZoom(req, res, wire, fetchPage = fetch) {
  const deny = () => res.writeHead(403).end();
  if (req.headers.host !== "127.0.0.1:4189") return deny();
  const url = new URL(req.url, origin);
  if (url.origin !== origin || url.search || url.username || url.password) return deny();
  if (url.pathname === wire.path) {
    if (req.headers.origin !== origin) return deny();
    return wire.post(req, res);
  }
  if (!["GET", "HEAD"].includes(req.method)) return deny();
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  const path = url.pathname;
  if (path === bootstrap) {
    res.setHeader("Content-Type", "application/javascript");
    return res.end("(" + connect.toString() + ")(" + JSON.stringify(wire.path) + ");");
  }
  const document = pages.has(path);
  if (
    !document &&
    !["/manifest.webmanifest", "/offline.html"].includes(path) &&
    !/^\/(?:[\w.-]+\/)*[\w.-]+\.(?:m?js|css|woff2?|ttf|ico|png|webp|avif|svg|jpe?g)$/.test(path)
  )
    return deny();
  if (path.startsWith("/api/") || path.startsWith("/_serverFn/") || path.startsWith("//"))
    return deny();
  const upstream = await fetchPage(preview + path, {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  if (upstream.status !== 200) return res.writeHead(502).end();
  const type = upstream.headers.get("content-type");
  res.setHeader("Content-Type", type ?? "application/octet-stream");
  if (!document) return res.end(Buffer.from(await upstream.arrayBuffer()));
  const html = await upstream.text();
  assert.match(type, /^text\/html/i);
  assert.match(html, /<head(?:\s[^>]*)?>/i);
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' blob: 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:; form-action 'none'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  );
  res.end(
    html.replace(/<head(?:\s[^>]*)?>/i, (tag) => tag + '<script src="' + bootstrap + '"></script>'),
  );
}

// XCTest reports the whole scrollable document as the Mac Safari WebView.
// Use the actual control for physical input. The independent DOM hit tests
// and trusted pointer/click checks must still pass for the requested selector.
export async function appleControlTap(target, evaluate, ui, selector) {
  const operation =
    selector === skipSelector
      ? "skip"
      : selector === "details.pricing-detailed-comparison > summary"
        ? "compare"
        : null;
  assert.ok(operation, "Unknown Safari magnification control: " + selector);
  return verifiedTap(
    evaluate,
    () => ui.tap(operation),
    selector,
    target === "Mac" ? "mouse" : "touch",
  );
}

export async function zoomBrowser(target, ui, open, fetchPage = fetch) {
  const wire = channel();
  const server = createServer((req, res) =>
    serveZoom(req, res, wire, fetchPage).catch((error) => {
      console.error("Safari measurement error", error.message);
      res.writeHead(500).end();
    }),
  );
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(4189, "127.0.0.1", resolve),
  );
  let connected = false;
  const read = async () => {
    const result = JSON.parse((await wire.read(90000)).toString());
    if (result.failure) throw Error(result.failure);
    return result;
  };
  const evaluate = async (fn, ...args) => {
    assert.equal(typeof fn, "function");
    wire.reply("window.__kovaZoomMeasure((" + fn.toString() + ")," + JSON.stringify(args) + ");");
    const result = await read();
    assert.ok(!result.url, "Unexpected navigation during native zoom");
    return result.value;
  };
  const active = async () =>
    assert.equal(
      await evaluate(
        () =>
          location.origin === "http://127.0.0.1:4189" &&
          window.top === window &&
          document.visibilityState === "visible" &&
          document.hasFocus(),
      ),
      true,
      "The preview is not the active Safari tab",
    );
  return {
    identity: { requested: { browserName: "safari", target } },
    get fatalSession() {
      return wire.fault ?? ui.fatalSession;
    },
    async go(url) {
      const path = new URL(url).pathname;
      assert.ok(pages.has(path) && url === origin + path, "Unexpected native test URL");
      if (connected) wire.reply("location.replace(" + JSON.stringify(url) + ");");
      else await open(url);
      assert.equal((await read()).url, url);
      connected = true;
      await active();
    },
    evaluate,
    inspectImages: () => evaluate(inspectArtwork),
    async clickLink(selector) {
      await active();
      return appleControlTap(target, evaluate, ui, selector);
    },
    async screenshot() {
      await active();
      return ui.screenshot();
    },
    async shortcut(key) {
      await active();
      return ui.shortcut(key);
    },
    async pinch(open) {
      await active();
      return ui.pinch(open);
    },
    async close() {
      try {
        if (connected && !wire.fault) wire.reply("");
      } finally {
        server.close();
        server.closeAllConnections();
        await ui.close();
      }
    },
  };
}

export async function appleZoom(target) {
  const ui = await appleInput(target);
  try {
    return await zoomBrowser(target, ui, (url) => {
      if (target === "Mac") execFileSync("/usr/bin/open", ["-b", "com.apple.Safari", url]);
      else execFileSync("/usr/bin/xcrun", ["simctl", "openurl", process.env.SIM_UDID, url]);
    });
  } catch (error) {
    await ui.close();
    throw error;
  }
}
