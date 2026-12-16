import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));

test("Azure build explicitly selects Node and retains the normal build gates", () => {
  assert.equal(pkg.scripts["build:azure"], "KOVA_BROWSER_PREVIEW=node npm run build");
  for (const name of ["build", "build:dev"]) {
    assert.match(
      pkg.scripts[name],
      /node --max-old-space-size=5120 node_modules\/vite\/bin\/vite\.js build/u,
    );
    assert.match(
      pkg.scripts[name],
      /&& node work-runner\/build\.mjs && npm run release:zero-lovable:built$/u,
    );
  }
  const workflow = readFileSync(".github/workflows/azure-container-ci.yml", "utf8");
  assert.match(workflow, /name: Production build[\s\S]*?run: npm run build:azure/u);
});

test("Azure build does not change the existing Cloudflare deployment default", () => {
  const vite = readFileSync("vite.config.ts", "utf8");
  assert.match(vite, /preset: useNodeBrowserPreview \? "node-server" : "cloudflare-module"/u);
  assert.doesNotMatch(pkg.scripts["build:azure"], /az |wrangler |deploy|push/u);
});

test("Azure CI runs for its runtime verification inputs, including large PRs", () => {
  const workflow = readFileSync(".github/workflows/azure-container-ci.yml", "utf8");
  const classification = workflow.split("\n").find((line) => line.includes("grep -Eq '"));
  assert.ok(classification);
  for (const path of [
    "playwright.azure.config.ts",
    "tests/e2e/azure-node-runtime.spec.ts",
    "tests/e2e/authenticated-fixture.ts",
    "tests/e2e/hydration.ts",
    "tests/fixtures/azure-local-network-guard.mjs",
    "tests/unit/azure-build-entry.test.mjs",
    "tests/unit/azure-local-isolation.test.mjs",
    "tests/unit/playwright-ubuntu-mirrors.test.mjs",
    "scripts/azure/install-ci-test-browser.sh",
    "scripts/ci/install-playwright-browsers.sh",
    "scripts/ci/install-playwright-with-mirror-fallback.sh",
    "scripts/ci/assert-playwright-native-runtime.mjs",
  ]) {
    const result = spawnSync(
      "bash",
      ["-euo", "pipefail", "-c", `files=$(cat)\n${classification}\nexit 0\nelse\nexit 9\nfi`],
      {
        input: [
          path,
          ...Array.from({ length: 20000 }, (_, i) => `src/generated/path-${i}.ts`),
        ].join("\n"),
        encoding: "utf8",
        timeout: 5000,
      },
    );
    assert.equal(result.status, 0, `${path}: Azure CI skipped its own verification input`);
  }
});

const microsoftSource =
  "# Runner Microsoft product packages\n" +
  "deb [arch=amd64,arm64,armhf signed-by=/usr/share/keyrings/microsoft-prod.gpg] https://packages.microsoft.com/ubuntu/24.04/prod noble main\n";

function exerciseAzureBrowserInstall({
  source = microsoftSource,
  installerStatus = 0,
  launchStatus = 0,
  symlink = false,
} = {}) {
  const directory = mkdtempSync(join(tmpdir(), "kova-azure-browser-install-"));
  const optionalSource = join(directory, "microsoft-prod.list");
  const ubuntuSource = join(directory, "ubuntu.sources");
  const log = join(directory, "commands.txt");
  const ubuntu = "Types: deb\nURIs: https://archive.ubuntu.com/ubuntu\nSuites: noble\n";
  try {
    writeFileSync(ubuntuSource, ubuntu);
    if (symlink) symlinkSync(ubuntuSource, optionalSource);
    else if (source !== null) writeFileSync(optionalSource, source);
    const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`;
    const helper = readFileSync("scripts/azure/install-ci-test-browser.sh", "utf8").replace(
      'optional_source="/etc/apt/sources.list.d/microsoft-prod.list"',
      `optional_source=${quote(optionalSource)}`,
    );
    assert.ok(helper.includes(`optional_source=${quote(optionalSource)}`));
    const helperPath = join(directory, "installer.sh");
    writeFileSync(helperPath, helper);
    writeFileSync(join(directory, "sudo"), '#!/bin/sh\nexec "$@"\n', { mode: 0o755 });
    writeFileSync(
      join(directory, "bash"),
      `#!/bin/sh
printf '%s\\n' "installer:$*" >> "$KOVA_AZURE_TEST_LOG"
if [ -e "$KOVA_AZURE_TEST_SOURCE" ]; then
  printf '%s\\n' 'source:present' >> "$KOVA_AZURE_TEST_LOG"
else
  printf '%s\\n' 'source:absent' >> "$KOVA_AZURE_TEST_LOG"
fi
exit "$KOVA_AZURE_INSTALL_STATUS"
`,
      { mode: 0o755 },
    );
    writeFileSync(
      join(directory, "node"),
      `#!/bin/sh
if [ "$1" = '--input-type=module' ]; then
  exec "$KOVA_AZURE_TEST_NODE" "$@"
fi
printf '%s\\n' "launch:$*" >> "$KOVA_AZURE_TEST_LOG"
exit "$KOVA_AZURE_LAUNCH_STATUS"
`,
      { mode: 0o755 },
    );
    const result = spawnSync("/bin/bash", [helperPath], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${directory}:${process.env.PATH}`,
        RUNNER_TEMP: directory,
        KOVA_AZURE_TEST_LOG: log,
        KOVA_AZURE_TEST_SOURCE: optionalSource,
        KOVA_AZURE_TEST_NODE: process.execPath,
        KOVA_AZURE_INSTALL_STATUS: String(installerStatus),
        KOVA_AZURE_LAUNCH_STATUS: String(launchStatus),
      },
    });
    assert.ifError(result.error);
    assert.equal(readFileSync(ubuntuSource, "utf8"), ubuntu);
    return {
      ...result,
      commands: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [],
      source: existsSync(optionalSource) ? readFileSync(optionalSource, "utf8") : null,
      symlink: existsSync(optionalSource) && lstatSync(optionalSource).isSymbolicLink(),
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("Azure browser install temporarily isolates only the optional Microsoft feed and restores it", () => {
  const result = exerciseAzureBrowserInstall();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.source, microsoftSource);
  assert.deepEqual(result.commands, [
    "installer:scripts/ci/install-playwright-browsers.sh chromium",
    "source:absent",
    "launch:scripts/ci/assert-playwright-native-runtime.mjs chromium",
  ]);
});

test("Azure browser install restores the optional source and propagates dependency or launch failures", () => {
  for (const [installerStatus, launchStatus] of [
    [17, 0],
    [0, 23],
  ]) {
    const result = exerciseAzureBrowserInstall({ installerStatus, launchStatus });
    assert.equal(result.status, installerStatus || launchStatus);
    assert.equal(result.source, microsoftSource);
    assert.equal(
      result.commands.some((line) => line.startsWith("launch:")),
      installerStatus === 0,
    );
  }
});

test("Azure browser install rejects mixed, changed and symbolic-link source files without moving them", () => {
  for (const source of [
    microsoftSource + "deb https://archive.ubuntu.com/ubuntu noble main\n",
    microsoftSource.replace("24.04/prod noble", "22.04/prod jammy"),
    microsoftSource.replace("packages.microsoft.com", "other.example"),
  ]) {
    const result = exerciseAzureBrowserInstall({ source });
    assert.notEqual(result.status, 0);
    assert.equal(result.source, source);
    assert.deepEqual(result.commands, []);
  }
  const linked = exerciseAzureBrowserInstall({ symlink: true });
  assert.notEqual(linked.status, 0);
  assert.equal(linked.symlink, true);
  assert.deepEqual(linked.commands, []);
});

test("Azure browser install still installs and launches when the optional feed is absent", () => {
  const result = exerciseAzureBrowserInstall({ source: null });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.source, null);
  assert.equal(
    result.commands.at(-1),
    "launch:scripts/ci/assert-playwright-native-runtime.mjs chromium",
  );
});

test("Azure CI uses the scoped installer without weakening container or browser checks", () => {
  const workflow = readFileSync(".github/workflows/azure-container-ci.yml", "utf8");
  const helper = readFileSync("scripts/azure/install-ci-test-browser.sh", "utf8");
  assert.match(workflow, /run: bash scripts\/azure\/install-ci-test-browser\.sh/);
  assert.match(workflow, /run: npm run test:azure:local/);
  assert.match(workflow, /run: npm run container:smoke/);
  assert.doesNotMatch(
    helper,
    /--allow-unauthenticated|--force-yes|trusted=yes|--no-sandbox|\|\| true/,
  );
});
