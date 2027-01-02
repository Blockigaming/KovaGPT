import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { executeLocalRlsMatrix } from "./rls-two-user.mjs";

const excludedServices = "studio,imgproxy,edge-runtime,logflare,vector,supavisor,mailpit";
const artifactDirectory = "artifacts/release";
const isolatedSchemaPath = `${artifactDirectory}/isolated-schema.sql`;
const withRls = process.argv.includes("--with-rls");
if (process.argv.slice(2).some((argument) => !["--dry-run", "--with-rls"].includes(argument)))
  throw new Error("isolated_database_argument_not_supported");

function cliEnvironment() {
  const environment = { ...process.env, SUPABASE_NON_INTERACTIVE: "1" };
  // This lifecycle never needs hosted credentials, even when a developer has
  // them exported in their shell. Local RLS credentials come from CLI status.
  for (const name of [
    "SUPABASE_ACCESS_TOKEN",
    "SUPABASE_DB_PASSWORD",
    "SUPABASE_DB_URL",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "SUPABASE_SECRET_KEY",
    "SUPABASE_PUBLISHABLE_KEY",
    "SUPABASE_ANON_KEY",
    "DATABASE_URL",
  ])
    delete environment[name];
  return environment;
}

class SupabaseCommandFailure extends Error {
  constructor(exitCode) {
    super("Local Supabase command failed");
    this.name = "SupabaseCommandFailure";
    this.exitCode = exitCode;
  }
}

const run = (args, allowFailure = false) => {
  const result = spawnSync("npx", ["supabase", ...args], {
    stdio: "inherit",
    env: cliEnvironment(),
  });

  if (result.error) throw result.error;

  const exitCode = Number.isInteger(result.status) ? result.status : 1;
  if (exitCode !== 0 && !allowFailure) {
    throw new SupabaseCommandFailure(exitCode);
  }
  return exitCode === 0;
};

function localStatus() {
  const result = spawnSync("npx", ["supabase", "status", "-o", "json"], {
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
    maxBuffer: 1024 * 1024,
    env: cliEnvironment(),
  });
  if (result.error || result.status !== 0) throw new Error("isolated_database_status_failed");
  try {
    return JSON.parse(result.stdout);
  } catch {
    // A parse error can include an excerpt of stdout, which contains credentials.
    throw new Error("isolated_database_status_invalid");
  }
}

if (process.argv.includes("--dry-run")) {
  console.log(
    "Isolated database contract: create artifacts/release -> supabase start -> db reset -> migration list -> db dump -> stop. No remote database is used.",
  );
  if (withRls) console.log("The local-only two-user RLS mutation matrix runs before stop.");
} else {
  mkdirSync(artifactDirectory, { recursive: true });

  let started = false;
  let failure = null;
  let rlsReport = null;
  let cleanup = "not-run";

  try {
    started = run(["start", "-x", excludedServices]);
    run(["db", "reset", "--local"]);
    run(["migration", "list", "--local"]);
    run(["db", "dump", "--local", "--schema", "public", "-f", isolatedSchemaPath]);
    if (withRls) {
      rlsReport = await executeLocalRlsMatrix({
        matrix: JSON.parse(readFileSync("release-rls-matrix.json", "utf8")),
        databaseContract: JSON.parse(readFileSync("database-contract.json", "utf8")),
        status: localStatus(),
      });
      console.log("Local two-user RLS matrix passed; isolated stack cleanup is still required.");
    }
  } catch (error) {
    failure = error;
  } finally {
    if (started) {
      try {
        const stopped = run(["stop", "--no-backup"], true);
        cleanup = stopped ? "stopped-and-volumes-removed" : "failed";
        if (!stopped && !failure) failure = new SupabaseCommandFailure(1);
      } catch (stopError) {
        cleanup = "failed";
        if (!failure) {
          failure = stopError;
        } else {
          console.error("Local Supabase cleanup also failed after an earlier command failure.");
        }
      }
    }
  }

  if (withRls) {
    const report = {
      schemaVersion: 1,
      ...rlsReport,
      target: "local-loopback",
      hostedProjectUsed: false,
      result: !failure && rlsReport ? "PASS" : "FAIL",
      matrix: rlsReport ? "passed" : "not-passed",
      cleanup,
      finishedAt: new Date().toISOString(),
    };
    writeFileSync(`${artifactDirectory}/isolated-rls.json`, `${JSON.stringify(report, null, 2)}\n`);
  }

  if (failure) {
    if (failure instanceof SupabaseCommandFailure) {
      process.exitCode = failure.exitCode;
    } else {
      throw failure;
    }
  }
}
