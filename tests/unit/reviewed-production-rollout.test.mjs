import assert from "node:assert/strict";
import { lstat, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { BASELINE, readJournal } from "../../scripts/azure/reviewed-release-guards.mjs";
import {
  parseRolloutArguments,
  runReviewedRollout,
} from "../../scripts/azure/reviewed-production-rollout.mjs";
import {
  PRIVATE_CANARY,
  RELEASE,
  operatorFixture,
} from "../helpers/reviewed-release-operator-fixture.mjs";

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), "kova-rollout-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const f = operatorFixture();
  const journalPath = join(root, "rollout.jsonl");
  const run = (phase, extra = {}) =>
    runReviewedRollout({
      phase,
      execute: ["create", "promote", "rollback"].includes(phase),
      release: RELEASE,
      az: f.az,
      fetchImpl: f.fetchImpl,
      probe: f.probe,
      journalPath,
      ...extra,
    });
  return { ...f, journalPath, run };
}

test("rollout CLI requires concrete pins and an explicit write phase", () => {
  const pins = ["--sha", RELEASE.sha, "--revision", RELEASE.revision, "--image", RELEASE.image];
  assert.equal(parseRolloutArguments(["preflight", ...pins]).execute, false);
  assert.equal(parseRolloutArguments(["promote", ...pins, "--execute"]).execute, true);
  for (const args of [
    ["create", ...pins],
    ["preflight", ...pins, "--execute"],
    ["create", "--execute"],
    ["create", ...pins, "--execute", "--force"],
  ])
    assert.throws(() => parseRolloutArguments(args));
});

test("preflight is read-only and all context, origin, traffic, and capacity mismatches block creation", async (t) => {
  const f = await setup(t);
  assert.equal((await f.run("preflight")).status, "preflight_passed");
  assert.equal(f.state.mutations.length, 0);
  await assert.rejects(lstat(f.journalPath), { code: "ENOENT" });
  const corruptions = [
    (s) => {
      s.account.tenantId = "another-tenant";
    },
    (s) => {
      s.cloud.name = "another-cloud";
    },
    (s) => {
      s.app.id += "-another-app";
    },
    (s) => {
      s.app.properties.template.containers[0].env[3].value = "https://another.example";
    },
    (s) => {
      s.app.properties.configuration.ingress.traffic = [{ latestRevision: true, weight: 100 }];
    },
    (s) => {
      s.app.properties.template.scale.minReplicas = 0;
    },
  ];
  for (const corrupt of corruptions) {
    const isolated = await setup(t);
    corrupt(isolated.state);
    assert.equal((await isolated.run("create")).status, "blocked");
    assert.equal(isolated.state.mutations.length, 0);
    await assert.rejects(lstat(isolated.journalPath), { code: "ENOENT" });
  }
});

test("fresh drift or an already existing candidate blocks before any write", async (t) => {
  const f = await setup(t);
  let appReads = 0;
  f.state.beforeAzure = (args) => {
    if (args[0] === "containerapp" && args[1] === "show" && ++appReads === 2)
      f.state.app.properties.template.containers[0].env.push({
        name: "EXTERNAL_CHANGE",
        value: "changed",
      });
  };
  assert.equal((await f.run("create")).failureCategory, "preflight_became_stale");
  assert.equal(f.state.mutations.length, 0);
  const existing = await setup(t);
  existing.state.revisions.set(RELEASE.revision, {});
  assert.equal((await existing.run("create")).failureCategory, "candidate_already_exists");
  assert.equal(existing.state.mutations.length, 0);
});

test("creation persists intent before exact baseline copy, keeps traffic, and cannot repeat", async (t) => {
  const f = await setup(t);
  f.state.beforeMutation = async (kind, args, options) => {
    assert.equal(kind, "create");
    assert.equal((await readJournal(f.journalPath)).at(-1).stage, "create_intent");
    assert.equal(args[args.indexOf("--from-revision") + 1], BASELINE.revision);
    assert.equal(args[args.indexOf("--image") + 1], RELEASE.image);
    assert.equal(options.timeoutMs, 120000);
    assert.equal(args.includes("--no-wait"), false);
  };
  assert.equal((await f.run("create")).status, "candidate_requested");
  assert.equal((await lstat(f.journalPath)).mode & 0o777, 0o600);
  assert.equal(
    f.state.app.properties.configuration.ingress.traffic[0].revisionName,
    BASELINE.revision,
  );
  assert.deepEqual(
    (await readJournal(f.journalPath)).map((row) => row.stage),
    ["create_intent", "create_acknowledged"],
  );
  const calls = f.state.calls.length;
  assert.equal((await f.run("create")).failureCategory, "prior_receipt_blocks_writes");
  assert.equal(f.state.calls.length, calls);
  assert.equal(f.state.mutations.length, 1);
});

test("uncertain creation is terminal even when Azure applied it; inspection cannot authorize retry", async (t) => {
  const f = await setup(t);
  f.state.afterMutation = () => {
    throw new Error(PRIVATE_CANARY);
  };
  const result = await f.run("create");
  assert.equal(result.status, "uncertain");
  assert.equal(result.action, "create");
  assert.equal(JSON.stringify(result).includes(PRIVATE_CANARY), false);
  f.state.afterMutation = null;
  assert.equal((await f.run("inspect")).status, "inspection_only");
  assert.equal((await f.run("promote")).failureCategory, "prior_receipt_blocks_writes");
  assert.equal(f.state.mutations.length, 1);
});

test("candidate inspection proves exact runtime without traffic writes, then promotion verifies public SHA", async (t) => {
  const f = await setup(t);
  await f.run("create");
  assert.equal((await f.run("inspect")).status, "candidate_verified");
  assert.deepEqual(f.state.probes, [RELEASE.revision]);
  assert.equal(f.state.mutations.length, 1);
  f.state.beforeMutation = async (kind, args, options) => {
    assert.equal(kind, "traffic");
    assert.equal((await readJournal(f.journalPath)).at(-1).stage, "promote_intent");
    assert.equal(args.at(-1), `${RELEASE.revision}=100`);
    assert.equal(options.timeoutMs, 120000);
  };
  const result = await f.run("promote");
  assert.equal(result.status, "live_passed");
  assert.equal(result.publicIdentity, "matched");
  assert.equal((await readJournal(f.journalPath)).at(-1).stage, "promoted");
  assert.equal(f.state.mutations.length, 2);
});

test("wrong candidate runtime cannot promote", async (t) => {
  const f = await setup(t);
  await f.run("create");
  f.state.probeFailAt = 1;
  assert.equal(
    (await f.run("promote")).failureCategory,
    "runtime_probe_identity_or_readiness_failed",
  );
  assert.equal(f.state.mutations.length, 1);
  assert.equal((await readJournal(f.journalPath)).at(-1).stage, "create_acknowledged");
});

test("confirmed failed public acceptance rolls back only to freshly verified baseline", async (t) => {
  const f = await setup(t);
  await f.run("create");
  f.state.publicFailureNew = true;
  f.state.beforeMutation = async (_kind, args, options) => {
    const stage = args.at(-1) === `${RELEASE.revision}=100` ? "promote_intent" : "rollback_intent";
    assert.equal((await readJournal(f.journalPath)).at(-1).stage, stage);
    assert.equal(options.timeoutMs, 120000);
  };
  assert.equal((await f.run("promote")).status, "rolled_back_passed");
  assert.deepEqual(f.state.probes, [RELEASE.revision, BASELINE.revision]);
  assert.deepEqual(
    f.state.mutations.slice(1).map(({ args }) => args.at(-1)),
    [`${RELEASE.revision}=100`, `${BASELINE.revision}=100`],
  );
  assert.equal((await readJournal(f.journalPath)).at(-1).stage, "rolled_back");
  assert.equal(f.state.revisions.get(RELEASE.revision).properties.active, true);
});

test("an unhealthy candidate remains eligible for rollback after its 100% traffic is confirmed", async (t) => {
  const f = await setup(t);
  await f.run("create");
  f.state.afterMutation = (_kind, args) => {
    if (args.at(-1) !== `${RELEASE.revision}=100`) return;
    f.state.revisions.get(RELEASE.revision).properties.healthState = "Unhealthy";
    f.state.revisions.get(RELEASE.revision).properties.runningState = "Failed";
    f.state.app.properties.runningStatus = "Degraded";
    f.state.app.properties.latestReadyRevisionName = BASELINE.revision;
    f.state.publicFailureNew = true;
  };
  assert.equal((await f.run("promote")).status, "rolled_back_passed");
  assert.equal(f.state.mutations.length, 3);
  assert.equal(
    f.state.app.properties.configuration.ingress.traffic[0].revisionName,
    BASELINE.revision,
  );
});

test("uncertain promotion never triggers an automatic or later rollback", async (t) => {
  const f = await setup(t);
  await f.run("create");
  f.state.afterMutation = () => {
    throw new Error("response lost after server applied traffic");
  };
  assert.equal((await f.run("promote")).status, "uncertain");
  assert.equal((await f.run("rollback")).failureCategory, "prior_receipt_blocks_writes");
  assert.equal(f.state.mutations.length, 2);
  assert.equal(
    f.state.app.properties.configuration.ingress.traffic[0].revisionName,
    RELEASE.revision,
  );
});

test("external configuration change after confirmation blocks rollback without overwriting it", async (t) => {
  const f = await setup(t);
  await f.run("create");
  let changed = false;
  const fetchImpl = async (url, init) => {
    if (
      !changed &&
      f.state.app.properties.configuration.ingress.traffic[0].revisionName === RELEASE.revision
    ) {
      changed = true;
      f.state.app.properties.template.containers[0].env.push({
        name: "EXTERNAL_CHANGE",
        value: "preserve",
      });
    }
    return f.fetchImpl(url, init);
  };
  const result = await f.run("promote", { fetchImpl });
  assert.equal(result.status, "blocked");
  assert.equal(result.failureCategory, "rollback_candidate_ownership_changed");
  assert.equal(f.state.mutations.length, 2);
  assert.equal((await readJournal(f.journalPath)).at(-1).stage, "blocked");
});

test("baseline becoming unhealthy blocks automatic rollback", async (t) => {
  const f = await setup(t);
  await f.run("create");
  f.state.afterMutation = () => {
    f.state.revisions.get(BASELINE.revision).properties.healthState = "Unhealthy";
    f.state.publicFailureNew = true;
  };
  assert.equal((await f.run("promote")).failureCategory, "revision_not_healthy");
  assert.equal(f.state.mutations.length, 2);
});

test("explicit rollback is available once after a verified promotion and then becomes terminal", async (t) => {
  const f = await setup(t);
  await f.run("create");
  await f.run("promote");
  assert.equal((await f.run("rollback")).status, "rolled_back_passed");
  assert.equal((await f.run("rollback")).failureCategory, "prior_receipt_blocks_writes");
  assert.equal(f.state.mutations.length, 3);
});

test("malformed or foreign receipt blocks before Azure access", async (t) => {
  const f = await setup(t);
  await writeFile(f.journalPath, '{"stage":"promoted"}\n', { mode: 0o600 });
  assert.equal((await f.run("promote")).failureCategory, "receipt_release_binding_invalid");
  assert.equal(f.state.calls.length, 0);
  assert.equal(await readFile(f.journalPath, "utf8"), '{"stage":"promoted"}\n');
});
