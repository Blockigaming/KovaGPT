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
    "20261128191459_developer_content_retention_v1.sql",
    "c178ac4ae43cb55d3aec2b0d126ae7cdbf0dc52916aa6b4d2def2eb1b1040869",
  ],
  [
    "20261128191230_developer_workspace_archive_v1.sql",
    "eac7a84056141a79c6910d5504f523598f699eccb5ca367209b733f8add7a409",
  ],
  [
    "20261128190911_developer_security_settings_v1.sql",
    "e6ebaa9192966e004438598a129bc2e56bea0e0e561bbea21c8166af1dde4c60",
  ],
  [
    "20261128190333_developer_service_accounts_v1.sql",
    "8d8ad961aacd3c53f617bfe63ea9e8a6ad69b1415c4bd1d7328ec2716ec04501",
  ],
  [
    "20261128190001_developer_organization_members_v1.sql",
    "bfb3d0b0443e2162354750ef7d0f6976327097daa4262f33cf91d881ad12c5c7",
  ],
  [
    "20261128185450_developer_organization_settings_v1.sql",
    "705fbb08ba3fbad1af2beadf8597b81050a5872108c9cf24ff63c1d315adbe66",
  ],
  [
    "20261128185254_developer_analysis_cleanup_batch_v2.sql",
    "2caa8e919037302c5ed8e531920994cb3dcc8e27442063070a4825b8a516e6c3",
  ],
  [
    "20261128184944_developer_limit_alerts_v1.sql",
    "0407d5e329269a983fa71f4449851526dbbca474de49a144b5c16d5a90d0da07",
  ],
  [
    "20261128135656_developer_analysis_cleanup_v1.sql",
    "3efefd6eabb7f013f878a3fcda4689ec1c65d2a8f2f4e7da65a8fcc2a2bad230",
  ],
  [
    "20261128134348_developer_conversation_compaction_v1.sql",
    "b1248b6951b94ee23142482ac3d6a6565aa3491d4403f49091ed6fb61866548c",
  ],
  [
    "20261128124018_developer_webhook_retry_v1.sql",
    "69f53825cd2a1681a0ddfbcfaba065a1a2735264ffcee88e51fa54ddb269f39f",
  ],
  [
    "20261128115506_developer_uploads_v1.sql",
    "4ed6b5ac7f692266d743bf4155c2b38f840dda404133eb9edb761fa2358f5840",
  ],
  [
    "20261128114651_developer_prompts_v1.sql",
    "22b7a4b8f6b5c50a74fa175700780e698ab6d7f315c87f5189fd20745cd0bbd6",
  ],
  [
    "20261128105700_developer_mcp_connections_v1.sql",
    "0f876bffb7b0ad5527d1ac506846b77536935a4de38133c7244b5675090eaa40",
  ],
  [
    "20261127205018_developer_workspace_v2.sql",
    "5218e6c48dd8e0586795f5ba6ce91bcb43939b62c225b7dc086a7589987a0c74",
  ],
  [
    "20261127205021_developer_credit_lots_v2.sql",
    "59a7b519ed956ba1c3c3349bbbff8a09a03392578a349ed0c1715a0163fd86bb",
  ],
  [
    "20261127205023_developer_credit_lot_integration_v2.sql",
    "a86d1a7483d8118a320927a6aa22a8ef64b974325f44b9650474a4d53835a1fc",
  ],
  [
    "20261127205025_developer_vector_stores_v1.sql",
    "788c8f56f45ecf1ea4d4386c3cabd886798825e009b8d8f049a9c30475b64eb2",
  ],
  [
    "20261127205027_developer_conversations_v1.sql",
    "7874e06f616d5ef31495d1e305db8df04ca50af831256c7f0cefcba325066f6e",
  ],
  [
    "20261127205029_developer_agents_v1.sql",
    "8c404f1a6bbe850d5f8d3349d608c756f89c5f25a6c68d4b2be10fabca35ceab",
  ],
  [
    "20261127205031_developer_skills_v1.sql",
    "1ef5debaf89e90d6d473794e573c392e2f7f74188a8c5d52b64f33fb00f65e37",
  ],
  [
    "20261127205033_developer_webhooks_v1.sql",
    "6c5bc91124b9efe955aee3a48297b1972caba927734e25da12023487ac64281d",
  ],
  [
    "20261127205035_developer_batches_v1.sql",
    "9c23d08d8dbe60d899ec373f3cb2ad8442024f4ea4167ae54c1411ff047c6944",
  ],
  [
    "20261102231924_scheduled_task_private_fence_reads.sql",
    "a8fa8589f20464d9d0d38413c86ce49dc98ff9c7dbe10edc730a46828c8a08d8",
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
