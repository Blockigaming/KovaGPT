import { mkdir, open } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import {
  PRODUCTION_INTEGRATION_TARGET as target,
  administratorDenialMode,
  productionIntegrationConfiguration,
  runProductionIntegration,
} from "./production-integration-readonly.mjs";

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const receiptPath = "artifacts/release/production-integration-setup.jsonl";
const labels = ["A", "B"];
const emailFor = (label) => `kova-readonly-integration-${label.toLowerCase()}@example.invalid`;
const projectNameFor = (label) => `__kova_readonly_integration_${label}__`;

class SetupFailure extends Error {}

function requireCondition(condition, code) {
  if (!condition) throw new SetupFailure(code);
}

export function productionIntegrationSetupConfiguration(environment) {
  requireCondition(
    [target.appOrigin, `${target.appOrigin}/`].includes(
      environment.KOVA_PRODUCTION_INTEGRATION_BASE_URL,
    ) && [target.supabaseOrigin, `${target.supabaseOrigin}/`].includes(environment.SUPABASE_URL),
    "production_target_mismatch",
  );
  requireCondition(
    /^[a-f0-9]{40}$/u.test(environment.KOVA_EXPECTED_SHA ?? ""),
    "expected_sha_required",
  );
  requireCondition(
    /^sb_publishable_[A-Za-z0-9_-]{16,}$/u.test(environment.SUPABASE_PUBLISHABLE_KEY ?? ""),
    "publishable_key_required",
  );
  requireCondition(
    Object.hasOwn(environment, "KOVA_ADMIN_USER_IDS") &&
      typeof environment.KOVA_ADMIN_USER_IDS === "string",
    "actual_live_admin_allowlist_required",
  );
  // An explicit empty value represents observed live configuration with no
  // administrators. An absent input is unknown and must not become that proof.
  const adminIds = environment.KOVA_ADMIN_USER_IDS.trim()
    ? environment.KOVA_ADMIN_USER_IDS.split(",").map((id) => id.trim())
    : [];
  requireCondition(
    adminIds.length <= 25 && adminIds.every((id) => UUID.test(id)),
    "actual_live_admin_allowlist_required",
  );
  const serviceKey = environment.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!/^sb_secret_[A-Za-z0-9_-]{16,}$/u.test(serviceKey)) {
    let claims;
    try {
      const pieces = serviceKey.split(".");
      requireCondition(
        pieces.length === 3 && pieces.every(Boolean),
        "existing_service_key_required",
      );
      claims = JSON.parse(Buffer.from(pieces[1], "base64url"));
    } catch {
      throw new SetupFailure("existing_service_key_required");
    }
    requireCondition(
      claims?.role === "service_role" && claims?.ref === target.projectRef,
      "production_service_key_required",
    );
  }
  return {
    expectedSha: environment.KOVA_EXPECTED_SHA,
    publishableKey: environment.SUPABASE_PUBLISHABLE_KEY,
    serviceKey,
    adminIds,
    administratorRestriction: adminIds.length ? "not_allowlisted" : "administration_disabled",
  };
}

async function boundedJson(response) {
  requireCondition(
    response.headers.get("content-type")?.includes("application/json"),
    "invalid_response",
  );
  const reader = response.body?.getReader();
  requireCondition(reader, "invalid_response");
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      requireCondition(length <= 524_288, "response_too_large");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new SetupFailure("invalid_response");
  }
}

function assertDedicatedUser(user, identity) {
  requireCondition(
    user?.id === identity.userId &&
      user?.email === identity.email &&
      user?.role === "authenticated" &&
      user?.aud === "authenticated" &&
      user?.is_anonymous !== true &&
      Boolean(user?.email_confirmed_at) &&
      user?.app_metadata?.kova_integration_scope === target.accountScope &&
      user?.app_metadata?.kova_integration_label === identity.label,
    "created_identity_invalid",
  );
}

export function productionIntegrationSetupPlan() {
  return {
    mode: "production-dedicated-integration-setup",
    status: "not-run",
    target: target.appOrigin,
    projectRef: target.projectRef,
    networkRequests: 0,
    maximumMutationRequests: {
      createUsers: 2,
      generateLinksWithoutDelivery: 2,
      verifySessions: 2,
      createOwnProjects: 2,
    },
    implicitEffects: ["Auth identities/sessions/audit records", "Two owner project memberships"],
  };
}

export async function provisionProductionIntegrationOnce({
  environment = process.env,
  fetchImpl = fetch,
  onReceipt,
  now = () => Date.now(),
  randomUUID = () => crypto.randomUUID(),
} = {}) {
  const receipt = {
    schemaVersion: 1,
    mode: "production-dedicated-integration-setup",
    status: "running",
    phase: "configuration",
    createdUsers: [],
    createdProjects: [],
    mutationRequests: {
      createUsers: 0,
      generateLinksWithoutDelivery: 0,
      verifySessions: 0,
      createOwnProjects: 0,
    },
  };
  const checkpoint = async () => {
    try {
      await onReceipt(structuredClone(receipt));
    } catch {
      throw new SetupFailure("receipt_write_failed");
    }
  };
  try {
    requireCondition(typeof onReceipt === "function", "receipt_sink_required");
    const config = productionIntegrationSetupConfiguration(environment);
    receipt.administratorRestriction = config.administratorRestriction;
    const identities = labels.map((label) => ({
      label,
      email: emailFor(label),
      userId: randomUUID(),
      projectId: randomUUID(),
    }));
    const allocated = identities.flatMap((identity) => [identity.userId, identity.projectId]);
    requireCondition(
      allocated.every((id) => UUID.test(id)) && new Set(allocated).size === 4,
      "allocated_ids_invalid",
    );
    requireCondition(
      identities.every((identity) => !config.adminIds.includes(identity.userId)),
      "test_identity_is_allowlisted_administrator",
    );
    await checkpoint();

    const call = async (
      origin,
      path,
      { method = "GET", authority = "public", identity, body } = {},
    ) => {
      const headers = { Accept: "application/json", "Cache-Control": "no-store" };
      if (origin === target.supabaseOrigin) {
        headers.apikey = authority === "admin" ? config.serviceKey : config.publishableKey;
        if (authority === "admin") headers.Authorization = `Bearer ${config.serviceKey}`;
      }
      if (identity) {
        headers.Authorization = `Bearer ${identity.token}`;
        if (origin === target.appOrigin) headers["X-Kova-Expected-Owner"] = identity.userId;
      }
      if (body) headers["Content-Type"] = "application/json";
      if (path.startsWith("/rest/v1/projects") && method === "POST")
        headers.Prefer = "return=representation";
      const response = await fetchImpl(new URL(path, origin), {
        method,
        redirect: "error",
        credentials: "omit",
        headers,
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(10_000),
      });
      return {
        status: response.status,
        ok: response.ok,
        totalCount: response.headers.get("x-total-count"),
        data: await boundedJson(response),
      };
    };
    const requireOk = (result, code) => {
      requireCondition(result.ok, code);
      return result.data;
    };

    receipt.phase = "absence-preflight";
    const version = requireOk(await call(target.appOrigin, "/api/version"), "version_unavailable");
    requireCondition(version?.sha === config.expectedSha, "deployed_sha_mismatch");
    const ready = requireOk(await call(target.appOrigin, "/api/readyz"), "readiness_unavailable");
    requireCondition(ready?.status === "ready", "production_not_ready");
    let complete = false;
    let expectedUserCount;
    const observedUserIds = new Set();
    for (let page = 1; page <= 20; page++) {
      const listing = await call(
        target.supabaseOrigin,
        `/auth/v1/admin/users?page=${page}&per_page=200`,
        { authority: "admin" },
      );
      const listed = requireOk(listing, "identity_absence_unverified");
      requireCondition(/^\d{1,8}$/u.test(listing.totalCount ?? ""), "identity_total_unverified");
      const total = Number(listing.totalCount);
      requireCondition(total <= 4000, "identity_listing_limit_reached");
      if (expectedUserCount === undefined) expectedUserCount = total;
      requireCondition(total === expectedUserCount, "identity_listing_changed");
      requireCondition(
        Array.isArray(listed?.users) && listed.users.length <= 200,
        "identity_absence_unverified",
      );
      for (const user of listed.users) {
        requireCondition(
          UUID.test(user?.id ?? "") && !observedUserIds.has(user.id),
          "identity_listing_ambiguous",
        );
        observedUserIds.add(user.id);
        requireCondition(
          user?.app_metadata?.kova_integration_scope !== target.accountScope &&
            !identities.some(
              (identity) =>
                identity.email === user?.email?.toLowerCase() || identity.userId === user.id,
            ),
          "dedicated_identities_already_exist",
        );
      }
      requireCondition(observedUserIds.size <= total, "identity_listing_ambiguous");
      if (observedUserIds.size === total) {
        complete = true;
        break;
      }
      requireCondition(listed.users.length === 200, "identity_listing_incomplete");
    }
    requireCondition(complete, "identity_listing_limit_reached");
    const fixtureQuery = new URLSearchParams({
      select: "id,owner_id,name",
      or: `(name.in.(${labels.map(projectNameFor).join(",")}),id.in.(${identities.map((identity) => identity.projectId).join(",")}))`,
      limit: "3",
    });
    const fixtures = requireOk(
      await call(target.supabaseOrigin, `/rest/v1/projects?${fixtureQuery}`, {
        authority: "admin",
      }),
      "fixture_absence_unverified",
    );
    requireCondition(
      Array.isArray(fixtures) && fixtures.length === 0,
      "dedicated_fixtures_already_exist",
    );
    await checkpoint();

    for (const identity of identities) {
      receipt.phase = `create-user-${identity.label}`;
      await checkpoint();
      receipt.mutationRequests.createUsers++;
      const user = requireOk(
        await call(target.supabaseOrigin, "/auth/v1/admin/users", {
          method: "POST",
          authority: "admin",
          body: {
            id: identity.userId,
            email: identity.email,
            email_confirm: true,
            role: "authenticated",
            app_metadata: {
              kova_integration_scope: target.accountScope,
              kova_integration_label: identity.label,
            },
          },
        }),
        "user_creation_failed",
      );
      requireCondition(user?.id === identity.userId, "user_creation_identity_unconfirmed");
      receipt.createdUsers.push({ label: identity.label, id: identity.userId });
      await checkpoint();
      assertDedicatedUser(user, identity);
    }

    for (const identity of identities) {
      receipt.phase = `generate-link-${identity.label}`;
      await checkpoint();
      receipt.mutationRequests.generateLinksWithoutDelivery++;
      const generated = requireOk(
        await call(target.supabaseOrigin, "/auth/v1/admin/generate_link", {
          method: "POST",
          authority: "admin",
          // Recovery fails if this new user disappeared. Magic-link generation
          // would instead create another account when its email is absent.
          body: { type: "recovery", email: identity.email },
        }),
        "session_link_generation_failed",
      );
      assertDedicatedUser(generated, identity);
      requireCondition(
        generated.verification_type === "recovery" &&
          typeof generated.hashed_token === "string" &&
          /^[A-Za-z0-9_-]{32,4096}$/u.test(generated.hashed_token),
        "generated_token_invalid",
      );
      receipt.phase = `verify-session-${identity.label}`;
      await checkpoint();
      receipt.mutationRequests.verifySessions++;
      const session = requireOk(
        await call(target.supabaseOrigin, "/auth/v1/verify", {
          method: "POST",
          body: { token_hash: generated.hashed_token, type: "recovery" },
        }),
        "session_verification_failed",
      );
      assertDedicatedUser(session?.user, identity);
      requireCondition(typeof session.access_token === "string", "session_verification_failed");
      identity.token = session.access_token;
    }

    // Construct this object explicitly: no service key, administrator allowlist,
    // database credential or inherited deployment environment reaches the reader.
    const verifierEnvironment = {
      KOVA_PRODUCTION_INTEGRATION_BASE_URL: target.appOrigin,
      SUPABASE_URL: target.supabaseOrigin,
      SUPABASE_PUBLISHABLE_KEY: config.publishableKey,
      KOVA_EXPECTED_SHA: config.expectedSha,
      ...Object.fromEntries(
        identities.flatMap((identity) => [
          [`KOVA_INTEGRATION_USER_${identity.label}_ID`, identity.userId],
          [`KOVA_INTEGRATION_USER_${identity.label}_PROJECT_ID`, identity.projectId],
          [`KOVA_INTEGRATION_USER_${identity.label}_ACCESS_TOKEN`, identity.token],
        ]),
      ),
    };
    try {
      productionIntegrationConfiguration(verifierEnvironment, now());
    } catch {
      throw new SetupFailure("fresh_restricted_sessions_required");
    }
    receipt.phase = "verify-new-identities";
    for (const identity of identities) {
      const user = requireOk(
        await call(target.supabaseOrigin, "/auth/v1/user", { identity }),
        "created_identity_rejected",
      );
      assertDedicatedUser(user, identity);
      const denial = await call(target.appOrigin, "/api/admin/developer-billing?page=-1", {
        identity,
      });
      requireCondition(
        administratorDenialMode(denial.status, denial.data) === config.administratorRestriction,
        "non_administrator_denial_required",
      );
    }
    await checkpoint();

    for (const identity of identities) {
      receipt.phase = `create-project-${identity.label}`;
      await checkpoint();
      receipt.mutationRequests.createOwnProjects++;
      const rows = requireOk(
        await call(target.supabaseOrigin, "/rest/v1/projects", {
          method: "POST",
          identity,
          body: {
            id: identity.projectId,
            owner_id: identity.userId,
            name: projectNameFor(identity.label),
          },
        }),
        "own_project_creation_failed",
      );
      requireCondition(
        Array.isArray(rows) && rows.length === 1 && rows[0]?.id === identity.projectId,
        "project_creation_identity_unconfirmed",
      );
      receipt.createdProjects.push({ label: identity.label, id: identity.projectId });
      await checkpoint();
      requireCondition(
        rows[0].owner_id === identity.userId && rows[0].name === projectNameFor(identity.label),
        "created_project_invalid",
      );
    }

    receipt.phase = "readonly-verification";
    receipt.verification = await runProductionIntegration({
      environment: verifierEnvironment,
      fetchImpl,
      now: now(),
    });
    requireCondition(receipt.verification.status === "passed", "readonly_verification_failed");
    receipt.status = "passed";
    receipt.phase = "complete";
    await checkpoint();
  } catch (error) {
    receipt.status = "failed";
    receipt.failureCategory = error instanceof SetupFailure ? error.message : "request_failed";
    // A timeout can leave an unconfirmed creation behind. Never retry, reuse,
    // update or delete it automatically. Preserve confirmed IDs for review.
    receipt.recovery =
      "Inspect this partial receipt and the reserved identities/fixture names before any further setup attempt.";
    if (typeof onReceipt === "function") {
      try {
        await checkpoint();
      } catch {
        receipt.failureCategory = "receipt_write_failed";
      }
    }
  }
  return receipt;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !["--dry-run", "--execute"].includes(args[0])) {
    console.error("Use exactly --dry-run or --execute.");
    process.exitCode = 2;
  } else if (args[0] === "--dry-run") {
    console.log(JSON.stringify(productionIntegrationSetupPlan(), null, 2));
  } else {
    let file;
    try {
      await mkdir("artifacts/release", { recursive: true });
      file = await open(receiptPath, "wx", 0o600);
      const receipt = await provisionProductionIntegrationOnce({
        onReceipt: async (value) => {
          await file.writeFile(`${JSON.stringify(value)}\n`, "utf8");
          await file.sync();
        },
      });
      console.log(JSON.stringify(receipt, null, 2));
      if (receipt.status !== "passed") process.exitCode = 1;
    } catch {
      console.error(
        "integration_setup_blocked: an exclusive writable receipt is required; no automatic retry is permitted.",
      );
      process.exitCode = 1;
    } finally {
      await file?.close();
    }
  }
}
