// Run explicitly with --helper-root PATH_TO_THE_TWO_PINNED_RELEASE_HELPERS.
// All source, Azure, Auth, PostgREST, and application transports are mocked.
// This checks the unchanged helper/wrapper contract, not hosted API behavior.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { lstat, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { PRODUCTION, readJournal, sha256 } from "../../scripts/azure/reviewed-release-guards.mjs";
import { probeExactRevision } from "../../scripts/azure/reviewed-revision-probe.mjs";
import {
  HELPER_HASHES,
  HELPER_SOURCE_SHA,
  INTEGRATION_CHECKS,
  loadFrozenIntegrationHelper,
  runReviewedIntegrationSetup,
} from "../../scripts/azure/reviewed-production-integration-setup.mjs";
import {
  PRIVATE_CANARY,
  PUBLIC_KEY,
  RELEASE,
  jsonResponse,
  operatorFixture,
} from "../helpers/reviewed-release-operator-fixture.mjs";

assert.equal(process.argv.length, 4, "Use exactly --helper-root PATH");
assert.equal(process.argv[2], "--helper-root", "Use exactly --helper-root PATH");
const helperRoot = resolve(process.argv[3]);
const sources = new Map();
for (const [name, hash] of Object.entries(HELPER_HASHES)) {
  const bytes = await readFile(join(helperRoot, name));
  assert.equal(sha256(bytes), hash, `Pinned source mismatch: ${name}`);
  sources.set(
    `https://raw.githubusercontent.com/Blockigaming/KovaGPT/${HELPER_SOURCE_SHA}/scripts/release/${name}`,
    bytes,
  );
}

const SCOPE = "readonly-production-integration-v1";
const RESPONSE_CANARY = randomBytes(32).toString("base64url");
const POST_KIND = new Map([
  ["/auth/v1/admin/users", "createUsers"],
  ["/auth/v1/admin/generate_link", "generateLinksWithoutDelivery"],
  ["/auth/v1/verify", "verifySessions"],
  ["/rest/v1/projects", "createOwnProjects"],
]);
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

async function exerciseFrozenHelper(t, { expireDuringFirstWrite = false } = {}) {
  const temporary = await mkdtemp(join(tmpdir(), "kova-frozen-helper-contract-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const journalPath = join(temporary, "setup.jsonl");
  const fixture = operatorFixture({ live: true });
  const { state } = fixture;
  const users = new Map();
  const projects = new Map();
  const recoveryHashes = new Map();
  const sessions = new Map();
  const postOrder = [];
  const postOrdinals = Object.fromEntries([...POST_KIND.values()].map((name) => [name, 0]));
  const observed = {
    sourceReads: 0,
    helperLoads: 0,
    helperCalls: 0,
    absenceReads: 0,
    identityReads: 0,
    adminDenials: 0,
    applicationReads: 0,
    ownerReads: 0,
    crossReads: 0,
    anonymousReads: 0,
    probes: [],
  };
  let originalFirstSignal;
  let firstController;
  const sourceFetch = async (input, init) => {
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.equal(init.cache, "no-store");
    assert.equal(init.signal.aborted, false);
    assert.equal(state.secretReads, 0);
    assert.equal(observed.probes.length, 1);
    assert.equal(sources.has(String(input)), true, "Only the two pinned sources may load");
    observed.sourceReads++;
    return new Response(sources.get(String(input)), { status: 200 });
  };
  const headersFor = (init) => new Headers(init.headers);
  const requireAdmin = (init) => {
    const headers = headersFor(init);
    assert.equal(headers.get("apikey") === PRIVATE_CANARY, true);
    assert.equal(headers.get("authorization") === `Bearer ${PRIVATE_CANARY}`, true);
  };
  const authenticatedUser = (init, { backend = true } = {}) => {
    const headers = headersFor(init);
    if (backend) assert.equal(headers.get("apikey") === PUBLIC_KEY, true);
    const bearer = headers.get("authorization");
    assert.equal(bearer?.startsWith("Bearer "), true);
    const user = sessions.get(bearer.slice(7));
    assert.ok(user, "The mock Auth service must authenticate the exact issued token");
    if (!backend) {
      assert.equal(headers.has("apikey"), false);
      assert.equal(headers.get("x-kova-expected-owner"), user.id);
    }
    return user;
  };
  state.backend = async (url, init) => {
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.equal(init.signal instanceof AbortSignal, true);
    assert.equal(init.signal.aborted, false);
    const headers = headersFor(init);
    if (init.method === "POST") {
      const kind = POST_KIND.get(url.pathname);
      assert.ok(kind);
      assert.equal(url.search, "");
      assert.equal(headers.get("content-type"), "application/json");
      const ordinal = ++postOrdinals[kind];
      const intent = (await readJournal(journalPath)).at(-1);
      assert.equal(intent.phase, "request_intent");
      assert.equal(intent.requestKind, kind);
      assert.equal(intent.requestOrdinal, ordinal);
      assert.equal(intent.networkMutationAttempts[kind], ordinal - 1);
      assert.equal(observed.probes.length, 2);
      if (state.posts.length === 1) {
        assert.notEqual(init.signal, originalFirstSignal);
        if (expireDuringFirstWrite) assert.equal(originalFirstSignal.aborted, true);
      }
      const body = JSON.parse(init.body);
      if (url.pathname === "/auth/v1/admin/users") {
        requireAdmin(init);
        const label = body.app_metadata?.kova_integration_label;
        assert.equal(label, ordinal === 1 ? "A" : "B");
        assert.deepEqual(Object.keys(body).sort(), [
          "app_metadata",
          "email",
          "email_confirm",
          "id",
          "role",
        ]);
        assert.match(body.id, UUID);
        assert.equal(users.has(body.id), false);
        assert.equal(
          body.email,
          `kova-readonly-integration-${label.toLowerCase()}@example.invalid`,
        );
        assert.equal(body.email_confirm, true);
        assert.equal(body.role, "authenticated");
        assert.deepEqual(body.app_metadata, {
          kova_integration_scope: SCOPE,
          kova_integration_label: label,
        });
        const user = {
          id: body.id,
          email: body.email,
          role: "authenticated",
          aud: "authenticated",
          is_anonymous: false,
          email_confirmed_at: new Date().toISOString(),
          app_metadata: { ...body.app_metadata, provider: "email", providers: ["email"] },
          user_metadata: { mock_private: RESPONSE_CANARY },
        };
        users.set(user.id, user);
        postOrder.push(`user-${label}`);
        return jsonResponse(user);
      }
      if (url.pathname === "/auth/v1/admin/generate_link") {
        requireAdmin(init);
        assert.deepEqual(Object.keys(body).sort(), ["email", "type"]);
        assert.equal(body.type, "recovery");
        const user = [...users.values()].find((entry) => entry.email === body.email);
        assert.ok(user, "Recovery must target an existing newly created user");
        const hash = randomBytes(32).toString("hex");
        assert.equal(recoveryHashes.has(hash), false);
        recoveryHashes.set(hash, user);
        postOrder.push(`link-${user.app_metadata.kova_integration_label}`);
        // Supabase Auth v2.199.0 embeds models.User directly in this raw response.
        return jsonResponse({ ...user, hashed_token: hash, verification_type: "recovery" });
      }
      if (url.pathname === "/auth/v1/verify") {
        assert.equal(headers.get("apikey") === PUBLIC_KEY, true);
        assert.equal(headers.has("authorization"), false);
        assert.deepEqual(Object.keys(body).sort(), ["token_hash", "type"]);
        assert.equal(body.type, "recovery");
        const user = recoveryHashes.get(body.token_hash);
        assert.ok(user);
        const now = Math.floor(Date.now() / 1000);
        const token = [
          encode({ alg: "ES256", typ: "JWT" }),
          encode({
            sub: user.id,
            aud: "authenticated",
            role: "authenticated",
            iss: `${PRODUCTION.backend}/auth/v1`,
            session_id: randomUUID(),
            iat: now,
            exp: now + 3600,
          }),
          randomBytes(32).toString("base64url"),
        ].join(".");
        sessions.set(token, user);
        postOrder.push(`session-${user.app_metadata.kova_integration_label}`);
        return jsonResponse({ user, access_token: token, token_type: "bearer", expires_in: 3600 });
      }
      const user = authenticatedUser(init);
      const label = user.app_metadata.kova_integration_label;
      assert.equal(headers.get("prefer"), "return=representation");
      assert.deepEqual(Object.keys(body).sort(), ["id", "name", "owner_id"]);
      assert.match(body.id, UUID);
      assert.equal(projects.has(body.id), false);
      assert.equal(body.owner_id, user.id);
      assert.equal(body.name, `__kova_readonly_integration_${label}__`);
      projects.set(body.id, body);
      postOrder.push(`project-${label}`);
      return jsonResponse([{ ...body, mock_private: RESPONSE_CANARY }], 201);
    }
    assert.equal(init.method, "GET");
    if (url.pathname === "/auth/v1/admin/users") {
      requireAdmin(init);
      assert.equal(url.searchParams.get("page"), "1");
      assert.equal(url.searchParams.get("per_page"), "200");
      assert.equal(users.size, 0);
      observed.absenceReads++;
      return new Response(JSON.stringify({ users: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json", "X-Total-Count": "0" },
      });
    }
    if (url.pathname === "/auth/v1/user") {
      observed.identityReads++;
      return jsonResponse(authenticatedUser(init));
    }
    assert.equal(url.pathname, "/rest/v1/projects");
    assert.equal(url.searchParams.get("select"), "id,owner_id,name");
    if (headers.get("apikey") === PRIVATE_CANARY) {
      requireAdmin(init);
      assert.equal(projects.size, 0);
      assert.equal(users.size, 0);
      assert.equal(url.searchParams.get("limit"), "3");
      assert.match(
        url.searchParams.get("or"),
        /^\(name\.in\.\(__kova_readonly_integration_A__,__kova_readonly_integration_B__\),id\.in\.\([a-f0-9,-]+\)\)$/u,
      );
      observed.absenceReads++;
      return jsonResponse([]);
    }
    assert.equal(headers.get("apikey") === PUBLIC_KEY, true);
    assert.equal(url.searchParams.get("limit"), "2");
    const filter = url.searchParams.get("id");
    assert.equal(filter?.startsWith("eq."), true);
    const project = projects.get(filter.slice(3));
    assert.ok(project);
    if (!headers.has("authorization")) {
      observed.anonymousReads++;
      return jsonResponse([]);
    }
    const user = authenticatedUser(init);
    if (project.owner_id === user.id) {
      observed.ownerReads++;
      return jsonResponse([project]);
    }
    observed.crossReads++;
    return jsonResponse([]);
  };
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(input);
    if (
      url.origin === PRODUCTION.origin &&
      ["/api/admin/developer-billing", "/api/integrations/accounts"].includes(url.pathname)
    ) {
      assert.equal(init.method, "GET");
      assert.equal(init.redirect, "error");
      assert.equal(init.credentials, "omit");
      authenticatedUser(init, { backend: false });
      state.requests.push({ url: url.href, method: init.method });
      if (url.pathname === "/api/admin/developer-billing") {
        assert.equal(url.search, "?page=-1");
        observed.adminDenials++;
        return jsonResponse(
          { error: "diagnostics_unavailable", mock_private: RESPONSE_CANARY },
          503,
        );
      }
      assert.equal(url.search, "");
      observed.applicationReads++;
      return jsonResponse({ accounts: [], mock_private: RESPONSE_CANARY });
    }
    return fixture.fetchImpl(input, init);
  };
  const probe = async (az, release) => {
    observed.probes.push({ posts: state.posts.length, secretReads: state.secretReads });
    if (observed.probes.length === 2) {
      assert.equal(observed.absenceReads, 2);
      assert.equal(users.size, 0);
      if (expireDuringFirstWrite) firstController.abort();
    }
    return probeExactRevision(az, release);
  };
  const loadHelper = async (fetchSource) => {
    observed.helperLoads++;
    const helper = await loadFrozenIntegrationHelper(fetchSource);
    return {
      ...helper,
      provisionProductionIntegrationOnce: async ({ fetchImpl: restrictedFetch, ...options }) => {
        observed.helperCalls++;
        assert.deepEqual(Object.keys(options.environment).sort(), [
          "KOVA_ADMIN_USER_IDS",
          "KOVA_EXPECTED_SHA",
          "KOVA_PRODUCTION_INTEGRATION_BASE_URL",
          "SUPABASE_PUBLISHABLE_KEY",
          "SUPABASE_SERVICE_ROLE_KEY",
          "SUPABASE_URL",
        ]);
        assert.equal(options.environment.KOVA_ADMIN_USER_IDS, "");
        return helper.provisionProductionIntegrationOnce({
          ...options,
          fetchImpl: (input, init) => {
            if (init.method === "POST" && !originalFirstSignal) {
              assert.equal(init.signal.aborted, false);
              // Inject a controllable equivalent only at the transport boundary;
              // the exact frozen helper and its payload/receipt logic run intact.
              if (expireDuringFirstWrite) {
                firstController = new AbortController();
                init = { ...init, signal: firstController.signal };
              }
              originalFirstSignal = init.signal;
            }
            return restrictedFetch(input, init);
          },
        });
      },
    };
  };
  const run = () =>
    runReviewedIntegrationSetup({
      release: RELEASE,
      execute: true,
      az: fixture.az,
      fetchImpl,
      probe,
      loadHelper,
      sourceFetch,
      journalPath,
      extraReceiptPaths: [],
    });
  const result = await run();
  assert.equal(result.status, "passed", JSON.stringify(result));
  assert.equal(result.helperCalls, 1);
  assert.equal(observed.helperCalls, 1);
  assert.equal(observed.helperLoads, 1);
  assert.equal(observed.sourceReads, 2);
  assert.equal(state.secretReads, 1);
  assert.equal(state.mutations.length, 0, "Azure must remain read-only");
  assert.equal(state.posts.length, 8);
  assert.deepEqual(postOrder, [
    "user-A",
    "user-B",
    "link-A",
    "session-A",
    "link-B",
    "session-B",
    "project-A",
    "project-B",
  ]);
  assert.deepEqual(
    result.networkMutationAttempts,
    Object.fromEntries([...POST_KIND.values()].map((name) => [name, 2])),
  );
  assert.equal(users.size, 2);
  assert.equal(projects.size, 2);
  assert.equal(sessions.size, 2);
  assert.deepEqual(observed.probes, [
    { posts: 0, secretReads: 0 },
    { posts: 0, secretReads: 1 },
    { posts: 8, secretReads: 1 },
  ]);
  assert.equal(
    state.calls.filter(({ args }) => args[0] === "containerapp" && args[1] === "exec").length,
    3,
  );
  assert.deepEqual(
    Object.fromEntries(
      [
        "identityReads",
        "adminDenials",
        "applicationReads",
        "ownerReads",
        "crossReads",
        "anonymousReads",
      ].map((key) => [key, observed[key]]),
    ),
    {
      identityReads: 4,
      adminDenials: 4,
      applicationReads: 2,
      ownerReads: 2,
      crossReads: 2,
      anonymousReads: 2,
    },
  );
  assert.deepEqual(
    result.helper.verification.checks,
    Object.fromEntries(INTEGRATION_CHECKS.map((name) => [name, "passed"])),
  );
  assert.equal(result.helper.verification.checkedSha, RELEASE.sha);
  assert.equal(result.helper.verification.mutationRequests, 0);
  for (const { label, id } of result.helper.createdUsers)
    assert.equal(users.get(id)?.app_metadata.kova_integration_label, label);
  for (const { label, id } of result.helper.createdProjects)
    assert.equal(projects.get(id)?.name, `__kova_readonly_integration_${label}__`);
  const rawReceipt = await readFile(journalPath, "utf8");
  const serialResult = JSON.stringify(result);
  const canaries = [
    PRIVATE_CANARY,
    PUBLIC_KEY,
    RESPONSE_CANARY,
    ...sessions.keys(),
    ...recoveryHashes.keys(),
    ...[...users.values()].map((user) => user.email),
  ];
  for (const canary of canaries) {
    assert.equal(rawReceipt.includes(canary), false);
    assert.equal(serialResult.includes(canary), false);
  }
  assert.equal((await lstat(journalPath)).mode & 0o777, 0o600);
  assert.equal((await readJournal(journalPath)).at(-1).phase, "complete");
  const counts = {
    azure: state.calls.length,
    requests: state.requests.length,
    observed: structuredClone(observed),
  };
  assert.equal((await run()).failureCategory, "prior_receipt_blocks_writes");
  assert.equal(state.calls.length, counts.azure);
  assert.equal(state.requests.length, counts.requests);
  assert.deepEqual(observed, counts.observed);
  assert.equal(state.posts.length, 8);
  assert.equal(await readFile(journalPath, "utf8"), rawReceipt);
}

test("exact frozen helper and reader complete eight bounded writes, fourteen checks, and three runtime proofs offline", async (t) => {
  await exerciseFrozenHelper(t);
});

test("exact helper flow survives only an internal deadline expiring during pre-dispatch guards", async (t) => {
  await exerciseFrozenHelper(t, { expireDuringFirstWrite: true });
});
