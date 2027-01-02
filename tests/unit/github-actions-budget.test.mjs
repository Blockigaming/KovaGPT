import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { load } from "js-yaml";

const read = (path) => readFile(path, "utf8");

test("staging, Apple and recovery checks give each PR its own queue", async () => {
  const groups = new Set();
  for (const [name, prefix] of [
    ["build-ghcr-staging-candidate", "ghcr-staging-candidate"],
    ["apple-credentials", "apple-credentials"],
    ["smoke-synthetic-recovery-native", "synthetic-recovery-native"],
  ]) {
    const workflow = load(await read(`.github/workflows/${name}.yml`));
    assert.deepEqual(Object.keys(workflow.on), ["pull_request"]);
    const isBuild = name === "build-ghcr-staging-candidate";
    if (isBuild) {
      assert.equal(workflow.concurrency, undefined);
      assert.deepEqual(workflow.on.pull_request.types, ["labeled"]);
      assert.match(workflow.jobs.build.if, /github\.event\.label\.name == 'build-staging-image'/u);
      assert.match(workflow.jobs.build.if, /head\.repo\.full_name == github\.repository/u);
      assert.equal(workflow.jobs.build.environment, "staging");
    }
    const rule = isBuild ? workflow.jobs.build.concurrency : workflow.concurrency;
    assert.deepEqual(rule, {
      group: prefix + "-${{ github.event.pull_request.number }}",
      "cancel-in-progress": isBuild ? true : "${{ github.event_name == 'pull_request' }}",
    });
    for (const number of [830, 832, 853]) {
      const key = rule.group.replace("${{ github.event.pull_request.number }}", String(number));
      assert.ok(!groups.has(key), `unexpected shared job group ${key}`);
      groups.add(key);
    }
  }
});

test("both CI images use separate caches and still run the local container checks", async () => {
  const workflow = load(await read(".github/workflows/azure-container-ci.yml"));
  const steps = workflow.jobs.validate.steps;
  const source = steps.find((step) => step.id === "container-source");
  assert.match(source.run, /git rev-parse HEAD/u);
  assert.ok(source.run.includes("git rev-parse 'HEAD^{tree}'"));
  const builder = steps.findIndex((s) =>
    /^docker\/setup-buildx-action@[a-f0-9]{40}$/u.test(s.uses),
  );
  assert.ok(builder > steps.indexOf(source));
  const evidence = steps.findIndex((s) => s.run?.includes("ci-container-evidence.mjs"));
  for (const [file, tag, scope, smoke] of [
    ["Dockerfile", "kovagpt-web:azure-dev", "web", "npm run container:smoke"],
    ["sites-server/Dockerfile", "kovagpt-sites:ci", "sites", "node sites-server/ci-smoke.mjs"],
  ]) {
    const i = steps.findIndex((s) => s.with?.tags === tag);
    const j = steps.findIndex((s) => s.run === smoke);
    assert.ok(builder < i && i < j && j < evidence);
    const step = steps[i];
    assert.match(step.uses, /^docker\/build-push-action@[a-f0-9]{40}$/u);
    for (const check of [source, steps[builder], step, steps[j], steps[evidence]]) {
      assert.equal(check.if, "steps.scope.outputs.run == 'true'");
      assert.equal(check["continue-on-error"], undefined);
    }
    assert.equal(step.with.context, ".");
    assert.equal(step.with.file, file);
    assert.equal(step.with.load, true);
    assert.equal(step.with.push, false);
    assert.equal(step.with["cache-from"], "type=gha,scope=kovagpt-ci-" + scope);
    assert.equal(step.with["cache-to"], "type=gha,mode=max,scope=kovagpt-ci-" + scope);
    assert.deepEqual(step.with["build-args"].trim().split("\n"), [
      "KOVA_SOURCE_SHA=${{ steps.container-source.outputs.sha }}",
      "KOVA_SOURCE_TREE=${{ steps.container-source.outputs.tree }}",
    ]);
    assert.doesNotMatch(JSON.stringify(step), /secrets\.|OPENAI_API_KEY|azure\/login/u);
  }
  assert.match(await read(".dockerignore"), /^\.git$/mu);
});

test("primary CI avoids duplicate branch runs and gates expensive work", async () => {
  const workflow = await read(".github/workflows/ci.yml");
  assert.match(workflow, /cancel-in-progress: true/u);
  const checkoutCount = workflow.match(/uses: actions\/checkout@/gu)?.length ?? 0;
  const exactHeadCheckoutCount =
    workflow.match(/ref: \$\{\{ github\.event\.pull_request\.head\.sha \|\| github\.sha \}\}/gu)
      ?.length ?? 0;
  assert.equal(checkoutCount, 7);
  assert.equal(
    exactHeadCheckoutCount,
    checkoutCount,
    "every CI checkout must use the immutable PR head instead of GitHub's synthetic merge ref",
  );
  for (const artifact of ["integration-test-log", "deployed-baseline", "candidate-visual"])
    assert.ok(
      workflow.includes(
        `name: ${artifact}-` + "${{ github.event.pull_request.head.sha || github.sha }}",
      ),
      `${artifact} must be labeled with the exact checked-out head`,
    );
  assert.match(workflow, /github\.event\.pull_request\.draft == false/u);
  assert.match(workflow, /branches:\s+- main/u);
  assert.doesNotMatch(workflow, /- work|- "codex\/\*\*"/u);
  assert.doesNotMatch(workflow, /paths(?:-ignore)?:/u);
  assert.match(workflow, /name: Classify changed files/u);
  assert.match(workflow, /grep -Eqv/);
  assert.doesNotMatch(workflow, /grep -Ev[^\n]*\|\s*grep -q/u);
  assert.match(workflow, /name: Repository formatting audit/u);
  assert.doesNotMatch(
    workflow,
    /name: Repository formatting audit[\s\S]{0,120}continue-on-error:\s*true/u,
  );
  assert.match(workflow, /run_database: \$\{\{ steps\.scope\.outputs\.run_database \}\}/u);
  for (const databaseProofPath of [
    "\\.github/workflows/ci\\.yml",
    "release-migration-lineage\\.json",
    "migration-preflight",
    "migration-schema-fingerprint",
    "migration-schema-proof-plan",
    "migration-temp-export-source-proof",
    "release-rls-matrix\\.json",
    "rls-two-user",
    "supabase/config\\.toml",
  ]) {
    assert.ok(
      workflow.includes(databaseProofPath),
      `${databaseProofPath} must trigger isolated database CI`,
    );
  }
  assert.match(
    workflow,
    /isolated-database:[\s\S]*?needs\.verify\.outputs\.run_database == 'true'/u,
  );
  assert.match(workflow, /run: npm run release:db:isolated -- --with-rls/u);
  assert.match(
    workflow,
    /browser:\s+if: always\(\) && needs\.verify\.result == 'success' && needs\.verify\.outputs\.run_ci == 'true' && \(github\.event_name != 'pull_request' \|\| github\.event\.pull_request\.draft == false\)/u,
  );
  assert.match(
    workflow,
    /release-e2e:\s+if: always\(\) && needs\.verify\.result == 'success' && needs\.verify\.outputs\.run_ci == 'true' && \(github\.event_name != 'pull_request' \|\| github\.event\.pull_request\.draft == false\)/u,
  );
  assert.match(
    workflow,
    /name: Upload integration test log\s+if: steps\.integration\.outcome == 'failure'/u,
  );
  assert.match(workflow, /name: Upload Playwright report\s+if: failure\(\)/u);
  assert.match(
    workflow,
    /git diff --exit-code -- release-migrations\.json database-contract\.json/u,
  );
});

test("staging rehearsal retains the pinned migration proof commit", async () => {
  const workflow = await read(".github/workflows/staging-rehearsal.yml");
  const checkout = workflow.match(
    /- uses: actions\/checkout@[\s\S]*?- uses: actions\/setup-node@/u,
  )?.[0];

  assert.ok(checkout, "staging rehearsal must include checkout before setup-node");
  assert.match(checkout, /persist-credentials: false/u);
  assert.match(checkout, /fetch-depth: 0/u);
  assert.match(workflow, /npm run release:validate/u);
});

test("Azure readiness preserves required-check visibility while skipping irrelevant heavy stages", async () => {
  const workflow = await read(".github/workflows/azure-container-ci.yml");
  assert.doesNotMatch(workflow, /paths(?:-ignore)?:/u);
  assert.match(workflow, /name: Classify Azure changes/u);
  assert.match(workflow, /infra\/azure\//u);
  assert.match(workflow, /ca-kovagpt-dev-AutoDeployTrigger/u);
  assert.match(workflow, /src\/routes\/api\/health/u);
  assert.match(workflow, /cancel-in-progress: true/u);
  assert.match(workflow, /github\.event\.pull_request\.draft == false/u);
  assert.match(workflow, /permissions:\s+contents: read/u);
  assert.match(workflow, /npm ci --ignore-scripts --no-audit --no-fund/u);
  assert.match(workflow, /if: steps\.scope\.outputs\.run == 'true'/u);
});

test("production Azure deployment is manual and confirmation-gated", async () => {
  const workflow = await read(
    ".github/workflows/ca-kovagpt-dev-AutoDeployTrigger-1724b7ba-d38e-4fd3-95e8-bef7f7fbc290.yml",
  );
  assert.match(workflow, /workflow_dispatch:/u);
  assert.doesNotMatch(workflow, /^\s*push:/mu);
  assert.match(workflow, /confirm_deploy:/u);
  assert.match(workflow, /Verify ACR push access before building/u);
  assert.match(workflow, /vars\.KOVA_DEV_SUPABASE_PROJECT_REF/u);
  assert.match(workflow, /vars\.KOVA_DEV_SUPABASE_URL/u);
  assert.match(workflow, /secrets\.KOVA_DEV_SUPABASE_PUBLISHABLE_KEY/u);
  assert.match(workflow, /vars\.KOVA_DEV_FORBIDDEN_SUPABASE_PROJECT_REFS/u);
  assert.match(workflow, /dev deployment cannot target a forbidden Supabase project/u);
  assert.doesNotMatch(workflow, /KOVA_PRODUCTION_SUPABASE/u);
});

test("large PR classification preserves the isolated database gate under pipefail", async () => {
  const workflow = await read(".github/workflows/ci.yml");
  const line = workflow
    .split("\n")
    .find((value) => value.includes("if grep -Eq '") && value.includes("supabase/migrations/"));
  assert.ok(line);
  const paths = [
    "supabase/migrations/20260905033500_library_image_storage_quota.sql",
    ...Array.from({ length: 20000 }, (_, i) => `src/generated/long-comparison-path-${i}.ts`),
  ];
  const result = spawnSync(
    "bash",
    ["-euo", "pipefail", "-c", `files=$(cat)\n${line} printf database; else exit 9; fi`],
    { input: paths.join("\n"), encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "database");
});
