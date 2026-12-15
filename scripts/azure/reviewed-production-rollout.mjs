import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  BASELINE,
  PRODUCTION,
  SELECT_APP,
  configurationFingerprint,
  createAzureCli,
  createJournal,
  fileAbsent,
  oneContainer,
  openExistingJournal,
  readSnapshot,
  requireCondition,
  safeFailure,
  validateContext,
  validateOrigin,
  validateRelease,
  validateRevision,
  validateServing,
  validateTraffic,
  verifyPublicRelease,
} from "./reviewed-release-guards.mjs";
import { probeExactRevision } from "./reviewed-revision-probe.mjs";

const JOURNAL = join(homedir(), ".local/state/kovagpt/production-rollout-once.jsonl");
const OPERATOR = "reviewed-production-rollout-v1";
const PHASES = ["preflight", "create", "inspect", "promote", "rollback"];
const WRITES = new Set(["create", "promote", "rollback"]);

export function parseRolloutArguments(args) {
  const [phase, ...rest] = args;
  requireCondition(PHASES.includes(phase), "rollout_phase_required");
  const values = {};
  let execute = false;
  for (let i = 0; i < rest.length; i++) {
    const name = rest[i];
    if (name === "--execute") {
      requireCondition(!execute, "duplicate_cli_argument");
      execute = true;
      continue;
    }
    requireCondition(["--sha", "--revision", "--image"].includes(name), "unknown_cli_argument");
    requireCondition(
      !Object.hasOwn(values, name) && typeof rest[i + 1] === "string",
      "cli_value_required",
    );
    values[name] = rest[++i];
  }
  requireCondition(WRITES.has(phase) === execute, "explicit_write_phase_required");
  return {
    phase,
    execute,
    release: validateRelease(
      { sha: values["--sha"], revision: values["--revision"], image: values["--image"] },
      { candidate: true },
    ),
  };
}
function safePlan(release, beforeFingerprint) {
  return {
    schemaVersion: 1,
    operator: OPERATOR,
    baseline: { ...BASELINE },
    release,
    beforeFingerprint,
  };
}
function validateHistory(records, release) {
  const first = records[0];
  requireCondition(
    first?.schemaVersion === 1 &&
      first.operator === OPERATOR &&
      first.stage === "create_intent" &&
      JSON.stringify(first.baseline) === JSON.stringify(BASELINE) &&
      JSON.stringify(first.release) === JSON.stringify(release) &&
      /^[a-f0-9]{64}$/u.test(first.beforeFingerprint ?? ""),
    "receipt_release_binding_invalid",
  );
  let previous = "";
  const permitted = {
    "": ["create_intent"],
    create_intent: ["create_acknowledged", "uncertain"],
    create_acknowledged: ["promote_intent"],
    promote_intent: ["promotion_confirmed", "uncertain"],
    promotion_confirmed: ["promoted", "rollback_intent", "blocked"],
    promoted: ["rollback_intent"],
    rollback_intent: ["rolled_back", "uncertain"],
    rolled_back: [],
    uncertain: [],
    blocked: [],
  };
  for (const row of records) {
    requireCondition(
      row?.operator === OPERATOR &&
        row.schemaVersion === 1 &&
        JSON.stringify(row.release) === JSON.stringify(release) &&
        JSON.stringify(row.baseline) === JSON.stringify(BASELINE) &&
        row.beforeFingerprint === first.beforeFingerprint &&
        permitted[previous]?.includes(row.stage),
      "receipt_state_invalid",
    );
    previous = row.stage;
  }
  return { plan: safePlan(release, first.beforeFingerprint), stage: previous };
}
function capacity(template) {
  const container = oneContainer(template);
  requireCondition(
    template.scale?.minReplicas === 1 &&
      template.scale.maxReplicas === 4 &&
      container.resources?.cpu === 0.25 &&
      container.resources.memory === "0.5Gi",
    "reviewed_capacity_changed",
  );
}
async function baselinePreflight(az, fetchImpl) {
  const snapshot = await readSnapshot(az, BASELINE.revision);
  validateServing(snapshot, BASELINE);
  capacity(snapshot.app.properties.template);
  capacity(snapshot.revision.properties.template);
  await verifyPublicRelease(BASELINE, fetchImpl);
  return snapshot;
}
function validateCandidate(snapshot, release, beforeFingerprint, servingRevision) {
  validateContext(snapshot);
  validateRevision(snapshot.revision, release);
  validateTraffic(snapshot.app, servingRevision);
  requireCondition(
    snapshot.app.properties.latestRevisionName === release.revision &&
      snapshot.app.properties.latestReadyRevisionName === release.revision &&
      validateOrigin(snapshot.app.properties.template).image === release.image &&
      configurationFingerprint(snapshot.app) === beforeFingerprint,
    "candidate_configuration_changed",
  );
  capacity(snapshot.app.properties.template);
  capacity(snapshot.revision.properties.template);
}
async function candidatePreflight(az, fetchImpl, probe, release, beforeFingerprint) {
  let snapshot = await readSnapshot(az, release.revision);
  validateCandidate(snapshot, release, beforeFingerprint, BASELINE.revision);
  const old = await az([
    "containerapp",
    "revision",
    "show",
    ...SELECT_APP,
    "--revision",
    BASELINE.revision,
  ]);
  validateRevision(old, BASELINE);
  await verifyPublicRelease(BASELINE, fetchImpl);
  const runtime = await probe(az, release);
  snapshot = await readSnapshot(az, release.revision);
  validateCandidate(snapshot, release, beforeFingerprint, BASELINE.revision);
  return runtime;
}
function validateRollbackOwnership(snapshot, release, beforeFingerprint) {
  validateContext(snapshot, { requireRunning: false });
  validateRevision(snapshot.revision, release, { healthy: false });
  validateTraffic(snapshot.app, release.revision);
  requireCondition(
    snapshot.app.properties.latestRevisionName === release.revision &&
      validateOrigin(snapshot.app.properties.template).image === release.image &&
      configurationFingerprint(snapshot.app) === beforeFingerprint,
    "rollback_candidate_ownership_changed",
  );
  capacity(snapshot.app.properties.template);
}

export async function runReviewedRollout({
  phase,
  release,
  execute = false,
  az = createAzureCli(),
  fetchImpl = fetch,
  probe = probeExactRevision,
  journalPath = JOURNAL,
  now = () => new Date().toISOString(),
}) {
  let journal;
  let plan;
  let stage;
  const record = async (next, details = {}) => {
    await journal.append({ ...plan, stage: next, at: now(), ...details });
    stage = next;
  };
  const traffic = (revision) =>
    az(
      [
        "containerapp",
        "ingress",
        "traffic",
        "set",
        ...SELECT_APP,
        "--revision-weight",
        `${revision}=100`,
      ],
      { timeoutMs: 120_000 },
    );
  const result = (status, extra = {}) => ({
    status,
    phase,
    release,
    baseline: { ...BASELINE },
    ...extra,
  });
  try {
    release = validateRelease(release, { candidate: true });
    requireCondition(
      PHASES.includes(phase) && WRITES.has(phase) === execute,
      "explicit_write_phase_required",
    );
    if (phase === "preflight" || phase === "create") {
      if (phase === "create") await fileAbsent(journalPath);
      const before = await baselinePreflight(az, fetchImpl);
      const beforeFingerprint = configurationFingerprint(before.app);
      const revisions = await az([
        "containerapp",
        "revision",
        "list",
        ...SELECT_APP,
        "--query",
        "[].name",
      ]);
      requireCondition(
        Array.isArray(revisions) && revisions.every((name) => typeof name === "string"),
        "revision_inventory_invalid",
      );
      requireCondition(!revisions.includes(release.revision), "candidate_already_exists");
      if (phase === "preflight") return result("preflight_passed", { beforeFingerprint });
      // Recheck the whole live state immediately before creating any intent or revision.
      const fresh = await baselinePreflight(az, fetchImpl);
      requireCondition(
        configurationFingerprint(fresh.app) === beforeFingerprint,
        "preflight_became_stale",
      );
      await mkdir(dirname(journalPath), { recursive: true, mode: 0o700 });
      journal = await createJournal(journalPath);
      plan = safePlan(release, beforeFingerprint);
      await record("create_intent");
      try {
        await az(
          [
            "containerapp",
            "revision",
            "copy",
            ...SELECT_APP,
            "--from-revision",
            BASELINE.revision,
            "--image",
            release.image,
            "--revision-suffix",
            `release-${release.sha.slice(0, 12)}`,
          ],
          { timeoutMs: 120_000 },
        );
        await record("create_acknowledged");
      } catch (error) {
        await record("uncertain", { action: "create", failureCategory: safeFailure(error) }).catch(
          () => {},
        );
        return result("uncertain", { action: "create", failureCategory: safeFailure(error) });
      }
      return result("candidate_requested", {
        azureUpdateAcknowledged: true,
        trafficShiftAttempted: false,
        next: "inspect",
      });
    }

    journal = await openExistingJournal(journalPath);
    ({ plan, stage } = validateHistory(journal.records, release));
    if (phase === "inspect") {
      // An uncertain receipt remains terminal. Inspection cannot authorize a new write.
      const runtime = await candidatePreflight(
        az,
        fetchImpl,
        probe,
        release,
        plan.beforeFingerprint,
      );
      return result(stage === "create_acknowledged" ? "candidate_verified" : "inspection_only", {
        priorStage: stage,
        runtime,
      });
    }
    requireCondition(
      phase === "promote" ? stage === "create_acknowledged" : stage === "promoted",
      "prior_receipt_blocks_writes",
    );

    const rollback = async (reason) => {
      // No rollback is attempted from an uncertain command or unobserved traffic state.
      let current = await readSnapshot(az, release.revision);
      validateRollbackOwnership(current, release, plan.beforeFingerprint);
      const old = await az([
        "containerapp",
        "revision",
        "show",
        ...SELECT_APP,
        "--revision",
        BASELINE.revision,
      ]);
      validateRevision(old, BASELINE);
      await probe(az, BASELINE);
      current = await readSnapshot(az, release.revision);
      validateRollbackOwnership(current, release, plan.beforeFingerprint);
      await record("rollback_intent", { reason });
      try {
        await traffic(BASELINE.revision);
        const after = await readSnapshot(az, BASELINE.revision);
        validateContext(after, { requireRunning: false });
        validateRevision(after.revision, BASELINE);
        validateTraffic(after.app, BASELINE.revision);
        requireCondition(
          configurationFingerprint(after.app) === plan.beforeFingerprint,
          "rollback_configuration_changed",
        );
        await verifyPublicRelease(BASELINE, fetchImpl);
        await record("rolled_back", { reason });
        return result("rolled_back_passed", { reason });
      } catch (error) {
        await record("uncertain", {
          action: "rollback",
          failureCategory: safeFailure(error),
        }).catch(() => {});
        return result("uncertain", { action: "rollback", failureCategory: safeFailure(error) });
      }
    };
    if (phase === "rollback") return await rollback("reviewed_operator_rollback");

    await candidatePreflight(az, fetchImpl, probe, release, plan.beforeFingerprint);
    await record("promote_intent");
    try {
      await traffic(release.revision);
      const promoted = await readSnapshot(az, release.revision);
      // Confirm who owns traffic independently of the new runtime's health.
      // A confirmed but unhealthy candidate must remain eligible for guarded rollback.
      validateRollbackOwnership(promoted, release, plan.beforeFingerprint);
      await record("promotion_confirmed");
    } catch (error) {
      await record("uncertain", { action: "promote", failureCategory: safeFailure(error) }).catch(
        () => {},
      );
      return result("uncertain", { action: "promote", failureCategory: safeFailure(error) });
    }
    try {
      await verifyPublicRelease(release, fetchImpl);
      const final = await readSnapshot(az, release.revision);
      validateCandidate(final, release, plan.beforeFingerprint, release.revision);
    } catch {
      // Fresh app/revision/configuration guards in rollback must still pass.
      return await rollback("confirmed_promotion_failed_public_acceptance");
    }
    await record("promoted");
    return result("live_passed", { publicIdentity: "matched", health: "ok", readiness: "ready" });
  } catch (error) {
    if (stage === "promotion_confirmed")
      await record("blocked", { failureCategory: safeFailure(error) }).catch(() => {});
    return { status: "blocked", phase, failureCategory: safeFailure(error) };
  } finally {
    await journal?.close().catch(() => {});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const receipt = await runReviewedRollout(parseRolloutArguments(process.argv.slice(2)));
    console.log(JSON.stringify(receipt));
    if (
      ![
        "preflight_passed",
        "candidate_requested",
        "candidate_verified",
        "live_passed",
        "rolled_back_passed",
      ].includes(receipt.status)
    )
      process.exitCode = 1;
  } catch (error) {
    console.log(JSON.stringify({ status: "blocked", failureCategory: safeFailure(error) }));
    process.exitCode = 1;
  }
}
