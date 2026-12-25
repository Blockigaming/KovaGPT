import { mkdir, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

export const PRODUCTION_INTEGRATION_TARGET = Object.freeze({
  appOrigin: "https://kovagpt.com",
  projectRef: "mfbycmbjygcfkrsuepxf",
  supabaseOrigin: "https://mfbycmbjygcfkrsuepxf.supabase.co",
  accountScope: "readonly-production-integration-v1",
});

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
const privilegedInputs = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_ACCESS_TOKEN",
  "SUPABASE_DB_PASSWORD",
  "SUPABASE_DB_URL",
  "DATABASE_URL",
];
const reportPath = "artifacts/release/production-integration-readonly.json";
const limitations = [
  "Verifies the already deployed production SHA, not an undeployed candidate server.",
  "No CRUD, migrations, billing, generation, storage uploads, connectors or scheduled jobs are executed.",
  "Read isolation does not prove update/delete isolation; that belongs in the isolated database rehearsal.",
  "Does not authorize a staging server to use production service-role credentials.",
];

class IntegrationFailure extends Error {
  constructor(code) {
    super(code);
    this.name = "IntegrationFailure";
  }
}

function requireCondition(condition, code) {
  if (!condition) throw new IntegrationFailure(code);
}

function exactOrigin(value, expected, code) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new IntegrationFailure(code);
  }
  requireCondition(
    parsed.origin === expected &&
      parsed.pathname === "/" &&
      !parsed.username &&
      !parsed.password &&
      !parsed.search &&
      !parsed.hash &&
      !parsed.port,
    code,
  );
  return parsed.origin;
}

function validateToken(token, expectedUser, now) {
  const nowSeconds = Math.floor(now / 1000);
  const maximumLifetimeSeconds = 3600;
  const clockSkewSeconds = 60;
  let header, claims;
  try {
    const pieces = token.split(".");
    requireCondition(pieces.length === 3 && pieces.every(Boolean), "test_token_invalid");
    header = JSON.parse(Buffer.from(pieces[0], "base64url"));
    claims = JSON.parse(Buffer.from(pieces[1], "base64url"));
  } catch {
    throw new IntegrationFailure("test_token_invalid");
  }
  // These are rejection checks only. Auth /user must authenticate the token
  // before its identity or app_metadata can be used as evidence.
  requireCondition(
    ["HS256", "ES256", "RS256"].includes(header?.alg) &&
      claims?.role === "authenticated" &&
      claims?.aud === "authenticated" &&
      claims?.iss === `${PRODUCTION_INTEGRATION_TARGET.supabaseOrigin}/auth/v1` &&
      claims?.sub === expectedUser &&
      UUID.test(claims?.session_id ?? "") &&
      !Object.hasOwn(claims, "kova_auth") &&
      Number.isInteger(claims?.iat) &&
      Number.isInteger(claims?.exp) &&
      claims.iat >= nowSeconds - maximumLifetimeSeconds - clockSkewSeconds &&
      claims.iat <= nowSeconds + clockSkewSeconds &&
      claims.exp > nowSeconds + 30 &&
      claims.exp <= nowSeconds + maximumLifetimeSeconds + clockSkewSeconds &&
      claims.exp > claims.iat &&
      claims.exp - claims.iat <= maximumLifetimeSeconds + clockSkewSeconds,
    "test_token_invalid",
  );
}

export function productionIntegrationConfiguration(environment, now = Date.now()) {
  requireCondition(
    privilegedInputs.every((name) => !environment[name]),
    "privileged_credentials_prohibited",
  );
  const appOrigin = exactOrigin(
    environment.KOVA_PRODUCTION_INTEGRATION_BASE_URL,
    PRODUCTION_INTEGRATION_TARGET.appOrigin,
    "production_origin_mismatch",
  );
  const supabaseOrigin = exactOrigin(
    environment.SUPABASE_URL,
    PRODUCTION_INTEGRATION_TARGET.supabaseOrigin,
    "production_project_mismatch",
  );
  const publishableKey = environment.SUPABASE_PUBLISHABLE_KEY ?? "";
  requireCondition(
    /^sb_publishable_[A-Za-z0-9_-]{16,}$/u.test(publishableKey),
    "publishable_key_required",
  );
  const expectedSha = environment.KOVA_EXPECTED_SHA ?? "";
  requireCondition(/^[a-f0-9]{40}$/u.test(expectedSha), "expected_deployed_sha_required");
  const identities = ["A", "B"].map((label) => {
    const userId = environment[`KOVA_INTEGRATION_USER_${label}_ID`] ?? "";
    const projectId = environment[`KOVA_INTEGRATION_USER_${label}_PROJECT_ID`] ?? "";
    const token = environment[`KOVA_INTEGRATION_USER_${label}_ACCESS_TOKEN`] ?? "";
    requireCondition(UUID.test(userId) && UUID.test(projectId), "test_fixture_identity_required");
    validateToken(token, userId, now);
    return { label, userId, projectId, token };
  });
  requireCondition(
    identities[0].userId !== identities[1].userId &&
      identities[0].projectId !== identities[1].projectId &&
      identities[0].token !== identities[1].token,
    "distinct_test_identities_required",
  );
  return { appOrigin, supabaseOrigin, publishableKey, expectedSha, identities };
}

export function administratorDenialMode(status, body) {
  if (status === 403 && body?.error === "forbidden") return "not_allowlisted";
  // The reviewed route forwards requireAdministrator's empty-allowlist
  // response. Authentication failures and billing errors use other messages.
  if (status === 503 && body?.error === "diagnostics_unavailable") return "administration_disabled";
  return null;
}

async function boundedJson(response) {
  requireCondition(
    response.headers.get("content-type")?.includes("application/json"),
    "unexpected_response_format",
  );
  const reader = response.body?.getReader();
  requireCondition(reader, "empty_response");
  let length = 0;
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      requireCondition(length <= 65_536, "response_too_large");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new IntegrationFailure("unexpected_response_format");
  }
}

export async function runProductionIntegration({
  environment = process.env,
  fetchImpl = fetch,
  now = Date.now(),
} = {}) {
  const report = {
    schemaVersion: 1,
    mode: "production-readonly-integration",
    status: "failed",
    startedAt: new Date(now).toISOString(),
    target: PRODUCTION_INTEGRATION_TARGET.appOrigin,
    projectRef: PRODUCTION_INTEGRATION_TARGET.projectRef,
    checks: {},
    administratorRestrictions: {},
    mutationRequests: 0,
    limitations,
  };
  try {
    const config = productionIntegrationConfiguration(environment, now);
    report.expectedSha = config.expectedSha;
    const get = async (origin, path, identity = null, supabase = false) => {
      const headers = { Accept: "application/json", "Cache-Control": "no-store" };
      if (supabase) headers.apikey = config.publishableKey;
      if (identity) {
        headers.Authorization = `Bearer ${identity.token}`;
        if (!supabase) headers["X-Kova-Expected-Owner"] = identity.userId;
      }
      // Every call site below supplies a fixed path or a validated UUID filter.
      // Redirects are forbidden so credentials cannot follow a different origin.
      return fetchImpl(new URL(path, origin), {
        method: "GET",
        redirect: "error",
        credentials: "omit",
        headers,
        signal: AbortSignal.timeout(10_000),
      });
    };
    const json = async (response, code) => {
      requireCondition(response.status === 200, code);
      return boundedJson(response);
    };

    const version = await json(await get(config.appOrigin, "/api/version"), "version_unavailable");
    requireCondition(version?.sha === config.expectedSha, "deployed_sha_mismatch");
    report.checkedSha = version.sha;
    report.checks.deployedSha = "passed";
    const readiness = await json(
      await get(config.appOrigin, "/api/readyz"),
      "readiness_unavailable",
    );
    requireCondition(readiness?.status === "ready", "production_not_ready");
    report.checks.readiness = "passed";

    // Authenticate both accounts before any application or row-level probe.
    for (const identity of config.identities) {
      const user = await json(
        await get(config.supabaseOrigin, "/auth/v1/user", identity, true),
        "test_identity_rejected",
      );
      requireCondition(
        user?.id === identity.userId &&
          user?.role === "authenticated" &&
          user?.aud === "authenticated" &&
          user?.is_anonymous !== true &&
          Boolean(user?.email_confirmed_at) &&
          user?.app_metadata?.kova_integration_scope === PRODUCTION_INTEGRATION_TARGET.accountScope,
        "dedicated_test_identity_required",
      );
      report.checks[`identity${identity.label}`] = "passed";
    }

    for (const identity of config.identities) {
      // This existing route checks administrator authorization before page
      // validation. Non-admins receive forbidden, or administration is disabled
      // for everyone by an empty allowlist. An allowlisted admin receives
      // invalid_page before any business database query or rate limiter.
      const denied = await get(config.appOrigin, "/api/admin/developer-billing?page=-1", identity);
      if (![403, 503].includes(denied.status)) {
        await denied.body?.cancel();
        throw new IntegrationFailure("non_administrator_denial_required");
      }
      const denial = await boundedJson(denied);
      const restriction = administratorDenialMode(denied.status, denial);
      requireCondition(restriction, "non_administrator_denial_required");
      report.administratorRestrictions[identity.label] = restriction;
      report.checks[`nonAdministrator${identity.label}`] = "passed";
      // GET without renew=1 reads the existing account list; it cannot renew
      // OAuth credentials or invoke a connector. Returned contents are discarded.
      const accounts = await json(
        await get(config.appOrigin, "/api/integrations/accounts", identity),
        "authenticated_application_read_failed",
      );
      requireCondition(
        Array.isArray(accounts?.accounts) && accounts.accounts.length === 0,
        "test_account_must_have_no_connectors",
      );
      report.checks[`applicationRead${identity.label}`] = "passed";

      const query = new URLSearchParams({
        select: "id,owner_id,name",
        id: `eq.${identity.projectId}`,
        limit: "2",
      });
      const path = `/rest/v1/projects?${query}`;
      const rows = await json(
        await get(config.supabaseOrigin, path, identity, true),
        "fixture_read_failed",
      );
      requireCondition(
        Array.isArray(rows) &&
          rows.length === 1 &&
          rows[0]?.id === identity.projectId &&
          rows[0]?.owner_id === identity.userId &&
          rows[0]?.name === `__kova_readonly_integration_${identity.label}__`,
        "dedicated_test_fixture_required",
      );
      report.checks[`ownerRead${identity.label}`] = "passed";
      const other = config.identities.find((candidate) => candidate !== identity);
      const crossRows = await json(
        await get(config.supabaseOrigin, path, other, true),
        "cross_user_read_failed",
      );
      requireCondition(
        Array.isArray(crossRows) && crossRows.length === 0,
        "cross_user_read_allowed",
      );
      report.checks[`crossUserReadDenied${identity.label}`] = "passed";
      const anonymous = await get(config.supabaseOrigin, path, null, true);
      if ([401, 403].includes(anonymous.status)) {
        await anonymous.body?.cancel();
      } else {
        const anonymousRows = await json(anonymous, "anonymous_read_failed");
        requireCondition(
          Array.isArray(anonymousRows) && anonymousRows.length === 0,
          "anonymous_read_allowed",
        );
      }
      report.checks[`anonymousReadDenied${identity.label}`] = "passed";
    }
    report.status = "passed";
  } catch (error) {
    // Never copy an upstream response, URL, exception message or identity into
    // evidence: any of them could contain a token or private account content.
    report.failureCategory = error instanceof IntegrationFailure ? error.message : "request_failed";
  }
  report.finishedAt = new Date().toISOString();
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !["--dry-run", "--execute"].includes(args[0])) {
    console.error("Use exactly --dry-run or --execute.");
    process.exitCode = 2;
  } else if (args[0] === "--dry-run") {
    console.log(
      JSON.stringify(
        {
          mode: "production-readonly-integration",
          status: "not-run",
          target: PRODUCTION_INTEGRATION_TARGET.appOrigin,
          projectRef: PRODUCTION_INTEGRATION_TARGET.projectRef,
          networkRequests: 0,
          limitations,
        },
        null,
        2,
      ),
    );
  } else {
    const report = await runProductionIntegration();
    await mkdir("artifacts/release", { recursive: true });
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
    console.log(
      `Production read-only integration: ${report.status}; bounded evidence: ${reportPath}`,
    );
    if (report.status !== "passed") process.exitCode = 1;
  }
}
