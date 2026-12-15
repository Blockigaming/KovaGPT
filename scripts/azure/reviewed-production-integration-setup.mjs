import { randomUUID } from "node:crypto";
import { chmod, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  PRODUCTION,
  SELECT_APP,
  configurationFingerprint,
  createAzureCli,
  createJournal,
  fileAbsent,
  oneContainer,
  readSnapshot,
  requireCondition,
  safeFailure,
  sha256,
  singleEnvironment,
  validateRelease,
  validateServing,
  verifyPublicRelease,
} from "./reviewed-release-guards.mjs";
import { probeExactRevision } from "./reviewed-revision-probe.mjs";

export const HELPER_SOURCE_SHA = "a0c94e140f33a1554990fd2e42182700ae115018";
export const HELPER_HASHES = Object.freeze({
  "production-integration-readonly.mjs":
    "363232b2428c97f2332cae501ff05a1484315d9a922164df2a85b55dce86174f",
  "provision-production-integration-once.mjs":
    "7ba7d55323eecb313cb44e2059a57e8f43334d4e5c3fc1831bd62a6ed19b2510",
});
export const INTEGRATION_CHECKS = Object.freeze([
  "deployedSha",
  "readiness",
  "identityA",
  "identityB",
  "nonAdministratorA",
  "nonAdministratorB",
  "applicationReadA",
  "applicationReadB",
  "ownerReadA",
  "ownerReadB",
  "crossUserReadDeniedA",
  "crossUserReadDeniedB",
  "anonymousReadDeniedA",
  "anonymousReadDeniedB",
]);
const JOURNAL = join(homedir(), ".local/state/kovagpt/production-integration-setup-once.jsonl");
const DIRECTORY = dirname(fileURLToPath(import.meta.url));
const COUNTERS = [
  "createUsers",
  "generateLinksWithoutDelivery",
  "verifySessions",
  "createOwnProjects",
];
const POST_KIND = new Map([
  ["/auth/v1/admin/users", "createUsers"],
  ["/auth/v1/admin/generate_link", "generateLinksWithoutDelivery"],
  ["/auth/v1/verify", "verifySessions"],
  ["/rest/v1/projects", "createOwnProjects"],
]);
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const PHASES = new Set([
  "configuration",
  "absence-preflight",
  "create-user-A",
  "create-user-B",
  "generate-link-A",
  "generate-link-B",
  "verify-session-A",
  "verify-session-B",
  "verify-new-identities",
  "create-project-A",
  "create-project-B",
  "readonly-verification",
  "complete",
]);
// Only literal categories from the frozen helper/reader are preserved. A string
// that merely resembles a code is not permission to copy it into a receipt.
const HELPER_FAILURES = new Set([
  "production_target_mismatch",
  "expected_sha_required",
  "publishable_key_required",
  "actual_live_admin_allowlist_required",
  "existing_service_key_required",
  "production_service_key_required",
  "invalid_response",
  "response_too_large",
  "created_identity_invalid",
  "receipt_write_failed",
  "receipt_sink_required",
  "allocated_ids_invalid",
  "test_identity_is_allowlisted_administrator",
  "version_unavailable",
  "deployed_sha_mismatch",
  "readiness_unavailable",
  "production_not_ready",
  "identity_absence_unverified",
  "identity_total_unverified",
  "identity_listing_limit_reached",
  "identity_listing_changed",
  "identity_listing_ambiguous",
  "dedicated_identities_already_exist",
  "identity_listing_incomplete",
  "fixture_absence_unverified",
  "dedicated_fixtures_already_exist",
  "user_creation_failed",
  "user_creation_identity_unconfirmed",
  "session_link_generation_failed",
  "generated_token_invalid",
  "session_verification_failed",
  "fresh_restricted_sessions_required",
  "created_identity_rejected",
  "non_administrator_denial_required",
  "own_project_creation_failed",
  "project_creation_identity_unconfirmed",
  "created_project_invalid",
  "readonly_verification_failed",
  "request_failed",
  "privileged_credentials_prohibited",
  "production_origin_mismatch",
  "production_project_mismatch",
  "expected_deployed_sha_required",
  "test_fixture_identity_required",
  "test_token_invalid",
  "distinct_test_identities_required",
  "unexpected_response_format",
  "empty_response",
  "test_identity_rejected",
  "dedicated_test_identity_required",
  "authenticated_application_read_failed",
  "test_account_must_have_no_connectors",
  "fixture_read_failed",
  "dedicated_test_fixture_required",
  "cross_user_read_failed",
  "cross_user_read_allowed",
  "anonymous_read_failed",
  "anonymous_read_allowed",
]);

export function parseSetupArguments(args) {
  const values = {};
  let execute = false;
  for (let i = 0; i < args.length; i++) {
    const name = args[i];
    if (name === "--execute") {
      requireCondition(!execute, "duplicate_cli_argument");
      execute = true;
      continue;
    }
    requireCondition(["--sha", "--revision", "--image"].includes(name), "unknown_cli_argument");
    requireCondition(
      !Object.hasOwn(values, name) && typeof args[i + 1] === "string",
      "cli_value_required",
    );
    values[name] = args[++i];
  }
  requireCondition(execute, "explicit_setup_execute_required");
  return {
    release: validateRelease(
      { sha: values["--sha"], revision: values["--revision"], image: values["--image"] },
      { candidate: true },
    ),
    execute,
  };
}

async function sourceText(response) {
  requireCondition(response?.status === 200, "frozen_source_download_failed");
  const reader = response.body?.getReader();
  requireCondition(reader, "frozen_source_download_failed");
  let length = 0;
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      requireCondition(length <= 131072, "frozen_source_too_large");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks);
}
export async function loadFrozenIntegrationHelper(fetchImpl = fetch) {
  const files = [];
  for (const [name, hash] of Object.entries(HELPER_HASHES)) {
    const url = `https://raw.githubusercontent.com/Blockigaming/KovaGPT/${HELPER_SOURCE_SHA}/scripts/release/${name}`;
    const bytes = await sourceText(
      await fetchImpl(url, {
        method: "GET",
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      }),
    );
    requireCondition(sha256(bytes) === hash, "frozen_source_hash_mismatch");
    files.push({ name, bytes });
  }
  const root = await mkdtemp(join(tmpdir(), "kova-reviewed-integration-"));
  await chmod(root, 0o700);
  for (const { name, bytes } of files)
    await writeFile(join(root, name), bytes, { flag: "wx", mode: 0o400 });
  const helper = await import(
    pathToFileURL(join(root, "provision-production-integration-once.mjs")).href
  );
  requireCondition(
    typeof helper.provisionProductionIntegrationOnce === "function" &&
      typeof helper.productionIntegrationSetupConfiguration === "function",
    "frozen_helper_exports_invalid",
  );
  return helper;
}

export function integrationBindings(snapshot) {
  const configurations = [
    snapshot.app.properties.template,
    snapshot.revision.properties.template,
  ].map((template) => {
    const container = oneContainer(template);
    const backend = singleEnvironment(container, "SUPABASE_URL");
    requireCondition(
      backend?.value === PRODUCTION.backend && !backend.secretRef,
      "live_backend_binding_changed",
    );
    const publicEntries = [
      "SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_ANON_KEY",
      "VITE_SUPABASE_PUBLISHABLE_KEY",
      "VITE_SUPABASE_ANON_KEY",
    ]
      .map((name) => singleEnvironment(container, name))
      .filter(Boolean);
    requireCondition(
      publicEntries.length > 0 &&
        publicEntries.every(
          (entry) =>
            !entry.secretRef && /^sb_publishable_[A-Za-z0-9_-]{16,}$/u.test(entry.value ?? ""),
        ) &&
        new Set(publicEntries.map((entry) => entry.value)).size === 1,
      "live_publishable_binding_unverified",
    );
    const admin = singleEnvironment(container, "KOVA_ADMIN_USER_IDS");
    requireCondition(
      !admin || (!admin.secretRef && (admin.value === undefined || admin.value === "")),
      "effective_empty_administration_required",
    );
    const service = singleEnvironment(container, "SUPABASE_SERVICE_ROLE_KEY");
    requireCondition(
      service?.secretRef === PRODUCTION.serviceSecret && !service.value,
      "existing_service_reference_required",
    );
    return publicEntries[0].value;
  });
  requireCondition(configurations[0] === configurations[1], "live_configuration_changed");
  const secrets = snapshot.app.properties.configuration.secrets?.filter(
    (entry) => entry.name === PRODUCTION.serviceSecret,
  );
  requireCondition(secrets?.length === 1, "existing_service_reference_required");
  return { publishableKey: configurations[0], secretReference: secrets[0] };
}
async function existingServiceCredential(az, reference) {
  const values = await az([
    "containerapp",
    "secret",
    "list",
    ...SELECT_APP,
    "--show-values",
    "--query",
    `[?name=='${PRODUCTION.serviceSecret}'].{name:name,value:value,keyVaultUrl:keyVaultUrl,identity:identity}`,
  ]);
  requireCondition(
    Array.isArray(values) && values.length === 1 && values[0]?.name === PRODUCTION.serviceSecret,
    "existing_service_credential_unavailable",
  );
  const value = values[0];
  requireCondition(
    (value.keyVaultUrl ?? null) === (reference.keyVaultUrl ?? null) &&
      (value.identity ?? null) === (reference.identity ?? null),
    "existing_secret_reference_changed",
  );
  if (typeof value.value === "string" && value.value) return value.value;
  const id = reference.keyVaultUrl;
  requireCondition(
    typeof id === "string" &&
      /^https:\/\/[a-z0-9-]{3,24}\.vault\.azure\.net\/secrets\/[A-Za-z0-9-]{1,127}\/[a-f0-9]{32}$/u.test(
        id,
      ),
    "existing_versioned_keyvault_reference_required",
  );
  const secret = await az([
    "keyvault",
    "secret",
    "show",
    "--subscription",
    PRODUCTION.subscription,
    "--id",
    id,
    "--query",
    "{id:id,value:value}",
  ]);
  requireCondition(
    secret?.id === id && typeof secret.value === "string" && secret.value,
    "existing_service_credential_unavailable",
  );
  return secret.value;
}

export function safeHelperReceipt(receipt, release) {
  requireCondition(
    ["running", "failed", "passed"].includes(receipt?.status) && PHASES.has(receipt.phase),
    "helper_receipt_invalid",
  );
  const ids = (rows) => {
    requireCondition(Array.isArray(rows) && rows.length <= 2, "helper_receipt_invalid");
    const result = rows.map((row) => {
      requireCondition(
        ["A", "B"].includes(row?.label) && UUID.test(row.id ?? ""),
        "helper_receipt_invalid",
      );
      return { label: row.label, id: row.id };
    });
    requireCondition(
      new Set(result.map((row) => row.label)).size === result.length,
      "helper_receipt_invalid",
    );
    return result;
  };
  const safe = {
    status: receipt.status,
    phase: receipt.phase,
    createdUsers: ids(receipt.createdUsers),
    createdProjects: ids(receipt.createdProjects),
    mutationRequests: Object.fromEntries(
      COUNTERS.map((name) => {
        const count = receipt.mutationRequests?.[name];
        requireCondition(
          Number.isInteger(count) && count >= 0 && count <= 2,
          "helper_receipt_invalid",
        );
        return [name, count];
      }),
    ),
  };
  if (receipt.failureCategory !== undefined)
    safe.failureCategory = HELPER_FAILURES.has(receipt.failureCategory)
      ? receipt.failureCategory
      : "unrecognized_helper_failure";
  if (receipt.verification) {
    const verification = receipt.verification;
    safe.verification = {
      status: verification.status === "passed" ? "passed" : "failed",
      checkedSha: verification.checkedSha === release.sha ? release.sha : null,
      checks: Object.fromEntries(
        INTEGRATION_CHECKS.filter((key) => verification.checks?.[key] === "passed").map((key) => [
          key,
          "passed",
        ]),
      ),
      mutationRequests: verification.mutationRequests === 0 ? 0 : null,
    };
    if (verification.failureCategory !== undefined)
      safe.verification.failureCategory = HELPER_FAILURES.has(verification.failureCategory)
        ? verification.failureCategory
        : "unrecognized_helper_failure";
  }
  return safe;
}

export async function runReviewedIntegrationSetup({
  release,
  execute = false,
  az = createAzureCli(),
  fetchImpl = fetch,
  loadHelper = loadFrozenIntegrationHelper,
  sourceFetch = fetch,
  probe = probeExactRevision,
  journalPath = JOURNAL,
  extraReceiptPaths = [
    resolve("production-integration-setup-once.jsonl"),
    resolve("artifacts/release/production-integration-setup.jsonl"),
    join(DIRECTORY, "production-integration-setup-once.jsonl"),
    resolve(DIRECTORY, "../../artifacts/release/production-integration-setup.jsonl"),
  ],
  now = () => new Date().toISOString(),
}) {
  let journal;
  let latest;
  let guardedFailure;
  let journalHealthy = true;
  const attempts = Object.fromEntries(COUNTERS.map((name) => [name, 0]));
  let readRequests = 0;
  let helperCalls = 0;
  const record = async (phase, extra = {}) => {
    try {
      await journal.append({
        schemaVersion: 1,
        operator: "reviewed-production-integration-setup-v1",
        phase,
        at: now(),
        release,
        helperSource: HELPER_SOURCE_SHA,
        helperHashes: HELPER_HASHES,
        networkMutationAttempts: { ...attempts },
        ...extra,
      });
    } catch (error) {
      journalHealthy = false;
      throw error;
    }
  };
  try {
    requireCondition(execute === true, "explicit_setup_execute_required");
    release = validateRelease(release, { candidate: true });
    for (const path of new Set([journalPath, ...extraReceiptPaths])) await fileAbsent(path);
    const initial = await readSnapshot(az, release.revision);
    validateServing(initial, release);
    const initialFingerprint = configurationFingerprint(initial.app);
    const bindings = integrationBindings(initial);
    const freshLive = async () => {
      const snapshot = await readSnapshot(az, release.revision);
      validateServing(snapshot, release);
      const current = integrationBindings(snapshot);
      requireCondition(
        configurationFingerprint(snapshot.app) === initialFingerprint &&
          current.publishableKey === bindings.publishableKey,
        "live_configuration_changed",
      );
      await verifyPublicRelease(release, fetchImpl);
    };
    const freshRuntime = async () => {
      await freshLive();
      await probe(az, release);
      await freshLive();
    };
    // Establish exact runtime identity before retrieving a secret or invoking
    // the frozen helper. Public traffic identity alone cannot prove a replica.
    await freshRuntime();
    const helper = await loadHelper(sourceFetch);
    const serviceKey = await existingServiceCredential(az, bindings.secretReference);
    const environment = {
      KOVA_PRODUCTION_INTEGRATION_BASE_URL: PRODUCTION.origin,
      SUPABASE_URL: PRODUCTION.backend,
      SUPABASE_PUBLISHABLE_KEY: bindings.publishableKey,
      SUPABASE_SERVICE_ROLE_KEY: serviceKey,
      KOVA_ADMIN_USER_IDS: "",
      KOVA_EXPECTED_SHA: release.sha,
    };
    helper.productionIntegrationSetupConfiguration(environment);
    await freshLive();
    await mkdir(dirname(journalPath), { recursive: true, mode: 0o700 });
    journal = await createJournal(journalPath);
    await record("helper_intent");
    await freshLive();
    const restrictedFetch = async (input, init = {}) => {
      const url = new URL(input);
      let dispatchInit = init;
      requireCondition(
        [PRODUCTION.origin, PRODUCTION.backend].includes(url.origin) &&
          !url.username &&
          !url.password &&
          !url.hash &&
          init.redirect === "error" &&
          init.credentials === "omit",
        "helper_transport_outside_scope",
      );
      const method = init.method ?? "GET";
      if (method === "GET") {
        const paths =
          url.origin === PRODUCTION.origin
            ? [
                "/api/version",
                "/api/readyz",
                "/api/admin/developer-billing",
                "/api/integrations/accounts",
              ]
            : ["/auth/v1/admin/users", "/auth/v1/user", "/rest/v1/projects"];
        requireCondition(
          paths.includes(url.pathname) && ++readRequests <= 80,
          "helper_read_outside_scope",
        );
      } else {
        const kind = POST_KIND.get(url.pathname);
        requireCondition(
          method === "POST" &&
            url.origin === PRODUCTION.backend &&
            !url.search &&
            kind &&
            attempts[kind] < 2,
          "helper_mutation_budget_or_scope_invalid",
        );
        requireCondition(journalHealthy, "receipt_write_failed");
        try {
          requireCondition(!init.signal?.aborted, "helper_request_aborted_before_preflight");
          // The first POST follows the helper's existing-identity/fixture absence
          // checks. Reprove the actual runtime before any account can be created.
          if (COUNTERS.every((name) => attempts[name] === 0)) await freshRuntime();
          else await freshLive();
        } catch (error) {
          guardedFailure = safeFailure(error);
          throw error;
        }
        await record("request_intent", { requestKind: kind, requestOrdinal: attempts[kind] + 1 });
        // The frozen helper starts its own 10-second HTTP timer before calling
        // this adapter. Independently bounded runtime guards must not consume
        // that network budget. Preserve a 10-second deadline from dispatch,
        // after intent is durable; never retry or revive an aborted entry.
        dispatchInit = { ...init, signal: AbortSignal.timeout(10_000) };
        attempts[kind]++;
      }
      return fetchImpl(url, dispatchInit);
    };
    helperCalls++;
    const helperResult = await helper.provisionProductionIntegrationOnce({
      environment,
      fetchImpl: restrictedFetch,
      onReceipt: async (value) => {
        latest = safeHelperReceipt(value, release);
        await record("helper_checkpoint", { helper: latest });
      },
      randomUUID,
    });
    latest = safeHelperReceipt(helperResult, release);
    requireCondition(
      latest.status === "passed" &&
        latest.phase === "complete" &&
        latest.createdUsers.length === 2 &&
        latest.createdProjects.length === 2 &&
        COUNTERS.every((name) => attempts[name] === 2 && latest.mutationRequests[name] === 2) &&
        latest.verification?.status === "passed" &&
        latest.verification.checkedSha === release.sha &&
        latest.verification.mutationRequests === 0 &&
        INTEGRATION_CHECKS.every((key) => latest.verification.checks[key] === "passed"),
      "reviewed_setup_did_not_complete",
    );
    await freshRuntime();
    await record("complete", { status: "passed", helper: latest });
    return {
      status: "passed",
      release,
      helperCalls,
      networkMutationAttempts: attempts,
      helper: latest,
    };
  } catch (error) {
    const failureCategory = guardedFailure ?? safeFailure(error);
    const failure = {
      status: "blocked",
      failureCategory,
      helperCalls,
      networkMutationAttempts: attempts,
      ...(latest ? { helper: latest } : {}),
    };
    if (journal && journalHealthy) await record("blocked", failure).catch(() => {});
    return failure;
  } finally {
    await journal?.close().catch(() => {});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const receipt = await runReviewedIntegrationSetup(parseSetupArguments(process.argv.slice(2)));
    console.log(JSON.stringify(receipt));
    if (receipt.status !== "passed") process.exitCode = 1;
  } catch (error) {
    console.log(JSON.stringify({ status: "blocked", failureCategory: safeFailure(error) }));
    process.exitCode = 1;
  }
}
