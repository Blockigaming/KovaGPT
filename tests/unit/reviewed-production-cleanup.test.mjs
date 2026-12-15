import assert from "node:assert/strict";
import { lstat, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  APP_ID,
  BASELINE,
  configurationFingerprint,
  readJournal,
} from "../../scripts/azure/reviewed-release-guards.mjs";
import {
  OBSOLETE,
  parseCleanupArguments,
  runReviewedCleanup,
} from "../../scripts/azure/reviewed-production-cleanup.mjs";
import {
  PRIVATE_CANARY,
  RELEASE,
  operatorFixture,
} from "../helpers/reviewed-release-operator-fixture.mjs";

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), "kova-cleanup-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fixture = operatorFixture({ live: true });
  const old = structuredClone(fixture.state.revisions.get(BASELINE.revision));
  old.name = OBSOLETE.revision;
  old.id = `${APP_ID}/revisions/${OBSOLETE.revision}`;
  old.properties.template.containers[0].image = OBSOLETE.image;
  fixture.state.revisions.set(OBSOLETE.revision, old);
  const journalPath = join(root, "cleanup.jsonl");
  const rolloutJournalPath = join(root, "rollout.jsonl");
  const fingerprint = configurationFingerprint(fixture.state.app);
  const rollout = [
    "create_intent",
    "create_acknowledged",
    "promote_intent",
    "promotion_confirmed",
    "promoted",
  ].map((stage) => ({
    schemaVersion: 1,
    operator: "reviewed-production-rollout-v1",
    baseline: { ...BASELINE },
    release: { ...RELEASE },
    beforeFingerprint: fingerprint,
    stage,
  }));
  const writeRollout = () =>
    writeFile(rolloutJournalPath, rollout.map((row) => JSON.stringify(row)).join("\n") + "\n", {
      mode: 0o600,
    });
  await writeRollout();
  const state = fixture.state;
  state.cleanupWrites = [];
  state.draining = false;
  state.cleanupFailsAfterWrite = false;
  state.onCleanup = null;
  const az = async (args, options) => {
    const prefix = args.slice(0, 3).join(" ");
    if (prefix === "containerapp revision deactivate") {
      await state.onCleanup?.(args, options);
      state.cleanupWrites.push({ args, options });
      const target = args[args.indexOf("--revision") + 1];
      assert.equal(target, OBSOLETE.revision);
      state.revisions.get(target).properties.active = false;
      if (state.cleanupFailsAfterWrite) throw new Error(PRIVATE_CANARY);
      return null;
    }
    if (
      prefix === "containerapp replica list" &&
      args[args.indexOf("--revision") + 1] === OBSOLETE.revision
    ) {
      const rows =
        state.replicaRows ?? (state.draining ? [{ name: `${OBSOLETE.revision}-draining` }] : []);
      // Reproduce the CLI's JMESPath behavior so the old projection would make
      // malformed, nonempty inventories look completely drained.
      return args.includes("[].name")
        ? rows.filter((row) => row?.name != null).map((row) => row.name)
        : rows;
    }
    return fixture.az(args, options);
  };
  const run = (phase, extra = {}) =>
    runReviewedCleanup({
      phase,
      execute: phase === "deactivate",
      release: RELEASE,
      az,
      fetchImpl: fixture.fetchImpl,
      probe: fixture.probe,
      journalPath,
      rolloutJournalPath,
      ...extra,
    });
  return { ...fixture, run, journalPath, rolloutJournalPath, rollout, writeRollout };
}

test("cleanup CLI requires exact release pins, a known phase and explicit mutation intent", () => {
  const pins = ["--sha", RELEASE.sha, "--revision", RELEASE.revision, "--image", RELEASE.image];
  assert.equal(parseCleanupArguments(["preflight", ...pins]).execute, false);
  assert.equal(parseCleanupArguments(["deactivate", ...pins, "--execute"]).execute, true);
  for (const args of [
    ["deactivate", ...pins],
    ["inspect", ...pins, "--execute"],
    ["deactivate", ...pins, "--execute", "--obsolete", BASELINE.revision],
    ["deactivate", ...pins, "--execute", "--execute"],
  ])
    assert.throws(() => parseCleanupArguments(args));
});

test("read-only preflight proves new live release and exact retained rollback", async (t) => {
  const f = await setup(t);
  assert.equal((await f.run("preflight")).status, "cleanup_preflight_passed");
  assert.deepEqual(f.state.probes, [BASELINE.revision]);
  assert.equal(f.state.cleanupWrites.length, 0);
  assert.equal(f.state.secretReads, 0);
  assert.ok(f.state.requests.every((row) => row.method === "GET"));
  await assert.rejects(lstat(f.journalPath), { code: "ENOENT" });
});

test("an incomplete, rolled-back or wrong-source rollout never authorizes cleanup", async (t) => {
  for (const corrupt of [
    (rows) => rows.pop(),
    (rows) => rows.push({ ...rows.at(-1), stage: "rollback_intent" }),
    (rows) => {
      rows[2].release = BASELINE;
    },
    (rows) => {
      rows[4].stage = "uncertain";
    },
  ]) {
    const f = await setup(t);
    corrupt(f.rollout);
    await f.writeRollout();
    assert.equal(
      (await f.run("deactivate")).failureCategory,
      "completed_promotion_receipt_required",
    );
    assert.equal(f.state.calls.length, 0);
    assert.equal(f.state.cleanupWrites.length, 0);
  }
});

test("wrong live traffic, changed old image, unhealthy rollback and configuration drift block writes", async (t) => {
  const corruptions = [
    (s) => {
      s.app.properties.configuration.ingress.traffic = [
        { revisionName: RELEASE.revision, weight: 99 },
        { revisionName: OBSOLETE.revision, weight: 1 },
      ];
    },
    (s) => {
      s.app.properties.configuration.ingress.traffic = [{ latestRevision: true, weight: 100 }];
    },
    (s) => {
      s.revisions.get(OBSOLETE.revision).properties.template.containers[0].image = BASELINE.image;
    },
    (s) => {
      s.revisions.get(BASELINE.revision).properties.active = false;
    },
    (s) => {
      s.app.properties.template.scale.minReplicas = 0;
    },
  ];
  for (const corrupt of corruptions) {
    const f = await setup(t);
    corrupt(f.state);
    assert.equal((await f.run("deactivate")).status, "blocked");
    assert.equal(f.state.cleanupWrites.length, 0);
    await assert.rejects(lstat(f.journalPath), { code: "ENOENT" });
  }
});

test("rollback runtime failure or drift during its proof prevents any deactivation", async (t) => {
  const failed = await setup(t);
  failed.state.probeFailAt = 1;
  assert.equal((await failed.run("deactivate")).status, "blocked");
  assert.equal(failed.state.cleanupWrites.length, 0);
  const drifted = await setup(t);
  const probe = async (az, release) => {
    await drifted.probe(az, release);
    drifted.state.app.properties.template.containers[0].env.push({
      name: "EXTERNAL_CHANGE",
      value: "changed",
    });
  };
  assert.equal(
    (await drifted.run("deactivate", { probe })).failureCategory,
    "cleanup_configuration_changed",
  );
  assert.equal(drifted.state.cleanupWrites.length, 0);
});

test("deactivation journals before one bounded exact-target write and preserves live and rollback", async (t) => {
  const f = await setup(t);
  const original = configurationFingerprint(f.state.app);
  f.state.onCleanup = async (args, options) => {
    assert.equal((await readJournal(f.journalPath)).at(-1).stage, "deactivate_intent");
    assert.equal(args[args.indexOf("--revision") + 1], OBSOLETE.revision);
    assert.equal(args.includes("--no-wait"), false);
    assert.equal(options.timeoutMs, 120000);
  };
  assert.equal((await f.run("deactivate")).status, "cleanup_verified");
  assert.equal(f.state.cleanupWrites.length, 1);
  assert.equal(f.state.revisions.get(OBSOLETE.revision).properties.active, false);
  assert.equal(f.state.revisions.get(BASELINE.revision).properties.active, true);
  assert.equal(f.state.revisions.get(RELEASE.revision).properties.active, true);
  assert.equal(configurationFingerprint(f.state.app), original);
  assert.deepEqual(f.state.app.properties.configuration.ingress.traffic, [
    { revisionName: RELEASE.revision, weight: 100 },
  ]);
  assert.deepEqual(
    (await readJournal(f.journalPath)).map((row) => row.stage),
    ["deactivate_intent", "deactivate_acknowledged", "verified"],
  );
  assert.equal((await lstat(f.journalPath)).mode & 0o777, 0o600);
  assert.equal((await f.run("deactivate")).failureCategory, "prior_receipt_blocks_writes");
  assert.equal(f.state.cleanupWrites.length, 1);
});

test("ambiguous write cannot repeat; inspection only reconciles observed inactive and drained state", async (t) => {
  const f = await setup(t);
  f.state.cleanupFailsAfterWrite = true;
  const first = await f.run("deactivate");
  assert.equal(first.status, "uncertain");
  assert.equal(JSON.stringify(first).includes(PRIVATE_CANARY), false);
  assert.equal((await f.run("deactivate")).failureCategory, "prior_receipt_blocks_writes");
  assert.equal(f.state.cleanupWrites.length, 1);
  const inspect = await f.run("inspect");
  assert.equal(inspect.status, "cleanup_verified");
  assert.equal(inspect.priorStage, "uncertain");
  assert.equal(inspect.readOnly, true);
  assert.equal(f.state.cleanupWrites.length, 1);
  assert.equal((await readJournal(f.journalPath)).at(-1).stage, "uncertain");
  assert.equal((await readFile(f.journalPath, "utf8")).includes(PRIVATE_CANARY), false);
});

test("replica drain is explicit and a later inspection never repeats deactivation", async (t) => {
  const f = await setup(t);
  f.state.draining = true;
  assert.equal((await f.run("deactivate")).status, "replicas_draining");
  assert.equal((await f.run("inspect")).obsoleteReplicaCount, 1);
  f.state.draining = false;
  assert.equal((await f.run("inspect")).status, "cleanup_verified");
  assert.equal(f.state.cleanupWrites.length, 1);
});

test("failed public acceptance blocks cleanup even with healthy metadata", async (t) => {
  const f = await setup(t);
  f.state.publicFailureNew = true;
  assert.equal((await f.run("deactivate")).status, "blocked");
  assert.equal(f.state.cleanupWrites.length, 0);
  await assert.rejects(lstat(f.journalPath), { code: "ENOENT" });
});

test("malformed nonempty replica rows cannot be projected away and accepted as drained", async (t) => {
  for (const row of [{}, { name: null }]) {
    const f = await setup(t);
    f.state.replicaRows = [row];
    const result = await f.run("deactivate");
    assert.equal(result.status, "verification_pending");
    assert.equal(result.failureCategory, "obsolete_replica_inventory_invalid");
    const inspect = await f.run("inspect");
    assert.equal(inspect.status, "blocked");
    assert.equal(inspect.failureCategory, "obsolete_replica_inventory_invalid");
    assert.equal(f.state.cleanupWrites.length, 1);
  }
});
