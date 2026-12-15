import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { dirname } from "node:path";

export const PRODUCTION = Object.freeze({
  subscription: "ab732127-11c3-46a7-a1cb-6ee8d86594f4",
  tenant: "18a67414-b56e-4b79-8dc8-435494fcc9be",
  group: "rg-kovagpt-prod",
  app: "kovagpt-prod-web",
  container: "web",
  origin: "https://kovagpt.com",
  fqdn: "kovagpt-prod-web.purpleglacier-b10c3746.eastus.azurecontainerapps.io",
  project: "mfbycmbjygcfkrsuepxf",
  backend: "https://mfbycmbjygcfkrsuepxf.supabase.co",
  serviceSecret: "supabase-service-role-key",
});
export const BASELINE = Object.freeze({
  sha: "c46676ce1ed6040c1ee87c1fab6808b9e0681fa7",
  revision: "kovagpt-prod-web--release-c46676ce1ed6",
  image:
    "ghcr.io/blockigaming/kovagpt-web@sha256:1f3298e2c3d2058f049b23d3697ad7b5a616379e93124aaa24175c962d0dc856",
});
export const APP_ID = `/subscriptions/${PRODUCTION.subscription}/resourceGroups/${PRODUCTION.group}/providers/Microsoft.App/containerApps/${PRODUCTION.app}`;
export const SELECT_APP = [
  "--subscription",
  PRODUCTION.subscription,
  "--resource-group",
  PRODUCTION.group,
  "--name",
  PRODUCTION.app,
];
export const AZURE_PRIVATE_ENV = Object.freeze({
  AZURE_LOGGING_ENABLE_LOG_FILE: "false",
  AZURE_CORE_COLLECT_TELEMETRY: "false",
  AZURE_CORE_ONLY_SHOW_ERRORS: "true",
  AZURE_CORE_NO_COLOR: "true",
  AZURE_LOG_LEVEL: "error",
  AZURE_EXTENSION_USE_DYNAMIC_INSTALL: "no",
});
const SHA = /^[a-f0-9]{40}$/u;
const IMAGE = /^ghcr\.io\/blockigaming\/kovagpt-web@sha256:[a-f0-9]{64}$/u;
const MAX_BYTES = 2 * 1024 * 1024;
export class OperatorFailure extends Error {}
export function requireCondition(condition, code) {
  if (!condition) throw new OperatorFailure(code);
}
export function safeFailure(error) {
  return error instanceof OperatorFailure && /^[a-z][a-z0-9_]{0,79}$/u.test(error.message)
    ? error.message
    : "operator_failed";
}
export function validateRelease(value, { candidate = false } = {}) {
  requireCondition(
    value && SHA.test(value.sha ?? "") && !/^([a-f0-9])\1{39}$/u.test(value.sha),
    "reviewed_release_sha_required",
  );
  requireCondition(
    IMAGE.test(value.image ?? "") && !/@sha256:([a-f0-9])\1{63}$/u.test(value.image),
    "reviewed_immutable_image_required",
  );
  requireCondition(
    value.revision === `${PRODUCTION.app}--release-${value.sha.slice(0, 12)}`,
    "reviewed_exact_revision_required",
  );
  if (candidate)
    requireCondition(
      value.sha !== BASELINE.sha && value.image !== BASELINE.image,
      "new_release_required",
    );
  return { sha: value.sha, revision: value.revision, image: value.image };
}

export function createAzureConsoleRunner({
  spawnImpl = spawn,
  terminal = process.stdin,
  signals = process,
} = {}) {
  return (args, options) =>
    new Promise((resolve, reject) => {
      requireCondition(
        terminal.isTTY && typeof terminal.setRawMode === "function",
        "azure_exec_terminal_required",
      );
      const wasRaw = terminal.isRaw === true;
      // Capture Node's original terminal mode before Azure CLI sets cbreak mode.
      terminal.setRawMode(true);
      terminal.setRawMode(wasRaw);
      let child;
      let timer;
      let settled = false;
      let bytes = 0;
      let output = "";
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signals.removeListener("SIGINT", interrupt);
        signals.removeListener("SIGTERM", interrupt);
        try {
          terminal.setRawMode(wasRaw);
        } catch {
          error = true;
        }
        if (error) reject(new OperatorFailure("azure_exec_failed"));
        else resolve(output);
      };
      const interrupt = () => {
        child?.kill("SIGKILL");
        finish(true);
      };
      try {
        signals.once("SIGINT", interrupt);
        signals.once("SIGTERM", interrupt);
        child = spawnImpl("az", args, {
          env: options.env,
          stdio: ["inherit", "pipe", "pipe"],
          windowsHide: true,
        });
        child.stdout.setEncoding("utf8");
        child.stderr.setEncoding("utf8");
        const consume = (chunk, stdout) => {
          bytes += Buffer.byteLength(chunk);
          if (bytes > MAX_BYTES) {
            child.kill("SIGKILL");
            finish(true);
            return;
          }
          if (stdout) output += chunk;
        };
        child.stdout.on("data", (chunk) => consume(chunk, true));
        child.stderr.on("data", (chunk) => consume(chunk, false));
        child.on("error", () => finish(true));
        child.on("close", (code, signal) => finish(code !== 0 || signal !== null));
        timer = setTimeout(() => {
          child.kill("SIGKILL");
          finish(true);
        }, options.timeout);
      } catch {
        finish(true);
      }
    });
}

// Never inherit Azure diagnostic logging settings or expose captured CLI output.
export function createAzureCli({
  execute = execFile,
  executeConsole = createAzureConsoleRunner(),
  environment = process.env,
} = {}) {
  return (args, { raw = false, timeoutMs = raw ? 45_000 : 30_000 } = {}) => {
    requireCondition(
      Number.isInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 120_000,
      "azure_timeout_invalid",
    );
    const argv = [...args, "--only-show-errors", ...(raw ? [] : ["--output", "json"])];
    const env = { ...environment, ...AZURE_PRIVATE_ENV };
    if (raw) {
      requireCondition(
        args[0] === "containerapp" && args[1] === "exec",
        "azure_console_operation_invalid",
      );
      return executeConsole(argv, { env, timeout: timeoutMs });
    }
    return new Promise((resolve, reject) => {
      execute(
        "az",
        argv,
        {
          encoding: "utf8",
          timeout: timeoutMs,
          killSignal: "SIGKILL",
          maxBuffer: MAX_BYTES,
          windowsHide: true,
          env,
        },
        (error, stdout) => {
          if (error) return reject(new OperatorFailure("azure_operation_failed"));
          if (typeof stdout !== "string" || Buffer.byteLength(stdout) > MAX_BYTES)
            return reject(new OperatorFailure("azure_response_invalid"));
          try {
            resolve(stdout.trim() ? JSON.parse(stdout) : null);
          } catch {
            reject(new OperatorFailure("azure_response_invalid"));
          }
        },
      );
    });
  };
}

export async function readSnapshot(az, revision) {
  // Complete app metadata stays private in memory. Receipts contain only hashes
  // and the fixed release identifiers, never the environment or secret records.
  const [account, cloud, app, selected] = await Promise.all([
    az(["account", "show"]),
    az(["cloud", "show"]),
    az(["containerapp", "show", ...SELECT_APP]),
    az(["containerapp", "revision", "show", ...SELECT_APP, "--revision", revision]),
  ]);
  return { account, cloud, app, revision: selected };
}

export function validateContext(snapshot, { requireRunning = true } = {}) {
  const { account, cloud, app } = snapshot;
  requireCondition(
    account?.id === PRODUCTION.subscription &&
      account.tenantId === PRODUCTION.tenant &&
      account.state === "Enabled" &&
      account.environmentName === "AzureCloud" &&
      cloud?.name === "AzureCloud" &&
      cloud.endpoints?.resourceManager === "https://management.azure.com/",
    "azure_account_or_cloud_mismatch",
  );
  requireCondition(
    app?.id?.toLowerCase() === APP_ID.toLowerCase() &&
      app.name === PRODUCTION.app &&
      app.type?.toLowerCase() === "microsoft.app/containerapps" &&
      (!requireRunning || app.properties?.runningStatus === "Running") &&
      app.properties?.provisioningState === "Succeeded",
    "production_app_identity_mismatch",
  );
  const config = app.properties.configuration;
  const ingress = config?.ingress;
  requireCondition(
    config?.activeRevisionsMode === "Multiple" &&
      ingress?.external === true &&
      ingress.allowInsecure === false &&
      ingress.targetPort === 3000 &&
      ingress.fqdn === PRODUCTION.fqdn &&
      (!ingress.additionalPortMappings || ingress.additionalPortMappings.length === 0),
    "production_ingress_changed",
  );
  const canonical = ingress.customDomains?.filter((entry) => entry.name === "kovagpt.com");
  requireCondition(
    canonical?.length === 1 &&
      canonical[0].bindingType === "SniEnabled" &&
      typeof canonical[0].certificateId === "string" &&
      canonical[0].certificateId.startsWith(`/subscriptions/${PRODUCTION.subscription}/`),
    "canonical_domain_binding_unverified",
  );
}

export function oneContainer(template) {
  requireCondition(
    Array.isArray(template?.containers) &&
      template.containers.length === 1 &&
      template.containers[0]?.name === PRODUCTION.container,
    "single_web_container_required",
  );
  return template.containers[0];
}
export function singleEnvironment(container, name) {
  const matches = container.env?.filter((entry) => entry?.name === name) ?? [];
  requireCondition(matches.length <= 1, "duplicate_environment_binding");
  return matches[0] ?? null;
}
function fixedEnvironment(container, name, expected) {
  const entry = singleEnvironment(container, name);
  requireCondition(entry?.value === expected && !entry.secretRef, "live_origin_binding_changed");
}
export function validateOrigin(template) {
  const container = oneContainer(template);
  fixedEnvironment(container, "AZURE_ENVIRONMENT", "production");
  fixedEnvironment(container, "KOVA_PRODUCTION_ORIGIN_MODE", "azure-direct");
  fixedEnvironment(container, "KOVA_AZURE_PUBLIC_ORIGIN", `https://${PRODUCTION.fqdn}`);
  fixedEnvironment(container, "KOVA_AZURE_CUSTOM_PUBLIC_ORIGIN", PRODUCTION.origin);
  return container;
}
export function validateTraffic(app, revision) {
  const traffic = app.properties?.configuration?.ingress?.traffic;
  requireCondition(
    Array.isArray(traffic) &&
      traffic.length > 0 &&
      traffic.every(
        (entry) =>
          typeof entry.revisionName === "string" &&
          entry.latestRevision !== true &&
          Number.isInteger(entry.weight) &&
          entry.weight >= 0 &&
          entry.weight <= 100 &&
          (entry.weight === 0 || entry.revisionName === revision),
      ) &&
      new Set(traffic.map((entry) => entry.revisionName)).size === traffic.length &&
      traffic.filter((entry) => entry.weight === 100 && entry.revisionName === revision).length ===
        1 &&
      traffic.reduce((sum, entry) => sum + entry.weight, 0) === 100,
    "explicit_single_revision_traffic_required",
  );
}
export function validateRevision(revision, release, { healthy = true } = {}) {
  requireCondition(
    revision?.name === release.revision &&
      revision.id?.toLowerCase() === `${APP_ID}/revisions/${release.revision}`.toLowerCase() &&
      oneContainer(revision.properties?.template).image === release.image,
    "revision_identity_or_image_mismatch",
  );
  validateOrigin(revision.properties.template);
  if (healthy)
    requireCondition(
      revision.properties.active === true &&
        revision.properties.healthState === "Healthy" &&
        revision.properties.runningState === "Running" &&
        revision.properties.provisioningState === "Provisioned",
      "revision_not_healthy",
    );
}
export function validateServing(snapshot, release) {
  validateContext(snapshot);
  validateRevision(snapshot.revision, release);
  validateTraffic(snapshot.app, release.revision);
  const properties = snapshot.app.properties;
  requireCondition(
    properties.latestRevisionName === release.revision &&
      properties.latestReadyRevisionName === release.revision &&
      validateOrigin(properties.template).image === release.image,
    "latest_live_revision_mismatch",
  );
}
function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sorted(value[key])]),
    );
  return value;
}
export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}
export function configurationFingerprint(app) {
  const configuration = structuredClone(app.properties.configuration);
  delete configuration.ingress.traffic;
  // Azure does not expose secret values in ordinary metadata. Hash only their
  // reference metadata even if an unexpected CLI version includes a value.
  configuration.secrets = (configuration.secrets ?? []).map(({ name, keyVaultUrl, identity }) => ({
    name,
    keyVaultUrl,
    identity,
  }));
  const template = structuredClone(app.properties.template);
  delete template.revisionSuffix;
  delete oneContainer(template).image;
  return sha256(
    JSON.stringify(
      sorted({
        id: app.id,
        location: app.location,
        identity: app.identity,
        configuration,
        template,
      }),
    ),
  );
}

export async function boundedJson(response, maximum = 65536) {
  requireCondition(response?.status === 200, "public_probe_status_invalid");
  requireCondition(
    /^application\/json(?:\s*;|$)/iu.test(response.headers.get("content-type") ?? ""),
    "public_probe_content_invalid",
  );
  const reader = response.body?.getReader();
  requireCondition(reader, "public_probe_body_missing");
  const parts = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      requireCondition(length <= maximum, "public_probe_body_too_large");
      parts.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString("utf8"));
  } catch {
    throw new OperatorFailure("public_probe_json_invalid");
  }
}
export async function verifyPublicRelease(release, fetchImpl = fetch) {
  const data = [];
  for (const path of ["/api/version", "/api/health", "/api/readyz"])
    data.push(
      await boundedJson(
        await fetchImpl(`${PRODUCTION.origin}${path}`, {
          method: "GET",
          redirect: "error",
          credentials: "omit",
          cache: "no-store",
          headers: { Accept: "application/json", "Cache-Control": "no-cache" },
          signal: AbortSignal.timeout(10000),
        }),
      ),
    );
  requireCondition(
    data[0]?.sha === release.sha &&
      data[1]?.build === release.sha &&
      data[1]?.status === "ok" &&
      data[2]?.status === "ready",
    "public_release_identity_or_readiness_failed",
  );
}

export async function fileAbsent(path) {
  try {
    await lstat(path);
  } catch (error) {
    if (error?.code === "ENOENT") return;
    throw new OperatorFailure("receipt_inspection_failed");
  }
  throw new OperatorFailure("prior_receipt_blocks_writes");
}
export async function createJournal(path) {
  let handle;
  try {
    handle = await open(path, "wx", 0o600);
    // Persist the directory entry as well as each later intent. If this cannot
    // be guaranteed, the existing empty receipt still blocks another attempt.
    const directory = await open(dirname(path), constants.O_RDONLY | constants.O_DIRECTORY);
    try {
      await directory.sync();
    } finally {
      await directory.close();
    }
  } catch {
    await handle?.close().catch(() => {});
    throw new OperatorFailure("exclusive_receipt_required");
  }
  return journalHandle(handle, path);
}
function validJournalStat(info) {
  requireCondition(
    info.isFile() &&
      info.nlink === 1 &&
      (info.mode & 0o077) === 0 &&
      info.size <= MAX_BYTES &&
      (typeof process.getuid !== "function" || info.uid === process.getuid()),
    "receipt_invalid",
  );
}
function journalHandle(handle, path) {
  return {
    async append(value) {
      try {
        const actual = await handle.stat();
        validJournalStat(actual);
        const named = await lstat(path);
        requireCondition(
          named.isFile() && named.dev === actual.dev && named.ino === actual.ino,
          "receipt_path_changed",
        );
        await handle.writeFile(`${JSON.stringify(value)}\n`, "utf8");
        await handle.sync();
      } catch {
        throw new OperatorFailure("receipt_write_failed");
      }
    },
    async close() {
      await handle.close();
    },
  };
}
export async function readJournal(path) {
  const journal = await openExistingJournal(path);
  try {
    return journal.records;
  } finally {
    await journal.close();
  }
}
export async function openExistingJournal(path) {
  let handle;
  try {
    handle = await open(path, constants.O_RDWR | constants.O_APPEND | constants.O_NOFOLLOW);
    validJournalStat(await handle.stat());
    const raw = await handle.readFile("utf8");
    requireCondition(raw.endsWith("\n") && raw.trim().length > 0, "receipt_invalid");
    const records = raw
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line));
    return { ...journalHandle(handle, path), records };
  } catch (error) {
    await handle?.close().catch(() => {});
    if (error instanceof OperatorFailure) throw error;
    throw new OperatorFailure("receipt_invalid");
  }
}
