import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { createServer } from "node:http";

export const fixtureOrigin = "http://127.0.0.1:4191";
const preview = "http://127.0.0.1:4189";
const script = "/__native_account_fixture.js";
let bundle;

// Reuse the Playwright fixture's disposable user, storage initializer and actual
// compiled server-function IDs. No account, plan or model service is contacted.
async function loadFixture() {
  const { build } = await import("esbuild");
  const result = await build({
    stdin: {
      contents: `export {installAuthenticatedFixture} from "./tests/e2e/authenticated-fixture.ts";
        export {functionNames} from "./tests/e2e/server-function-fixture.ts";`,
      resolveDir: process.cwd(),
    },
    platform: "node",
    format: "esm",
    bundle: true,
    write: false,
  });
  return import(
    "data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64")
  );
}

export async function accountProfile(tier, fixture) {
  const { installAuthenticatedFixture, functionNames } =
    fixture ?? (await (bundle ??= loadFixture()));
  const handlers = [];
  const initializers = [];
  const page = {
    context: () => page,
    locator: () => ({ filter: () => ({}) }),
    addLocatorHandler: async () => {},
    addInitScript: async (fn, value) =>
      initializers.push("(" + fn.toString() + ")(" + JSON.stringify(value) + ");"),
    route: async (pattern, handler) => handlers.push({ pattern, handler }),
  };
  // Safari reuses one origin across cases. Clearing Web Storage cannot
  // isolate IndexedDB histories or outstanding owner-scoped Web Locks.
  // Keep one identity for every document and reload of this case only.
  await installAuthenticatedFixture(page, {
    tier,
    preserveStorageOnReload: true,
    fixtureUserId: randomUUID(),
  });
  assert.equal(initializers.length, 1);
  const responses = {};
  const [rpc, backend] = handlers;
  assert.equal(rpc.pattern, "**/_serverFn/**");
  // Playwright handlers can await fulfill() and return void. Record the
  // response at the call site instead of serializing an empty return value.
  const response = async (handler, url) => {
    let result;
    await handler({
      request: () => ({ url: () => url }),
      fulfill: ({ json, body }) => {
        assert.equal(result, undefined, "Duplicate native fixture response");
        result = json === undefined ? JSON.parse(body) : json;
      },
      fallback: () => {
        throw Error("Missing fixture for compiled function");
      },
    });
    assert.notEqual(result, undefined, "Missing native fixture response");
    return result;
  };
  for (const [id, name] of functionNames) {
    if (!/^(getMyPlanTier|listMyLibrary|listProjects)_/.test(name)) continue;
    const path = "/_serverFn/" + id;
    responses[path] = await response(rpc.handler, fixtureOrigin + path);
  }
  assert.ok(
    Object.values(responses).some((r) => r?.result?.tier === tier),
    "Missing compiled plan fixture",
  );
  for (const path of [
    "/auth/v1/user",
    "/rest/v1/rpc/current_subscription_summary",
    "/rest/v1/user_onboarding",
  ])
    responses[path] = await response(backend.handler, "https://fixture.invalid" + path);
  return { init: initializers[0], responses };
}

// This runs before hydration on the isolated test origin only. Requests are
// resolved entirely in the page. Native navigation still uses the built HTML.
export function prepareAccount({
  origin,
  theme,
  fresh,
  authenticated,
  responses,
  prompt,
  answer,
  send,
}) {
  if (location.origin !== origin) throw Error("Wrong native account test origin");
  const key = "native-account-audit";
  if (fresh) {
    localStorage.clear();
    sessionStorage.clear();
  }
  localStorage.setItem("kova-theme-mode", theme);
  const row = JSON.parse(sessionStorage.getItem(key)) ?? {
    documents: [],
    events: [],
    requests: [],
    tiers: [],
  };
  const save = () => sessionStorage.setItem(key, JSON.stringify(row));
  row.documents.push(location.pathname + location.search);
  save();
  for (const event of ["pointerdown", "click"])
    document.addEventListener(
      event,
      (e) => {
        const button = document.querySelector(send);
        if (!button || !e.composedPath().includes(button)) return;
        row.events.push([
          e.type,
          e.isTrusted,
          event === "pointerdown" ? e.pointerType : button.disabled,
        ]);
        save();
      },
      true,
    );
  window.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const path = url.pathname;
    const blocked = () => Response.json({ error: "Unmocked local request" }, { status: 404 });
    if (url.origin === origin) {
      if (path === "/api/chat") {
        const body = await req.json();
        row.requests.push({
          method: req.method,
          authenticated,
          mode: body.mode,
          prompt: JSON.stringify(body).includes(prompt),
          model: body.hostedModel,
        });
        save();
        if (!authenticated) return blocked();
        return new Response(
          "data: " +
            JSON.stringify({
              choices: [
                { index: 0, delta: { role: "assistant", content: answer }, finish_reason: null },
              ],
            }) +
            "\n\ndata: " +
            JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }) +
            "\n\ndata: [DONE]\n\n",
          { headers: { "Content-Type": "text/event-stream" } },
        );
      }
      if (path === "/api/title") return Response.json({ title: "Native Thinking" });
      if (authenticated && path.startsWith("/_serverFn/") && responses[path]) {
        const data = responses[path];
        if (data.result?.tier) {
          row.tiers.push(data.result.tier);
          save();
        }
        return Response.json(data);
      }
    }
    if (authenticated && /^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url.origin)) {
      if (path === "/auth/v1/user" || path.startsWith("/rest/v1/")) {
        return Response.json(responses[path] ?? (path.includes("/rpc/") ? null : []));
      }
    }
    return blocked();
  };
}

// Whitelist only the three application documents and immutable browser assets.
// Never forward credentials, request bodies, APIs or redirects to the preview.
export async function serveAccount(req, res, state, fetchPage = fetch) {
  const deny = () => res.writeHead(403).end();
  if (req.headers.host !== "127.0.0.1:4191" || !["GET", "HEAD"].includes(req.method)) return deny();
  const url = new URL(req.url, fixtureOrigin);
  if (url.origin !== fixtureOrigin) return deny();
  const path = url.pathname;
  res.setHeader("Cache-Control", "no-store");
  // Only the isolated Safari CSS viewport harness needs a framing document.
  // No application headers are changed and this page cannot host a script.
  if (state.framed === true && path === "/__native_frame.html") {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; frame-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    );
    return res.end("<!doctype html><title>Native Safari fixture</title><body></body>");
  }
  if (path === script) {
    const { profile, authenticated, theme, fresh, prompt, answer, send } = state;
    const settings = {
      origin: fixtureOrigin,
      authenticated,
      theme,
      fresh,
      prompt,
      answer,
      send,
      responses: authenticated ? profile.responses : {},
    };
    // The driver ends initialization only after the fixture has hydrated.
    res.setHeader("Content-Type", "application/javascript");
    return res.end(`if(location.origin!==${JSON.stringify(fixtureOrigin)}) throw Error("Unexpected origin");
      (${prepareAccount.toString()})(${JSON.stringify(settings)});
      ${authenticated ? profile.init : ""}
      localStorage.setItem("kova-theme-mode",${JSON.stringify(theme)});
      document.currentScript?.remove();`);
  }
  const document = ["/", "/features/reasoning", "/login"].includes(path);
  if (
    !document &&
    !/^\/(?:[\w.-]+\/)*[\w.-]+\.(?:m?js|css|woff2?|ttf|ico|png|webp|avif|svg|jpe?g)$/.test(path)
  )
    return deny();
  if (path.startsWith("/api/") || path.startsWith("/_serverFn/")) return deny();
  const upstream = await fetchPage(preview + path + (document ? url.search : ""), {
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  if (!upstream.ok) return res.writeHead(502).end();
  res.setHeader("Content-Type", upstream.headers.get("content-type") ?? "application/octet-stream");
  if (!document) return res.end(Buffer.from(await upstream.arrayBuffer()));
  const html = await upstream.text();
  assert.match(html, /<head(?:\s[^>]*)?>/i);
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; form-action 'none'; frame-ancestors " +
      (state.framed === true ? "'self'" : "'none'") +
      "; object-src 'none'",
  );
  // Safari can reuse the previous document's script during a same-URL
  // reload. Each document needs its own auth, storage and audit settings.
  const source = script + "?document=" + randomUUID();
  return res.end(
    html.replace(/<head(?:\s[^>]*)?>/i, (head) => head + '<script src="' + source + '"></script>'),
  );
}

export async function startAccountSite(state) {
  const server = createServer((req, res) =>
    serveAccount(req, res, state).catch((error) => {
      console.error("Native account preview", error.message);
      res.writeHead(500).end();
    }),
  );
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(4191, "127.0.0.1", resolve),
  );
  return async () => {
    const closed = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections();
    await closed;
  };
}
