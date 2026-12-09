import assert from "node:assert/strict";
import test from "node:test";
import {
  authorizeChatBrowserRequest,
  chatBrowserContentPolicy,
  chatBrowserRedirectDocument,
  createChatBrowserNetwork,
  privateBrowserInput,
} from "../../src/lib/chat-browser-network.ts";
import { createBrowserIdentityScope } from "../../src/lib/chat-browser-identity.ts";

const origin = "https://application.net";
const provider = "https://identity-provider.net";
const base = {
  lane: "owner",
  origin,
  pageUrl: origin + "/login",
  url: origin + "/session",
  method: "POST",
  resourceType: "fetch",
  mainFrame: true,
  navigation: false,
  privateInputPending: true,
  headers: {
    origin,
    "content-type": "application/json",
    cookie: "session=owner-only",
    "user-agent": "Chromium private-browser fixture",
    authorization: "Bearer owner-only",
    "x-csrf-token": "owner-csrf",
    "x-untrusted-header": "ignored",
  },
  body: Buffer.from('{"password":"owner-only"}'),
};

test("private JS sign-in allows bounded JSON, URL-encoded and multipart POST on the exact page origin", () => {
  for (const contentType of [
    "application/json",
    "application/x-www-form-urlencoded;charset=UTF-8",
    "multipart/form-data; boundary=private-form",
    "text/plain;charset=UTF-8",
  ]) {
    const result = authorizeChatBrowserRequest({
      ...base,
      headers: { ...base.headers, "content-type": contentType },
    });
    assert.equal(result.allowWrites, true);
    assert.equal(result.bodyBase64, base.body.toString("base64"));
    assert.equal(result.headers.cookie, "session=owner-only");
    assert.equal(result.headers["user-agent"], base.headers["user-agent"]);
    assert.equal(result.headers.authorization, "Bearer owner-only");
    assert.equal(result.headers["x-csrf-token"], "owner-csrf");
    assert.equal(result.headers["x-untrusted-header"], undefined);
  }
});

test("private credentials cannot use cross-origin writes, any GET channel, iframes or unbounded bodies", () => {
  for (const patch of [
    { url: provider + "/session" },
    { pageUrl: provider + "/login" },
    { headers: { ...base.headers, origin: provider } },
    { headers: { ...base.headers, origin: "null" } },
    { headers: { ...base.headers, "content-type": "application/octet-stream" } },
    { mainFrame: false },
    { body: Buffer.alloc(65537) },
    { method: "PUT" },
    { method: "PATCH" },
    { method: "DELETE" },
    { method: "OPTIONS" },
    { method: "GET", body: Buffer.alloc(0), navigation: true, resourceType: "document" },
    { method: "GET", body: Buffer.alloc(0), url: origin + "/session?password=private" },
    { url: "http://application.net/session" },
    { url: "https://owner:secret@application.net/session" },
    { url: "https://application.net:8443/session" },
    { url: origin + "/" + "x".repeat(4096) },
  ])
    assert.throws(() => authorizeChatBrowserRequest({ ...base, ...patch }), /request_denied/);
});

test("credential entry suspends URL-based static loads until private submission", () => {
  for (const resourceType of ["image", "stylesheet", "font", "script"]) {
    const request = {
      ...base,
      resourceType,
      url: origin + "/asset",
      method: "GET",
      body: Buffer.alloc(0),
    };
    assert.throws(() => authorizeChatBrowserRequest(request), /request_denied/);
    assert.equal(
      authorizeChatBrowserRequest({ ...request, privateInputPending: false }).allowWrites,
      false,
    );
  }
});

test("no-referrer native forms use the browser-owned main frame to bind a null Origin", () => {
  const native = {
    ...base,
    navigation: true,
    resourceType: "document",
    headers: { origin: "null", "content-type": "application/x-www-form-urlencoded" },
  };
  assert.equal(authorizeChatBrowserRequest(native).headers.origin, origin);
  assert.throws(() => authorizeChatBrowserRequest({ ...native, url: provider + "/session" }));
  assert.throws(() => authorizeChatBrowserRequest({ ...native, mainFrame: false }));
});

test("approved identity GET navigation never forwards bearer or CSRF credentials from the previous origin", () => {
  const result = authorizeChatBrowserRequest({
    ...base,
    url: provider + "/authorize",
    method: "GET",
    resourceType: "document",
    navigation: true,
    privateInputPending: false,
    body: Buffer.alloc(0),
  });
  assert.equal(result.allowWrites, false);
  assert.equal(result.headers.authorization, undefined);
  assert.equal(result.headers["x-csrf-token"], undefined);
  assert.equal(result.headers.origin, undefined);
  assert.throws(() =>
    authorizeChatBrowserRequest({
      ...base,
      url: provider + "/api",
      method: "GET",
      privateInputPending: false,
      body: Buffer.alloc(0),
    }),
  );
});

test("initial reads have no credentials; resumed reads retain cookies only for the granted document", () => {
  const document = {
    ...base,
    url: origin + "/account",
    method: "GET",
    resourceType: "document",
    navigation: true,
    privateInputPending: false,
    body: Buffer.alloc(0),
  };
  const initial = authorizeChatBrowserRequest({ ...document, lane: "initial" });
  assert.deepEqual(Object.keys(initial.headers), ["user-agent"]);
  const reader = authorizeChatBrowserRequest({
    ...document,
    lane: "reader",
    readNavigation: document.url,
  });
  assert.equal(reader.headers.cookie, base.headers.cookie);
  assert.equal(reader.headers["user-agent"], base.headers["user-agent"]);
  assert.equal(reader.headers.authorization, undefined);
  for (const patch of [
    { readNavigation: origin + "/elsewhere" },
    { resourceType: "script" },
    { resourceType: "fetch", navigation: false },
    { url: provider + "/account", readNavigation: provider + "/account" },
    { method: "POST", body: base.body },
  ])
    assert.throws(() =>
      authorizeChatBrowserRequest({
        ...document,
        lane: "reader",
        readNavigation: document.url,
        ...patch,
      }),
    );
});

test("scripts are private to owner takeover and cannot open extra network transports or frames", () => {
  const privatePolicy = chatBrowserContentPolicy(true, [origin, provider]);
  assert.match(privatePolicy, /script-src 'self' 'unsafe-inline'/);
  assert.match(privatePolicy, /connect-src 'self'/);
  assert.match(privatePolicy, /sandbox allow-scripts allow-same-origin allow-forms/);
  assert.match(privatePolicy, /frame-src 'none'; worker-src 'none'/);
  assert.doesNotMatch(privatePolicy, /allow-popups|unsafe-eval|connect-src \*/);
  assert.doesNotMatch(chatBrowserContentPolicy(false, [origin]), /script-src|allow-scripts/);
  assert.match(privateBrowserInput, /username/);
  assert.match(privateBrowserInput, /one-time-code/);
  assert.match(privateBrowserInput, /current-password/);
});

test("redirect continuations escape markup and never relay an HTTP Location header", () => {
  const target = new URL(origin + "/callback?state=%22&next=%3Cscript%3E");
  const html = chatBrowserRedirectDocument(target);
  assert.match(html, /http-equiv="refresh"/);
  assert.match(html, /&amp;next=/);
  assert.doesNotMatch(html, /<script|\bLocation:/i);
});

test("an untracked page cannot borrow the active page's network authority", async () => {
  const calls = [];
  const page = { mainFrame: () => calls.push("inspect active page") };
  const controller = new AbortController();
  const handle = createChatBrowserNetwork({
    state: () => ({
      loading: false,
      origin,
      page,
      identity: createBrowserIdentityScope(origin),
      takeover: true,
      privateAuth: true,
      busy: true,
    }),
    signal: () => controller.signal,
    authorizeDestination: async () => {
      calls.push("authorize");
    },
    didSubmit: () => {
      calls.push("submit");
    },
    exchange: async () => {
      calls.push("exchange");
    },
  });
  await handle({
    request: () => ({
      frame: () => ({ page: () => ({}) }),
      url: () => origin + "/other-tab",
    }),
    abort: async (reason) => {
      calls.push(reason);
    },
  });
  assert.deepEqual(calls, ["aborted"]);
});

test("a late owner response cannot cross into a renewed reader command or restore private cookies", async () => {
  const frame = { page: () => page };
  const page = { url: () => origin + "/account", mainFrame: () => frame };
  let controller = new AbortController();
  const state = {
    loading: false,
    origin,
    page,
    identity: createBrowserIdentityScope(origin),
    takeover: true,
    privateAuth: true,
    busy: true,
  };
  let release;
  let dispatch;
  const dispatched = new Promise((resolve) => {
    dispatch = resolve;
  });
  const delayed = new Promise((resolve) => {
    release = resolve;
  });
  let fulfilled = 0;
  let aborted = 0;
  const route = {
    request: () => ({
      frame: () => frame,
      isNavigationRequest: () => false,
      url: () => origin + "/api/account",
      method: () => "GET",
      resourceType: () => "fetch",
      allHeaders: async () => ({}),
      postDataBuffer: () => null,
    }),
    fulfill: async () => {
      fulfilled++;
    },
    abort: async () => {
      aborted++;
    },
  };
  const handler = createChatBrowserNetwork({
    state: () => state,
    signal: () => controller.signal,
    authorizeDestination: async () => {},
    didSubmit: () => {},
    exchange: async () => {
      dispatch();
      return delayed;
    },
  });
  const pending = handler(route);
  await dispatched;
  controller.abort();
  controller = new AbortController();
  state.takeover = false;
  state.readNavigation = origin + "/reports";
  release({
    status: 200,
    headers: { "set-cookie": "late-private-cookie=value" },
    bodyBase64: Buffer.from("late-private-response").toString("base64"),
  });
  await pending;
  assert.equal(fulfilled, 0);
  assert.equal(aborted, 1);
});

test("the cross-origin authorization code return carries no password, bearer, or CSRF credentials", () => {
  const request = {
    ...base,
    pageUrl: provider + "/authorize",
    url: origin + "/session/callback",
    navigation: true,
    resourceType: "document",
    privateInputPending: false,
    headers: {
      ...base.headers,
      origin: "null",
      "content-type": "application/x-www-form-urlencoded",
    },
    body: Buffer.from("code=opaque-code&state=registered-state"),
    takeFormPost: () => true,
  };
  const result = authorizeChatBrowserRequest(request);
  assert.equal(result.allowWrites, true);
  assert.equal(result.headers.origin, provider);
  assert.equal(result.headers.authorization, undefined);
  assert.equal(result.headers["x-csrf-token"], undefined);
  assert.equal(result.bodyBase64, request.body.toString("base64"));
  const sessionState = Buffer.from(
    "code=opaque-code&state=registered-state&session_state=opaque-session.fixture-salt",
  );
  assert.equal(
    authorizeChatBrowserRequest({ ...request, body: sessionState }).bodyBase64,
    sessionState.toString("base64"),
  );
  const cancelled = authorizeChatBrowserRequest({
    ...request,
    body: Buffer.from(
      "error=access_denied&state=registered-state&error_description=private&error_uri=https%3A%2F%2Fexample.com&session_state=private-session",
    ),
  });
  assert.equal(
    Buffer.from(cancelled.bodyBase64, "base64").toString(),
    "error=access_denied&state=registered-state",
  );
  for (const patch of [
    { body: Buffer.from("error=arbitrary&state=registered-state") },
    { body: Buffer.from("error=access_denied&state=registered-state&code=unexpected") },
    { takeFormPost: undefined },
    { takeFormPost: () => false },
    { privateInputPending: true },
    { navigation: false, resourceType: "fetch" },
    { mainFrame: false },
    { lane: "reader", readNavigation: request.url },
    { body: Buffer.from("code=opaque-code&state=registered-state&password=credential") },
    { body: Buffer.from("code=opaque-code&state=registered-state&session_state=") },
    { body: Buffer.from("code=opaque-code&state=registered-state&session_state=contains+space") },
    { body: Buffer.from("code=opaque-code&state=registered-state&session_state=contains%0Aline") },
    {
      body: Buffer.from(
        "code=opaque-code&state=registered-state&session_state=first&session_state=duplicate",
      ),
    },
    {
      body: Buffer.from(
        `code=opaque-code&state=registered-state&session_state=${"x".repeat(1025)}`,
      ),
    },
    { body: Buffer.from("code=first&code=second&state=registered-state") },
    { body: Buffer.from("code=opaque-code&state=first&state=second") },
    { body: Buffer.from("code=opaque-code&state=registered-state&iss=https://other.example") },
    { body: Buffer.from("code=opaque-code&state=registered-state&iss=not-a-url") },
    {
      body: Buffer.from(
        "code=opaque-code&state=registered-state&iss=https://identity-provider.net/?secret=1",
      ),
    },
  ])
    assert.throws(() => authorizeChatBrowserRequest({ ...request, ...patch }), /request_denied/);
});

test("approved credentialed CORS binds the source, destination and preflight headers", () => {
  const request = {
    ...base,
    url: provider + "/session",
    reviewedCorsOrigin: provider,
    privateInputPending: false,
    method: "OPTIONS",
    resourceType: "other",
    body: Buffer.alloc(0),
    headers: {
      origin,
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type",
      cookie: "provider-session=fixture",
    },
  };
  const approved = authorizeChatBrowserRequest(request);
  assert.equal(approved.headers.origin, origin);
  assert.equal(approved.headers["access-control-request-method"], "POST");
  assert.equal(approved.headers.cookie, undefined);
  for (const patch of [
    { privateInputPending: true },
    { reviewedCorsOrigin: undefined },
    { headers: { ...request.headers, origin: provider } },
    { headers: { ...request.headers, "access-control-request-headers": "authorization" } },
  ])
    assert.throws(() => authorizeChatBrowserRequest({ ...request, ...patch }), /request_denied/);
});
