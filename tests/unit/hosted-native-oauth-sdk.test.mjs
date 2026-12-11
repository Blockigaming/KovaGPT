import assert from "node:assert/strict";
import { createHash, randomUUID, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { AuthRetryableFetchError, createClient } from "@supabase/supabase-js";
import ts from "typescript";
import { readResponseBytesBounded } from "../../src/lib/endpoint-reliability.mjs";

const compile = (path) =>
  ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
const clientSource = compile("src/integrations/supabase/client.ts");
const nativeSource = compile("src/lib/hosted-native-oauth.ts");
const runtimeSource = compile("src/lib/hosted-native-oauth-runtime.ts");

function makeSession(origin, provider = "google") {
  const id = randomUUID();
  const iat = Math.floor(Date.now() / 1000);
  const claims = {
    sub: id,
    iss: `${origin}/auth/v1`,
    aud: "authenticated",
    role: "authenticated",
    iat,
    exp: iat + 3600,
    session_id: randomUUID(),
    aal: "aal1",
  };
  const token = [{ alg: "HS256", typ: "JWT" }, claims, "fixture-signature"]
    .map((part) =>
      Buffer.from(typeof part === "string" ? part : JSON.stringify(part)).toString("base64url"),
    )
    .join(".");
  return {
    access_token: token,
    refresh_token: randomUUID(),
    expires_in: 3600,
    expires_at: claims.exp,
    token_type: "bearer",
    user: {
      id,
      aud: "authenticated",
      role: "authenticated",
      factors: [],
      identities: [{ id: randomUUID(), provider, user_id: id, identity_data: { sub: id } }],
    },
  };
}

function deferred() {
  let resolve;
  return {
    promise: new Promise((done) => {
      resolve = done;
    }),
    resolve: (value) => resolve(value),
  };
}

async function fixture(t, options = {}) {
  const origin = `https://native-sdk-${randomUUID()}.supabase.co`;
  const provider = options.provider ?? "google";
  const issued = makeSession(origin, provider);
  const other = makeSession(origin, "github");
  const controller = new AbortController();
  const storage = new Map();
  const listeners = new Map();
  const clients = [];
  const requests = [];
  const nativeMessages = [];
  const authEvents = [];
  const started = deferred();
  const userWait = deferred();
  const userRelease = deferred();
  const nativeRelease = deferred();
  let nativeRequest;
  let generation = 0;
  let exchangeCount = 0;
  let clientModule;
  const browser = {
    location: new URL("https://kovagpt.com/auth"),
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    addEventListener(name, callback) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(callback);
    },
    removeEventListener(name, callback) {
      listeners.get(name)?.delete(callback);
    },
    webkit: {
      messageHandlers: {
        kovaHostedOAuth: {
          async postMessage(body) {
            nativeMessages.push({ ...body });
            if (body.action === "cancel") return { status: "cancelled" };
            nativeRequest = body;
            assert.equal(
              storage.size,
              0,
              "PKCE must not write the shared browser session or verifier",
            );
            const authorize = new URL(body.url);
            assert.equal(authorize.origin, origin);
            assert.equal(authorize.searchParams.get("provider"), provider);
            assert.equal(authorize.searchParams.get("redirect_to"), body.callbackURL);
            assert.deepEqual([...new URL(body.callbackURL).searchParams.keys()], ["state"]);
            assert.match(new URL(body.callbackURL).searchParams.get("state"), /^[0-9a-f]{64}$/u);
            started.resolve();
            if (options.holdNative) return nativeRelease.promise;
            if (options.cancel) return { status: "cancelled" };
            const callback = new URL(body.callbackURL);
            callback.searchParams.set("code", "one-use-provider-code");
            options.callback?.(callback);
            return { status: "authorized", callbackURL: callback.toString() };
          },
        },
      },
    },
  };
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "window", { configurable: true, value: browser });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { visibilityState: "visible" },
  });
  t.after(async () => {
    userRelease.resolve();
    nativeRelease.resolve({ status: "cancelled" });
    for (const value of clients) await value.client.auth.dispose();
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else delete globalThis.window;
    if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
    else delete globalThis.document;
  });

  const fetcher = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const token = new Headers(init.headers).get("authorization")?.replace(/^Bearer /u, "");
    const isolated = init.credentials === "omit";
    requests.push({ path: url.pathname, token, isolated, body: init.body });
    assert.equal(url.origin, origin);
    if (url.pathname === "/auth/v1/token") {
      assert.equal(url.searchParams.get("grant_type"), "pkce");
      const body = JSON.parse(init.body);
      assert.equal(body.auth_code, "one-use-provider-code");
      assert.match(body.code_verifier, /^[A-Za-z0-9._~-]{43,128}$/u);
      const expectedChallenge = new URL(nativeRequest.url).searchParams.get("code_challenge");
      assert.equal(
        createHash("sha256").update(body.code_verifier).digest("base64url"),
        expectedChallenge,
      );
      assert.equal(exchangeCount++, 0, "The code may be exchanged only once");
      assert.equal(storage.size, 0, "Provider exchange must remain isolated");
      return Response.json(issued);
    }
    if (url.pathname === "/auth/v1/user") {
      assert.ok(token === issued.access_token || token === other.access_token);
      if (
        token === issued.access_token &&
        ((options.holdUser === "isolated" && isolated) ||
          (options.holdUser === "adoption" && !isolated))
      ) {
        userWait.resolve();
        await userRelease.promise;
      }
      return Response.json(token === issued.access_token ? issued.user : other.user);
    }
    if (url.pathname === "/auth/v1/logout") {
      assert.equal(url.searchParams.get("scope"), "local");
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected real SDK endpoint ${url.pathname}`);
  };
  const sdk = {
    AuthRetryableFetchError,
    createClient(url, key, settings) {
      const client = createClient(url, key, settings);
      const record = { client, settings, disposed: false };
      clients.push(record);
      const dispose = client.auth.dispose.bind(client.auth);
      client.auth.dispose = async () => {
        record.disposed = true;
        await dispose();
      };
      return client;
    },
  };
  const globals = {
    URL,
    URLSearchParams,
    Error,
    Request,
    Response,
    Headers,
    AbortController,
    AbortSignal,
    crypto: webcrypto,
    window: browser,
    fetch: fetcher,
  };
  const dependencies = {
    "@supabase/supabase-js": sdk,
    "./config": { SUPABASE_BROWSER_CONFIG: { url: origin, publishableKey: "fixture-public-key" } },
    "@/integrations/supabase/config": {
      SUPABASE_BROWSER_CONFIG: { url: origin, publishableKey: "fixture-public-key" },
    },
    "@/lib/kova-auth-browser": {
      browserKovaAuthMode: () => "supabase",
      isLegacySessionValidationAllowed: () => true,
      kovaAuthGeneration: () => generation,
    },
    "@/lib/kova-auth-data-fetch": { createKovaDataFetch: () => assert.fail("No Kova data client") },
    "@/lib/kova-native": { nativeKovaPlatform: () => "ios" },
    "@/lib/endpoint-reliability.mjs": { readResponseBytesBounded },
  };
  const load = (source) => {
    const exports = {};
    vm.runInNewContext(source, {
      ...globals,
      exports,
      require(name) {
        assert.ok(dependencies[name], `Unexpected dependency ${name}`);
        return dependencies[name];
      },
    });
    return exports;
  };
  clientModule = load(clientSource);
  dependencies["@/integrations/supabase/client"] = clientModule;
  const context = await clientModule.resolveLegacyAuthContext();
  await context.auth.initialize();
  context.auth.onAuthStateChange((event, value) => {
    authEvents.push({ event, owner: value?.user.id });
    if (
      options.abortAfterCommit &&
      event === "SIGNED_IN" &&
      value?.access_token === issued.access_token
    )
      controller.abort();
  });
  const native = load(nativeSource);
  dependencies["./hosted-native-oauth"] = native;
  let runtime;
  Object.defineProperty(dependencies, "./hosted-native-oauth-runtime", {
    get() {
      runtime ??= load(runtimeSource);
      return runtime;
    },
  });
  return {
    ...native,
    controller,
    issued,
    other,
    context,
    clients,
    requests,
    nativeMessages,
    authEvents,
    started: started.promise,
    userWaiting: userWait.promise,
    releaseUser: () => userRelease.resolve(),
    changeAuthority: () => {
      generation++;
    },
    stored: () =>
      [...storage.entries()]
        .filter(([key]) => key.endsWith("-auth-token"))
        .map(([, value]) => JSON.parse(value)),
    runtimeLoaded: () => Boolean(runtime),
    listenerCount: (name) => listeners.get(name)?.size ?? 0,
    start: () => native.startNativeHostedOAuth(provider, controller.signal),
  };
}

for (const provider of ["google", "github"])
  test(`${provider}: real SDK PKCE verifier, claims and guarded adoption work together`, async (t) => {
    const f = await fixture(t, { provider });
    assert.equal(f.usesNativeHostedOAuth(), true);
    assert.equal(f.runtimeLoaded(), false, "Platform detection must not load the PKCE runtime");
    assert.equal((await f.start()).status, "signed-in");
    assert.equal(f.runtimeLoaded(), true);
    assert.equal(f.clients.length, 2);
    assert.equal(f.clients[1].settings.auth.persistSession, false);
    assert.equal(f.clients[1].disposed, true);
    assert.equal(f.clients[0].disposed, false);
    assert.equal(
      f.listenerCount("visibilitychange"),
      1,
      "Only the shared client's listener remains",
    );
    assert.equal(f.listenerCount("pagehide"), 0);
    assert.equal(f.stored().length, 1);
    assert.equal(f.stored()[0].access_token, f.issued.access_token);
    assert.deepEqual(
      f.authEvents.filter(({ event }) => event === "SIGNED_IN"),
      [{ event: "SIGNED_IN", owner: f.issued.user.id }],
    );
    assert.equal(f.requests.filter(({ path }) => path === "/auth/v1/token").length, 1);
    assert.ok(
      f.requests.filter(({ path, isolated }) => path === "/auth/v1/user" && isolated).length >= 2,
      "getClaims must use the real SDK's provider verification path",
    );
    assert.equal(
      f.requests.some(({ path }) => path === "/auth/v1/logout"),
      false,
    );
  });

test("native cancellation disposes the real isolated client without exchanging or persisting credentials", async (t) => {
  const f = await fixture(t, { cancel: true });
  assert.equal((await f.start()).status, "cancelled");
  assert.equal(f.clients[1].disposed, true);
  assert.equal(f.listenerCount("visibilitychange"), 1);
  assert.deepEqual(f.stored(), []);
  assert.equal(f.requests.length, 0);
});

test("a callback state mismatch cannot consume the real SDK verifier or alter the browser account", async (t) => {
  const f = await fixture(t, { callback: (url) => url.searchParams.set("state", "0".repeat(64)) });
  await assert.rejects(f.start(), /did not match/u);
  assert.equal(f.clients[1].disposed, true);
  assert.deepEqual(f.stored(), []);
  assert.equal(f.requests.length, 0);
});

test("a new account during provider verification remains authoritative and only the abandoned session is revoked", async (t) => {
  const f = await fixture(t, { holdUser: "isolated" });
  const pending = f.start();
  await f.userWaiting;
  await f.context.auth.setSession(f.other);
  const rejected = assert.rejects(pending, { name: "AbortError" });
  f.releaseUser();
  await rejected;
  assert.equal(f.stored()[0].access_token, f.other.access_token);
  assert.equal(f.clients[1].disposed, true);
  assert.deepEqual(
    f.requests.filter(({ path }) => path === "/auth/v1/logout").map(({ token }) => token),
    [f.issued.access_token],
  );
  assert.equal(
    f.authEvents.some(({ event, owner }) => event === "SIGNED_IN" && owner === f.issued.user.id),
    false,
  );
});

test("cancelling real SDK adoption after exchange cannot install the pending OAuth session", async (t) => {
  const f = await fixture(t, { holdUser: "adoption" });
  const pending = f.start();
  await f.userWaiting;
  f.controller.abort();
  const rejected = assert.rejects(pending, { name: "AbortError" });
  f.releaseUser();
  await rejected;
  assert.deepEqual(f.stored(), []);
  assert.equal(f.clients[1].disposed, true);
  assert.deepEqual(
    f.requests.filter(({ path }) => path === "/auth/v1/logout").map(({ token }) => token),
    [f.issued.access_token],
  );
});

test("parent cleanup after the real SDK commit cannot revoke the accepted login", async (t) => {
  const f = await fixture(t, { abortAfterCommit: true });
  await assert.rejects(f.start(), { name: "AbortError" });
  assert.equal(f.stored()[0].access_token, f.issued.access_token);
  assert.equal(f.clients[1].disposed, true);
  assert.equal(
    f.requests.some(({ path }) => path === "/auth/v1/logout"),
    false,
  );
  assert.equal(f.authEvents.filter(({ event }) => event === "SIGNED_IN").length, 1);
});

test("authority changes during provider validation cannot reach the real persistence helper", async (t) => {
  const f = await fixture(t, { holdUser: "isolated" });
  const pending = f.start();
  await f.userWaiting;
  f.changeAuthority();
  const rejected = assert.rejects(pending, /auth_authority_changed/u);
  f.releaseUser();
  await rejected;
  assert.deepEqual(f.stored(), []);
  assert.equal(f.clients[1].disposed, true);
  assert.equal(
    f.requests.some(({ path, isolated }) => path === "/auth/v1/user" && !isolated),
    false,
  );
});
