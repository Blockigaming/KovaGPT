// Run the exact Playwright shard selected by CI. Time-sensitive voice turns
// need the runner to themselves, away from concurrent page renders and traces.
import { spawnSync } from "node:child_process";
import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(import.meta.resolve("@playwright/test/cli"));
const args = process.argv.slice(2);
function run(command, options = {}) {
  const result = spawnSync(process.execPath, [cli, ...command], { stdio: "inherit", ...options });
  if (result.error) throw result.error;
  if (result.signal) throw new Error("Playwright interrupted by " + result.signal);
  return result;
}

function list(flags) {
  const result = run(["test", ...flags, "--list", "--reporter=list"], {
    stdio: ["ignore", "pipe", "inherit"],
    encoding: "utf8",
    env: { ...process.env, FORCE_COLOR: "0" },
  });
  if (result.status !== 0) throw new Error("Could not collect the Playwright shard");
  const lines = result.stdout.split(/\r?\n/u);
  const tests = lines.filter((line) => /^  \[.+?\] › /u.test(line));
  const count = Number(/^Total: (\d+) tests? in /mu.exec(result.stdout)?.[1]);
  if (!count || count !== tests.length) throw new Error("Incomplete Playwright test list");
  return tests;
}

function isolatedShard(dir) {
  const flags = args.filter((arg) => !arg.startsWith("--reporter="));
  const tests = list(flags);
  const isVoice = (line) => line.includes("] › voice-conversation.spec.ts:");
  if (!tests.some(isVoice)) return run(["test", ...args]).status;
  const blob = args.includes("--reporter=list,blob");
  const shared = flags.filter((arg) => !/^--(?:workers|shard)=/u.test(arg));
  const phases = [];
  // Round-trip both lists before starting. A title mismatch or an accidental
  // extra test is a failure, never a reason to drop a case from the report.
  for (const name of ["voice", "core"]) {
    const selected = tests.filter((line) => isVoice(line) === (name === "voice"));
    if (!selected.length) continue;
    const file = join(dir, name + ".txt");
    writeFileSync(file, selected.join("\n") + "\n");
    const options = [
      ...shared,
      "--test-list=" + file,
      "--workers=" + (name === "voice" ? 1 : 2),
      "--output=test-results/" + name,
    ];
    if (list(options).sort().join("\n") !== selected.sort().join("\n"))
      throw new Error("Playwright changed the selected " + name + " cases");
    phases.push({ name, options });
  }
  let failed = false;
  for (const { name, options } of phases) {
    const env = { ...process.env };
    if (blob) env.PLAYWRIGHT_BLOB_OUTPUT_FILE = join(dir, name, "report.zip");
    const result = run(["test", ...options, "--reporter=" + (blob ? "list,blob" : "list")], {
      env,
    });
    if (result.status !== 0) failed = true;
    if (blob) renameSync(join(dir, name, "report.zip"), join(dir, name + ".zip"));
  }
  // Keep the release validator's one complete ZIP per shard contract.
  if (
    blob &&
    run(["merge-reports", "--reporter=blob", dir], {
      env: {
        ...process.env,
        PLAYWRIGHT_BLOB_OUTPUT_FILE: join(process.cwd(), "blob-report", "report.zip"),
      },
    }).status !== 0
  )
    failed = true;
  return failed ? 1 : 0;
}

if (
  process.env.KOVA_BROWSER_SUITE === "core" &&
  process.env.PLAYWRIGHT_PREBUILT === "1" &&
  args.includes("--workers=2") &&
  args.some((arg) => arg.startsWith("--shard=")) &&
  args.every((arg) => /^--(?:project=.+|shard=\d+\/\d+|workers=2|reporter=list,blob)$/u.test(arg))
) {
  const dir = mkdtempSync(join(tmpdir(), "kova-playwright-"));
  try {
    process.exitCode = isolatedShard(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
} else {
  process.exitCode = run(["test", ...args]).status;
}
