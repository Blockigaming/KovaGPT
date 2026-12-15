import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { EventEmitter } from "node:events";
import {
  chmod,
  link,
  lstat,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";
import { promisify } from "node:util";
import {
  AZURE_PRIVATE_ENV,
  BASELINE,
  PRODUCTION,
  configurationFingerprint,
  createAzureCli,
  createAzureConsoleRunner,
  createJournal,
  openExistingJournal,
  readJournal,
  safeFailure,
  validateRelease,
} from "../../scripts/azure/reviewed-release-guards.mjs";
import {
  parseRevisionProbe,
  probeExactRevision,
  revisionProbeCommand,
} from "../../scripts/azure/reviewed-revision-probe.mjs";
import {
  PRIVATE_CANARY,
  RELEASE,
  clone,
  operatorFixture,
} from "../helpers/reviewed-release-operator-fixture.mjs";

async function scratch(t) {
  const root = await mkdtemp(join(tmpdir(), "kova-operator-guards-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test("release pins reject tags, placeholder SHA/image, baseline reuse, and mismatched revision", () => {
  assert.deepEqual(validateRelease(RELEASE, { candidate: true }), RELEASE);
  for (const bad of [
    { ...RELEASE, sha: "a".repeat(40) },
    { ...RELEASE, image: "ghcr.io/blockigaming/kovagpt-web:main" },
    { ...RELEASE, image: `ghcr.io/blockigaming/kovagpt-web@sha256:${"1".repeat(64)}` },
    { ...RELEASE, revision: BASELINE.revision },
    BASELINE,
  ])
    assert.throws(() => validateRelease(bad, { candidate: true }));
});

test("Azure CLI overrides inherited logging and discards raw diagnostic failures", async () => {
  const calls = [];
  const az = createAzureCli({
    environment: {
      FIXTURE: "retained",
      AZURE_LOGGING_ENABLE_LOG_FILE: "true",
      AZURE_CORE_COLLECT_TELEMETRY: "true",
    },
    execute: (program, argv, options, callback) => {
      calls.push({ program, argv, options });
      callback(null, '{"safe":true}', PRIVATE_CANARY);
    },
  });
  assert.deepEqual(await az(["account", "show"]), { safe: true });
  assert.equal(calls[0].program, "az");
  assert.equal(calls[0].options.env.FIXTURE, "retained");
  for (const [name, value] of Object.entries(AZURE_PRIVATE_ENV))
    assert.equal(calls[0].options.env[name], value);
  assert.deepEqual(calls[0].argv.slice(-3), ["--only-show-errors", "--output", "json"]);
  const failed = createAzureCli({
    execute: (_p, _a, _o, callback) => callback(new Error(PRIVATE_CANARY), PRIVATE_CANARY),
  });
  await assert.rejects(
    failed(["account", "show"]),
    (error) =>
      safeFailure(error) === "azure_operation_failed" && !String(error).includes(PRIVATE_CANARY),
  );
  assert.throws(() => az(["account", "show"], { timeoutMs: 120001 }));
  assert.throws(() => az(["account", "show"], { raw: true }));
});

function consoleHarness(action) {
  const modes = [];
  const terminal = { isTTY: true, isRaw: false, setRawMode: (value) => modes.push(value) };
  const signals = new EventEmitter();
  let observed;
  const runner = createAzureConsoleRunner({
    terminal,
    signals,
    spawnImpl: (program, args, options) => {
      const child = new EventEmitter();
      child.stdout = new PassThrough();
      child.stderr = new PassThrough();
      child.kills = [];
      child.kill = (signal) => child.kills.push(signal);
      observed = { child, program, args, options };
      queueMicrotask(() => action(child, signals));
      return child;
    },
  });
  return { runner, modes, signals, observed: () => observed };
}

test("Azure console inherits TTY, captures private output, and restores terminal on success", async () => {
  const h = consoleHarness((child) => {
    child.stdout.write("safe marker\n");
    child.stderr.write(PRIVATE_CANARY);
    child.emit("close", 0, null);
  });
  assert.equal(
    await h.runner(["containerapp", "exec"], { env: AZURE_PRIVATE_ENV, timeout: 1000 }),
    "safe marker\n",
  );
  assert.deepEqual(h.observed().options.stdio, ["inherit", "pipe", "pipe"]);
  assert.deepEqual(h.modes, [true, false, false]);
  assert.equal(h.signals.listenerCount("SIGINT"), 0);
  assert.equal(h.signals.listenerCount("SIGTERM"), 0);
});

test("Azure console rejects non-TTY, restores on interruption, and bounds hung child", async () => {
  const noTty = createAzureConsoleRunner({
    terminal: { isTTY: false },
    spawnImpl: () => assert.fail("must not spawn"),
  });
  await assert.rejects(noTty([], { env: {}, timeout: 10 }), /azure_exec_terminal_required/u);
  const interrupted = consoleHarness((_child, signals) => signals.emit("SIGINT"));
  await assert.rejects(interrupted.runner([], { env: {}, timeout: 1000 }), /azure_exec_failed/u);
  assert.deepEqual(interrupted.observed().child.kills, ["SIGKILL"]);
  assert.deepEqual(interrupted.modes, [true, false, false]);
  const hung = consoleHarness(() => {});
  await assert.rejects(hung.runner([], { env: {}, timeout: 5 }), /azure_exec_failed/u);
  assert.deepEqual(hung.observed().child.kills, ["SIGKILL"]);
  assert.equal(hung.signals.listenerCount("SIGTERM"), 0);
});

test("receipt is exclusive, private, durable, and missing receipt is never recreated", async (t) => {
  const path = join(await scratch(t), "receipt.jsonl");
  await assert.rejects(openExistingJournal(path), /receipt_invalid/u);
  await assert.rejects(lstat(path), { code: "ENOENT" });
  const journal = await createJournal(path);
  await journal.append({ stage: "intent" });
  await journal.close();
  assert.equal((await lstat(path)).mode & 0o777, 0o600);
  assert.deepEqual(await readJournal(path), [{ stage: "intent" }]);
  await assert.rejects(createJournal(path), /exclusive_receipt_required/u);
});

test("receipt cannot follow links, permissive modes, malformed data, or replaced path", async (t) => {
  const root = await scratch(t);
  const path = join(root, "receipt.jsonl");
  const journal = await createJournal(path);
  await journal.append({ stage: "intent" });
  await journal.close();
  const symbolic = join(root, "symbolic");
  await symlink(path, symbolic);
  await assert.rejects(openExistingJournal(symbolic), /receipt_invalid/u);
  const hard = join(root, "hard");
  await link(path, hard);
  await assert.rejects(openExistingJournal(path), /receipt_invalid/u);
  await rm(hard);
  await chmod(path, 0o644);
  await assert.rejects(openExistingJournal(path), /receipt_invalid/u);
  await chmod(path, 0o600);
  const held = await openExistingJournal(path);
  await rename(path, join(root, "original"));
  await writeFile(path, "replacement must remain untouched\n", { mode: 0o600 });
  await assert.rejects(held.append({ stage: "should_not_write" }), /receipt_write_failed/u);
  await held.close();
  assert.equal(await readFile(path, "utf8"), "replacement must remain untouched\n");
  await assert.rejects(openExistingJournal(path), /receipt_invalid/u);
});

test("configuration fingerprint binds env/config but deliberately omits traffic/image/secret values", () => {
  const { state } = operatorFixture();
  const before = configurationFingerprint(state.app);
  const changed = clone(state.app);
  changed.properties.configuration.ingress.traffic = [
    { revisionName: RELEASE.revision, weight: 100 },
  ];
  changed.properties.configuration.secrets[0].value = PRIVATE_CANARY;
  changed.properties.template.containers[0].image = RELEASE.image;
  changed.properties.template.revisionSuffix = "candidate";
  assert.equal(configurationFingerprint(changed), before);
  changed.properties.template.containers[0].env.push({
    name: "UNRELATED_CHANGE",
    value: "must block",
  });
  assert.notEqual(configurationFingerprint(changed), before);
});

test("exact runtime probe binds revision, replica, container, and unchanged config", async () => {
  const f = operatorFixture({ live: true });
  const proof = await probeExactRevision(f.az, RELEASE);
  assert.equal(proof.sourceSha, RELEASE.sha);
  const call = f.state.calls.find(({ args }) => args[1] === "exec");
  for (const [flag, expected] of [
    ["--revision", RELEASE.revision],
    ["--replica", `${RELEASE.revision}-fixture-123`],
    ["--container", "web"],
  ])
    assert.equal(call.args[call.args.indexOf(flag) + 1], expected);
  assert.equal(call.options.raw, true);
  assert.equal(f.state.mutations.length, 0);
  const wrong = operatorFixture({ live: true });
  wrong.state.revisions.get(RELEASE.revision).properties.template.containers[0].image =
    BASELINE.image;
  await assert.rejects(
    probeExactRevision(wrong.az, RELEASE),
    /revision_identity_or_image_mismatch/u,
  );
  assert.equal(
    wrong.state.calls.some(({ args }) => args[1] === "exec"),
    false,
  );
});

test("runtime parser rejects mismatches and duplicate markers and projects only safe fields", () => {
  const receipt = {
    schemaVersion: 1,
    status: "passed",
    sourceSha: RELEASE.sha,
    platformIdentity: "matched",
    health: "ok",
    readiness: "ready",
    private: PRIVATE_CANARY,
  };
  const marker = `KOVA_REVIEWED_REVISION_PROBE=${JSON.stringify(receipt)}\n`;
  assert.deepEqual(parseRevisionProbe(`CLI information\n${marker}`, RELEASE), {
    sourceSha: RELEASE.sha,
    health: "ok",
    readiness: "ready",
    platformIdentity: "matched",
  });
  assert.throws(
    () => parseRevisionProbe(marker + marker, RELEASE),
    /runtime_probe_output_invalid/u,
  );
  assert.throws(
    () => parseRevisionProbe(marker.replace(RELEASE.sha, BASELINE.sha), RELEASE),
    /runtime_probe_identity_or_readiness_failed/u,
  );
});

test("generated startup argv runs with exact loopback request assertions", async (t) => {
  const root = await scratch(t);
  const preload = join(root, "loopback-mock.cjs");
  await writeFile(
    preload,
    `
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const http = require("node:http");
const expected = ${JSON.stringify(RELEASE.sha)};
let calls = 0;
http.get = (options, callback) => {
  assert.equal(options.hostname, "127.0.0.1"); assert.equal(options.port, 3000);
  assert.deepEqual(options.headers, { Host: "kovagpt.com", "X-Forwarded-Proto": "https", Accept: "application/json" });
  const paths = ["/api/version", "/api/health", "/api/readyz"];
  assert.equal(options.path, paths[calls++]);
  const request = new EventEmitter(); request.setTimeout = () => {}; request.destroy = error => request.emit("error", error);
  queueMicrotask(() => {
    const response = new EventEmitter(); response.statusCode = 200; response.headers = {"content-type":"application/json"};
    response.destroy = error => { if (error) response.emit("error", error); };
    callback(response);
    const values = { "/api/version": {sha: expected}, "/api/health": {status:"ok",build:expected}, "/api/readyz": {status:"ready"} };
    response.emit("data", Buffer.from(JSON.stringify(values[options.path]))); response.emit("end");
  });
  return request;
};
`,
  );
  const replica = `${RELEASE.revision}-fixture-123`;
  const command = revisionProbeCommand(RELEASE, replica);
  const argv = command.replaceAll('"', "").split(/\s+/u);
  assert.equal(argv.length, 3);
  assert.deepEqual(argv.slice(0, 2), ["node", "-e"]);
  const env = {
    ...process.env,
    NODE_OPTIONS: `--require=${preload}`,
    CONTAINER_APP_NAME: PRODUCTION.app,
    CONTAINER_APP_REVISION: RELEASE.revision,
    CONTAINER_APP_REPLICA_NAME: replica,
  };
  const { stdout, stderr } = await promisify(execFile)(process.execPath, argv.slice(1), {
    env,
    timeout: 5000,
  });
  assert.equal(stderr, "");
  assert.equal(parseRevisionProbe(stdout, RELEASE).sourceSha, RELEASE.sha);
  await assert.rejects(
    promisify(execFile)(process.execPath, argv.slice(1), {
      env: { ...env, CONTAINER_APP_REVISION: BASELINE.revision },
      timeout: 5000,
    }),
    (error) =>
      error.code === 1 && /runtime_probe_rejected/u.test(error.stdout) && error.stderr === "",
  );
});
