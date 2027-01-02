import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
const migrationWrapper = readFileSync("scripts/release/supabase-db-push.mjs", "utf8");
const stagingWorkflow = readFileSync(".github/workflows/staging-rehearsal.yml", "utf8");
const releaseRunbook = readFileSync("docs/RELEASE_RUNBOOK.md", "utf8");
const oauthDiscoveryRoute = readFileSync(
  "src/routes/[.well-known]/oauth-protected-resource.ts",
  "utf8",
);
const oauthConsent = readFileSync("src/routes/oauth.consent.tsx", "utf8");

test("remote migrations explicitly link the requested Supabase project before pushing", () => {
  assert.equal(packageJson.scripts["db:migrate"], "node scripts/release/supabase-db-push.mjs");
  assert.match(migrationWrapper, /SUPABASE_PROJECT_REF/);
  assert.match(migrationWrapper, /SUPABASE_ACCESS_TOKEN/);
  assert.match(migrationWrapper, /SUPABASE_DB_PASSWORD/);

  const link = migrationWrapper.indexOf('runSupabase(["link", "--project-ref", projectRef]);');
  const push = migrationWrapper.indexOf(
    'runSupabase(["db", "push", "--linked", ...forwardedArgs]);',
  );
  assert.ok(link >= 0 && push > link);
  assert.match(migrationWrapper, /argument === "--local"/);
  assert.match(migrationWrapper, /argument\.startsWith\("--local="\)/);
  assert.match(migrationWrapper, /argument === "--include-seed"/);
  assert.match(migrationWrapper, /argument\.startsWith\("--include-seed="\)/);
  assert.match(migrationWrapper, /argument\.startsWith\("--db-url="\)/);
  assert.match(migrationWrapper, /argument === "--workdir"/);
  assert.match(migrationWrapper, /argument\.startsWith\("--workdir="\)/);
});

test("remote migrations use the package-local Supabase CLI entrypoint", () => {
  assert.match(migrationWrapper, /node_modules", "supabase", "dist", "supabase\.js"/);
  assert.match(migrationWrapper, /spawnSync\(process\.execPath, \[entrypoint, \.\.\.args\]/);
  assert.doesNotMatch(migrationWrapper, /supabase\.cmd/);
  assert.doesNotMatch(migrationWrapper, /npx/);
});

test("unreconciled production project rejects write commands before linking", () => {
  for (const args of [
    [],
    ["--include-all"],
    ["--dry-run", "--dry-run=false"],
    ["--include-all", "--dry-run", "--dry-run=false"],
  ]) {
    const run = spawnSync(process.execPath, ["scripts/release/supabase-db-push.mjs", ...args], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: {
        ...process.env,
        CI: "",
        SUPABASE_PROJECT_REF: "mfbycmbjygcfkrsuepxf",
        SUPABASE_ACCESS_TOKEN: "",
        SUPABASE_DB_PASSWORD: "",
      },
    });
    assert.equal(run.status, 2);
    assert.match(
      run.stderr,
      /production_history_requires_accepted_scheduled_proofs_and_107_plus_4_plan/u,
    );
    assert.doesNotMatch(run.stdout, /Linking the Supabase CLI/u);
  }
});

test("authenticated mutation smoke rejects production data behind a staging hostname before parsing tokens", () => {
  for (const hostnameOverride of ["", "1"]) {
    const run = spawnSync(process.execPath, ["scripts/release/authenticated-smoke.mjs"], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: {
        ...process.env,
        KOVA_STAGING_BASE_URL: "https://staging.example.invalid",
        KOVA_STAGING_ALLOWED_HOST: "staging.example.invalid",
        KOVA_STAGING_DISPOSABLE: "1",
        KOVA_ALLOW_PRODUCTION_SMOKE: hostnameOverride,
        KOVA_STAGING_ACCESS_TOKEN: "not-a-token",
        KOVA_STAGING_SECONDARY_TOKEN: "not-a-token",
        SUPABASE_URL: "https://mfbycmbjygcfkrsuepxf.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_public_test_placeholder",
      },
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /rls_rehearsal_production_target_prohibited/u);
    assert.doesNotMatch(run.stderr, /SyntaxError|Staging readiness failed/u);
  }
});

test("production preview forwards only the exact all-version dry-run to a local CLI stub", () => {
  const temporary = mkdtempSync(join(tmpdir(), "kova-preview-cli-"));
  try {
    const stub = join(temporary, "node_modules/supabase/dist/supabase.js");
    mkdirSync(dirname(stub), { recursive: true });
    writeFileSync(stub, 'process.stdout.write(JSON.stringify(process.argv.slice(2)) + "\\n");\n');
    const run = spawnSync(
      process.execPath,
      [resolve("scripts/release/supabase-db-push.mjs"), "--include-all", "--dry-run"],
      {
        cwd: temporary,
        encoding: "utf8",
        env: {
          ...process.env,
          CI: "",
          SUPABASE_PROJECT_REF: "mfbycmbjygcfkrsuepxf",
          SUPABASE_ACCESS_TOKEN: "",
          SUPABASE_DB_PASSWORD: "",
        },
      },
    );
    assert.equal(run.status, 0, run.stderr);
    const calls = run.stdout.split("\n").filter((line) => line.startsWith("["));
    assert.deepEqual(
      calls.map((line) => JSON.parse(line)),
      [
        ["link", "--project-ref", "mfbycmbjygcfkrsuepxf"],
        ["db", "push", "--linked", "--include-all", "--dry-run"],
      ],
    );
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
});

test("the release runbook documents every guarded remote migration input", () => {
  assert.match(releaseRunbook, /SUPABASE_PROJECT_REF/);
  assert.match(releaseRunbook, /SUPABASE_ACCESS_TOKEN/);
  assert.match(releaseRunbook, /SUPABASE_DB_PASSWORD/);
  assert.match(releaseRunbook, /SUPABASE_PROJECT_REF=<exact-project-ref> npm run db:migrate/);
});

test("staging builds receive and validate staging browser credentials before Vite runs", () => {
  const start = stagingWorkflow.indexOf("- name: Validate and build staging artifact");
  const end = stagingWorkflow.indexOf("- run: npm run test:unit", start);
  assert.ok(start >= 0 && end > start);
  const buildStep = stagingWorkflow.slice(start, end);

  assert.match(buildStep, /VITE_SUPABASE_URL: "\$\{\{ secrets\.STAGING_SUPABASE_URL \}\}"/);
  assert.match(
    buildStep,
    /VITE_SUPABASE_PUBLISHABLE_KEY: "\$\{\{ secrets\.STAGING_SUPABASE_PUBLISHABLE_KEY \}\}"/,
  );
  assert.match(buildStep, /export VITE_SUPABASE_PROJECT_ID="\$\{BASH_REMATCH\[1\]\}"/);
  const validation = buildStep.indexOf("node scripts/validate-public-build-env.mjs");
  const build = buildStep.indexOf("npm run build");
  assert.ok(validation >= 0 && build > validation);
});

test("OAuth discovery uses the configured issuer and stays unavailable until explicitly enabled", () => {
  assert.match(oauthDiscoveryRoute, /mcpOAuthMetadata\(true\)/);
  const runtime = readFileSync("src/lib/pricing/mcp-oauth.server.ts", "utf8");
  assert.match(runtime, /KOVA_MCP_ISSUER/);
  assert.match(runtime, /KOVA_MCP_OAUTH_ENABLED/);
  assert.match(runtime, /external_connection_unavailable/);
  assert.match(runtime, /"Cache-Control": "no-store"/);
  assert.doesNotMatch(oauthDiscoveryRoute, /resolveBackendUrl/);
});

test("OAuth consent is Kova-owned and no checked-in Lovable MCP manifest is required", () => {
  assert.match(oauthConsent, /createFileRoute\("\/oauth\/consent"\)/);
  assert.match(oauthConsent, /getAuthorizationDetails/);
  assert.match(oauthConsent, /approveAuthorization/);
  assert.match(oauthConsent, /denyAuthorization/);
  assert.doesNotMatch(oauthConsent, /lovable\.dev|lovable\.app|LOVABLE_API_KEY/iu);
});
