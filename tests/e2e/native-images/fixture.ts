// Native Safari has no Playwright routing. Reuse the exact test data and init
// scripts on a loopback-only preview. This server never forwards API calls.
import { createServer } from "node:http";
import { once } from "node:events";
import { fixture } from "../actual-app-fixture";
import { reviewItems } from "../core-app-fixture";
import { loopbackPreviewHeaders } from "../../helpers/loopback-preview-headers.mjs";
import { REVIEW_PAGES } from "../../../src/lib/review-page-content";
import assert from "node:assert/strict";

const home = "http://127.0.0.1:4173";
const preview = "http://127.0.0.1:4189";
export const media = REVIEW_PAGES.filter((p) => p.family === "media").flatMap(
  (p) => ["/review/" + p.slug, "/imagine/template/imagine-" + p.slug.slice(6)],
);
const photo = {
  ...reviewItems[1],
  title: "Winter lake",
  file_name: "Lake.png",
  file_type: "image/png",
  file_url: "/kova-logo.png",
  item_type: "image",
  source: "images",
};
export async function startFixture() {
  const handlers = new Map();
  const init: string[] = [];
  const noop = () => {};
  const adapter = {
    context: () => ({ route: noop, routeWebSocket: noop }),
    locator: () => ({ filter: noop }),
    addLocatorHandler: noop,
    addInitScript(fn: Function, args: unknown) {
      init.push("(" + fn.toString() + ")(" + JSON.stringify(args) + ");");
    },
    route(pattern: string | RegExp, callback: Function) {
      handlers.set(
        typeof pattern === "string" ? pattern : "supabase",
        callback,
      );
    },
  };
  let signedIn = true,
    theme = "light",
    delayLogin = false,
    populated = false;
  await fixture(adapter as any, "light", true, false, "plus");
  const filters: string[] = [];
  const session = { requested: false, history: false, release: noop };
  let accountReady = Promise.resolve();
  function configure(options: {
    theme: string;
    signedIn: boolean;
    delayLogin?: boolean;
    populated?: boolean;
  }) {
    session.release();
    ({ theme, signedIn, delayLogin = false, populated = false } = options);
    filters.length = 0;
    Object.assign(session, { requested: false, history: false, release: noop });
    accountReady = delayLogin
      ? new Promise<void>((resolve) => {
          session.release = resolve;
        })
      : Promise.resolve();
  }
  function setup() {
    if (location.origin !== "http://127.0.0.1:4173")
      throw new Error("Loopback only");
    const send = window.fetch.bind(window);
    window.fetch = (input, options) => {
      const url = new URL(
        input instanceof Request ? input.url : String(input),
        location.href,
      );
      if (url.origin === location.origin) return send(input, options);
      if (/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url.origin))
        return send("/__account" + url.pathname + url.search);
      return Promise.reject(new Error("External request in isolated preview"));
    };
  }
  const server = createServer(async (req, res) => {
    const send = (kind: string, data: string, status = 200) => {
      res.writeHead(status, {
        "content-type": kind,
        "cache-control": "no-store",
      });
      res.end(data);
    };
    try {
      const route = new URL(req.url!, home);
      if (req.headers.host !== "127.0.0.1:4173" || route.origin !== home)
        return send("text/plain", "Loopback only", 403);
      const { pathname: path, search } = route;
      if (path === "/__host")
        return send(
          "text/html",
          "<!doctype html><body style='margin:0'></body>",
        );
      if (path === "/__setup.js") {
        const code = signedIn ? init.join("\n") : "localStorage.clear();";
        return send(
          "text/javascript",
          "(" +
            setup.toString() +
            ")();\n" +
            code +
            "\nlocalStorage.setItem('kova-theme-mode'," +
            JSON.stringify(theme) +
            ");document.currentScript.remove();",
        );
      }
      if (
        path.startsWith("/__account/") ||
        path.startsWith("/_serverFn/") ||
        path.startsWith("/api/")
      ) {
        const json = (value: unknown) =>
          send("application/json", JSON.stringify(value));
        if (path === "/api/library/items") {
          let body = "";
          for await (const chunk of req) body += chunk;
          const payload = JSON.parse(body);
          assert.equal(payload.operation, "list");
          filters.push(payload.filter);
          return json({
            items: populated ? [reviewItems[0], photo] : [],
            cursor: null,
            hasMore: false,
          });
        }
        const account = path.startsWith("/__account/");
        const fn = account
          ? "supabase"
          : path.startsWith("/_serverFn/")
            ? "**/_serverFn/**"
            : path === "/api/chat/history"
              ? "**/api/chat/history**"
              : "**/api/**";
        if (path === "/__account/auth/v1/user") {
          session.requested = true;
          await accountReady;
        }
        if (path === "/api/chat/history") session.history = true;
        const url = account
          ? "https://local.invalid" + path.slice("/__account".length) + search
          : route.href;
        return await handlers.get(fn)({
          request: () => ({ url: () => url }),
          abort: () => send("text/plain", "Unexpected fixture request", 403),
          fulfill: ({ json: obj, body }: any) => json(obj ?? JSON.parse(body)),
        });
      }
      if (req.method !== "GET") return send("text/plain", "Read only", 405);
      const target = new URL(route.pathname + search, preview);
      assert.equal(target.origin, preview);
      const load = () =>
        fetch(target, {
          redirect: "manual",
          headers: { accept: req.headers.accept || "*/*" },
        });
      // A Node keep-alive can close while a read-only asset is requested.
      const upstream = await load().catch((e) => {
        if (!["ECONNRESET", "UND_ERR_SOCKET"].includes(e.cause?.code)) throw e;
        return load();
      });
      const headers = loopbackPreviewHeaders(
        target.href,
        Object.fromEntries(upstream.headers),
      );
      for (const key of [
        "content-length",
        "transfer-encoding",
        "content-encoding",
        "connection",
        "set-cookie",
      ])
        delete headers[key];
      if (headers.location) {
        const next = new URL(headers.location, preview);
        assert.equal(next.origin, preview);
        headers.location = next.pathname + next.search + next.hash;
      }
      if (headers["content-type"]?.includes("text/html")) {
        const html = await upstream.text();
        // Limit the isolated browser to local data and disable worker interception.
        headers["content-security-policy"] = [
          headers["content-security-policy"],
          "connect-src 'self'; worker-src 'none'",
        ].filter(Boolean);
        res.writeHead(upstream.status, headers);
        res.end(
          html.replace("<head>", '<head><script src="/__setup.js"></script>'),
        );
      } else {
        const bytes = Buffer.from(await upstream.arrayBuffer());
        res.writeHead(upstream.status, headers);
        res.end(bytes);
      }
    } catch (e) {
      console.error(req.method, req.url, e);
      if (!res.headersSent) send("text/plain", "Fixture error", 500);
      else res.destroy();
    }
  });
  server.listen(4173, "127.0.0.1");
  await once(server, "listening");
  return {
    configure,
    session,
    filters,
    home,
    close() {
      session.release();
      server.close();
      server.closeAllConnections();
    },
  };
}
