import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { lstat, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PRODUCTION, readJournal } from "../../scripts/azure/reviewed-release-guards.mjs";
import {
  HELPER_HASHES,
  HELPER_SOURCE_SHA,
  INTEGRATION_CHECKS,
  loadFrozenIntegrationHelper,
  parseSetupArguments,
  runReviewedIntegrationSetup,
  safeHelperReceipt,
} from "../../scripts/azure/reviewed-production-integration-setup.mjs";
import {
  PRIVATE_CANARY,
  PUBLIC_KEY,
  RELEASE,
  clone,
  jsonResponse,
  operatorFixture,
} from "../helpers/reviewed-release-operator-fixture.mjs";

const COUNTERS = [
  "createUsers",
  "generateLinksWithoutDelivery",
  "verifySessions",
  "createOwnProjects",
];
const PATHS = [
  "/auth/v1/admin/users",
  "/auth/v1/admin/generate_link",
  "/auth/v1/verify",
  "/rest/v1/projects",
];
const users = [
  { label: "A", id: "11111111-1111-4111-8111-111111111111" },
  { label: "B", id: "22222222-2222-4222-8222-222222222222" },
];
const projects = [
  { label: "A", id: "33333333-3333-4333-8333-333333333333" },
  { label: "B", id: "44444444-4444-4444-8444-444444444444" },
];
const emptyReceipt = () => ({
  status: "running",
  phase: "absence-preflight",
  createdUsers: [],
  createdProjects: [],
  mutationRequests: Object.fromEntries(COUNTERS.map((key) => [key, 0])),
});
const transport = (method = "GET") => ({ method, redirect: "error", credentials: "omit" });

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), "kova-integration-setup-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const f = operatorFixture({ live: true });
  const journalPath = join(root, "setup.jsonl");
  const helperState = { loads: 0, calls: 0, environment: null, afterRequests: null, result: null };
  const helper = {
    productionIntegrationSetupConfiguration: (environment) => {
      helperState.environment = clone(environment);
      assert.deepEqual(Object.keys(environment).sort(), [
        "KOVA_ADMIN_USER_IDS",
        "KOVA_EXPECTED_SHA",
        "KOVA_PRODUCTION_INTEGRATION_BASE_URL",
        "SUPABASE_PUBLISHABLE_KEY",
        "SUPABASE_SERVICE_ROLE_KEY",
        "SUPABASE_URL",
      ]);
      assert.equal(environment.KOVA_ADMIN_USER_IDS, "");
      assert.equal(environment.KOVA_EXPECTED_SHA, RELEASE.sha);
      assert.equal(environment.SUPABASE_PUBLISHABLE_KEY === PUBLIC_KEY, true);
      assert.equal(environment.SUPABASE_SERVICE_ROLE_KEY === PRIVATE_CANARY, true);
    },
    provisionProductionIntegrationOnce: async ({ fetchImpl, onReceipt }) => {
      helperState.calls++;
      const receipt = emptyReceipt();
      await onReceipt(clone(receipt));
      try {
        await fetchImpl(
          `${PRODUCTION.backend}/auth/v1/admin/users?page=1&per_page=100`,
          transport(),
        );
        await fetchImpl(`${PRODUCTION.backend}/rest/v1/projects?select=id`, transport());
        for (let kind = 0; kind < PATHS.length; kind++) {
          for (let number = 0; number < 2; number++) {
            receipt.phase =
              ["create-user", "generate-link", "verify-session", "create-project"][kind] +
              (number ? "-B" : "-A");
            receipt.mutationRequests[COUNTERS[kind]]++;
            await fetchImpl(`${PRODUCTION.backend}${PATHS[kind]}`, {
              ...transport("POST"),
              signal: helperState.requestSignals?.shift() ?? AbortSignal.timeout(10_000),
              headers: { apikey: PRIVATE_CANARY },
              body: JSON.stringify({ fixture: true, privateCanary: PRIVATE_CANARY }),
            });
            if (kind === 0) receipt.createdUsers.push(users[number]);
            if (kind === 3) receipt.createdProjects.push(projects[number]);
            await onReceipt(clone(receipt));
          }
        }
        await helperState.afterRequests?.({ fetchImpl, receipt });
        receipt.status = "passed";
        receipt.phase = "complete";
        receipt.verification = {
          status: "passed",
          checkedSha: RELEASE.sha,
          mutationRequests: 0,
          checks: Object.fromEntries(INTEGRATION_CHECKS.map((key) => [key, "passed"])),
        };
        const final = helperState.result ? helperState.result(receipt) : receipt;
        await onReceipt(clone(final));
        return final;
      } catch {
        receipt.status = "failed";
        receipt.failureCategory = "request_failed";
        await onReceipt(clone(receipt));
        return receipt;
      }
    },
  };
  const loadHelper = async () => {
    helperState.loads++;
    return helper;
  };
  const run = (extra = {}) =>
    runReviewedIntegrationSetup({
      release: RELEASE,
      execute: true,
      az: f.az,
      fetchImpl: f.fetchImpl,
      probe: f.probe,
      loadHelper,
      journalPath,
      extraReceiptPaths: [],
      ...extra,
    });
  return { ...f, root, journalPath, helperState, helper, run };
}

test("setup CLI requires explicit execution and exact new release pins", () => {
  const pins = ["--sha", RELEASE.sha, "--revision", RELEASE.revision, "--image", RELEASE.image];
  assert.deepEqual(parseSetupArguments([...pins, "--execute"]), {
    release: RELEASE,
    execute: true,
  });
  for (const args of [
    pins,
    ["--execute"],
    [...pins, "--execute", "--retry"],
    [...pins, "--execute", "--execute"],
  ])
    assert.throws(() => parseSetupArguments(args));
});

test("a prior or competing receipt of any contents blocks before Azure, helper, or secret access", async (t) => {
  for (const contents of [
    "",
    "malformed",
    '{"phase":"complete"}\n',
    '{"phase":"request_intent"}\n',
  ]) {
    const f = await setup(t);
    await writeFile(f.journalPath, contents, { mode: 0o600 });
    assert.equal((await f.run()).failureCategory, "prior_receipt_blocks_writes");
    assert.equal(f.state.calls.length, 0);
    assert.equal(f.helperState.loads, 0);
    assert.equal(await readFile(f.journalPath, "utf8"), contents);
  }
  const legacy = await setup(t);
  const prior = join(legacy.root, "legacy.jsonl");
  await writeFile(prior, "uncertain prior receipt\n", { mode: 0o600 });
  assert.equal(
    (await legacy.run({ extraReceiptPaths: [prior] })).failureCategory,
    "prior_receipt_blocks_writes",
  );
  assert.equal(legacy.state.calls.length, 0);
});

test("wrong account, backend, admin, service reference, or public identity blocks setup before secrets", async (t) => {
  const changeEnv = (state, name, value) => {
    state.app.properties.template.containers[0].env.find((entry) => entry.name === name).value =
      value;
  };
  for (const corrupt of [
    (s) => {
      s.account.id = "another-subscription";
    },
    (s) => changeEnv(s, "SUPABASE_URL", "https://another.supabase.co"),
    (s) => changeEnv(s, "KOVA_ADMIN_USER_IDS", users[0].id),
    (s) => {
      s.app.properties.template.containers[0].env.find(
        (entry) => entry.name === "SUPABASE_SERVICE_ROLE_KEY",
      ).secretRef = "another-secret";
    },
    (s) => {
      s.publicFailureNew = true;
    },
  ]) {
    const f = await setup(t);
    corrupt(f.state);
    assert.equal((await f.run()).status, "blocked");
    assert.equal(f.state.secretReads, 0);
    assert.equal(f.helperState.calls, 0);
    assert.equal(f.state.posts.length, 0);
    await assert.rejects(lstat(f.journalPath), { code: "ENOENT" });
  }
});

test("initial wrong runtime blocks before helper loading, secret retrieval, or receipt creation", async (t) => {
  const f = await setup(t);
  f.state.probeFailAt = 1;
  assert.equal((await f.run()).failureCategory, "runtime_probe_identity_or_readiness_failed");
  assert.equal(f.state.secretReads, 0);
  assert.equal(f.helperState.loads, 0);
  assert.equal(f.helperState.calls, 0);
  assert.equal(f.state.posts.length, 0);
  await assert.rejects(lstat(f.journalPath), { code: "ENOENT" });
});

test("wrong runtime after absence reads blocks the first POST and leaves a terminal receipt", async (t) => {
  const f = await setup(t);
  f.state.probeFailAt = 2;
  const result = await f.run();
  assert.equal(result.failureCategory, "runtime_probe_identity_or_readiness_failed");
  assert.equal(result.helperCalls, 1);
  assert.equal(f.state.secretReads, 1);
  assert.equal(f.state.posts.length, 0);
  assert.equal(f.state.probes.length, 2);
  const rows = await readJournal(f.journalPath);
  assert.equal(rows.at(-1).phase, "blocked");
  assert.equal(
    rows.some((row) => row.phase === "request_intent"),
    false,
  );
  const calls = f.state.calls.length;
  assert.equal((await f.run()).failureCategory, "prior_receipt_blocks_writes");
  assert.equal(f.state.calls.length, calls);
  assert.equal(f.helperState.calls, 1);
});

test("successful setup invokes helper once, bounds eight POSTs, proves runtime three times, and never persists credentials", async (t) => {
  const f = await setup(t);
  f.state.backend = async (_url, init) => {
    if (init.method === "POST") {
      const last = (await readJournal(f.journalPath)).at(-1);
      assert.equal(last.phase, "request_intent");
      assert.equal(last.requestOrdinal, f.state.posts.length % 2 === 1 ? 1 : 2);
    }
    return jsonResponse([]);
  };
  const result = await f.run();
  assert.equal(result.status, "passed");
  assert.equal(result.helperCalls, 1);
  assert.equal(f.helperState.calls, 1);
  assert.equal(f.helperState.loads, 1);
  assert.equal(f.state.posts.length, 8);
  assert.equal(f.state.probes.length, 3);
  assert.deepEqual(
    result.networkMutationAttempts,
    Object.fromEntries(COUNTERS.map((key) => [key, 2])),
  );
  assert.deepEqual(Object.keys(result.helper.verification.checks), INTEGRATION_CHECKS);
  assert.equal(result.helper.verification.mutationRequests, 0);
  const raw = await readFile(f.journalPath, "utf8");
  for (const canary of [PRIVATE_CANARY, PUBLIC_KEY, "privateCanary", "environment", "apikey"]) {
    assert.equal(raw.includes(canary), false);
    assert.equal(JSON.stringify(result).includes(canary), false);
  }
  assert.equal((await lstat(f.journalPath)).mode & 0o777, 0o600);
  assert.equal((await readJournal(f.journalPath)).at(-1).phase, "complete");
  assert.equal((await f.run()).failureCategory, "prior_receipt_blocks_writes");
  assert.equal(f.helperState.calls, 1);
  assert.equal(f.state.posts.length, 8);
});

test("an original helper deadline expiring during guards is replaced with a fresh bounded POST deadline", async (t) => {
  const f = await setup(t);
  const original = new AbortController();
  f.helperState.requestSignals = [original.signal];
  const probe = async (az, release) => {
    const proof = await f.probe(az, release);
    if (f.state.probes.length === 2)
      original.abort(new Error("simulated helper deadline elapsed during runtime proof"));
    return proof;
  };
  f.state.backend = (_url, init) => {
    if (init.method === "POST") {
      assert.equal(original.signal.aborted, true);
      assert.notEqual(init.signal, original.signal);
      assert.equal(init.signal instanceof AbortSignal, true);
      assert.equal(init.signal.aborted, false);
    }
    return jsonResponse([]);
  };
  assert.equal((await f.run({ probe })).status, "passed");
  assert.equal(f.state.posts.length, 8);
});

test("an input already aborted on adapter entry cannot trigger a POST or first-write runtime probe", async (t) => {
  const f = await setup(t);
  f.helperState.requestSignals = [AbortSignal.abort()];
  const result = await f.run();
  assert.equal(result.failureCategory, "helper_request_aborted_before_preflight");
  assert.equal(f.state.posts.length, 0);
  assert.equal(f.state.probes.length, 1);
  assert.equal(
    (await readJournal(f.journalPath)).some((row) => row.phase === "request_intent"),
    false,
  );
});

test("live configuration drift between POSTs stops the next write and retains a safe failure", async (t) => {
  const f = await setup(t);
  f.state.backend = (_url, init) => {
    if (init.method === "POST")
      f.state.app.properties.template.containers[0].env.push({
        name: "EXTERNAL_CHANGE",
        value: PRIVATE_CANARY,
      });
    return jsonResponse([]);
  };
  const result = await f.run();
  assert.equal(result.status, "blocked");
  assert.equal(result.failureCategory, "live_configuration_changed");
  assert.equal(f.state.posts.length, 1);
  assert.equal(f.helperState.calls, 1);
  assert.equal((await readFile(f.journalPath, "utf8")).includes(PRIVATE_CANARY), false);
});

test("missing receipt before the first POST prevents the request and does not recreate it", async (t) => {
  const f = await setup(t);
  f.state.backend = async (url, init) => {
    if (init.method === "GET" && url.pathname === "/rest/v1/projects") await rm(f.journalPath);
    return jsonResponse([]);
  };
  const result = await f.run();
  assert.equal(result.status, "blocked");
  assert.equal(f.state.posts.length, 0);
  await assert.rejects(lstat(f.journalPath), { code: "ENOENT" });
});

test("a ninth mutation, unsupported method, or unexpected endpoint is never forwarded", async (t) => {
  for (const forbidden of [
    { url: `${PRODUCTION.backend}${PATHS[0]}`, init: transport("POST") },
    { url: `${PRODUCTION.backend}${PATHS[0]}`, init: transport("DELETE") },
    { url: `${PRODUCTION.backend}/rest/v1/messages`, init: transport("POST") },
  ]) {
    const f = await setup(t);
    f.helperState.afterRequests = ({ fetchImpl }) => fetchImpl(forbidden.url, forbidden.init);
    assert.equal((await f.run()).status, "blocked");
    assert.equal(f.state.posts.length, 8);
    assert.equal(f.helperState.calls, 1);
    assert.equal(
      f.state.requests.some((request) => request.method === "DELETE"),
      false,
    );
  }
});

test("failed final runtime or incomplete reader proof can never claim a completed setup", async (t) => {
  const f = await setup(t);
  f.state.probeFailAt = 3;
  const failed = await f.run();
  assert.equal(failed.failureCategory, "runtime_probe_identity_or_readiness_failed");
  assert.equal(f.state.posts.length, 8);
  assert.equal((await readJournal(f.journalPath)).at(-1).phase, "blocked");
  const incomplete = await setup(t);
  incomplete.helperState.result = (value) => {
    delete value.verification.checks.anonymousReadDeniedB;
    return value;
  };
  assert.equal((await incomplete.run()).failureCategory, "reviewed_setup_did_not_complete");
  assert.equal(incomplete.state.posts.length, 8);
  assert.equal(incomplete.helperState.calls, 1);
});

test("helper categories use a literal allowlist and malformed output cannot replace the last safe checkpoint", async (t) => {
  const known = {
    ...emptyReceipt(),
    status: "failed",
    failureCategory: "dedicated_identities_already_exist",
    private: PRIVATE_CANARY,
  };
  assert.equal(
    safeHelperReceipt(known, RELEASE).failureCategory,
    "dedicated_identities_already_exist",
  );
  assert.equal(
    safeHelperReceipt(
      { ...known, failureCategory: `unrecognized_${randomBytes(16).toString("hex")}` },
      RELEASE,
    ).failureCategory,
    "unrecognized_helper_failure",
  );
  assert.equal(JSON.stringify(safeHelperReceipt(known, RELEASE)).includes(PRIVATE_CANARY), false);
  const f = await setup(t);
  f.helper.provisionProductionIntegrationOnce = async ({ onReceipt }) => {
    await onReceipt(emptyReceipt());
    return { phase: "complete", status: "passed", private: PRIVATE_CANARY };
  };
  const result = await f.run();
  assert.equal(result.failureCategory, "helper_receipt_invalid");
  assert.equal(result.helper.phase, "absence-preflight");
  assert.equal(JSON.stringify(result).includes(PRIVATE_CANARY), false);
});

test("downloaded helper source must match the exact frozen commit and SHA256 before import", async () => {
  const requests = [];
  await assert.rejects(
    loadFrozenIntegrationHelper(async (url, init) => {
      requests.push({ url, init });
      return new Response("unreviewed source bytes", { status: 200 });
    }),
    /frozen_source_hash_mismatch/u,
  );
  assert.equal(requests.length, 1);
  assert.equal(
    requests[0].url,
    `https://raw.githubusercontent.com/Blockigaming/KovaGPT/${HELPER_SOURCE_SHA}/scripts/release/production-integration-readonly.mjs`,
  );
  assert.equal(requests[0].init.redirect, "error");
  assert.equal(requests[0].init.credentials, "omit");
  assert.equal(
    Object.values(HELPER_HASHES).every((hash) => /^[a-f0-9]{64}$/u.test(hash)),
    true,
  );
});
