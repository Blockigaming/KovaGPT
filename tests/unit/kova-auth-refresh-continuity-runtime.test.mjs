import assert from "node:assert/strict";
import test from "node:test";
import { reactFixture } from "../helpers/kova-react-fixture.mjs";
import * as validationPolicy from "../../src/lib/auth-validation-policy.mjs";

const deferred = () => {
  let resolve;
  const promise = new Promise((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
};
const session = (id) => ({ access_token: `${id}-token`, user: { id } });

function fixture(
  initialSession = session("first-owner"),
  { returningOAuth = false, mfa = false, verification } = {},
) {
  const calls = [],
    timers = new Map();
  let nextTimer = 0;
  const window = {
    location: new URL(returningOAuth ? "https://kova.test/?code=one-use" : "https://kova.test/"),
    setTimeout(callback) {
      timers.set(++nextTimer, callback);
      return nextTimer;
    },
    clearTimeout: (id) => timers.delete(id),
  };
  let active = false,
    generation = 0,
    pending = false,
    validationRequired = false,
    revision = 0;
  let currentSession = initialSession,
    listener;
  const users = [],
    assurances = [],
    cancellations = [];
  const auth = {
    getSession: async () => {
      calls.push("get-session");
      return { data: { session: currentSession }, error: null };
    },
    getUser: async (token) => {
      calls.push(["get-user", token]);
      const result = users.shift();
      if (result) return result.promise;
      return { data: { user: { id: token.slice(0, -6) } }, error: null };
    },
    onAuthStateChange: (callback) => {
      listener = callback;
      calls.push("subscribe");
      return { data: { subscription: { unsubscribe: () => calls.push("unsubscribe") } } };
    },
    signOut: async () => {
      calls.push("sign-out");
      return { error: null };
    },
    mfa: {
      getAuthenticatorAssuranceLevel: async () =>
        assurances.shift()?.promise ?? {
          data: { currentLevel: "aal1", nextLevel: mfa ? "aal2" : "aal1" },
          error: null,
        },
    },
  };
  const modules = {
    "react/jsx-runtime": {
      jsx: (type, props, key) => ({ type, props, key }),
      jsxs: (type, props, key) => ({ type, props, key }),
    },
    "@/integrations/supabase/client": {
      supabase: { auth },
      resolveLegacyAuthContext: async () => ({ auth, assertCurrent() {} }),
      cancelLegacyAuthMfa: async (_context, candidate) => {
        calls.push(["cancel-mfa", candidate.ownerId, candidate.access_token]);
        const wait = cancellations.shift();
        if (wait) await wait.promise;
        if (
          currentSession?.user.id !== candidate.ownerId ||
          currentSession.access_token !== candidate.access_token
        )
          return false;
        currentSession = null;
        listener("SIGNED_OUT", null);
        return true;
      },
      getSupabaseClientConfigStatus: () => ({ configured: true }),
      getLegacyAuthValidationClient: () => {
        assert.equal(active, false);
        return {
          getSession: auth.getSession,
          getUser: auth.getUser,
          getAuthenticatorAssuranceLevel: auth.mfa.getAuthenticatorAssuranceLevel,
          onAuthStateChange: auth.onAuthStateChange,
          signOut: auth.signOut,
        };
      },
    },
    "@/components/auth/AuthDialog": {},
    "@/components/auth/MfaChallengeDialog": { MfaChallengeDialog: "mfa-dialog" },
    "@/lib/hosted-verification": {
      hostedVerificationAvailable: () => Boolean(verification),
      hostedVerification: verification,
    },
    "@/components/StreamingStatus": {},
    "@/components/LogoutConfirmDialog": {},
    "@/components/ui/dropdown-menu": {},
    "@/lib/oauth-session": {
      OAUTH_CALLBACK_PATH: "/~oauth/callback",
      hasOAuthResponseInUrl: () => window.location.searchParams.has("code"),
      completeOAuthSessionFromUrl: async (_source, signal) => {
        signal.throwIfAborted();
        assert.equal(window.location.searchParams.get("code"), "one-use");
        window.location.search = "";
        calls.push("exchange-oauth");
        return (currentSession = session("oauth-owner"));
      },
      clearOAuthResponseFromUrl: () => {},
    },
    "@/lib/auth-validation-policy.mjs": validationPolicy,
    "@/lib/principal-browser-storage.mjs": {
      clearPrincipalBrowserStorage: (id) => {
        calls.push(["clear", id]);
        return { local: { failures: [] }, session: { failures: [] } };
      },
      purgeUnscopedPrivateBrowserStorage: (id) => {
        calls.push(["purge", id]);
        return { local: { failures: [] }, session: { failures: [] } };
      },
      dispatchPrincipalBrowserStorageCleared: () => {},
    },
    "@/lib/kova-auth-browser": {
      isKovaSessionActive: () => active || validationRequired,
      isLegacySessionValidationAllowed: () => !active,
      kovaAuthGeneration: () => generation,
    },
  };
  const resolved = (value) => {
    assert.equal(value, revision);
    validationRequired = false;
    calls.push("authority-resolved");
  };
  const failed = (value) => {
    assert.equal(value, revision);
    calls.push("authority-failed");
  };
  const h = reactFixture(
    "src/components/auth/ClerkSafe.tsx",
    (m) => () =>
      m.TestLegacyProvider({
        children: "running-task",
        authorityPending: pending,
        authorityRevision: revision,
        legacyValidationRequired: validationRequired,
        onAuthorityResolved: resolved,
        onAuthorityFailed: failed,
      }),
    {
      sourceSuffix: "\nexport { SupabaseClerkProvider as TestLegacyProvider };",
      modules,
      globals: {
        window,
        document: {},
        URLSearchParams,
        AbortController,
        console: { error() {}, warn() {} },
      },
    },
  );
  return {
    ...h,
    calls,
    modules,
    get tree() {
      return h.tree;
    },
    get dispatchAllowed() {
      return !active && !validationRequired;
    },
    setSession(value) {
      currentSession = value;
    },
    nextUser() {
      const value = deferred();
      users.push(value);
      return value;
    },
    nextAssurance() {
      const value = deferred();
      assurances.push(value);
      return value;
    },
    nextCancellation() {
      const value = deferred();
      cancellations.push(value);
      return value;
    },
    event(value) {
      listener("SIGNED_IN", value);
    },
    runTimers() {
      for (const [id, callback] of [...timers]) {
        timers.delete(id);
        callback();
      }
    },
    fence() {
      active = true;
      generation += 1;
      pending = true;
      validationRequired = true;
      revision += 1;
    },
    resume() {
      active = false;
      generation += 1;
      pending = false;
    },
    restart() {
      revision += 1;
    },
  };
}

test("effect replay preserves an OAuth response returned to the home page", async () => {
  const f = fixture(null, { returningOAuth: true });
  await f.flush();
  assert.equal(f.calls.includes("exchange-oauth"), false);
  f.replayEffects();
  f.runTimers();
  await f.flush();
  assert.equal(f.calls.filter((call) => call === "exchange-oauth").length, 1);
  assert.equal(f.tree.props.value.user.id, "oauth-owner");
  f.unmount();
});

test("initial guest validation preserves the server subtree without resolving auth early", async () => {
  const f = fixture(null);
  f.render();
  const serverKey = f.tree.key;
  assert.equal(f.tree.props.value.isLoaded, false);
  assert.equal(f.tree.props.value.user, null);
  await f.flush();
  assert.equal(f.tree.props.value.isLoaded, true);
  assert.equal(f.tree.props.value.user, null);
  assert.equal(f.tree.key, serverKey, "guest resolution must not replace the hydrated controls");
  assert.equal(f.calls.includes("sign-out"), false);
  f.unmount();
});

test("MFA callbacks from a replaced owner cannot accept its session or cancel the current owner", async () => {
  const f = fixture(session("first-owner"), { mfa: true });
  await f.flush();
  const old = f.find("mfa-dialog").props;
  assert.equal(old.session.user.id, "first-owner");
  f.setSession(session("second-owner"));
  f.event(session("second-owner"));
  f.runTimers();
  await f.flush();
  old.onVerified(session("first-owner"));
  old.onCancel();
  await f.flush();
  assert.equal(f.find("mfa-dialog").props.session.user.id, "second-owner");
  assert.equal(f.find("mfa-dialog").key, "second-owner");
  assert.equal(
    f.calls.some((call) => Array.isArray(call) && call[0] === "cancel-mfa"),
    false,
  );
  assert.equal(f.calls.includes("sign-out"), false);
  f.unmount();
});

test("delayed MFA cancellation cannot sign out an account selected while it waited", async () => {
  const f = fixture(session("first-owner"), { mfa: true });
  await f.flush();
  const delay = f.nextCancellation();
  f.find("mfa-dialog").props.onCancel();
  await f.flush();
  f.setSession(session("second-owner"));
  f.event(session("second-owner"));
  f.runTimers();
  await f.flush();
  delay.resolve();
  await f.flush();
  assert.equal(f.find("mfa-dialog").props.session.user.id, "second-owner");
  assert.equal(f.calls.includes("sign-out"), false);
  assert.equal(
    f.calls.some(
      (call) => Array.isArray(call) && call[0] === "clear" && call[1] === "second-owner",
    ),
    false,
  );
  f.unmount();
});

test("MFA cancellation uses exact owner removal and the normal hosted listener cleans only that owner", async () => {
  const f = fixture(session("first-owner"), { mfa: true });
  await f.flush();
  f.find("mfa-dialog").props.onCancel();
  await f.flush();
  f.runTimers();
  await f.flush();
  assert.equal(f.tree.props.value.user, null);
  assert.equal(f.tree.props.value.isLoaded, true);
  assert.equal(f.calls.includes("sign-out"), false);
  assert.ok(
    f.calls.some(
      (call) => Array.isArray(call) && call[0] === "cancel-mfa" && call[1] === "first-owner",
    ),
  );
  assert.ok(
    f.calls.some((call) => Array.isArray(call) && call[0] === "clear" && call[1] === "first-owner"),
  );
  f.unmount();
});

test("a pending authority probe hides controls without changing the validated legacy principal or task subtree", async () => {
  const f = fixture();
  await f.flush();
  assert.equal(f.tree.props.value.user.id, "first-owner");
  assert.equal(f.tree.key, "first-owner");
  const before = f.calls.length;
  f.fence();
  await f.flush();
  assert.equal(f.tree.props.value.isLoaded, true);
  assert.equal(f.tree.props.value.user.id, "first-owner");
  assert.equal(f.tree.key, "first-owner");
  const content = f.nodes().find((node) => node.props.inert);
  assert.equal(content.props.style.display, "none");
  assert.equal(content.props.children, "running-task");
  assert.equal(f.calls.slice(before).includes("unsubscribe"), true);
  assert.equal(f.calls.slice(before).includes("get-session"), false);
  f.resume();
  await f.flush();
  assert.equal(f.tree.props.value.user.id, "first-owner");
  assert.equal(f.tree.props.value.isLoaded, true);
  assert.equal(
    f.nodes().some((node) => node.props.inert),
    false,
  );
  assert.equal(
    f.calls.some((call) => Array.isArray(call) && call[0] === "clear"),
    false,
  );
  f.unmount();
});

test("a pre-fence validation cannot publish or clean storage after legacy authority reopens", async () => {
  const f = fixture();
  const stale = f.nextUser();
  await f.flush();
  f.fence();
  f.resume();
  // Never render pending=true: this exercises React's batched fast-probe case.
  f.setSession(session("current-owner"));
  await f.flush();
  assert.equal(f.tree.props.value.user.id, "current-owner");
  const before = f.calls.length;
  stale.resolve({ data: { user: null }, error: { status: 401 } });
  await f.flush();
  assert.equal(f.tree.props.value.user.id, "current-owner");
  assert.equal(f.calls.length, before, "stale terminal evidence cannot trigger cleanup or logout");
  f.unmount();
});

test("an old queued auth event cannot overwrite the freshly hydrated account after a fast probe", async () => {
  const f = fixture();
  await f.flush();
  f.event(session("stale-event-owner"));
  f.fence();
  f.resume();
  f.setSession(session("new-owner"));
  await f.flush();
  f.runTimers();
  await f.flush();
  assert.equal(f.tree.props.value.user.id, "new-owner");
  assert.equal(f.tree.key, "new-owner", "confirmed owner change remounts private child state");
  assert.equal(
    f.calls.some((call) => Array.isArray(call) && call[1] === "stale-event-owner-token"),
    false,
  );
  assert.equal(
    f.calls.some((call) => Array.isArray(call) && call[0] === "clear" && call[1] === "first-owner"),
    true,
  );
  f.unmount();
});

test("a genuine sign-out observed after re-probing clears the former account and resolves guest", async () => {
  const f = fixture();
  await f.flush();
  f.fence();
  await f.flush();
  f.setSession(null);
  f.resume();
  await f.flush();
  assert.equal(f.tree.props.value.user, null);
  assert.equal(f.tree.key, "guest", "the old owner's child state cannot reappear after logout");
  assert.equal(f.tree.props.value.isLoaded, true);
  assert.equal(
    f.calls.some((call) => Array.isArray(call) && call[0] === "clear" && call[1] === "first-owner"),
    true,
  );
  f.unmount();
});

test("current terminal validation still cleans storage and signs out", async () => {
  const f = fixture();
  await f.flush();
  const rejected = f.nextUser();
  f.event(session("first-owner"));
  f.runTimers();
  rejected.resolve({ data: { user: null }, error: { status: 401 } });
  await f.flush();
  assert.equal(f.tree.props.value.user, null);
  assert.equal(f.tree.props.value.isLoaded, true);
  assert.equal(f.calls.includes("sign-out"), true);
  f.unmount();
});

for (const nextOwner of ["first-owner", "second-owner"]) {
  for (const boundary of ["user", "MFA"]) {
    test(`old controls and dispatch stay fenced until deferred ${boundary} confirms ${nextOwner}`, async () => {
      const f = fixture();
      await f.flush();
      f.fence();
      await f.flush();
      f.setSession(session(nextOwner));
      const verification = boundary === "user" ? f.nextUser() : f.nextAssurance();
      f.resume();
      await f.flush();
      assert.equal(f.dispatchAllowed, false, "a null owned-cookie probe cannot reopen dispatch");
      assert.equal(
        f.nodes().some((node) => node.props.inert),
        true,
      );
      assert.equal(
        f.nodes().find((node) => node.type?.name === "AuthAuthorityGate").props.pending,
        true,
      );
      if (nextOwner === "first-owner") {
        assert.equal(f.tree.key, "first-owner", "same-owner task effects remain mounted");
        assert.equal(f.tree.props.value.isLoaded, true);
      } else {
        assert.equal(f.tree.props.value.user, null, "the former owner cannot remain actionable");
        assert.notEqual(
          f.tree.key,
          "first-owner",
          "the former owner's private subtree is replaced before account validation finishes",
        );
      }
      verification.resolve(
        boundary === "user"
          ? { data: { user: { id: nextOwner } }, error: null }
          : { data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null },
      );
      await f.flush();
      assert.equal(f.dispatchAllowed, true);
      assert.equal(f.tree.key, nextOwner);
      assert.equal(f.tree.props.value.user.id, nextOwner);
      assert.equal(
        f.nodes().some((node) => node.props.inert),
        false,
      );
      f.unmount();
    });
  }
}

test("a retryable hosted validation error never reopens the old account's dispatch", async () => {
  const f = fixture();
  await f.flush();
  f.fence();
  await f.flush();
  const verification = f.nextUser();
  f.resume();
  await f.flush();
  verification.resolve({ data: { user: null }, error: { status: 503 } });
  await f.flush();
  assert.equal(f.calls.includes("authority-failed"), true);
  assert.equal(f.dispatchAllowed, false);
  assert.equal(
    f.nodes().some((node) => node.props.inert),
    true,
  );
  f.unmount();
});

for (const transition of ["unmount", "effect replacement"]) {
  test(`a deferred legacy validation cannot publish after ${transition}`, async () => {
    const f = fixture();
    const old = f.nextUser();
    await f.flush();
    if (transition === "unmount") f.unmount();
    else {
      f.setSession(session("current-owner"));
      f.restart();
      await f.flush();
      assert.equal(f.tree.props.value.user.id, "current-owner");
    }
    const before = f.calls.length;
    old.resolve({ data: { user: null }, error: { status: 401 } });
    if (transition === "unmount") await new Promise((resolve) => setImmediate(resolve));
    else await f.flush();
    assert.equal(f.calls.length, before);
    assert.equal(f.calls.includes("sign-out"), false);
    if (transition !== "unmount") f.unmount();
  });
}

test("the native verification gate fences portal interaction, cannot be dismissed, and closes on resolution", async () => {
  const base = fixture();
  let pending = false;
  const calls = [];
  const modal = {
    open: false,
    showModal() {
      this.open = true;
      calls.push("show-modal");
    },
    close() {
      this.open = false;
      calls.push("close");
    },
  };
  const f = reactFixture(
    "src/components/auth/ClerkSafe.tsx",
    (m) => () => m.TestAuthorityGate({ pending }),
    {
      sourceSuffix: "\nexport { AuthAuthorityGate as TestAuthorityGate };",
      globals: {
        window: {
          dispatchEvent(event) {
            calls.push(event.type);
          },
        },
        Event: class {
          constructor(type) {
            this.type = type;
          }
        },
      },
      modules: base.modules,
    },
  );
  f.render();
  f.tree.props.ref.current = modal;
  await f.flush();
  assert.equal(modal.open, false, "initial public loading has no modal");
  assert.equal(f.tree.props["data-kova-auth-pending"], undefined);
  pending = true;
  await f.flush();
  assert.equal(modal.open, true);
  assert.equal(f.tree.props["data-kova-auth-pending"], "");
  assert.equal(f.tree.props.open, undefined, "React never controls native dialog open state");
  let prevented = false;
  f.tree.props.onCancel({
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, true, "Escape cannot reveal an unresolved prior account");
  assert.match(f.tree.props.className, /bg-background.*backdrop:bg-background/);
  pending = false;
  await f.flush();
  assert.equal(modal.open, false);
  assert.equal(f.tree.props["data-kova-auth-pending"], undefined);
  assert.deepEqual(calls, [
    "kova-auth-surface-ready",
    "show-modal",
    "close",
    "kova-auth-surface-ready",
  ]);
  pending = true;
  await f.flush();
  f.unmount();
  assert.equal(modal.open, false, "unmount never leaves an orphaned top-layer modal");
});

test("hosted additional verification gates the Supabase session until a fresh status read", async () => {
  let required = true;
  const checks = [];
  const f = fixture(undefined, {
    verification: async (candidate, action) => {
      checks.push([candidate.user.id, action]);
      return { required };
    },
  });
  f.render();
  await f.flush();
  assert.equal(f.tree.props.value.user, null);
  assert.equal(f.tree.props.value.isLoaded, false);
  const dialog = f.find("hosted-challenge");
  assert.equal(dialog.props.open, true);
  dialog.props.onVerified(dialog.props.session);
  await f.flush();
  assert.equal(f.tree.props.value.user, null);
  required = false;
  f.find("hosted-challenge").props.onVerified(dialog.props.session);
  await f.flush();
  assert.equal(f.tree.props.value.user.id, "first-owner");
  assert.deepEqual(
    checks,
    Array.from({ length: 3 }, () => ["first-owner", "status"]),
  );
  f.unmount();
});
