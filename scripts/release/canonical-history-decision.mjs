import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ledgerMetadataHash } from "./upgrade-database-current-history.mjs";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const sourcePath = "release-migrations.json";
const lineagePath = "release-migration-lineage.json";
const baselinePath = "tests/fixtures/production-migration-history-20260904/manifest.json";
const supplementPath =
  "tests/fixtures/production-migration-history-20260904/current-supplement-20260918.json";
const decisionPath = "docs/release-reconciliation/canonical-history-actions-20260923.json";
const checkpoint = "5734b9e3d96224b06cdf2bc6f824078738b86ce1";
const decisionCommit = "bd0d2878ea41b4972bae13494288bd15c24b51aa";
const decisionSha256 = "6c0aa894709e131dade3c93e3597fbd45c3a55ec8cdde8130babfdfb34552df0";
const mergedMainMigration = "20260925000821_e0b50040-d849-438d-a4c4-b87a01f9c1b4.sql";
// These reviewed forward migrations use existing non-Kova names. Bind each
// exception to its exact body instead of admitting arbitrary non-Kova files.
const reviewedForwardMigrations = new Map([
  [
    "20261102231924_scheduled_task_private_fence_reads.sql",
    "a8fa8589f20464d9d0d38413c86ce49dc98ff9c7dbe10edc730a46828c8a08d8",
  ],
  [
    "20261202205100_enterprise_negotiated_seat_capacity.sql",
    "6d82a6946122b0e03825ffe797790e1999c4e4d14e1345dac8fac9440978b3bd",
  ],
  [
    "20261202205200_enterprise_membership_seat_capacity.sql",
    "b62747a78417020c50d483be4ac91ef59a9dad4cd45b3bee44de12281af9c216",
  ],
  [
    "20261202205000_enterprise_security_policy_entitlements.sql",
    "93ef96a7c40dd02f310a56e63ce242cc14ed394bbdf6e2ece53bb5453aa5d0a1",
  ],
  [
    "20261202204500_enterprise_work_output_storage.sql",
    "b936c60a35a5f0aec25921eb9c5bfd2016be190420cb7ec98d44da1a5e01bcd2",
  ],
  [
    "20261202203000_enterprise_work_features.sql",
    "c46af7ef56a9defba66be29b347563a31c99b9c6f4a97ce11980325b9247373e",
  ],
  [
    "20261202202000_enterprise_storage_and_assistants.sql",
    "a584186bfb37c98b13cc0a7ba757f90f8d7e4bbea3fa11e2f1c0c94c314e1cb9",
  ],
  [
    "20261202201354_enterprise_durable_execution_scope.sql",
    "70ae6ad75da4af0d8ea0f4988577309d8c9eaca29ea57e7efec6c417833ffd40",
  ],
  [
    "20261202200940_enterprise_execution_metering.sql",
    "d436c634653cb92accc3cf496ec47b121300d69ee165f4fb14adaf13d44847ea",
  ],
  [
    "20261202164000_enterprise_workspace_overages.sql",
    "1711a05493d72c7601077bb4064c01e8ed91419b16e39fe054b5ed6464197c0f",
  ],
  [
    "20261202164500_enterprise_scim_and_agent_entitlements.sql",
    "8088a0d7350200c1219b692390ce1fc5b7fd75f3d4e6b3db43fa0913e152be8b",
  ],
  [
    "20261202164600_enterprise_member_invitation_entitlement.sql",
    "fa359943ef7316af7b79cd2235a43ae8871146c6383a7a0f25c09adae159d148",
  ],
  // These Enterprise additions are forward source migrations only. Their
  // admission does not authorize a production migration or historical repair.
  [
    "20261202151000_enterprise_developer_credits.sql",
    "0676aa720f630a0291c8aa9d0a706d8005c2279f5e1552056cc74b5b07e94e64",
  ],
  [
    "20261124102000_enterprise_workspace.sql",
    "44b226c9dc62d3152a5574e2f24a62b2c7069df1e57298f9ba1383075905bc6f",
  ],
  [
    "20261124103000_enterprise_usage_policy.sql",
    "73e49d5817c2fcdd1f11dd06c2cbf6cbf5b69facb5c0711a6bac8cdcf003a0f0",
  ],
  [
    "20261108034500_team_email_invitations.sql",
    "7add335e9ec75a86c8c1c3c907bc224071785bf7fc7e09f755c4ae69d4408a38",
  ],
  [
    "20261031220329_task_project_membership_argument_order.sql",
    "4f9a248ffa9fde2fa7e89b74ec7b0b35aae45b15d0b027125bf6ceda0abe519c",
  ],
  [
    "20261031014500_public_chat_share_links.sql",
    "bb14b6dabbed216bd46bb106352453c3d9441b1b1d42c8378f2579a6860b7d86",
  ],
  [
    "20261031014600_scheduled_task_plan_allowances.sql",
    "29864c547ceb2692b59072a378fb31ca0544f1aa3e264f52199b8ed916d3c078",
  ],

  [
    "20261030132255_google_connection_lifecycle_forward.sql",
    "4fde05fe365efabf0f5466640dc7ea07e8182864b4529dc7def2a71a4e82c3e2",
  ],
  [
    "20261018163000_daily_upload_identity.sql",
    "de8ee5f0fce40a75d792b82713eabe3f2f45be5eb1967bca01ad86c0d90cf3b4",
  ],
  [
    "20261020183948_account_email_notifications.sql",
    "120c75ba546c7f4ffff7483c77a7147f7364b89b1f15adb45283601b0b0323ba",
  ],
  [
    "20261020195253_account_email_all_enabled_defaults.sql",
    "c84e09664a69fb7542b0d06a8d1af76ad4585f1b409da8b3f25f83a217bcaf24",
  ],
  [
    "20261021130544_production_owned_email_worker.sql",
    "049732b03bb42692eac4f7490c742b71b46f85f7205863b8d2f4d1d07649a0ac",
  ],
  [
    "20261028114044_production_billing_catalog_guarded.sql",
    "7e0045cebc381c27262c7a2a87e5d98cdedbd9f3c4cf3f8666867712ab00b238",
  ],
]);
const pinnedMigrationTree = "4af43abcf92f5a024ab33274d08855c6efbf3b15";
const migrationTree = "3b688ddbfaa4b91ae2a85506915a959d66f85cd9";
const currentSourceCommit = "3ffdde6fe80e6511ab1e2f76b405c71a2858edfd";
const currentSourceCount = 185;
const targetProjectRef = "mfbycmbjygcfkrsuepxf";
const capturedAtPattern =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-](\d{2}):(\d{2}))$/u;

function validCapturedAt(value) {
  if (typeof value !== "string") return false;
  const parts = capturedAtPattern.exec(value);
  if (!parts) return false;
  const [, year, month, day, hour, minute, second, offsetHour, offsetMinute] = parts;
  if (
    Number(hour) > 23 ||
    Number(minute) > 59 ||
    Number(second) > 59 ||
    (offsetHour !== undefined && (Number(offsetHour) > 23 || Number(offsetMinute) > 59))
  )
    return false;
  const calendarDate = new Date(`${year}-${month}-${day}T00:00:00Z`);
  return (
    Number.isFinite(calendarDate.getTime()) &&
    calendarDate.toISOString().slice(0, 10) === `${year}-${month}-${day}` &&
    Number.isFinite(Date.parse(value))
  );
}

export function validateCanonicalHistoryCapture(lineage, baseline, supplement, baselineSha256) {
  if (lineage.targetProjectRef !== targetProjectRef || supplement.projectRef !== targetProjectRef)
    throw new Error("canonical_history_target_mismatch");
  if (
    baseline.productionVersionCount !== 97 ||
    baseline.migrations?.length !== supplement.historicalVersionCount ||
    baseline.migrations.length !== 97 ||
    supplement.currentVersionCount !== 98 ||
    supplement.supplement?.length !== 1 ||
    supplement.readOnly !== true ||
    supplement.statementTextReturned !== false ||
    supplement.customerRowsReturned !== false ||
    !validCapturedAt(supplement.capturedAt)
  )
    throw new Error("canonical_history_capture_invalid");
  if (supplement.historicalManifestSha256 !== baselineSha256)
    throw new Error("canonical_history_historical_manifest_drift");
  if (supplement.historicalLedgerSha256 !== ledgerMetadataHash(baseline.migrations))
    throw new Error("canonical_history_historical_ledger_drift");
  if (
    baseline.migrations.reduce((sum, item) => sum + item.statementCount, 0) !==
      supplement.historicalStatementCount ||
    supplement.supplement[0].statementCount + supplement.historicalStatementCount !==
      supplement.currentStatementCount ||
    supplement.supplement[0].remoteVersion <= baseline.migrations.at(-1).version
  )
    throw new Error("canonical_history_capture_counts_mismatch");
}

export function validateCheckedOutMigrationSet(migrations, filenames, readBytes) {
  const expected = migrations.map((entry) => entry.filename);
  const actual = filenames.filter((name) => name.endsWith(".sql"));
  if (
    new Set(expected).size !== expected.length ||
    expected.length !== actual.length ||
    expected.some((name) => !actual.includes(name))
  )
    throw new Error("canonical_history_checked_out_migration_set_changed");
  for (const entry of migrations) {
    if (
      !/^\d{14}_.+\.sql$/u.test(entry.filename) ||
      entry.timestamp !== entry.filename.slice(0, 14) ||
      sha256(readBytes(entry.filename)) !== entry.sha256
    )
      throw new Error("canonical_history_checked_out_migration_content_changed");
  }
}

export function validateForwardExtension(baseline, current, filenames, readBytes) {
  if (
    baseline.count !== 157 ||
    baseline.migrations?.length !== baseline.count ||
    current.count < 184 ||
    current.migrations?.length !== current.count ||
    JSON.stringify(current.migrations.slice(0, baseline.count)) !==
      JSON.stringify(baseline.migrations)
  )
    throw new Error("canonical_history_source_prefix_changed");

  validateCheckedOutMigrationSet(current.migrations, filenames, readBytes);
  for (const [index, entry] of current.migrations.entries()) {
    if (
      entry.order !== index + 1 ||
      (index > 0 && entry.timestamp <= current.migrations[index - 1].timestamp) ||
      (index >= baseline.count &&
        !entry.filename.includes("_kova_") &&
        entry.filename !== mergedMainMigration &&
        reviewedForwardMigrations.get(entry.filename) !== entry.sha256)
    )
      throw new Error("canonical_history_forward_extension_changed");
  }
}

export function validateEquivalentSupplement(supplement, sourceMigration, sourceBytes) {
  const entry = supplement.supplement[0];
  if (
    !sourceMigration ||
    sourceMigration.timestamp !== "20260903145843" ||
    entry.remoteVersion !== "20260906024459" ||
    entry.sourceVersion !== sourceMigration.timestamp ||
    entry.sourcePath !== `supabase/migrations/${sourceMigration.filename}` ||
    entry.name !== "remediate_security_advisor_warnings" ||
    entry.comparison !== "exact-content-single-statement" ||
    entry.statementCount !== 1 ||
    entry.statementBytes !== sourceBytes.length ||
    entry.capturedStatementsSha256 !== sourceMigration.sha256 ||
    entry.capturedStatementsSha256 !== sha256(sourceBytes) ||
    entry.capturedStatementsMd5 !== createHash("md5").update(sourceBytes).digest("hex")
  )
    throw new Error("canonical_history_supplement_equivalence_changed");
}

export function buildCanonicalHistoryDecision({
  root = ROOT,
  readFile = readFileSync,
  readDirectory = readdirSync,
} = {}) {
  const repositoryRoot = resolve(root);
  const bytes = (path) => readFile(join(repositoryRoot, path));
  const json = (path) => JSON.parse(bytes(path).toString("utf8"));
  const pinned = (commit, path) =>
    execFileSync("git", ["show", `${commit}:${path}`], { cwd: repositoryRoot });
  if (
    execFileSync("git", ["rev-parse", `${checkpoint}:supabase/migrations`], {
      cwd: repositoryRoot,
      encoding: "utf8",
    }).trim() !== pinnedMigrationTree
  )
    throw new Error("canonical_history_migration_tree_changed");
  const pinnedSource = pinned(checkpoint, sourcePath);
  const pinnedSourceManifest = JSON.parse(pinnedSource);
  const historicalSourceBytes = pinned(currentSourceCommit, sourcePath);
  const source = JSON.parse(historicalSourceBytes);
  const observedSource = json(sourcePath);
  if (
    source.count !== currentSourceCount ||
    observedSource.count < currentSourceCount ||
    JSON.stringify(observedSource.migrations?.slice(0, currentSourceCount)) !==
      JSON.stringify(source.migrations) ||
    execFileSync("git", ["rev-parse", `${currentSourceCommit}:supabase/migrations`], {
      cwd: repositoryRoot,
      encoding: "utf8",
    }).trim() !== migrationTree
  )
    throw new Error("canonical_history_current_source_checkpoint_changed");
  const lineage = json(lineagePath);
  if (
    !bytes(lineagePath).equals(pinned(checkpoint, lineagePath)) ||
    sha256(pinned(decisionCommit, decisionPath)) !== decisionSha256
  )
    throw new Error("canonical_history_pinned_evidence_changed");
  const baseline = json(baselinePath);
  const supplement = json(supplementPath);
  validateCanonicalHistoryCapture(lineage, baseline, supplement, sha256(bytes(baselinePath)));
  validateForwardExtension(
    pinnedSourceManifest,
    observedSource,
    readDirectory(join(repositoryRoot, "supabase/migrations")),
    (filename) => bytes(`supabase/migrations/${filename}`),
  );
  const securitySource = pinnedSourceManifest.migrations.find(
    (entry) => entry.timestamp === "20260903145843",
  );
  if (!securitySource) throw new Error("canonical_history_security_source_missing");
  validateEquivalentSupplement(
    supplement,
    securitySource,
    bytes(`supabase/migrations/${securitySource.filename}`),
  );
  const sourceVersions = new Set(source.migrations.map((entry) => entry.timestamp));
  const remote = [
    ...baseline.migrations.map((entry) => ({ ...entry, provenance: "historical_fixture" })),
    ...supplement.supplement.map((entry) => ({
      version: entry.remoteVersion,
      path: supplementPath,
      sha256: sha256(bytes(supplementPath)),
      capturedStatementsSha256: entry.capturedStatementsSha256,
      capturedStatementsMd5: entry.capturedStatementsMd5,
      statementCount: entry.statementCount,
      provenance: "read_only_98th_row_supplement",
    })),
  ];
  const remoteVersions = new Set(remote.map((entry) => entry.version));
  const linkedRemote = (version) =>
    lineage.entries
      .filter(
        (entry) =>
          entry.sourceVersion === version || entry.candidateSourceVersions?.includes(version),
      )
      .map((entry) => entry.remoteVersion);
  const sourceOnly = source.migrations
    .filter((entry) => !remoteVersions.has(entry.timestamp))
    .map((entry) => {
      const scheduledCandidate = entry.timestamp === "20260822143000";
      const matches = lineage.entries.filter(
        (remoteEntry) =>
          remoteEntry.status === "equivalent" && remoteEntry.sourceVersion === entry.timestamp,
      );
      return {
        version: entry.timestamp,
        path: `supabase/migrations/${entry.filename}`,
        sha256: entry.sha256,
        linkedRemoteOnlyVersions: linkedRemote(entry.timestamp),
        proposedAction: matches.length
          ? "record_canonical_version_without_rerunning_equivalent_body"
          : scheduledCandidate
            ? "record_scheduled_version_pending_remote_effect_review"
            : "execute_pinned_source_body_then_record_version",
        equivalentRemoteVersions: matches.map((match) => match.remoteVersion),
        manifestDataBackfillFlag: entry.dataBackfill,
        manifestDestructiveFlag: entry.destructive,
        requiredPrestateEvidence: matches.length
          ? "fresh_ledger_and_equivalent_remote_body_and_scoped_live_effect"
          : scheduledCandidate
            ? "both_remote_scheduled_effects_and_live_acl_data_compatibility_and_later_writers"
            : "fresh_ledger_and_exact_prior_schema_data_acl_rls_function_state",
        requiredDataReview:
          "migration_specific_before_after_transformations_and_no_unintended_loss",
        requiredValidation: "exact_ledger_delta_and_scoped_catalog_and_synthetic_two_user_contract",
        requiredRecoveryGate: "verified_actual_backup_restore_and_approved_rollback",
        captured98RowRehearsal:
          source.migrations.indexOf(entry) >= pinnedSourceManifest.count
            ? "not_rehearsed_in_historical_98_row_upgrade"
            : entry.timestamp === "20260903145843"
              ? "body_executed_in_baseline_under_remote_version"
              : "body_replayed_forward_in_isolated_database",
        reviewStatus: "blocked_pending_per_version_prestate_and_effect_review",
        expectedLedgerAddition: entry.timestamp,
      };
    });
  const remoteOnly = remote
    .filter((entry) => !sourceVersions.has(entry.version))
    .map((entry) => {
      const mapping = lineage.entries.find((item) => item.remoteVersion === entry.version);
      return {
        version: entry.version,
        name: mapping?.remoteName,
        capturedStatementCount: entry.statementCount,
        capturedStatementsSha256: entry.capturedStatementsSha256,
        capturedStatementsMd5: entry.capturedStatementsMd5,
        evidencePath: entry.path,
        evidenceSha256: entry.sha256,
        provenance: entry.provenance,
        mappedSourceVersion: mapping?.sourceVersion ?? null,
        candidateSourceVersions: mapping?.candidateSourceVersions ?? [],
        mappingStatus: mapping?.status,
        proposedAction: "retain_remote_history_row",
        reviewStatus:
          mapping?.status === "equivalent"
            ? "content_equivalence_only_history_action_unapproved"
            : "blocked_requires_schema_proof",
      };
    });
  if (
    source.migrations.length !== currentSourceCount ||
    remote.length !== 98 ||
    sourceOnly.length !== 111 ||
    remoteOnly.length !== 24 ||
    remoteOnly.filter((entry) => entry.mappingStatus === "equivalent").length !== 5 ||
    remoteOnly.filter((entry) => entry.mappingStatus === "requires_schema_proof").length !== 19 ||
    sourceOnly.filter((entry) => entry.equivalentRemoteVersions.length).length !== 3 ||
    lineage.entries.length !== remoteOnly.length ||
    new Set(sourceOnly.map((entry) => entry.version)).size !== sourceOnly.length ||
    new Set(remoteOnly.map((entry) => entry.version)).size !== remoteOnly.length ||
    remoteOnly.some((entry) => !entry.name || !entry.mappingStatus)
  )
    throw new Error("canonical_history_inventory_changed");
  for (const entry of remoteOnly) {
    if (
      entry.provenance === "historical_fixture" &&
      sha256(bytes(entry.evidencePath)) !== entry.evidenceSha256
    )
      throw new Error("canonical_history_fixture_hash_changed");
  }
  return {
    schemaVersion: 1,
    status: "proposed_only_no_history_repair_or_production_action",
    targetProjectRef: supplement.projectRef,
    sourceCheckpointCommit: currentSourceCommit,
    sourceMigrationTree: migrationTree,
    sourceManifestSha256: sha256(historicalSourceBytes),
    lineageSha256: sha256(bytes(lineagePath)),
    historicalFixtureManifestSha256: sha256(bytes(baselinePath)),
    currentSupplementSha256: sha256(bytes(supplementPath)),
    capturedLedgerMetadataSha256: ledgerMetadataHash(
      remote.map((entry) => ({
        version: entry.version,
        statementCount: entry.statementCount,
        capturedStatementsSha256: entry.capturedStatementsSha256,
        capturedStatementsMd5: entry.capturedStatementsMd5,
      })),
    ),
    capturedAt: supplement.capturedAt,
    counts: {
      shared: 74,
      remoteOnly: remoteOnly.length,
      sourceOnly: sourceOnly.length,
      equivalentRemoteRows: remoteOnly.filter((entry) => entry.mappingStatus === "equivalent")
        .length,
      blockedRemoteRows: remoteOnly.filter(
        (entry) => entry.mappingStatus === "requires_schema_proof",
      ).length,
      conditionalForwardBodies: sourceOnly.filter(
        (entry) => entry.proposedAction === "execute_pinned_source_body_then_record_version",
      ).length,
      conditionalRecordOnlyVersions: sourceOnly.filter(
        (entry) =>
          entry.proposedAction === "record_canonical_version_without_rerunning_equivalent_body" ||
          entry.proposedAction === "record_scheduled_version_pending_remote_effect_review",
      ).length,
      proposedFinalLedgerCount: remote.length + sourceOnly.length,
    },
    remoteOnly,
    sourceOnly,
  };
}

if (process.argv[1]?.endsWith("canonical-history-decision.mjs")) {
  const expected = `${JSON.stringify(buildCanonicalHistoryDecision(), null, 2)}\n`;
  if (process.argv.includes("--write")) {
    if (read(join(ROOT, sourcePath)).count !== currentSourceCount)
      throw new Error("canonical_history_checkpoint_is_immutable");
    writeFileSync(join(ROOT, decisionPath), expected);
  } else if (process.argv.includes("--check")) {
    if (JSON.stringify(read(join(ROOT, decisionPath))) !== JSON.stringify(JSON.parse(expected)))
      throw new Error("canonical_history_decision_stale");
  } else throw new Error("use --check or --write");
}
