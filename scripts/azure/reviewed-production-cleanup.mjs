import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  APP_ID,
  BASELINE,
  SELECT_APP,
  configurationFingerprint,
  createAzureCli,
  createJournal,
  fileAbsent,
  oneContainer,
  readJournal,
  readSnapshot,
  requireCondition,
  safeFailure,
  validateRelease,
  validateRevision,
  validateServing,
  verifyPublicRelease,
} from "./reviewed-release-guards.mjs";
import { probeExactRevision } from "./reviewed-revision-probe.mjs";

// Only this obsolete revision is eligible. The current baseline is retained.
export const OBSOLETE = Object.freeze({
  revision: "kovagpt-prod-web--release-a50cd6d",
  image:
    "ghcr.io/blockigaming/kovagpt-web@sha256:74973e932b37bffb471753761fb3bfc43fb8c74d059909b03ce483505c72a7b4",
});
const STATE = join(homedir(), ".local/state/kovagpt");
const JOURNAL = join(STATE, "production-cleanup-once.jsonl");
const ROLLOUT_JOURNAL = join(STATE, "production-rollout-once.jsonl");
const OPERATOR = "reviewed-production-cleanup-v1";
const PROMOTED_STAGES = [
  "create_intent",
  "create_acknowledged",
  "promote_intent",
  "promotion_confirmed",
  "promoted",
];

export function parseCleanupArguments(args) {
  const [phase, ...rest] = args;
  requireCondition(
    ["preflight", "deactivate", "inspect"].includes(phase),
    "cleanup_phase_required",
  );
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
  requireCondition(execute === (phase === "deactivate"), "explicit_write_phase_required");
  return {
    phase,
    execute,
    release: validateRelease(
      { sha: values["--sha"], revision: values["--revision"], image: values["--image"] },
      { candidate: true },
    ),
  };
}

function promotedFingerprint(records, release) {
  const fingerprint = records[0]?.beforeFingerprint;
  requireCondition(
    /^[a-f0-9]{64}$/u.test(fingerprint ?? "") &&
      records.length === PROMOTED_STAGES.length &&
      records.every(
        (row, index) =>
          row?.schemaVersion === 1 &&
          row.operator === "reviewed-production-rollout-v1" &&
          row.stage === PROMOTED_STAGES[index] &&
          JSON.stringify(row.baseline) === JSON.stringify(BASELINE) &&
          JSON.stringify(row.release) === JSON.stringify(release) &&
          row.beforeFingerprint === fingerprint,
      ),
    "completed_promotion_receipt_required",
  );
  return fingerprint;
}

function validateObsolete(revision, { inactive = false } = {}) {
  requireCondition(
    revision?.name === OBSOLETE.revision &&
      revision.id?.toLowerCase() === `${APP_ID}/revisions/${OBSOLETE.revision}`.toLowerCase() &&
      oneContainer(revision.properties?.template).image === OBSOLETE.image &&
      revision.properties.active === !inactive,
    "obsolete_revision_binding_changed",
  );
}

async function protectedState(az, release, fingerprint, inactive) {
  const [snapshot, baseline, obsolete] = await Promise.all([
    readSnapshot(az, release.revision),
    az(["containerapp", "revision", "show", ...SELECT_APP, "--revision", BASELINE.revision]),
    az(["containerapp", "revision", "show", ...SELECT_APP, "--revision", OBSOLETE.revision]),
  ]);
  validateServing(snapshot, release);
  validateRevision(baseline, BASELINE);
  validateObsolete(obsolete, { inactive });
  requireCondition(
    configurationFingerprint(snapshot.app) === fingerprint,
    "cleanup_configuration_changed",
  );
  // validateServing proves explicit 100% to the new release; all other entries
  // must be zero and latestRevision routing is forbidden.
  return snapshot;
}

async function obsoleteReplicaCount(az) {
  // Keep the complete inventory private. A [].name projection could silently
  // discard malformed rows and turn a nonempty inventory into an empty array.
  const replicas = await az([
    "containerapp",
    "replica",
    "list",
    ...SELECT_APP,
    "--revision",
    OBSOLETE.revision,
  ]);
  requireCondition(
    Array.isArray(replicas) &&
      replicas.every(
        (row) =>
          row &&
          typeof row === "object" &&
          !Array.isArray(row) &&
          typeof row.name === "string" &&
          row.name.startsWith(`${OBSOLETE.revision}-`) &&
          /^[a-z0-9-]{1,160}$/u.test(row.name),
      ),
    "obsolete_replica_inventory_invalid",
  );
  return replicas.length;
}

export async function runReviewedCleanup({
  phase,
  release,
  execute = false,
  az = createAzureCli(),
  fetchImpl = fetch,
  probe = probeExactRevision,
  journalPath = JOURNAL,
  rolloutJournalPath = ROLLOUT_JOURNAL,
  now = () => new Date().toISOString(),
}) {
  let journal;
  let plan;
  const result = (status, extra = {}) => ({
    status,
    phase,
    release,
    retainedRollback: { ...BASELINE },
    obsolete: { ...OBSOLETE },
    ...extra,
  });
  const record = (stage, extra = {}) => journal.append({ ...plan, stage, at: now(), ...extra });
  try {
    release = validateRelease(release, { candidate: true });
    requireCondition(
      ["preflight", "deactivate", "inspect"].includes(phase) &&
        execute === (phase === "deactivate"),
      "explicit_write_phase_required",
    );
    requireCondition(
      release.revision !== OBSOLETE.revision && release.image !== OBSOLETE.image,
      "obsolete_release_cannot_serve",
    );
    const fingerprint = promotedFingerprint(await readJournal(rolloutJournalPath), release);
    plan = {
      schemaVersion: 1,
      operator: OPERATOR,
      release,
      retainedRollback: { ...BASELINE },
      obsolete: { ...OBSOLETE },
      configurationFingerprint: fingerprint,
    };

    if (phase === "inspect") {
      const records = await readJournal(journalPath);
      const stages = records.map((row) => row.stage);
      requireCondition(
        stages[0] === "deactivate_intent" &&
          records.every(
            (row) =>
              Object.entries(plan).every(
                ([key, value]) => JSON.stringify(row[key]) === JSON.stringify(value),
              ) &&
              [
                "deactivate_intent",
                "deactivate_acknowledged",
                "uncertain",
                "verified",
                "pending",
              ].includes(row.stage),
          ),
        "cleanup_receipt_binding_invalid",
      );
      await protectedState(az, release, fingerprint, true);
      await verifyPublicRelease(release, fetchImpl);
      const replicaCount = await obsoleteReplicaCount(az);
      await protectedState(az, release, fingerprint, true);
      return result(replicaCount === 0 ? "cleanup_verified" : "replicas_draining", {
        priorStage: stages.at(-1),
        obsoleteReplicaCount: replicaCount,
        readOnly: true,
      });
    }

    if (phase === "deactivate") await fileAbsent(journalPath);
    await protectedState(az, release, fingerprint, false);
    await verifyPublicRelease(release, fetchImpl);
    await probe(az, BASELINE);
    await protectedState(az, release, fingerprint, false);
    if (phase === "preflight") return result("cleanup_preflight_passed");

    await mkdir(dirname(journalPath), { recursive: true, mode: 0o700 });
    journal = await createJournal(journalPath);
    await record("deactivate_intent");
    try {
      await az(
        ["containerapp", "revision", "deactivate", ...SELECT_APP, "--revision", OBSOLETE.revision],
        { timeoutMs: 120_000 },
      );
      await record("deactivate_acknowledged");
    } catch (error) {
      await record("uncertain", { failureCategory: safeFailure(error) }).catch(() => {});
      return result("uncertain", { failureCategory: safeFailure(error), next: "inspect" });
    }
    try {
      await protectedState(az, release, fingerprint, true);
      await verifyPublicRelease(release, fetchImpl);
      const replicaCount = await obsoleteReplicaCount(az);
      await protectedState(az, release, fingerprint, true);
      const drained = replicaCount === 0;
      await record(drained ? "verified" : "pending", { obsoleteReplicaCount: replicaCount });
      return result(drained ? "cleanup_verified" : "replicas_draining", {
        obsoleteReplicaCount: replicaCount,
        next: "inspect",
      });
    } catch (error) {
      await record("pending", { failureCategory: safeFailure(error) }).catch(() => {});
      return result("verification_pending", {
        failureCategory: safeFailure(error),
        next: "inspect",
      });
    }
  } catch (error) {
    return { status: "blocked", phase, failureCategory: safeFailure(error) };
  } finally {
    await journal?.close().catch(() => {});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const receipt = await runReviewedCleanup(parseCleanupArguments(process.argv.slice(2)));
    console.log(JSON.stringify(receipt));
    if (!["cleanup_preflight_passed", "cleanup_verified"].includes(receipt.status))
      process.exitCode = 1;
  } catch (error) {
    console.log(JSON.stringify({ status: "blocked", failureCategory: safeFailure(error) }));
    process.exitCode = 1;
  }
}
