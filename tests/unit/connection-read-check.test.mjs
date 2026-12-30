import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import * as policy from "../../src/lib/google-account-policy.mjs";
import * as provider from "../../src/lib/provider-response.server.mjs";
import { loadUiModule } from "../helpers/ui-state-harness.mjs";

const owner = "11111111-1111-4111-8111-111111111111";
const accountId = "22222222-2222-4222-8222-222222222222";
const grantId = "33333333-3333-4333-8333-333333333333";
const nonce = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const github = {
  service: "github",
  accountId,
  repository: "example/repo",
  repositoryId: 123,
  revision: "2026-01-01T00:00:00Z",
};
const drive = {
  permission: "drive.read",
  url: "https://www.googleapis.com/drive/v3/files",
  query: `trashed = false and name = '${nonce}'`,
  marker: { kind: "drive#fileList" },
};
const services = {
  gmail: {
    permission: "gmail.read",
    url: "https://gmail.googleapis.com/gmail/v1/users/me/messages",
    query: "subject:" + nonce,
    marker: { resultSizeEstimate: 0 },
  },
  "google-calendar": {
    permission: "calendar.read",
    url: "https://www.googleapis.com/calendar/v3/calendars/primary/events",
    query: nonce,
    marker: { kind: "calendar#events" },
  },
  "google-drive": drive,
  "google-docs": {
    ...drive,
    query: drive.query + " and mimeType = 'application/vnd.google-apps.document'",
  },
};

// Run the actual server handler, auth middleware, Zod schema, Google approval
// checks, rate policy and bounded response parser. No real token or provider.
function fixture(service = "google-drive") {
  const state = {
    auth: { userId: owner },
    paid: true,
    row: {
      id: accountId,
      user_id: owner,
      credential_revision: 7,
      grant_id: grantId,
      google_sub: "subject",
      scopes: policy.googleConnectorScopes(
        service === "google-docs" ? "google-drive" : service,
        "read",
      ),
    },
    guards: [],
    rates: [],
    lookups: [],
    tokens: [],
    requests: [],
    audits: [],
    repositories: [],
    token: "fixture-token",
  };
  const auth = loadUiModule(
    "src/integrations/supabase/auth-middleware.ts",
    {
      "@tanstack/react-start": { createMiddleware: () => ({ server: (fn) => fn }) },
      "@tanstack/react-start/server": { getRequest: () => new Request("https://example.test") },
      "@/lib/api-auth.server": { optionalUser: async () => state.auth },
    },
    { Response },
  );
  const rate = loadUiModule(
    "src/lib/google-rate-limit.server.ts",
    {
      "@/lib/distributed-rate-limit.server": {
        consumeApplicationRateLimit: async (input) => {
          state.rates.push(structuredClone(input));
          return state.rate
            ? { allowed: false, status: state.rate, retryAfter: 30 }
            : { allowed: true };
        },
      },
    },
    { Response },
  );
  const oauth = {
    canUsePaidGoogleConnector: async (id) => id === owner && state.paid,
    getGoogleConnection: async (...args) => {
      state.lookups.push(args);
      return structuredClone(state.row);
    },
    getValidGoogleAccessToken: async (...args) => {
      state.tokens.push(structuredClone(args));
      state.onToken?.();
      return state.token;
    },
    logAudit: async (row) => state.audits.push(structuredClone(row)),
  };
  const google = loadUiModule(
    "src/lib/verify-google-read.server.ts",
    {
      "@/integrations/supabase/client.server": { supabaseAdmin: {} },
      "./google-account-policy.mjs": policy,
      "./google-oauth.server": oauth,
      "./google-rate-limit.server": rate,
      "./lockdown-policy.mjs": {
        assertLockdownAllows: async (_, id, action) => {
          state.guards.push([id, action]);
          if (state.locked) throw new Error("lockdown_mode");
        },
      },
      "./provider-response.server.mjs": provider,
    },
    {
      Error,
      URL,
      AbortSignal,
      crypto: { randomUUID: () => nonce },
      fetch: async (url, init) => {
        state.requests.push({ url, init });
        state.onFetch?.();
        return state.response ?? Response.json(services[service].marker);
      },
    },
  );
  function createServerFn({ method }) {
    assert.equal(method, "POST");
    let middleware, schema;
    return {
      middleware(handlers) {
        assert.equal(handlers.length, 1);
        assert.equal(handlers[0], auth.requireSupabaseAuth);
        [middleware] = handlers;
        return this;
      },
      inputValidator(value) {
        schema = value;
        return this;
      },
      handler(fn) {
        return (data) =>
          middleware({ next: ({ context }) => fn({ context, data: schema.parse(data) }) });
      },
    };
  }
  const { checkConnectionRead } = loadUiModule(
    "src/lib/connection-check.functions.ts",
    {
      "@tanstack/react-start": { createServerFn },
      zod: { z },
      "@/integrations/supabase/auth-middleware": auth,
      "./github-chat-tools.server": {
        githubChatTools: {
          verifyRepository: async (...args) => {
            state.repositories.push(structuredClone(args));
            if (state.githubError) throw new Error(state.githubError);
          },
        },
      },
      "./google-oauth.server": oauth,
      "./verify-google-read.server": google,
    },
    { Error },
  );
  const target = { service, accountId, revision: 7 };
  const check = async (input = target) => structuredClone(await checkConnectionRead(input));
  return { state, check, target };
}
const denied = (reason) => ({ verified: false, reason });

for (const [service, expected] of Object.entries(services)) {
  test(`${service} verifies a single metadata-only list request for the authenticated account`, async () => {
    const { state, check } = fixture(service);
    state.paid = service === "gmail" || service === "google-docs";
    assert.deepEqual(await check(), { verified: true });
    assert.deepEqual(state.rates, [
      { identity: "user:" + owner, action: "google_verify_read", limit: 12, windowSeconds: 60 },
    ]);
    assert.deepEqual(state.tokens, [
      [
        owner,
        {
          connectionId: accountId,
          grantId,
          expectedGoogleSub: "subject",
          capability: expected.permission,
        },
      ],
    ]);
    assert.deepEqual(state.guards, Array(3).fill([owner, "connector_read"]));
    assert.deepEqual(state.lookups, Array(3).fill([owner, accountId]));
    assert.equal(state.requests.length, 1);
    const [{ url, init }] = state.requests;
    assert.equal(url.origin + url.pathname, expected.url);
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      q: expected.query,
      fields: service === "gmail" ? "resultSizeEstimate" : "kind",
      [expected.permission === "drive.read" ? "pageSize" : "maxResults"]: "1",
    });
    assert.equal(init.method, "GET");
    assert.equal(init.headers.Authorization, "Bearer fixture-token");
    assert.equal(init.body, undefined);
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    assert.ok(init.signal instanceof AbortSignal);
    assert.deepEqual(state.audits, [
      {
        userId: owner,
        provider: "google",
        action: "verify_read",
        resourceId: accountId,
        status: "success",
        metadata: { service },
      },
    ]);
  });
  test(`${service} rejects unrelated scopes before token resolution`, async () => {
    const { state, check } = fixture(service);
    state.row.scopes = "openid email profile https://www.googleapis.com/auth/gmail.send";
    assert.deepEqual(await check(), denied("access"));
    assert.deepEqual(state.tokens, []);
    assert.deepEqual(state.requests, []);
  });
}

test("authentication middleware rejects anonymous and unavailable identities before any checks", async () => {
  const { state, check } = fixture();
  for (const status of [401, 503]) {
    state.auth = status === 401 ? null : new Response(null, { status });
    for (const input of [undefined, github])
      await assert.rejects(
        check(input),
        (e) =>
          e instanceof Response &&
          e.status === status &&
          e.headers.get("Cache-Control") === "no-store",
      );
  }
  assert.deepEqual(state.guards, []);
  assert.deepEqual(state.repositories, []);
});

test("strict target schemas reject forged owners, provider arguments and invalid bindings", async () => {
  const { state, check, target } = fixture();
  for (const bad of [
    null,
    {},
    { ...target, service: "unknown" },
    { ...target, accountId: "not-an-account" },
    { ...target, owner },
    { ...target, query: "private data" },
    { ...target, repositoryId: 1 },
    ...[0, -1, 0.1, "7", Number.MAX_SAFE_INTEGER + 1].map((revision) => ({ ...target, revision })),
    { ...github, accountId: "bad" },
    { ...github, repository: "" },
    { ...github, revision: "" },
    { ...github, revision: 7 },
    { ...github, repositoryId: 0 },
    { ...github, userId: owner },
  ])
    await assert.rejects(check(bad), z.ZodError);
  assert.deepEqual(state.guards, []);
  assert.deepEqual(state.repositories, []);
});

test("billing, lockdown and request protection gate account lookup", async () => {
  for (const service of ["gmail", "google-docs"]) {
    const { state, check } = fixture(service);
    state.paid = false;
    assert.deepEqual(await check(), denied("plan"));
    assert.deepEqual(state.lookups, []);
  }
  const { state, check } = fixture();
  state.locked = true;
  assert.deepEqual(await check(), denied("unavailable"));
  state.locked = false;
  state.rate = "limited";
  assert.deepEqual(await check(), denied("limited"));
  state.rate = "unavailable";
  assert.deepEqual(await check(), denied("unavailable"));
  assert.deepEqual(state.lookups, []);
  assert.deepEqual(state.requests, []);
});

test("an inaccessible, changed or stale account cannot obtain a token", async () => {
  const { state, check } = fixture();
  const original = state.row;
  for (const change of [
    { user_id: accountId },
    { id: owner },
    { credential_revision: 8 },
    { revoked_at: "now" },
    { reauthorization_required: true },
    { google_sub: null },
    { grant_id: null },
  ]) {
    state.row = { ...original, ...change };
    assert.deepEqual(await check(), denied("access"));
  }
  assert.deepEqual(state.tokens, []);
  assert.deepEqual(state.requests, []);
});

test("no provider call follows missing credentials, token failure or a grant change during refresh", async () => {
  const { state, check } = fixture();
  for (const code of [
    "google_connection_changed",
    "google_permission_incomplete",
    "google_reauthorization_required",
  ]) {
    state.onToken = () => {
      throw new Error(code);
    };
    assert.deepEqual(await check(), denied("access"));
  }
  state.onToken = undefined;
  for (const token of [undefined, "", "   "]) {
    state.token = token;
    assert.deepEqual(await check(), denied("access"));
  }
  state.token = "fixture-token";
  state.onToken = () => {
    state.row.grant_id = "other";
  };
  assert.deepEqual(await check(), denied("access"));
  assert.deepEqual(state.requests, []);
});

test("credential rotation before the request is valid, but a changed binding during the read is not", async () => {
  const { state, check } = fixture();
  state.onToken = () => {
    state.row.credential_revision = 8;
  };
  assert.deepEqual(await check(), { verified: true });
  for (const change of [
    { credential_revision: 9 },
    { grant_id: "other" },
    { google_sub: "other" },
    { scopes: "" },
  ]) {
    state.onFetch = () => Object.assign(state.row, change);
    const before = { ...state.row, credential_revision: 7 };
    state.row = { ...before };
    assert.deepEqual(await check(), denied("access"));
    assert.equal(state.audits.at(-1).status, "failure");
    state.row = before;
  }
});

test("lockdown and plan changes during the request invalidate a successful provider response", async () => {
  const { state, check } = fixture("google-docs");
  state.onFetch = () => {
    state.paid = false;
  };
  assert.deepEqual(await check(), denied("plan"));
  state.paid = true;
  state.onFetch = () => {
    state.locked = true;
  };
  assert.deepEqual(await check(), denied("unavailable"));
  assert.deepEqual(
    state.audits.map((row) => row.status),
    ["failure", "failure"],
  );
});

test("non-200 statuses, timeouts and network failures never expose provider errors", async () => {
  const { state, check } = fixture();
  for (const [status, reason] of [
    [201, "unavailable"],
    [301, "unavailable"],
    [401, "access"],
    [403, "access"],
    [429, "limited"],
    [503, "unavailable"],
  ]) {
    state.response = new Response("private error", { status });
    assert.deepEqual(await check(), denied(reason));
    assert.equal(state.response.bodyUsed, true);
  }
  state.onFetch = () => {
    throw new Error("private network error");
  };
  assert.deepEqual(await check(), denied("unavailable"));
  state.onFetch = () => {
    throw new DOMException("private timeout", "TimeoutError");
  };
  assert.deepEqual(await check(), denied("unavailable"));
  assert.equal(state.audits.length, 8);
  assert.ok(state.audits.every((row) => row.status === "failure"));
  assert.doesNotMatch(JSON.stringify(state.audits), /private|fixture-token/);
});

test("invalid, oversized and mismatched list markers cannot pass verification", async () => {
  for (const [service, expected] of Object.entries(services)) {
    const { state, check } = fixture(service);
    for (const body of [
      "{",
      "null",
      "[]",
      "{}",
      JSON.stringify({ ...expected.marker, error: { message: "private" } }),
      JSON.stringify({ ...expected.marker, errors: [{ message: "private" }] }),
      JSON.stringify({ ...expected.marker, padding: "x".repeat(8192) }),
      ...(service === "gmail"
        ? ["-1", "1.5", '"0"'].map((value) => `{"resultSizeEstimate":${value}}`)
        : ['{"kind":"other"}']),
    ]) {
      state.response = new Response(body);
      assert.deepEqual(await check(), denied("unavailable"));
      assert.equal(state.audits.at(-1).status, "failure");
    }
  }
});

test("the server dispatches a valid GitHub target with its authenticated identity and redacted audit", async () => {
  const { state, check } = fixture();
  assert.deepEqual(await check(github), { verified: true });
  state.githubError = "github_read_binding_changed";
  assert.deepEqual(await check(github), denied("access"));
  assert.deepEqual(state.repositories, [
    [owner, github],
    [owner, github],
  ]);
  assert.deepEqual(state.requests, []);
  assert.deepEqual(
    state.audits,
    ["success", "failure"].map((status) => ({
      userId: owner,
      provider: "github",
      action: "verify_read",
      resourceId: String(github.repositoryId),
      status,
    })),
  );
});
