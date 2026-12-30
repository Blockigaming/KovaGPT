import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

const helperPath = "scripts/ci/install-playwright-with-mirror-fallback.sh";
const installerPath = resolve("scripts/ci/install-playwright-browsers.sh");

function exerciseInstaller({ container = false, status = 0, engines = ["webkit"] } = {}) {
  const directory = mkdtempSync(join(tmpdir(), "kova-playwright-installer-"));
  const log = join(directory, "commands.txt");
  try {
    for (const command of ["bash", "npx"]) {
      writeFileSync(
        join(directory, command),
        `#!/bin/sh\nprintf '%s\\n' '${command}' "$@" > "$KOVA_INSTALL_TEST_LOG"\nexit "$KOVA_INSTALL_TEST_STATUS"\n`,
        { mode: 0o755 },
      );
    }
    const result = spawnSync("/bin/bash", [installerPath, ...engines], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${directory}:${process.env.PATH}`,
        PLAYWRIGHT_BROWSERS_PATH: container ? "/ms-playwright" : "",
        KOVA_INSTALL_TEST_LOG: log,
        KOVA_INSTALL_TEST_STATUS: String(status),
      },
    });
    assert.ifError(result.error);
    return {
      ...result,
      commands: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [],
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("native browser installation preserves the signed-mirror installer and its failure status", () => {
  execFileSync("bash", ["-n", installerPath]);
  for (const status of [0, 17]) {
    const result = exerciseInstaller({ status, engines: ["webkit", "firefox"] });
    assert.equal(result.status, status);
    assert.deepEqual(result.commands, ["bash", resolve(helperPath), "webkit", "firefox"]);
  }
});

test("the pinned container browser path stays unchanged and empty engine lists fail closed", () => {
  const container = exerciseInstaller({ container: true });
  assert.equal(container.status, 0);
  assert.deepEqual(container.commands, ["npx", "--no-install", "playwright", "install", "webkit"]);
  const missing = exerciseInstaller({ engines: [] });
  assert.equal(missing.status, 64);
  assert.deepEqual(missing.commands, []);
});

test("Playwright dependencies retain signed Ubuntu mirrors and bounded fallback", () => {
  execFileSync("bash", ["-n", helperPath]);
  const helper = readFileSync(helperPath, "utf8");
  assert.match(helper, /https:\/\/archive\.ubuntu\.com\/ubuntu\//);
  assert.match(helper, /https:\/\/azure\.archive\.ubuntu\.com\/ubuntu\//);
  assert.match(helper, /https:\/\/security\.ubuntu\.com\/ubuntu\//);
  assert.match(helper, /original_mirrors/);
  assert.match(helper, /timeout --signal=TERM --kill-after=10s 360s/);
  assert.match(helper, /playwright install --with-deps "\$@"/);
  assert.doesNotMatch(helper, /--allow-unauthenticated|--force-yes|trusted=yes|--no-sandbox/);
});

test("browser release workflows retain version-matched containers or verified native browsers", () => {
  const { devDependencies } = JSON.parse(readFileSync("package.json", "utf8"));
  const image = `mcr.microsoft.com/playwright:v${devDependencies["@playwright/test"]}-noble`;
  const workflows = [
    [".github/workflows/assistant-ui-browser.yml", 3, 4],
    [".github/workflows/ci.yml", 5, 5],
    [".github/workflows/interface-fit-audit.yml", 1, 1],
  ];
  for (const [path, expectedImages, expectedInstalls] of workflows) {
    const source = readFileSync(path, "utf8");
    const images = Array.from(source.matchAll(/^\s+image: (\S+)$/gm), ([, value]) => value);
    const calls = source.match(/bash scripts\/ci\/install-playwright-browsers\.sh/g) ?? [];
    assert.deepEqual(images, Array(expectedImages).fill(image), path);
    assert.equal(calls.length, expectedInstalls, path);
    assert.doesNotMatch(
      source,
      /install-playwright-with-mirror-fallback|playwright install --with-deps/,
    );
  }
});

test("native browser jobs avoid job-container pulls and verify real pinned engines", () => {
  const shared = readFileSync(".github/workflows/ui-foundation-browser.yml", "utf8");
  const assistant = readFileSync(".github/workflows/assistant-ui-browser.yml", "utf8");
  const ratio = readFileSync(".github/workflows/interface-ratio-audit.yml", "utf8");
  const quality = assistant.slice(
    assistant.indexOf("\n  quality:"),
    assistant.indexOf("\n  core-regressions:"),
  );
  const mobileStates = ratio.slice(ratio.indexOf("\n  mobile-states:"));
  for (const job of [shared, quality, mobileStates]) {
    assert.match(job, /runs-on: ubuntu-24\.04/);
    assert.doesNotMatch(job, /^\s+container:|^\s+HOME: \/root/m);
    assert.match(job, /npm ci --ignore-scripts --no-audit --no-fund/);
    assert.match(job, /bash scripts\/ci\/install-playwright-browsers\.sh/);
    assert.match(job, /node scripts\/ci\/assert-playwright-native-runtime\.mjs/);
    assert.match(job, /persist-credentials: false/);
    assert.doesNotMatch(job, /continue-on-error|--update-snapshots/);
    assert.ok(
      job.indexOf("node scripts/ci/assert-playwright-native-runtime.mjs") <
        job.indexOf("npx --no-install playwright test"),
    );
  }
  assert.match(shared, /browser: \[chromium, firefox, webkit\]/);
  assert.match(mobileStates, /engine: \[webkit, firefox\]/);
  assert.match(mobileStates, /timeout-minutes: 20/);
  assert.match(
    mobileStates,
    /--project=phone-320 --project=phone-390 --project=landscape-844 --project=tablet-768/,
  );
  assert.doesNotMatch(mobileStates, /test "\$\{PLAYWRIGHT_BROWSERS_PATH:-\}"/);
  assert.match(
    quality,
    /project: \[desktop-1440x900, phone-390x844, tablet-1024x768, phone-320x700\]/,
  );
});

test("hosted fallback isolates Ubuntu dependencies and restores apt on success and failure", () => {
  for (const status of [0, 100]) {
    const root = mkdtempSync(join(tmpdir(), "kova-mirror-"));
    try {
      const apt = join(root, "apt");
      const config = join(apt, "apt.conf.d");
      const sources = join(apt, "sources.list.d");
      mkdirSync(config, { recursive: true });
      mkdirSync(sources);
      const mirrors = join(apt, "apt-mirrors.txt");
      writeFileSync(mirrors, "https://archive.ubuntu.com/ubuntu/\n");
      writeFileSync(
        join(sources, "ubuntu.sources"),
        "Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg\n",
      );
      const helper = readFileSync(helperPath, "utf8")
        .replaceAll("/etc/apt/", apt + "/")
        .replaceAll("/var/lib/dpkg/", "./")
        .replaceAll("/var/lib/apt/", "./")
        .replaceAll("/var/cache/apt/", "./")
        .replace("source /etc/os-release", "VERSION_CODENAME=noble");
      writeFileSync(join(root, "helper.sh"), helper);
      writeFileSync(join(root, "sudo"), '#!/bin/sh\nexec "$@"\n', { mode: 0o755 });
      writeFileSync(
        join(root, "npx"),
        `#!/bin/bash
set -eu
echo "$*" >> calls
if [[ ! -f tried ]]; then
  touch tried
  echo "E: 403 Forbidden (packages.microsoft.com)" >&2
  exit 100
fi
cat apt/apt.conf.d/99-kova-* > fallback
grep -q azure.archive.ubuntu.com apt/apt-mirrors.txt
exit ${status}
`,
        { mode: 0o755 },
      );
      const result = spawnSync("bash", ["helper.sh", "chromium"], {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: root + ":" + process.env.PATH,
          RUNNER_ENVIRONMENT: "github-hosted",
        },
      });
      assert.ifError(result.error);
      assert.equal(result.status, status === 0 ? 0 : 1, result.stderr);
      assert.equal(
        readFileSync(join(root, "calls"), "utf8"),
        "--no-install playwright install --with-deps chromium\n".repeat(2),
      );
      assert.equal(
        readFileSync(join(root, "fallback"), "utf8"),
        'Dir::Etc::sourcelist "' +
          join(sources, "ubuntu.sources") +
          '";\nDir::Etc::sourceparts "-";\n',
      );
      assert.deepEqual(readdirSync(config), []);
      assert.equal(readFileSync(mirrors, "utf8"), "https://archive.ubuntu.com/ubuntu/\n");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test("a timed-out installer cannot switch mirrors while apt still owns the frontend lock", () => {
  const directory = mkdtempSync(join(tmpdir(), "kova-apt-lock-"));
  try {
    // Use ordinary files and an actual POSIX lock, without sudo or package installs.
    const script = readFileSync(helperPath, "utf8")
      .replaceAll("/etc/apt/apt-mirrors.txt", "./mirrors")
      .replaceAll("/etc/apt/", "./apt/")
      .replaceAll("/var/lib/dpkg/", "./")
      .replaceAll("/var/lib/apt/", "./")
      .replaceAll("/var/cache/apt/", "./")
      .replace("source /etc/os-release", "VERSION_CODENAME=noble")
      .replace("120s", "2s");
    writeFileSync(join(directory, "install.sh"), 'sudo() { "$@"; }\n' + script);
    writeFileSync(
      join(directory, "npx"),
      `#!/bin/sh
echo "$@" >> attempts
grep -q azure.archive mirrors && exit 124
exit 0
`,
      { mode: 0o755 },
    );
    const result = spawnSync(
      "python3",
      [
        "-c",
        `import fcntl, pathlib, subprocess
mirrors = pathlib.Path("mirrors")
original = "https://azure.archive.ubuntu.com/ubuntu/\\n"
mirrors.write_text(original)
cmd = ["bash", "install.sh", "firefox"]
with open("lock-frontend", "w") as lock:
    fcntl.lockf(lock, fcntl.LOCK_EX)
    blocked = subprocess.run(cmd, timeout=15)
    if blocked.returncode == 0 or mirrors.read_text() != original:
        raise RuntimeError("Fallback raced the active package manager")
subprocess.run(cmd, check=True, timeout=15)
`,
      ],
      {
        cwd: directory,
        env: { ...process.env, PATH: `${directory}:${process.env.PATH}` },
        encoding: "utf8",
      },
    );
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /package manager locks/);
    const attempts = readFileSync(join(directory, "attempts"), "utf8").trim().split("\n");
    assert.deepEqual(
      attempts,
      Array(3).fill("--no-install playwright install --with-deps firefox"),
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

for (const browser of ["webkit", "firefox"])
  test(
    "hosted " + browser + " uses the signed HTTPS archive and restores the original HTTP mirror",
    () => {
      const root = mkdtempSync(join(tmpdir(), "kova-webkit-"));
      try {
        const original = "http://azure.archive.ubuntu.com/ubuntu/\n";
        writeFileSync(join(root, "mirrors"), original);
        const script = readFileSync(helperPath, "utf8")
          .replaceAll("/etc/apt/apt-mirrors.txt", "./mirrors")
          .replaceAll("/etc/apt/", "./apt/")
          .replaceAll("/var/lib/dpkg/", "./")
          .replaceAll("/var/lib/apt/", "./")
          .replaceAll("/var/cache/apt/", "./")
          .replace("source /etc/os-release", "VERSION_CODENAME=noble");
        writeFileSync(join(root, "install.sh"), 'sudo() { "$@"; }\n' + script);
        writeFileSync(join(root, "npx"), '#!/bin/sh\ncat mirrors > used\necho "$*" >> calls\n', {
          mode: 0o755,
        });
        execFileSync("bash", ["install.sh", browser], {
          cwd: root,
          env: {
            ...process.env,
            PATH: root + ":" + process.env.PATH,
            RUNNER_ENVIRONMENT: "github-hosted",
          },
        });
        assert.equal(
          readFileSync(join(root, "used"), "utf8"),
          "https://archive.ubuntu.com/ubuntu/\n",
        );
        assert.equal(
          readFileSync(join(root, "calls"), "utf8"),
          "--no-install playwright install --with-deps " + browser + "\n",
        );
        assert.equal(readFileSync(join(root, "mirrors"), "utf8"), original);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
  );
