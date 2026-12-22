import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { AuthRetryableFetchError, createClient } from "@supabase/supabase-js";
import ts from "typescript";

const source = ts.transpileModule(readFileSync("src/integrations/supabase/client.ts", "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

function jwt(owner, aal = "aal1", expires = Math.floor(Date.now() / 1000) + 3600) {
  return [
    { alg: "HS256", typ: "JWT" },
    {
      sub: owner,
      exp: expires,
      aud: "authenticated",
      role: "authenticated",
      aal,
      session_id: randomUUID(),
    },
    "test-signature",
  ]
    .map((part) =>
      Buffer.from(typeof part === "string" ? part : JSON.stringify(part)).toString("base64url"),
    )
    .join(".");
}

function session(owner, aal = "aal1") {
  return {
    access_token: jwt(owner, aal),
    refresh_token: randomUUID(),
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: "bearer",
    user: { id: owner, aud: "authenticated", role: "authenticated", factors: [] },
  };
}

function deferredRequest() {
  let release;
  let started;
  return {
    waiting: new Promise((resolve) => (started = resolve)),
    response: new Promise((resolve) => (release = resolve)),
    start() {
      started();
    },
    release(value) {
      release(value);
    },
  };
}

async function fixture(t) {
  const exports = {};
  const entries = new Map();
  const users = new Map();
  const heldUsers = new Map();
  const requests = [];
  const events = [];
  const providerEvents = [];
  let heldVerification;
  let refreshResult;
  let afterRemove;
  let removals = 0;
  let generation = 0;
  const host = `fence-${randomUUID()}`;
  const storageKey = `sb-${host}-auth-token`;
  const storage = {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => {
      entries.delete(key);
      if (key === storageKey) afterRemove?.(++removals);
    },
  };
  const fetcher = async (url, init) => {
    const path = new URL(url).pathname;
    const token = new Headers(init.headers).get("authorization")?.replace(/^Bearer /u, "");
    requests.push({ path, token });
    if (path === "/auth/v1/user") {
      const hold = heldUsers.get(token);
      if (hold) {
        hold.start();
        const response = await hold.response;
        return response instanceof Response ? response : Response.json(response);
      }
      assert.ok(users.has(token), "The SDK must send the expected access token");
      return Response.json(users.get(token));
    }
    if (path.endsWith("/challenge")) {
      return Response.json({ data: { id: randomUUID(), type: "totp", expires_at: 9999999999 } });
    }
    if (path.endsWith("/verify")) {
      assert.ok(heldVerification, "MFA verification must be explicitly staged");
      heldVerification.start();
      return Response.json(await heldVerification.response);
    }
    if (path === "/auth/v1/token") {
      assert.ok(refreshResult, "Unexpected refresh");
      return Response.json(refreshResult);
    }
    if (path === "/auth/v1/logout") return new Response(null, { status: 204 });
    throw new Error(`Unexpected SDK request: ${path}`);
  };
  vm.runInNewContext(source, {
    exports,
    URL,
    Error,
    Request,
    Headers,
    AbortSignal,
    fetch: fetcher,
    window: { localStorage: storage },
    require(name) {
      if (name === "@supabase/supabase-js")
        return {
          AuthRetryableFetchError,
          createClient: (url, key, options) =>
            createClient(url, key, {
              ...options,
              auth: { ...options.auth, autoRefreshToken: false },
            }),
        };
      if (name === "./config")
        return {
          SUPABASE_BROWSER_CONFIG: {
            url: `https://${host}.supabase.co`,
            publishableKey: "test-key",
          },
        };
      if (name === "@/lib/kova-auth-browser")
        return {
          browserKovaAuthMode: () => "supabase",
          isLegacySessionValidationAllowed: () => true,
          kovaAuthGeneration: () => generation,
        };
      if (name === "@/lib/kova-auth-data-fetch")
        return { createKovaDataFetch: () => assert.fail("No Kova data client is needed") };
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  const context = await exports.resolveLegacyAuthContext();
  await context.auth.getSession();
  const { data: listener } = context.auth.onAuthStateChange((event, current) => {
    events.push({ event, owner: current?.user.id });
  });
  const { data: providerListener } = exports
    .getLegacyAuthValidationClient()
    .onAuthStateChange((event, current) => {
      providerEvents.push({ event, owner: current?.user.id });
    });
  t.after(async () => {
    listener.subscription.unsubscribe();
    providerListener.subscription.unsubscribe();
    await context.auth.stopAutoRefresh();
  });
  return {
    ...exports,
    context,
    events,
    providerEvents,
    requests,
    add(value) {
      users.set(value.access_token, value.user);
    },
    holdUser(value) {
      const hold = deferredRequest();
      heldUsers.set(value.access_token, hold);
      return hold;
    },
    holdMfa() {
      return (heldVerification = deferredRequest());
    },
    refreshTo(value) {
      refreshResult = value;
    },
    changeAuthority() {
      generation++;
    },
    stored() {
      return JSON.parse(storage.getItem(storageKey) ?? "null");
    },
    replaceFromOtherWindow(value) {
      storage.setItem(storageKey, JSON.stringify(value));
    },
    onRemove(callback) {
      afterRemove = callback;
    },
    adopt(value, signal) {
      return exports.adoptLegacyAuthSession(
        context,
        {
          ownerId: value.user.id,
          access_token: value.access_token,
          refresh_token: value.refresh_token,
        },
        signal,
      );
    },
    verify(value, signal) {
      return exports.verifyLegacyAuthMfa(
        context,
        {
          ownerId: value.user.id,
          access_token: value.access_token,
          factorId: randomUUID(),
          code: "123456",
        },
        signal,
      );
    },
    cancel(value) {
      return exports.cancelLegacyAuthMfa(context, {
        ownerId: value.user.id,
        access_token: value.access_token,
      });
    },
  };
}

test("real SDK adoption persists exactly the verified owner and tokens once", async (t) => {
  const f = await fixture(t);
  const apple = session(randomUUID());
  f.add(apple);
  const result = await f.adopt(apple, new AbortController().signal);
  assert.equal(result.error, null);
  assert.equal(f.stored().user.id, apple.user.id);
  assert.equal(f.stored().access_token, apple.access_token);
  assert.equal(f.stored().refresh_token, apple.refresh_token);
  assert.deepEqual(
    f.events.filter(({ event }) => event === "SIGNED_IN"),
    [{ event: "SIGNED_IN", owner: apple.user.id }],
  );
});

test("cancelling while the real SDK validates Apple credentials prevents storage and SIGNED_IN", async (t) => {
  const f = await fixture(t);
  const apple = session(randomUUID());
  const hold = f.holdUser(apple);
  const controller = new AbortController();
  const promise = f.adopt(apple, controller.signal);
  await hold.waiting;
  controller.abort();
  const rejected = assert.rejects(promise, { name: "AbortError" });
  hold.release(apple.user);
  await rejected;
  assert.equal(f.stored(), null);
  assert.equal(
    f.events.some(({ event }) => event === "SIGNED_IN"),
    false,
  );
});

test("the storage fence still rejects cancellation after HTTP success while the SDK reads its body", async (t) => {
  const f = await fixture(t);
  const apple = session(randomUUID());
  const hold = f.holdUser(apple);
  let body;
  const response = new Response(
    new ReadableStream({
      start(controller) {
        body = controller;
      },
    }),
  );
  const controller = new AbortController();
  const promise = f.adopt(apple, controller.signal);
  await hold.waiting;
  hold.release(response);
  await new Promise((resolve) => setImmediate(resolve));
  controller.abort();
  const rejected = assert.rejects(promise, { name: "AbortError" });
  body.enqueue(new TextEncoder().encode(JSON.stringify(apple.user)));
  body.close();
  await rejected;
  assert.equal(f.stored(), null);
  assert.equal(
    f.events.some(({ event }) => event === "SIGNED_IN"),
    false,
  );
});

test("a different account may sign in while Apple waits and cannot be overwritten by its late response", async (t) => {
  const f = await fixture(t);
  const apple = session(randomUUID());
  const other = session(randomUUID());
  f.add(other);
  const hold = f.holdUser(apple);
  const promise = f.adopt(apple, new AbortController().signal);
  await hold.waiting;
  assert.equal((await f.context.auth.setSession(other)).error, null);
  const rejected = assert.rejects(promise, /sign-in changed/u);
  hold.release(apple.user);
  await rejected;
  assert.equal(f.stored().user.id, other.user.id);
  assert.equal(f.stored().access_token, other.access_token);
  assert.equal(
    f.events.some(({ event, owner }) => event === "SIGNED_IN" && owner === apple.user.id),
    false,
  );
});

test("a session written by another browser window also invalidates the signed-out baseline", async (t) => {
  const f = await fixture(t);
  const apple = session(randomUUID());
  const other = session(randomUUID());
  const hold = f.holdUser(apple);
  const promise = f.adopt(apple, new AbortController().signal);
  await hold.waiting;
  f.replaceFromOtherWindow(other);
  const rejected = assert.rejects(promise, /sign-in changed/u);
  hold.release(apple.user);
  await rejected;
  assert.deepEqual(f.stored(), other);
});

test("a late rejected Apple user lookup cannot trigger SDK removal of the newer account", async (t) => {
  const f = await fixture(t);
  const apple = session(randomUUID());
  const other = session(randomUUID());
  f.add(other);
  const hold = f.holdUser(apple);
  const promise = f.adopt(apple, new AbortController().signal);
  await hold.waiting;
  await f.context.auth.setSession(other);
  hold.release(
    Response.json({ error_code: "session_not_found", message: "Session revoked" }, { status: 401 }),
  );
  const result = await promise;
  assert.ok(result.error);
  assert.equal(f.stored().access_token, other.access_token);
  assert.equal(
    f.providerEvents.some(({ event }) => event === "SIGNED_OUT"),
    false,
  );
});

test("changed authority and a mismatched SDK owner fail before persisting the Apple token pair", async (t) => {
  for (const mode of ["authority", "owner"]) {
    const f = await fixture(t);
    const apple = session(randomUUID());
    const hold = f.holdUser(apple);
    const promise = f.adopt(apple, new AbortController().signal);
    await hold.waiting;
    if (mode === "authority") f.changeAuthority();
    const rejected = assert.rejects(promise);
    hold.release(mode === "owner" ? { ...apple.user, id: randomUUID() } : apple.user);
    await rejected;
    assert.equal(f.stored(), null);
    assert.equal(
      f.events.some(({ event }) => event === "SIGNED_IN"),
      false,
    );
  }
});

test("adoption cannot silently replace the exact provider token pair with a refresh result", async (t) => {
  const f = await fixture(t);
  const apple = session(randomUUID());
  apple.access_token = jwt(apple.user.id, "aal1", 1);
  f.refreshTo(session(apple.user.id));
  await assert.rejects(f.adopt(apple, new AbortController().signal), /sign-in changed/u);
  assert.equal(f.stored(), null);
});

test("a pre-existing account prevents Apple adoption before any Apple user lookup", async (t) => {
  const f = await fixture(t);
  const existing = session(randomUUID());
  f.add(existing);
  await f.context.auth.setSession(existing);
  const before = f.requests.length;
  await assert.rejects(
    f.adopt(session(randomUUID()), new AbortController().signal),
    /sign-in changed/u,
  );
  assert.equal(f.requests.length, before);
  assert.equal(f.stored().user.id, existing.user.id);
});

test("real SDK MFA can rotate tokens only for the captured pending account", async (t) => {
  const f = await fixture(t);
  const pending = session(randomUUID());
  const verified = session(pending.user.id, "aal2");
  f.add(pending);
  await f.context.auth.setSession(pending);
  const hold = f.holdMfa();
  const promise = f.verify(pending, new AbortController().signal);
  await hold.waiting;
  hold.release(verified);
  const result = await promise;
  assert.equal(result.error, null);
  assert.equal(f.stored().access_token, verified.access_token);
  assert.equal(f.stored().refresh_token, verified.refresh_token);
  assert.equal(f.events.filter(({ event }) => event === "MFA_CHALLENGE_VERIFIED").length, 1);
});

test("cancelled or authority-stale MFA cannot upgrade storage or emit verification", async (t) => {
  for (const mode of ["cancel", "authority"]) {
    const f = await fixture(t);
    const pending = session(randomUUID());
    f.add(pending);
    await f.context.auth.setSession(pending);
    const baseline = f.stored();
    const hold = f.holdMfa();
    const controller = new AbortController();
    const promise = f.verify(pending, controller.signal);
    await hold.waiting;
    if (mode === "cancel") controller.abort();
    else f.changeAuthority();
    const rejected = assert.rejects(promise);
    hold.release(session(pending.user.id, "aal2"));
    await rejected;
    assert.deepEqual(f.stored(), baseline);
    assert.equal(
      f.events.some(({ event }) => event === "MFA_CHALLENGE_VERIFIED"),
      false,
    );
  }
});

test("a new account is preserved when the previous account's MFA finishes late", async (t) => {
  const f = await fixture(t);
  const pending = session(randomUUID());
  const other = session(randomUUID());
  f.add(pending);
  f.add(other);
  await f.context.auth.setSession(pending);
  const hold = f.holdMfa();
  const promise = f.verify(pending, new AbortController().signal);
  await hold.waiting;
  await f.context.auth.setSession(other);
  const rejected = assert.rejects(promise, /sign-in changed/u);
  hold.release(session(pending.user.id, "aal2"));
  await rejected;
  assert.equal(f.stored().user.id, other.user.id);
  assert.equal(f.stored().access_token, other.access_token);
  assert.equal(
    f.events.some(({ event }) => event === "MFA_CHALLENGE_VERIFIED"),
    false,
  );
});

test("MFA cannot start from a different account or stale pending session token", async (t) => {
  const f = await fixture(t);
  const current = session(randomUUID());
  f.add(current);
  await f.context.auth.setSession(current);
  const before = f.requests.length;
  await assert.rejects(
    f.verify(session(randomUUID()), new AbortController().signal),
    /sign-in changed/u,
  );
  await assert.rejects(
    f.verify(session(current.user.id), new AbortController().signal),
    /sign-in changed/u,
  );
  assert.equal(f.requests.length, before);
  assert.equal(f.stored().access_token, current.access_token);
});

test("MFA cancellation removes and announces only the exact pending session, then revokes its token", async (t) => {
  const f = await fixture(t);
  const pending = session(randomUUID());
  f.add(pending);
  await f.context.auth.setSession(pending);
  const hold = f.holdMfa();
  const controller = new AbortController();
  const verification = f.verify(pending, controller.signal);
  await hold.waiting;
  controller.abort();
  const rejected = assert.rejects(verification, { name: "AbortError" });
  assert.equal(await f.cancel(pending), true);
  assert.equal(f.stored(), null);
  assert.equal(f.providerEvents.filter(({ event }) => event === "SIGNED_OUT").length, 1);
  assert.deepEqual(
    f.requests.filter(({ path }) => path === "/auth/v1/logout").map(({ token }) => token),
    [pending.access_token],
  );
  hold.release(session(pending.user.id, "aal2"));
  await rejected;
  assert.equal(f.stored(), null);
});

test("a stale MFA cancellation cannot remove or revoke the current account", async (t) => {
  const f = await fixture(t);
  const current = session(randomUUID());
  f.add(current);
  await f.context.auth.setSession(current);
  assert.equal(await f.cancel(session(randomUUID())), false);
  assert.equal(await f.cancel(session(current.user.id)), false);
  assert.equal(f.stored().access_token, current.access_token);
  assert.equal(
    f.requests.some(({ path }) => path === "/auth/v1/logout"),
    false,
  );
  assert.equal(
    f.providerEvents.some(({ event }) => event === "SIGNED_OUT"),
    false,
  );
});

test("MFA cancellation preserves a new login before SDK cleanup and suppresses a late null event", async (t) => {
  for (const insertion of [1, 2]) {
    const f = await fixture(t);
    const pending = session(randomUUID());
    const other = session(randomUUID());
    f.add(pending);
    await f.context.auth.setSession(pending);
    f.onRemove((count) => {
      if (count === insertion) f.replaceFromOtherWindow(other);
    });
    assert.equal(await f.cancel(pending), true);
    assert.equal(f.stored().access_token, other.access_token);
    assert.equal(
      f.providerEvents.some(({ event }) => event === "SIGNED_OUT"),
      false,
    );
    assert.deepEqual(
      f.requests.filter(({ path }) => path === "/auth/v1/logout").map(({ token }) => token),
      [pending.access_token],
    );
  }
});

test("another account can adopt Apple while a cancelled old account's MFA response is still pending", async (t) => {
  const f = await fixture(t);
  const pending = session(randomUUID());
  const other = session(randomUUID());
  f.add(pending);
  f.add(other);
  await f.context.auth.setSession(pending);
  const hold = f.holdMfa();
  const controller = new AbortController();
  const verification = f.verify(pending, controller.signal);
  await hold.waiting;
  controller.abort();
  const rejected = assert.rejects(verification, { name: "AbortError" });
  await f.cancel(pending);
  assert.equal((await f.adopt(other, new AbortController().signal)).error, null);
  hold.release(session(pending.user.id, "aal2"));
  await rejected;
  assert.equal(f.stored().access_token, other.access_token);
  assert.equal(
    f.events.some(({ event }) => event === "MFA_CHALLENGE_VERIFIED"),
    false,
  );
});
