import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";
import { readResponseBytesBounded } from "../../src/lib/endpoint-reliability.mjs";

const compiled = ts.transpileModule(readFileSync("src/lib/hosted-native-oauth.ts", "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const runtimeCompiled = ts.transpileModule(
  readFileSync("src/lib/hosted-native-oauth-runtime.ts", "utf8"),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
).outputText;
const origin = "https://auth.example.test";
const owner = "11111111-1111-4111-8111-111111111111";
const secondOwner = "22222222-2222-4222-8222-222222222222";
const expires = Math.floor(Date.now() / 1000) + 3600;
const user = {
  id: owner,
  identities: ["google", "github"].map((provider) => ({ provider, user_id: owner })),
};
const session = {
  access_token: "hosted-access-token",
  refresh_token: "opaque",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: expires,
  user,
};
const claims = {
  sub: owner,
  iss: `${origin}/auth/v1`,
  aud: "authenticated",
  role: "authenticated",
  iat: expires - 3600,
  exp: expires,
  session_id: "33333333-3333-4333-8333-333333333333",
  aal: "aal1",
};

function fixture(options = {}) {
  const exports = {};
  const calls = [];
  const events = new Map();
  const controller = new AbortController();
  let listener;
  let currentSession = options.existingSession ?? null;
  let authorityChanged = false;
  let resolveNative;
  let nativeBody;
  let clientOptions;
  let runtimeExports;
  let startedResolve;
  const started = new Promise((resolve) => {
    startedResolve = resolve;
  });
  const emit = (event, value) => {
    currentSession = value;
    listener?.(event, value);
  };
  const context = {
    assertCurrent() {
      if (authorityChanged) throw new Error("auth_authority_changed");
    },
    auth: {
      onAuthStateChange(callback) {
        listener = callback;
        return { data: { subscription: { unsubscribe: () => calls.push(["unsubscribe"]) } } };
      },
      async getSession() {
        return { data: { session: currentSession }, error: null };
      },
    },
  };
  const callback = (body, mutation = options.callback) => {
    const url = new URL(body.callbackURL);
    url.searchParams.set("code", "one-use-code");
    mutation?.(url);
    return { status: "authorized", callbackURL: url.toString() };
  };
  const bridge = {
    postMessage(body) {
      calls.push(["bridge", { ...body }]);
      if (body.action === "cancel") return Promise.resolve({ status: "cancelled" });
      nativeBody = body;
      startedResolve();
      if (options.deferNative)
        return new Promise((resolve) => {
          resolveNative = resolve;
        });
      if (options.cancel) return Promise.resolve({ status: "cancelled" });
      return Promise.resolve(callback(body));
    },
  };
  const globals = {
    exports,
    Error,
    URL,
    URLSearchParams,
    Request,
    Response,
    Headers,
    AbortController,
    AbortSignal,
    crypto: webcrypto,
    window: {
      webkit: { messageHandlers: options.noBridge ? {} : { kovaHostedOAuth: bridge } },
      addEventListener: (name, action) => events.set(name, action),
      removeEventListener: (name, action) => {
        if (events.get(name) === action) events.delete(name);
      },
    },
    fetch: async (url, init) => {
      calls.push([
        "fetch",
        String(url),
        { ...init, headers: Object.fromEntries(new Headers(init.headers)) },
      ]);
      return options.fetchResponse?.() ?? new Response(null, { status: 204 });
    },
    require(name) {
      if (name === "./hosted-native-oauth") return exports;
      if (name === "./hosted-native-oauth-runtime") {
        calls.push(["load-native-runtime"]);
        const load = () => {
          if (!runtimeExports) {
            runtimeExports = {};
            vm.runInNewContext(runtimeCompiled, { ...globals, exports: runtimeExports });
          }
          return runtimeExports;
        };
        return options.runtimeGate ? options.runtimeGate.then(load) : load();
      }
      if (name === "@/integrations/supabase/config")
        return {
          SUPABASE_BROWSER_CONFIG: { url: origin, publishableKey: "public-test-key" },
        };
      if (name === "@/lib/kova-auth-browser")
        return { browserKovaAuthMode: () => options.mode ?? "supabase" };
      if (name === "@/lib/kova-native")
        return { nativeKovaPlatform: () => options.platform ?? "ios" };
      if (name === "@/lib/endpoint-reliability.mjs") return { readResponseBytesBounded };
      if (name === "@/integrations/supabase/client")
        return {
          resolveLegacyAuthContext: async () => {
            if (options.rejectedAuthority) throw new Error("hosted_auth_unavailable");
            return context;
          },
          adoptLegacyAuthSession: async (receivedContext, candidate, signal) => {
            assert.equal(receivedContext, context);
            signal.throwIfAborted();
            context.assertCurrent();
            calls.push(["adopt", { ...candidate }]);
            if (options.adoptionError)
              return { data: { session: null }, error: new Error("rejected") };
            emit("SIGNED_IN", session);
            return { data: { session }, error: null };
          },
        };
      assert.equal(name, "@supabase/supabase-js");
      return {
        createClient(url, key, settings) {
          assert.equal(url, origin);
          assert.equal(key, "public-test-key");
          clientOptions = settings;
          calls.push(["create", settings.auth]);
          return {
            auth: {
              async initialize() {
                return { error: null };
              },
              async dispose() {
                calls.push(["dispose"]);
              },
              async signInWithOAuth(input) {
                calls.push(["start", JSON.parse(JSON.stringify(input))]);
                const url = new URL(`${origin}/auth/v1/authorize`);
                url.searchParams.set("provider", input.provider);
                url.searchParams.set("redirect_to", input.options.redirectTo);
                url.searchParams.set("code_challenge", "p".repeat(43));
                url.searchParams.set("code_challenge_method", "s256");
                options.authorize?.(url);
                return {
                  data: { provider: input.provider, url: url.toString(), flowId: "f".repeat(32) },
                  error: null,
                };
              },
              async exchangeCodeForSession(code, settings) {
                calls.push(["exchange", code, { ...settings }]);
                if (options.switchDuringExchange)
                  emit("SIGNED_IN", { user: { id: secondOwner }, access_token: "newer-token" });
                if (options.authorityDuringExchange) authorityChanged = true;
                return {
                  data: { session: { ...session, ...options.session }, user },
                  error: options.exchangeError ? new Error("invalid_code") : null,
                };
              },
              async getUser(token) {
                calls.push(["user", token]);
                return { data: { user: { ...user, ...options.user } }, error: null };
              },
              async getClaims(token) {
                calls.push(["claims", token]);
                return { data: { claims: { ...claims, ...options.claims } }, error: null };
              },
            },
          };
        },
      };
    },
  };
  vm.runInNewContext(compiled, globals);
  return {
    ...exports,
    calls,
    controller,
    started,
    events,
    emit,
    leave: () => events.get("pagehide")?.(),
    complete: (result) => resolveNative?.(result ?? callback(nativeBody)),
    get clientOptions() {
      return clientOptions;
    },
    get currentSession() {
      return currentSession;
    },
  };
}

test("public native detection does not load the PKCE implementation", () => {
  for (const options of [{}, { platform: "android" }, { mode: "kova" }]) {
    const f = fixture(options);
    assert.equal(f.usesNativeHostedOAuth(), !options.platform && !options.mode);
    assert.deepEqual(f.calls, []);
    assert.equal(f.clientOptions, undefined);
  }
});

test("an already cancelled request never loads the native runtime", async () => {
  const f = fixture();
  f.controller.abort();
  await assert.rejects(f.startNativeHostedOAuth("google", f.controller.signal), {
    name: "AbortError",
  });
  assert.deepEqual(f.calls, []);
});

test("cancelling while the native chunk loads cannot create a client or open a sheet", async () => {
  let release;
  const runtimeGate = new Promise((resolve) => {
    release = resolve;
  });
  const f = fixture({ runtimeGate });
  const pending = f.startNativeHostedOAuth("google", f.controller.signal);
  await Promise.resolve();
  assert.deepEqual(f.calls, [["load-native-runtime"]]);
  f.controller.abort();
  release();
  await assert.rejects(pending, { name: "AbortError" });
  assert.deepEqual(f.calls, [["load-native-runtime"]]);
  assert.equal(f.events.size, 0);
});

for (const provider of ["google", "github"])
  test(`${provider} uses isolated PKCE and guarded hosted session adoption`, async () => {
    const f = fixture();
    assert.equal(
      (await f.startNativeHostedOAuth(provider, f.controller.signal)).status,
      "signed-in",
    );
    const auth = f.clientOptions.auth;
    assert.equal(auth.flowType, "pkce");
    assert.equal(auth.persistSession, false);
    assert.equal(auth.autoRefreshToken, false);
    assert.equal(auth.detectSessionInUrl, false);
    assert.match(auth.storageKey, /^kova-native-oauth-/);
    const request = f.calls.find(([name]) => name === "start")[1];
    assert.equal(request.options.skipBrowserRedirect, true);
    assert.match(
      request.options.redirectTo,
      /^kovagpt-native:\/\/oauth\/callback\?state=[0-9a-f]{64}$/,
    );
    assert.deepEqual(
      f.calls.find(([name]) => name === "exchange"),
      ["exchange", "one-use-code", { flowId: "f".repeat(32) }],
    );
    assert.deepEqual(
      f.calls.find(([name]) => name === "adopt"),
      ["adopt", { ownerId: owner, access_token: session.access_token, refresh_token: "opaque" }],
    );
    assert.ok(
      f.calls.findIndex(([name]) => name === "claims") <
        f.calls.findIndex(([name]) => name === "adopt"),
    );
    assert.equal(
      f.calls.some(([name]) => name === "fetch"),
      false,
    );
    assert.equal(f.events.size, 0);
  });

test("native cancellation does not exchange a code and permits a clean retry", async () => {
  const f = fixture({ cancel: true });
  assert.equal((await f.startNativeHostedOAuth("google", f.controller.signal)).status, "cancelled");
  assert.equal((await f.startNativeHostedOAuth("google", f.controller.signal)).status, "cancelled");
  assert.equal(
    f.calls.some(([name]) => name === "exchange" || name === "adopt"),
    false,
  );
});

test("duplicate native actions do not create another verifier or browser session", async () => {
  const f = fixture({ deferNative: true });
  const pending = f.startNativeHostedOAuth("google", f.controller.signal);
  await f.started;
  await assert.rejects(f.startNativeHostedOAuth("github", f.controller.signal), /Another sign-in/);
  assert.equal(f.calls.filter(([name]) => name === "create").length, 1);
  f.complete({ status: "cancelled" });
  await pending;
});

for (const action of ["abort", "pagehide", "account-switch", "sign-out"])
  test(`${action} cancels immediately and rejects late native credentials`, async () => {
    const f = fixture({ deferNative: true });
    const pending = f.startNativeHostedOAuth("google", f.controller.signal);
    await f.started;
    if (action === "abort") f.controller.abort();
    else if (action === "pagehide") f.leave();
    else
      f.emit(
        action === "sign-out" ? "SIGNED_OUT" : "SIGNED_IN",
        action === "sign-out" ? null : { user: { id: secondOwner } },
      );
    await assert.rejects(pending, { name: "AbortError" });
    f.complete();
    await Promise.resolve();
    assert.equal(
      f.calls.some(([name]) => name === "exchange" || name === "adopt"),
      false,
    );
    assert.equal(
      f.calls.filter(([name, body]) => name === "bridge" && body.action === "cancel").length,
      1,
    );
  });

test("hosted authority and an existing session are checked before native login", async () => {
  for (const options of [
    { mode: "kova" },
    { platform: "android" },
    { noBridge: true },
    { rejectedAuthority: true },
    { existingSession: session },
  ]) {
    const f = fixture(options);
    await assert.rejects(f.startNativeHostedOAuth("google", f.controller.signal));
    assert.equal(
      f.calls.some(([name]) => name === "create"),
      false,
    );
  }
});

test("authorize URL cannot change project, provider, callback, or PKCE method", async () => {
  for (const authorize of [
    (url) => {
      url.hostname = "other.example.test";
    },
    (url) => {
      url.pathname = "/oauth/authorize";
    },
    (url) => {
      url.username = "attacker";
    },
    (url) => url.searchParams.set("provider", "apple"),
    (url) => url.searchParams.append("provider", "google"),
    (url) => url.searchParams.set("redirect_to", "https://attacker.test"),
    (url) => url.searchParams.set("code_challenge_method", "plain"),
    (url) => url.searchParams.set("code_challenge", "short"),
    (url) => url.searchParams.set("scopes", "repo"),
  ]) {
    const f = fixture({ authorize });
    await assert.rejects(f.startNativeHostedOAuth("google", f.controller.signal));
    assert.equal(
      f.calls.some(([name]) => name === "bridge"),
      false,
    );
  }
});

test("callback state, endpoint, code shape, and parameter uniqueness are bound to one attempt", async () => {
  for (const callback of [
    (url) => url.searchParams.set("state", "a".repeat(64)),
    (url) => {
      url.hostname = "open";
    },
    (url) => {
      url.pathname = "/other";
    },
    (url) => {
      url.username = "attacker";
    },
    (url) => {
      url.hash = "access_token=token";
    },
    (url) => url.searchParams.append("code", "replayed"),
    (url) => url.searchParams.set("code", "a".repeat(4097)),
    (url) => url.searchParams.set("code", "line\nbreak"),
    (url) => url.searchParams.set("error", "access_denied"),
    (url) => url.searchParams.set("access_token", "token"),
    (url) => url.searchParams.set("sb_flow_id", "untrusted"),
  ]) {
    const f = fixture({ callback });
    await assert.rejects(f.startNativeHostedOAuth("google", f.controller.signal));
    assert.equal(
      f.calls.some(([name]) => name === "exchange"),
      false,
    );
  }
});

test("provider denial is cancellation without adoption or token exchange", async () => {
  const f = fixture({
    callback: (url) => {
      url.searchParams.delete("code");
      url.searchParams.set("error", "access_denied");
      url.searchParams.set("error_description", "The user cancelled.");
    },
  });
  assert.equal((await f.startNativeHostedOAuth("google", f.controller.signal)).status, "cancelled");
  assert.equal(
    f.calls.some(([name]) => name === "exchange"),
    false,
  );
});

test("invalid hosted claims or user cannot become browser authority", async () => {
  for (const options of [
    { user: { id: secondOwner } },
    { user: { identities: [] } },
    { user: { banned_until: new Date(Date.now() + 60_000).toISOString() } },
    { user: { deleted_at: new Date().toISOString() } },
    { claims: { iss: "https://other.example.test/auth/v1" } },
    { claims: { sub: secondOwner } },
    { claims: { aud: "service_role" } },
    { claims: { role: "service_role" } },
    { claims: { aal: "unknown" } },
    { claims: { kova_auth: true } },
    { claims: { exp: expires - 5 } },
    { claims: { iat: expires + 5 } },
    { claims: { session_id: "missing" } },
    { session: { refresh_token: "" } },
    { session: { refresh_token: "bad\nvalue" } },
  ]) {
    const f = fixture(options);
    await assert.rejects(f.startNativeHostedOAuth("google", f.controller.signal));
    assert.equal(
      f.calls.some(([name]) => name === "adopt"),
      false,
    );
  }
});

test("account or authority changes during exchange cannot overwrite the newer login", async () => {
  for (const options of [
    { switchDuringExchange: true },
    { authorityDuringExchange: true },
    { adoptionError: true },
  ]) {
    const f = fixture(options);
    await assert.rejects(f.startNativeHostedOAuth("google", f.controller.signal));
    const revoke = f.calls.find(([name]) => name === "fetch");
    assert.equal(revoke[1], `${origin}/auth/v1/logout?scope=local`);
    assert.equal(revoke[2].headers.authorization, `Bearer ${session.access_token}`);
    assert.equal(revoke[2].credentials, "omit");
    assert.equal(revoke[2].redirect, "error");
    if (options.switchDuringExchange) assert.equal(f.currentSession.user.id, secondOwner);
  }
});

test("isolated auth transport refuses unrelated endpoints and unbounded responses", async () => {
  const f = fixture({
    deferNative: true,
    fetchResponse: () => new Response("x".repeat(128 * 1024 + 1)),
  });
  const pending = f.startNativeHostedOAuth("google", f.controller.signal);
  await f.started;
  await assert.rejects(
    f.clientOptions.global.fetch("https://other.test/auth/v1/user"),
    /Unexpected/,
  );
  await assert.rejects(f.clientOptions.global.fetch(`${origin}/rest/v1/users`), /Unexpected/);
  await assert.rejects(f.clientOptions.global.fetch(`${origin}/auth/v1/user`));
  const request = f.calls.find(([name]) => name === "fetch")[2];
  assert.equal(request.credentials, "omit");
  assert.equal(request.redirect, "error");
  f.complete({ status: "cancelled" });
  await pending;
});
