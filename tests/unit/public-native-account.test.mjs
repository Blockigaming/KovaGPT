import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import {
  expectedNativeAccount,
  nativeAccount,
  verifyNativeAccount,
} from "../../scripts/public-qa/native-account.mjs";
import {
  fixtureOrigin,
  prepareAccount,
  serveAccount,
  accountProfile,
} from "../../scripts/public-qa/native-account-site.mjs";

const path = "/features/reasoning";
const config = { theme: "dark", percent: 200, pointer: "touch" };

test("Native handoffs require all tiers, guest returns, verified prompt and one request after reload", async () => {
  const rows = expectedNativeAccount(path, config);
  assert.deepEqual(
    rows.map((r) => [r.tier, r.flow]),
    ["free", "plus", "pro"].flatMap((t) => [
      [t, "direct"],
      [t, "resume"],
    ]),
  );
  verifyNativeAccount(rows, path, config);
  assert.equal(await nativeAccount({}, "/help", config), null);
  verifyNativeAccount(null, "/help", config);
  assert.throws(() => verifyNativeAccount(null, path, config));
  for (const mutate of [
    (a) => a.pop(),
    (a) => (a[1] = a[0]),
    (a) => (a[0].tier = "pro"),
    (a) => (a[2].events[0][1] = false),
    (a) => (a[0].events[0][2] = "mouse"),
    (a) => (a[5].guestLogin = false),
    (a) => (a[3].exactReturn = false),
    (a) => (a[1].guestCleared = false),
    (a) => (a[0].reloaded = false),
    (a) => (a[2].afterReload = 2),
    (a) => (a[3].requests[0].mode = "default"),
    (a) => (a[0].requests[0].modelVerified = false),
    (a) => (a[2].requests[0].authenticated = false),
    (a) => a[2].requests.pop(),
    (a) => (a[4].visible = false),
    (a) => (a[0].blankDisabled = false),
    (a) => (a[0].emptyDisabled = false),
    (a) => (a[1].percent = 100),
    (a) => (a[0].theme = "light"),
  ]) {
    const bad = structuredClone(rows);
    mutate(bad);
    assert.throws(() => verifyNativeAccount(bad, path, config));
  }
});

test("The native fixture server forwards only local read-only preview pages and static assets", async () => {
  const calls = [];
  async function request(url, method = "GET", host = "127.0.0.1:4191", state = {}) {
    const headers = {};
    let status = 200;
    const result = await serveAccount(
      { headers: { host }, url, method },
      {
        writeHead(code) {
          status = code;
          return this;
        },
        setHeader(name, value) {
          headers[name] = value;
        },
        end(body) {
          return body;
        },
      },
      state,
      async (url, options) => {
        calls.push(url);
        assert.equal(options.redirect, "error");
        assert.equal(options.headers, undefined);
        return new Response("<html><head><title>Preview</title></head></html>", {
          headers: { "content-type": "text/html" },
        });
      },
    );
    return { headers, status, result };
  }
  for (const args of [
    ["/", "POST"],
    ["/login", "PUT"],
    ["/assets/a.js", "DELETE"],
    ["/api/chat"],
    ["/api/chat.js"],
    ["/_serverFn/a.js"],
    ["//external.example/test.js"],
    ["https://external.example/"],
    ["/", "GET", "other.example"],
    ["/admin"],
    ["/__native_frame.html"],
  ])
    assert.equal((await request(...args)).status, 403);
  assert.deepEqual(calls, []);
  const document = await request(path);
  assert.match(
    document.result,
    /<head><script src="\/__native_account_fixture\.js\?document=[a-f0-9-]{36}"><\/script><title>/,
  );
  const next = await request(path);
  assert.notEqual(next.result, document.result);
  assert.match(document.headers["Content-Security-Policy"], /connect-src 'self'/);
  assert.match(document.headers["Content-Security-Policy"], /form-action 'none'/);
  assert.match(document.headers["Content-Security-Policy"], /frame-ancestors 'none'/);
  const js = await request("/assets/example.js?extra=ignored");
  assert.ok(Buffer.isBuffer(js.result));
  assert.deepEqual(calls, [
    "http://127.0.0.1:4189/features/reasoning",
    "http://127.0.0.1:4189/features/reasoning",
    "http://127.0.0.1:4189/assets/example.js",
  ]);
  const frame = await request("/__native_frame.html", "GET", undefined, { framed: true });
  assert.equal(calls.length, 3);
  assert.match(frame.headers["Content-Security-Policy"], /default-src 'none'; frame-src 'self'/);
  assert.match(frame.headers["Content-Security-Policy"], /frame-ancestors 'none'/);
  assert.doesNotMatch(frame.result, /<script/);
  const framed = await request(path, "GET", undefined, { framed: true });
  assert.match(framed.headers["Content-Security-Policy"], /frame-ancestors 'self'/);
  assert.match(framed.headers["Content-Security-Policy"], /connect-src 'self'; form-action 'none'/);
});

test("The isolated account fixture records only local test requests and never calls a remote backend", async () => {
  const values = new Map();
  const storage = {
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const window = {};
  const context = {
    window,
    document: { addEventListener() {} },
    sessionStorage: storage,
    localStorage: storage,
    location: new URL(path, fixtureOrigin),
    URL,
    Request,
    Response,
  };
  const options = {
    origin: fixtureOrigin,
    authenticated: true,
    theme: "dark",
    fresh: true,
    answer: "Test answer",
    prompt: "Test prompt",
    responses: { "/_serverFn/plan": { result: { tier: "pro" } } },
  };
  const install = runInNewContext("(" + prepareAccount.toString() + ")", context);
  assert.throws(() => install({ ...options, origin: "https://example.invalid" }));
  install(options);
  for (const target of [
    "https://example.invalid/api/chat",
    fixtureOrigin + "/api/billing",
    fixtureOrigin + "/_serverFn/unknown",
  ]) {
    assert.equal((await window.fetch(target, { method: "POST" })).status, 404);
  }
  assert.equal((await window.fetch(fixtureOrigin + "/_serverFn/plan")).status, 200);
  const send = () =>
    window.fetch(fixtureOrigin + "/api/chat", {
      method: "POST",
      body: JSON.stringify({
        prompt: "Test prompt",
        mode: "thinking",
        hostedModel: "kova-argon-4.6",
      }),
    });
  assert.match(await (await send()).text(), /Test answer/);
  const row = JSON.parse(storage.getItem("native-account-audit"));
  assert.deepEqual(row.tiers, ["pro"]);
  assert.deepEqual(row.requests, [
    {
      method: "POST",
      authenticated: true,
      mode: "thinking",
      prompt: true,
      model: "kova-argon-4.6",
    },
  ]);
  install({ ...options, authenticated: false });
  assert.equal((await send()).status, 404);
  await assert.rejects(
    accountProfile("pro", {
      functionNames: [],
      async installAuthenticatedFixture(page) {
        await page.addInitScript(() => {}, null);
        await page.route("**/_serverFn/**", () => {});
      },
    }),
    /Missing compiled plan fixture/,
  );
});

test("Native accounts retain mock responses when Playwright handlers await fulfill and return void", async () => {
  const fixture = (backend) => ({
    functionNames: [["demo", "getMyPlanTier_demo"]],
    async installAuthenticatedFixture(page, { tier }) {
      await page.addInitScript(() => {}, null);
      await page.route("**/_serverFn/**", (route) => route.fulfill({ json: { result: { tier } } }));
      await page.route(/fixture/, backend);
    },
  });
  const profile = await accountProfile(
    "plus",
    fixture(async (route) => {
      const path = new URL(route.request().url()).pathname;
      await route.fulfill({ body: JSON.stringify({ path, ok: true }) });
    }),
  );
  const responses = JSON.parse(JSON.stringify(profile.responses));
  assert.equal(responses["/_serverFn/demo"].result.tier, "plus");
  for (const url of [
    "/auth/v1/user",
    "/rest/v1/rpc/current_subscription_summary",
    "/rest/v1/user_onboarding",
  ])
    assert.deepEqual(responses[url], { path: url, ok: true });
  await assert.rejects(
    accountProfile(
      "plus",
      fixture(async () => {}),
    ),
    /Missing native fixture response/,
  );
  await assert.rejects(
    accountProfile(
      "plus",
      fixture(async (route) => {
        await route.fulfill({ json: {} });
        await route.fulfill({ json: {} });
      }),
    ),
    /Duplicate native fixture response/,
  );
});
