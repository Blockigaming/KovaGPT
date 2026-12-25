import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../../${path}`, import.meta.url), "utf8");

test("browser CI uses the Node preview without changing the production preset", async () => {
  const [viteConfig, workflow, authVisualPreview] = await Promise.all([
    read("vite.config.ts"),
    read(".github/workflows/ci.yml"),
    read("tests/e2e/auth-visual-preview.mjs"),
  ]);
  const sourceJob = workflow.slice(
    workflow.indexOf("\n  verify-source:"),
    workflow.indexOf("\n  verify:"),
  );
  const verifyJob = workflow.slice(
    workflow.indexOf("\n  verify:"),
    workflow.indexOf("\n  public-surface:"),
  );
  const publicJob = workflow.slice(
    workflow.indexOf("\n  public-surface:"),
    workflow.indexOf("\n  browser:"),
  );
  const browserJob = workflow.slice(
    workflow.indexOf("\n  browser:"),
    workflow.indexOf("\n  release-e2e:"),
  );
  const releaseE2eJob = workflow.slice(
    workflow.indexOf("\n  release-e2e:"),
    workflow.indexOf("\n  e2e-report:"),
  );

  assert.match(
    viteConfig,
    /const useNodeBrowserPreview = process\.env\.KOVA_BROWSER_PREVIEW === "node";/,
  );
  assert.match(viteConfig, /preset: useNodeBrowserPreview \? "node-server" : "cloudflare-module"/);
  assert.match(viteConfig, /cloudflare: \{ nodeCompat: true, deployConfig: true \}/);

  assert.match(sourceJob, /- name: Production build(?:\s+if:[^\n]+)?\s+run: npm run build/);
  assert.match(sourceJob, /- name: Bundle budget(?:\s+if:[^\n]+)?\s+run: npm run release:bundle/);
  assert.match(
    verifyJob,
    /- name: Browser preview build\s+if: needs\.verify-source\.outputs\.run_ci == 'true'\s+env:\s+KOVA_BROWSER_PREVIEW: node\s+run: npm run build/,
  );
  assert.match(verifyJob, /- name: Release checks(?:\s+if:[^\n]+)?\s+run: npm run test:release/);

  // Keep the production artifact through integration tests; isolate the Node build.
  const productionBuildIndex = sourceJob.indexOf("      - name: Production build");
  const bundleBudgetIndex = sourceJob.indexOf("      - name: Bundle budget");
  const integrationIndex = sourceJob.indexOf("      - name: Integration tests");
  const previewBuildIndex = verifyJob.indexOf("      - name: Browser preview build");
  const accessibilityIndex = verifyJob.indexOf("      - name: Accessibility checks");
  assert.ok(productionBuildIndex >= 0);
  assert.ok(bundleBudgetIndex > productionBuildIndex);
  assert.ok(integrationIndex > bundleBudgetIndex);
  assert.ok(previewBuildIndex >= 0);
  assert.ok(accessibilityIndex > previewBuildIndex);
  assert.doesNotMatch(sourceJob, /KOVA_BROWSER_PREVIEW|name: Browser preview build/);
  assert.doesNotMatch(verifyJob, /name: Production build|name: Unit tests|name: Integration tests/);
  assert.match(sourceJob, /runs-on: ubuntu-24\.04/);
  assert.match(verifyJob, /needs: verify-source/);
  assert.match(verifyJob, /if: always\(\) && !cancelled\(\)/);
  assert.match(verifyJob, /runs-on: ubuntu-24\.04/);
  assert.match(verifyJob, /SOURCE_RESULT: \$\{\{ needs\.verify-source\.result \}\}/);
  assert.match(verifyJob, /test "\$SOURCE_RESULT" = success/);
  for (const flag of ["run_ci", "run_database", "run_canonical_history"]) {
    assert.ok(verifyJob.includes(flag + ": ${{ needs.verify-source.outputs." + flag + " }}"));
  }
  assert.match(
    verifyJob,
    /name: Browser preview build[\s\S]*?run: npm run build\n        timeout-minutes: 10/,
  );
  assert.match(verifyJob, /name: Accessibility checks[\s\S]*?run: npm run test:a11y/);
  assert.match(verifyJob, /name: Visual checks[\s\S]*?run: npm run test:visual/);
  assert.match(verifyJob, /name: Browser smoke checks[\s\S]*?run: npm run test:browser/);
  assert.doesNotMatch(verifyJob, /continue-on-error|--retries|--grep-invert/);

  // HOME may precede the preview flag in a pinned container job. Check
  // the job-level environment, not an arbitrary step's environment.
  const jobEnvironment = (job) => job.match(/^    env:\n((?:      [^\n]*\n)*)/m)?.[1] ?? "";
  assert.match(jobEnvironment(browserJob), /^      KOVA_BROWSER_PREVIEW: "node"$/m);
  assert.match(
    browserJob,
    /if: always\(\) && needs\.verify\.result == 'success' && needs\.verify\.outputs\.run_ci == 'true' && \(github\.event_name != 'pull_request' \|\| github\.event\.pull_request\.draft == false\)/,
  );
  assert.match(browserJob, /- name: Browser preview build(?:\s+if:[^\n]+)?\s+run: npm run build/);
  assert.match(
    browserJob,
    /run: npm run test:e2e -- \$\{\{ matrix\.projects \}\} --shard=\$\{\{ matrix\.shard \}\} --workers=2/,
  );
  assert.match(jobEnvironment(releaseE2eJob), /^      KOVA_BROWSER_PREVIEW: "node"$/m);
  // Compilation is not server startup. Do not spend Playwright's readiness
  // deadline building the candidate again inside its webServer command.
  assert.match(releaseE2eJob, /- name: Browser preview build\s+run: npm run build/);
  assert.match(
    releaseE2eJob,
    /- name: Release browser tests\s+env:\s+PLAYWRIGHT_PREBUILT: "1"\s+run: npm run test:e2e/,
  );
  assert.ok(
    releaseE2eJob.indexOf("- name: Browser preview build") <
      releaseE2eJob.indexOf("- name: Release browser tests"),
  );
  assert.match(
    releaseE2eJob,
    /if: always\(\) && needs\.verify\.result == 'success' && needs\.verify\.outputs\.run_ci == 'true' && \(github\.event_name != 'pull_request' \|\| github\.event\.pull_request\.draft == false\)/,
  );
  assert.match(
    releaseE2eJob,
    /run: npm run test:e2e -- --shard=\$\{\{ matrix\.shard \}\}\/8 --reporter=list,blob --workers=2/,
  );
  // The runner's container setup can take over half an hour. Keep the
  // step execution budgets independent of the job-level setup allowance.
  assert.match(sourceJob, /^    timeout-minutes: 95$/m);
  assert.match(verifyJob, /^    timeout-minutes: 95$/m);
  assert.match(publicJob, /^    timeout-minutes: 90$/m);
  assert.match(publicJob, /--reporter=list,blob --workers=2\n        timeout-minutes: 45/);
  assert.match(releaseE2eJob, /^    timeout-minutes: 105$/m);
  assert.match(
    releaseE2eJob,
    /--reporter=list,blob --workers=2\n(?:        #[^\n]*\n)*        timeout-minutes: 80$/m,
  );
  assert.match(releaseE2eJob, /shard: \[1, 2, 3, 4, 5, 6, 7, 8\]/);
  for (const job of [publicJob, browserJob, releaseE2eJob]) {
    assert.match(job, /run: npm run build\n        timeout-minutes: 10/);
    assert.doesNotMatch(job, /continue-on-error|--retries|--grep-invert/);
  }
  // GitHub's container checkout path can differ from github.workspace.
  // The fixture must explicitly trust only the actual candidate checkout.
  assert.ok(
    authVisualPreview.includes(
      '["-c", `safe.directory=${sourceRoot}`, "ls-files", "-z", "--cached"]',
    ),
    "The auth fixture may trust only its exact source working tree",
  );
});
