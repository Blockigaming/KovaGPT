import {
  BASELINE,
  PRODUCTION,
  SELECT_APP,
  configurationFingerprint,
  createAzureCli,
  readSnapshot,
  requireCondition,
  safeFailure,
  sha256,
  validateContext,
  validateRelease,
  validateRevision,
} from "./reviewed-release-guards.mjs";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const PREFIX = "KOVA_REVIEWED_REVISION_PROBE=";
export const MAX_PROBE_QUERY_BYTES = 1900;

export function revisionProbeProgram(release, replica) {
  validateRelease(release);
  requireCondition(
    typeof replica === "string" &&
      replica.startsWith(`${release.revision}-`) &&
      /^[a-z0-9-]{1,160}$/u.test(replica),
    "exact_candidate_replica_required",
  );
  const binding = JSON.stringify({
    app: PRODUCTION.app,
    revision: release.revision,
    replica,
    sha: release.sha,
  });
  // This command is run only inside the exact authenticated Azure exec target.
  // The loopback transport mirrors the canonical authority/protocol supplied by
  // ACA. No forwarded header is sent to any public origin, and no configuration
  // is changed. Only the three nonsecret platform identity fields are read.
  const code = `
const http = require("node:http");
const binding = ${binding};
const fail = () => { throw new Error("probe_rejected"); };
const get = path => new Promise((resolve, reject) => {
  const request = http.get({
    hostname: "127.0.0.1", port: 3000, path,
    headers: { Host: "kovagpt.com", "X-Forwarded-Proto": "https", Accept: "application/json" }
  }, response => {
    if (response.statusCode !== 200 || !/^application\\/json(?:\\s*;|$)/i.test(response.headers["content-type"] || "")) {
      response.destroy(); reject(new Error("probe_rejected")); return;
    }
    const chunks = []; let bytes = 0;
    response.on("data", chunk => {
      bytes += chunk.length;
      if (bytes > 65536) response.destroy(new Error("probe_rejected")); else chunks.push(chunk);
    });
    response.on("error", reject);
    response.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks))); } catch { reject(new Error("probe_rejected")); } });
  });
  request.setTimeout(8000, () => request.destroy(new Error("probe_rejected")));
  request.on("error", reject);
});
(async () => {
  if (process.env.CONTAINER_APP_NAME !== binding.app ||
      process.env.CONTAINER_APP_REVISION !== binding.revision ||
      process.env.CONTAINER_APP_REPLICA_NAME !== binding.replica) fail();
  const version = await get("/api/version");
  const health = await get("/api/health");
  const ready = await get("/api/readyz");
  if (version.sha !== binding.sha || health.build !== binding.sha || health.status !== "ok" || ready.status !== "ready") fail();
  process.stdout.write(${JSON.stringify(PREFIX)} + JSON.stringify({ schemaVersion: 1, status: "passed", sourceSha: binding.sha, platformIdentity: "matched", health: "ok", readiness: "ready" }) + "\\n");
})().catch(() => {
  process.stdout.write(${JSON.stringify(PREFIX)} + JSON.stringify({ schemaVersion: 1, status: "blocked", failureCategory: "runtime_probe_rejected" }) + "\\n");
  process.exitCode = 1;
});
`;
  return code;
}

export function revisionProbeCommand(release, replica) {
  const code = revisionProbeProgram(release, replica);
  const encoded = gzipSync(Buffer.from(code, "utf8"), { level: 9 }).toString("base64url");
  // Compress only the public, reviewed program. Verify its exact UTF-8 bytes
  // before evaluation; the inner runtime proof is unchanged.
  const bootstrap = `(p=>{if(require('node:crypto').createHash('sha256').update(p).digest('hex')!=='${sha256(code)}')throw(Error('probe_integrity_failed'));eval(p.toString('utf8'))})(require('node:zlib').gunzipSync(Buffer.from('${encoded}','base64url')));`;
  // The observed ACA startup path retains single quotes and removes double
  // quotes. Keep JS literals single-quoted within one whitespace-free argument.
  requireCondition(!/\s/u.test(bootstrap), "runtime_probe_bootstrap_whitespace");
  requireCondition(!bootstrap.includes('"'), "runtime_probe_bootstrap_double_quote");
  const command = `node -e ${bootstrap}`;
  // Mirror urllib.parse.quote_plus, including punctuation encodeURIComponent
  // leaves unescaped. Count the complete query with margin below 2,048 bytes.
  const query = `command=${encodeURIComponent(command)
    .replace(/[!'()*]/gu, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)
    .replaceAll("%20", "+")}`;
  requireCondition(
    Buffer.byteLength(query, "utf8") <= MAX_PROBE_QUERY_BYTES,
    "runtime_probe_query_budget_exceeded",
  );
  return command;
}

export function parseRevisionProbe(output, release) {
  requireCondition(
    typeof output === "string" && output.length <= 1024 * 1024,
    "runtime_probe_output_invalid",
  );
  const lines = output
    .replace(/\x1b\[[0-9;]*[A-Za-z]/gu, "")
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.startsWith(PREFIX));
  requireCondition(lines.length === 1, "runtime_probe_output_invalid");
  let result;
  try {
    result = JSON.parse(lines[0].slice(PREFIX.length));
  } catch {
    /* rejected below */
  }
  requireCondition(
    result?.schemaVersion === 1 &&
      result.status === "passed" &&
      result.sourceSha === release.sha &&
      result.platformIdentity === "matched" &&
      result.health === "ok" &&
      result.readiness === "ready",
    "runtime_probe_identity_or_readiness_failed",
  );
  return { sourceSha: release.sha, health: "ok", readiness: "ready", platformIdentity: "matched" };
}

export async function probeExactRevision(az, release) {
  validateRelease(release);
  const before = await readSnapshot(az, release.revision);
  validateContext(before, { requireRunning: false });
  validateRevision(before.revision, release);
  const replicas = await az([
    "containerapp",
    "replica",
    "list",
    ...SELECT_APP,
    "--revision",
    release.revision,
    "--query",
    "[].{name:name,containers:properties.containers[].name}",
  ]);
  requireCondition(
    Array.isArray(replicas) &&
      replicas.length > 0 &&
      replicas.length <= 4 &&
      replicas.every(
        (entry) =>
          typeof entry.name === "string" &&
          entry.name.startsWith(`${release.revision}-`) &&
          /^[a-z0-9-]{1,160}$/u.test(entry.name) &&
          Array.isArray(entry.containers) &&
          entry.containers.length === 1 &&
          entry.containers[0] === PRODUCTION.container,
      ),
    "candidate_replica_inventory_invalid",
  );
  const replica = replicas.map((entry) => entry.name).sort()[0];
  const output = await az(
    [
      "containerapp",
      "exec",
      ...SELECT_APP,
      "--revision",
      release.revision,
      "--replica",
      replica,
      "--container",
      PRODUCTION.container,
      "--command",
      revisionProbeCommand(release, replica),
    ],
    { raw: true },
  );
  const result = parseRevisionProbe(output, release);
  const after = await readSnapshot(az, release.revision);
  validateContext(after, { requireRunning: false });
  validateRevision(after.revision, release);
  requireCondition(
    configurationFingerprint(after.app) === configurationFingerprint(before.app),
    "configuration_changed_during_runtime_probe",
  );
  return { ...result, revision: release.revision, replica };
}

// A separate, read-only proof of the installed CLI/TTY adapter is required
// before a create command. This entry point cannot select or mutate any target.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    requireCondition(
      process.argv.length === 3 && process.argv[2] === "--baseline",
      "baseline_probe_flag_required",
    );
    console.log(
      JSON.stringify({
        status: "passed",
        ...(await probeExactRevision(createAzureCli(), BASELINE)),
      }),
    );
  } catch (error) {
    console.log(JSON.stringify({ status: "blocked", failureCategory: safeFailure(error) }));
    process.exitCode = 1;
  }
}
