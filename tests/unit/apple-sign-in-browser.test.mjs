import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";

const source = ts.transpileModule(readFileSync("src/lib/apple-sign-in-browser.ts", "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const runtimeSource = ts.transpileModule(
  readFileSync("src/lib/apple-sign-in-browser-runtime.ts", "utf8"),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
).outputText;
const challenge = "c".repeat(43);
const nonce = "n".repeat(43);
const session = {
  access_token: "hosted-access-token",
  refresh_token: "hosted-refresh-token",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  token_type: "bearer",
  user: { id: webcrypto.randomUUID(), email: "owner@example.invalid" },
};
const signedIn = { authProvider: "supabase", session, mfaRequired: false };

function fixture(options = {}) {
  const calls = [];
  const controller = new AbortController();
  const exports = {};
  let listener;
  let existingSession = options.existingSession ?? null;
  const auth = {
    onAuthStateChange(callback) {
      listener = callback;
      return { data: { subscription: { unsubscribe: () => calls.push(["unsubscribe"]) } } };
    },
    async getSession() {
      return { data: { session: existingSession }, error: null };
    },
    async setSession(tokens) {
      calls.push(["adopt", JSON.parse(JSON.stringify(tokens))]);
      if (options.adoptionError) return { data: { session: null }, error: new Error("failed") };
      existingSession = session;
      listener?.("SIGNED_IN", session);
      return { data: { session }, error: null };
    },
  };
  const handler = {
    postMessage: async (body) => {
      calls.push(["native", JSON.parse(JSON.stringify(body))]);
      if (body.action === "cancel") return { status: "cancelled" };
      if (options.abortNative) controller.abort();
      if (options.signInDuringNative) {
        existingSession = { user: { id: webcrypto.randomUUID() } };
        listener?.("SIGNED_IN", existingSession);
      }
      return (
        options.credential ?? {
          status: "authorized",
          identityToken: "token",
          authorizationCode: "code",
          displayName: "Owner",
        }
      );
    },
  };
  let runtimeExports;
  const sandbox = {
    exports,
    Error,
    AbortController,
    AbortSignal,
    crypto: webcrypto,
    window: options.noBridge ? {} : { webkit: { messageHandlers: { kovaAppleSignIn: handler } } },
    require: (name) => {
      if (name === "./apple-sign-in-browser") return exports;
      if (name === "./apple-sign-in-browser-runtime") {
        if (options.failImport) throw new Error("private runtime asset failed");
        if (!runtimeExports) {
          runtimeExports = {};
          vm.runInNewContext(runtimeSource, { ...sandbox, exports: runtimeExports });
        }
        return runtimeExports;
      }
      if (name === "./kova-auth-browser")
        return { browserKovaAuthMode: () => options.mode ?? "supabase" };
      assert.equal(name, "@/integrations/supabase/client");
      return {
        adoptLegacyAuthSession: async (context, { ownerId, ...tokens }, signal) => {
          signal.throwIfAborted();
          context.assertCurrent();
          assert.equal(ownerId, session.user.id);
          return context.auth.setSession(tokens);
        },
        resolveLegacyAuthContext: async () => ({
          auth,
          assertCurrent() {
            if (options.staleContext) throw new Error("auth_authority_changed");
          },
        }),
      };
    },
    fetch: async (url, init) => {
      calls.push(["http", url, { ...init, signal: undefined, body: JSON.parse(init.body) }]);
      assert.equal(init.credentials, "same-origin");
      assert.equal(init.mode, "same-origin");
      assert.equal(init.redirect, "error");
      assert.equal(init.cache, "no-store");
      if (url.endsWith("options")) return Response.json(options.options ?? { challenge, nonce });
      if (options.signOutDuringVerify) listener?.("SIGNED_OUT", null);
      return Response.json(options.result ?? signedIn, { status: options.status ?? 200 });
    },
  };
  vm.runInNewContext(source, sandbox);
  return { ...exports, calls, controller };
}

test("Apple browser sends the server nonce unchanged and exchanges credentials only on the same origin", async () => {
  const f = fixture();
  assert.equal((await f.startNativeAppleSignIn(f.controller.signal)).status, "signed-in");
  const native = f.calls.find(([type]) => type === "native")[1];
  assert.equal(native.nonce, nonce);
  assert.equal(native.challenge, challenge);
  const verify = f.calls.filter(([kind]) => kind === "http")[1];
  assert.equal(verify[1], "/api/auth/apple/verify");
  assert.deepEqual(verify[2].body, {
    challenge,
    identityToken: "token",
    authorizationCode: "code",
    displayName: "Owner",
  });
  assert.deepEqual(
    f.calls.find(([kind]) => kind === "adopt"),
    [
      "adopt",
      {
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      },
    ],
  );
  assert.deepEqual(f.calls.at(-1), ["unsubscribe"]);
});
test("Apple cancellation does not exchange credentials or announce a session", async () => {
  const f = fixture({ credential: { status: "cancelled" } });
  assert.equal((await f.startNativeAppleSignIn(f.controller.signal)).status, "cancelled");
  assert.equal(f.calls.filter(([type]) => type === "http").length, 1);
  assert.equal(
    f.calls.some(([type]) => type === "adopt"),
    false,
  );
});
test("cancelling while the Apple runtime loads never starts authorization or session adoption", async () => {
  const f = fixture();
  const pending = f.startNativeAppleSignIn(f.controller.signal);
  f.controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.deepEqual(f.calls, []);
});
test("an unavailable Apple runtime reports a usable retry message without starting authorization", async () => {
  const f = fixture({ failImport: true });
  await assert.rejects(f.startNativeAppleSignIn(f.controller.signal), {
    message: "Apple sign-in could not load. Please try again.",
  });
  assert.deepEqual(f.calls, []);
});
test("leaving the sign-in context cancels native authorization and rejects late credentials", async () => {
  const f = fixture({ abortNative: true });
  await assert.rejects(f.startNativeAppleSignIn(f.controller.signal), { name: "AbortError" });
  assert.equal(f.calls.filter(([type]) => type === "http").length, 1);
  assert.equal(
    f.calls.filter(([type, body]) => type === "native" && body.action === "cancel").length,
    1,
  );
});
test("Apple sign-in requires the native bridge and supported hosted authority", async () => {
  for (const options of [{ noBridge: true }, { mode: "kova" }]) {
    const f = fixture(options);
    await assert.rejects(f.startNativeAppleSignIn(f.controller.signal));
    assert.equal(f.calls.length, 0);
  }
});
test("malformed challenges and credentials cannot reach verification", async () => {
  for (const options of [
    { options: { challenge: "bad", nonce } },
    { options: { challenge, nonce: "bad" } },
    {
      credential: {
        status: "authorized",
        identityToken: "t".repeat(16_385),
        authorizationCode: "code",
      },
    },
    { credential: { status: "authorized", identityToken: "token", authorizationCode: "" } },
  ]) {
    const f = fixture(options);
    await assert.rejects(f.startNativeAppleSignIn(f.controller.signal));
    assert.equal(f.calls.filter(([type]) => type === "http").length, 1);
  }
});
test("hosted MFA adopts only the provider session and leaves AAL2 enforcement to the existing challenge dialog", async () => {
  const f = fixture({ result: { ...signedIn, mfaRequired: true } });
  const result = await f.startNativeAppleSignIn(f.controller.signal);
  assert.equal(result.status, "mfa");
  assert.equal(f.calls.filter(([kind]) => kind === "adopt").length, 1);
  assert.equal(f.calls.filter(([kind]) => kind === "http").length, 2);
});
test("failed or malformed server results cannot claim sign-in success", async () => {
  for (const options of [
    { status: 409 },
    { status: 503 },
    { result: {} },
    { result: { session: [] } },
    { result: { session: {} } },
  ]) {
    const f = fixture(options);
    await assert.rejects(f.startNativeAppleSignIn(f.controller.signal));
    assert.equal(
      f.calls.some(([kind]) => kind === "adopt"),
      false,
    );
  }
});

test("a failed SDK session adoption never reports authentication success", async () => {
  const f = fixture({ adoptionError: true });
  await assert.rejects(f.startNativeAppleSignIn(f.controller.signal));
  assert.deepEqual(f.calls.at(-1), ["unsubscribe"]);
});

test("an existing session or changed authority cannot be replaced by an Apple sheet", async () => {
  for (const options of [
    { existingSession: session },
    { staleContext: true },
    { signInDuringNative: true },
    { signOutDuringVerify: true },
  ]) {
    const f = fixture(options);
    await assert.rejects(f.startNativeAppleSignIn(f.controller.signal));
    assert.equal(
      f.calls.some(([kind]) => kind === "adopt"),
      false,
    );
    assert.deepEqual(f.calls.at(-1), ["unsubscribe"]);
  }
});

test("malformed hosted tokens and expired sessions cannot be persisted", async () => {
  for (const result of [
    { ...signedIn, authProvider: "kova" },
    { ...signedIn, mfaRequired: undefined },
    { ...signedIn, session: { ...session, access_token: "" } },
    { ...signedIn, session: { ...session, refresh_token: "" } },
    { ...signedIn, session: { ...session, expires_at: 1 } },
    { ...signedIn, session: { ...session, user: { id: "other" } } },
  ]) {
    const f = fixture({ result });
    await assert.rejects(f.startNativeAppleSignIn(f.controller.signal));
    assert.equal(
      f.calls.some(([kind]) => kind === "adopt"),
      false,
    );
  }
});
