import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const readRootFile = (path) => readFile(new URL(`../../${path}`, import.meta.url), "utf8");

function evaluateGeneralConfig(source, suite) {
  const exports = {};
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(compiled, {
    exports,
    process: { env: suite === undefined ? {} : { KOVA_BROWSER_SUITE: suite } },
    require(name) {
      assert.equal(name, "@playwright/test");
      return { defineConfig: (value) => value };
    },
  });
  return exports.default;
}

test("general browser checks share the origin allowed by private application fixtures", async () => {
  const [generalSource, fixtureSource, roundedSource] = await Promise.all([
    readRootFile("playwright.config.ts"),
    readRootFile("tests/e2e/actual-app-fixture.ts"),
    readRootFile("playwright.rounded.config.ts"),
  ]);
  const config = evaluateGeneralConfig(generalSource);
  const boundary = fixtureSource.slice(
    fixtureSource.indexOf("const applicationUrl"),
    fixtureSource.indexOf("export const owner"),
  );
  const evaluateOrigin = (baseURL) => {
    const exports = {};
    vm.runInNewContext(
      ts.transpileModule(boundary, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      }).outputText,
      {
        exports,
        URL,
        process: { env: baseURL === undefined ? {} : { PLAYWRIGHT_BASE_URL: baseURL } },
      },
    );
    return exports.origin;
  };
  const fixtureOrigin = evaluateOrigin();
  assert.equal(fixtureOrigin, "http://127.0.0.1:4189");
  assert.equal(evaluateOrigin("http://127.0.0.1:4199/review"), "http://127.0.0.1:4199");
  assert.throws(() => evaluateOrigin("file:///tmp/review"), /must use HTTP or HTTPS/);
  assert.throws(() => evaluateOrigin("not-a-url"), /Invalid URL/);
  assert.equal(config.use.baseURL, fixtureOrigin);
  assert.equal(new URL(config.webServer.url).origin, fixtureOrigin);
  assert.equal(evaluateGeneralConfig(roundedSource).use.baseURL, fixtureOrigin);
  assert.ok(config.webServer.command.includes(`--port ${new URL(fixtureOrigin).port}`));
});

test("the general Playwright matrix excludes dedicated QA specs", async () => {
  const [
    generalConfig,
    authVisualConfig,
    deployedAuditConfig,
    azureConfig,
    azureWorkflow,
    publicWebsiteConfig,
    publicDesignConfig,
    destinationConfig,
    destinationWorkflow,
    publicDesignWorkflow,
  ] = await Promise.all([
    readRootFile("playwright.config.ts"),
    readRootFile("playwright.auth-visual.config.ts"),
    readRootFile("playwright.deployed-audit.config.ts"),
    readRootFile("playwright.azure.config.ts"),
    readRootFile(".github/workflows/azure-container-ci.yml"),
    readRootFile("playwright.public-website.config.ts"),
    readRootFile("playwright.public-design.config.ts"),
    readRootFile("playwright.public-destination.config.ts"),
    readRootFile(".github/workflows/public-destination-review.yml"),
    readRootFile(".github/workflows/public-design-captures.yml"),
  ]);

  const dedicatedSpecs = [
    "**/auth-visual-regression.spec.ts",
    "**/auth-methods-visual.spec.ts",
    "**/deployed-baseline-audit.spec.ts",
    "**/azure-node-runtime.spec.ts",
    "**/public-design-capture.spec.ts",
    "**/public-destination-review.spec.ts",
    "**/public-page-sizing.spec.ts",
    "**/public-try-launch.spec.ts",
  ];
  const publicSpecs = [
    "**/public-surface-matrix.spec.ts",
    "**/public-detail-pages.spec.ts",
    "**/writing-tools.spec.ts",
    "**/translation-family.spec.ts",
  ];
  // Check the evaluated exclusions, not the spelling of a literal array. The
  // core suite additionally omits public specs exercised by its dedicated jobs.
  for (const suite of [undefined, "all", "core", "public"]) {
    const config = evaluateGeneralConfig(generalConfig, suite);
    assert.deepEqual(
      Array.from(config.testIgnore),
      [...dedicatedSpecs, ...(suite === "core" ? publicSpecs : [])],
      `Unexpected exclusions for ${suite ?? "default"} browser suite`,
    );
    assert.deepEqual(
      config.testMatch === undefined ? undefined : Array.from(config.testMatch),
      suite === "public" ? publicSpecs : undefined,
    );
  }
  const website = evaluateGeneralConfig(publicWebsiteConfig);
  assert.deepEqual(Array.from(website.testMatch), [
    "public-website-approval.spec.ts",
    "public-page-sizing.spec.ts",
    "public-try-launch.spec.ts",
  ]);
  assert.match(destinationConfig, /testMatch:\s*"public-destination-review\.spec\.ts"/u);
  assert.match(
    destinationWorkflow,
    /run: npx playwright test --config playwright\.public-destination\.config\.ts --grep/u,
  );
  assert.doesNotMatch(destinationWorkflow, /continue-on-error:\s*true/u);
  const design = evaluateGeneralConfig(publicDesignConfig);
  assert.equal(design.testDir, "./tests/e2e");
  assert.equal(design.testMatch, "public-design-capture.spec.ts");
  assert.equal(design.testIgnore, undefined);
  assert.equal(design.projects, undefined);
  assert.match(
    publicDesignWorkflow,
    /run: npx playwright test --config playwright\.public-design\.config\.ts/u,
  );
  assert.doesNotMatch(publicDesignWorkflow, /continue-on-error:\s*true/u);
  const auth = evaluateGeneralConfig(authVisualConfig);
  const methods = "auth-methods-visual.spec.ts";
  const both = ["auth-visual-regression.spec.ts", methods];
  assert.equal(auth.testDir, "./tests/e2e");
  assert.equal(auth.use.baseURL, "http://127.0.0.1:8081");
  assert.equal(auth.webServer.reuseExistingServer, false);
  assert.equal(auth.use.serviceWorkers, "block");
  assert.deepEqual(Array.from(auth.testMatch), both);
  assert.equal(auth.projects.length, 11);
  for (const name of ["phone-390x844", "desktop-1440x900"]) {
    const baseline = auth.projects.find((project) => project.name === name);
    assert.ok(baseline, name);
    assert.deepEqual(Array.from(baseline.testMatch ?? auth.testMatch), both);
  }
  for (const browserName of ["chromium", "firefox", "webkit"]) {
    for (const width of [320, 768, 1440]) {
      const name = `auth-methods-${browserName}-${width}`;
      const project = auth.projects.find((candidate) => candidate.name === name);
      assert.ok(project, name);
      assert.equal(project.use.browserName, browserName);
      assert.equal(project.use.viewport.width, width);
      assert.equal(project.testMatch, methods);
    }
  }
  assert.match(deployedAuditConfig, /testMatch:\s*"deployed-baseline-audit\.spec\.ts"/u);
  assert.match(deployedAuditConfig, /timeout:\s*90_000/u);
  const azure = evaluateGeneralConfig(azureConfig);
  assert.equal(azure.testDir, "./tests/e2e");
  assert.equal(azure.testMatch, "azure-node-runtime.spec.ts");
  assert.equal(azure.use.baseURL, "http://127.0.0.1:4189");
  assert.equal(azure.webServer.reuseExistingServer, false);
  assert.match(azureWorkflow, /run: npm run test:azure:local/u);
});

test("visual evidence contains screenshots rendered by the candidate", async () => {
  const [workflow, helper, shellSpec, authSpec] = await Promise.all([
    readRootFile(".github/workflows/ci.yml"),
    readRootFile("tests/e2e/candidate-visual-evidence.ts"),
    readRootFile("tests/e2e/ui-quality.spec.ts"),
    readRootFile("tests/e2e/auth-visual-regression.spec.ts"),
  ]);

  assert.match(
    workflow,
    /KOVA_CANDIDATE_VISUAL_EVIDENCE_DIR: artifacts\/ui-audit\/candidate-visual/u,
  );
  assert.match(workflow, /path: artifacts\/ui-audit\/candidate-visual\/\*\.png/u);
  assert.doesNotMatch(workflow, /candidate-visual-baselines/u);
  assert.match(
    workflow,
    /path: artifacts\/ui-audit\/deployed-baseline[\s\S]{0,120}if-no-files-found: warn/u,
  );
  assert.match(
    workflow,
    /name: Upload deployed baseline evidence[\s\S]*?continue-on-error: true[\s\S]*?uses: actions\/upload-artifact/u,
  );
  assert.match(workflow, /if: always\(\) && steps\.deployed_baseline\.outcome != 'skipped'/u);
  assert.match(helper, /await page\.screenshot\(/u);
  assert.match(helper, /KOVA_CANDIDATE_VISUAL_EVIDENCE_DIR/u);
  assert.match(shellSpec, /await captureCandidateVisual\(/u);
  assert.match(authSpec, /await captureCandidateVisual\(/u);
});

test("auth visual preview uses tracked candidate edits without copying local secrets", async () => {
  const source = await readRootFile("tests/e2e/auth-visual-preview.mjs");

  assert.match(
    source,
    /\["-c", `safe\.directory=\$\{sourceRoot\}`, "ls-files", "-z", "--cached"\]/u,
  );
  assert.doesNotMatch(source, /safe\.directory=\*/u);
  assert.match(source, /await copyFile\(source, destination\)/u);
  assert.match(source, /baseName\.startsWith\("\.env"\)/u);
  assert.match(source, /excludedTreePrefixes/u);
  assert.match(source, /inheritedChildEnvironmentNames/u);
  assert.match(source, /env: childEnvironment/u);
  assert.match(source, /host !== "127\.0\.0\.1" \|\| port !== "8081"/u);
  assert.match(source, /childEnvironment\.VITE_KOVA_AUTH_MODE = "supabase"/u);
  assert.match(
    source,
    /childEnvironment\.VITE_KOVA_HOSTED_CAPTCHA_SITE_KEY = "kova-local-auth-visual-only"/u,
  );
  assert.match(
    source,
    /\["run", "build"\][\s\S]*delete childEnvironment\.VITE_KOVA_HOSTED_CAPTCHA_SITE_KEY;[\s\S]*\["run", "preview"/u,
  );
  assert.match(source, /childEnvironment\.VITE_KOVA_HOSTED_PHONE_AUTH_ENABLED = "true"/u);
  assert.doesNotMatch(source, /env: process\.env/u);
  assert.doesNotMatch(source, /git", \["archive"/u);
  assert.doesNotMatch(source, /"--others"/u);
});

test("deployed baseline evidence classifies observations truthfully", async () => {
  const source = await readRootFile("tests/e2e/deployed-baseline-audit.spec.ts");

  assert.match(source, /classification: "observational-production-baseline"/u);
  assert.match(source, /navigationError === null && status !== null && status >= 200/u);
  assert.match(source, /reachability,/u);
  assert.doesNotMatch(source, /observed-failed-production-baseline/u);
});

test("dependency audit retries registry errors without weakening the gate", async () => {
  const workflow = await readRootFile(".github/workflows/ci.yml");
  const audit = await readRootFile("scripts/security/dependency-audit.mjs");
  const packageJson = JSON.parse(await readRootFile("package.json"));

  assert.match(workflow, /for attempt in 1 2 3/u);
  assert.equal(
    packageJson.scripts["audit:dependencies"],
    "node scripts/security/dependency-audit.mjs",
  );
  assert.match(workflow, /timeout --signal=TERM --kill-after=10s 210s npm run audit:dependencies/u);
  assert.match(
    audit,
    /spawnSync\("npm", \["audit", "--json", "--omit=dev", "--audit-level=high"\]/u,
  );
  assert.match(audit, /const manifest = verifyPicomatch\(\)/u);
  assert.match(audit, /assert\.equal\(status\.unresolved\.length, 0,/u);
  assert.match(workflow, /if \[\[ "\$attempt" -eq 3 \]\]; then[\s\S]*?exit 1/u);
  assert.doesNotMatch(workflow, /name: Dependency audit[\s\S]{0,160}continue-on-error:\s*true/u);
});
