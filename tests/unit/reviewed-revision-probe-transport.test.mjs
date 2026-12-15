import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { gunzipSync, gzipSync } from "node:zlib";
import { BASELINE, PRODUCTION, sha256 } from "../../scripts/azure/reviewed-release-guards.mjs";
import {
  MAX_PROBE_QUERY_BYTES,
  parseRevisionProbe,
  revisionProbeCommand,
  revisionProbeProgram,
} from "../../scripts/azure/reviewed-revision-probe.mjs";

const replica = `${BASELINE.revision}-fixture-123`;
const execute = promisify(execFile);
const startupArgv = (command) => {
  // Model the measured quote behavior and literal whitespace separation only;
  // this is not a general assertion about ACA's complete command grammar.
  const [executable, ...args] = command.replaceAll('"', "").split(/\s+/u);
  assert.equal(executable, "node");
  return args;
};
function unpack(command) {
  const args = startupArgv(command);
  assert.equal(args.length, 2);
  assert.equal(args[0], "-e");
  const bootstrap = args[1];
  assert.doesNotMatch(bootstrap, /[\s"]/u);
  assert.equal(bootstrap.startsWith("(p=>"), true);
  const payload = bootstrap.match(/Buffer\.from\('([A-Za-z0-9_-]+)','base64url'\)/u)?.[1];
  const digest = bootstrap.match(/!=='([a-f0-9]{64})'/u)?.[1];
  assert.ok(payload);
  assert.ok(digest);
  return { bootstrap, payload, digest, program: gunzipSync(Buffer.from(payload, "base64url")) };
}
function executionEnvironment(extra = {}) {
  return {
    ...process.env,
    NODE_OPTIONS: "",
    CONTAINER_APP_NAME: PRODUCTION.app,
    CONTAINER_APP_REVISION: BASELINE.revision,
    CONTAINER_APP_REPLICA_NAME: replica,
    ...extra,
  };
}

test("compact payload decodes to the byte-identical pre-correction public probe program", () => {
  const { program, digest } = unpack(revisionProbeCommand(BASELINE, replica));
  assert.equal(program.toString("utf8"), revisionProbeProgram(BASELINE, replica));
  // Independently recorded from the original reviewed 3dd99e03d source using
  // this synthetic replica. This is public program provenance, not a secret.
  assert.equal(sha256(program), "b2f2b33974409ac8dfb8408594ca8b2dc8a1c9d9abaadd9c5301e4d9465eccca");
  assert.equal(digest, sha256(program));
});

test("complete encoded command queries stay within the hard margin for maximum-length replica names", () => {
  assert.equal(MAX_PROBE_QUERY_BYTES, 1900);
  for (let i = 0; i < 16; i++) {
    const suffix = randomBytes(160)
      .toString("base64url")
      .toLowerCase()
      .replaceAll("_", "a")
      .slice(0, 159 - BASELINE.revision.length);
    const name = `${BASELINE.revision}-${suffix}`;
    assert.equal(name.length, 160);
    const command = revisionProbeCommand(BASELINE, name);
    // For this alphabet URLSearchParams matches quote_plus. It would differ
    // for * or ~, so assert their absence instead of silently undercounting.
    assert.doesNotMatch(command, /[~*"]/u);
    const query = new URLSearchParams({ command }).toString();
    assert.equal(query.startsWith("command="), true);
    assert.equal(Buffer.byteLength(query) <= MAX_PROBE_QUERY_BYTES, true);
    assert.equal(unpack(command).program.toString("utf8"), revisionProbeProgram(BASELINE, name));
  }
});

test("oversized or unrelated replica identities are still rejected before command generation", () => {
  assert.throws(
    () => revisionProbeCommand(BASELINE, `${BASELINE.revision}-${"a".repeat(160)}`),
    /exact_candidate_replica_required/u,
  );
  assert.throws(
    () => revisionProbeCommand(BASELINE, "another-revision-replica"),
    /exact_candidate_replica_required/u,
  );
});

test("corrupt gzip, changed payload, and changed digest fail before evaluating the program", async () => {
  const original = unpack(revisionProbeCommand(BASELINE, replica));
  const corrupted = Buffer.from(original.payload, "base64url");
  corrupted[0] ^= 0xff;
  const replacement = gzipSync(
    Buffer.from('process.stdout.write("UNREVIEWED_PROGRAM_EXECUTED")'),
  ).toString("base64url");
  const mutations = [
    original.bootstrap.replace(original.payload, corrupted.toString("base64url")),
    original.bootstrap.replace(original.payload, replacement),
    original.bootstrap.replace(original.digest, "0".repeat(64)),
  ];
  for (const bootstrap of mutations) {
    await assert.rejects(
      execute(process.execPath, startupArgv(`node -e ${bootstrap}`), {
        env: executionEnvironment(),
        timeout: 5000,
      }),
      (error) => error.code === 1 && error.stdout === "",
    );
  }
});

async function mockLoopback(t) {
  const root = await mkdtemp(join(tmpdir(), "kova-compact-probe-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const preload = join(root, "loopback.cjs");
  await writeFile(
    preload,
    `
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const http = require("node:http");
let count = 0;
http.get = (options, callback) => {
  assert.equal(options.hostname, "127.0.0.1"); assert.equal(options.port, 3000);
  assert.deepEqual(options.headers, {Host:"kovagpt.com", "X-Forwarded-Proto":"https", Accept:"application/json"});
  assert.equal(options.path, ["/api/version", "/api/health", "/api/readyz"][count++]);
  const request = new EventEmitter(); request.setTimeout = () => {}; request.destroy = error => request.emit("error", error);
  queueMicrotask(() => {
    const response = new EventEmitter(); response.statusCode = 200; response.headers = {"content-type":"application/json"};
    response.destroy = error => { if (error) response.emit("error", error); };
    callback(response);
    const values = { "/api/version": {sha:${JSON.stringify(BASELINE.sha)}},
      "/api/health": {status:"ok",build:process.env.KOVA_PROBE_TEST_FAILURE ? "wrong-build" : ${JSON.stringify(BASELINE.sha)}},
      "/api/readyz": {status:"ready"} };
    response.emit("data", Buffer.from(JSON.stringify(values[options.path]))); response.emit("end");
  });
  return request;
};
`,
  );
  return `--require=${preload}`;
}

test("observed quote and whitespace handling rejects former bootstraps and executes the corrected exact proof", async (t) => {
  const command = revisionProbeCommand(BASELINE, replica);
  const { bootstrap, payload, digest } = unpack(command);
  const formerBootstrap = `const p=require("node:zlib").gunzipSync(Buffer.from("${payload}","base64url"));if(require("node:crypto").createHash("sha256").update(p).digest("hex")!=="${digest}")throw Error("probe_integrity_failed");eval(p.toString("utf8"));`;
  const env = executionEnvironment({ NODE_OPTIONS: await mockLoopback(t) });
  for (const formerCommand of [
    `node -e '${formerBootstrap}'`,
    `node -e ${bootstrap.replaceAll("'", '"')}`,
  ])
    await assert.rejects(
      execute(process.execPath, startupArgv(formerCommand), {
        env,
        timeout: 5000,
      }),
      (error) => error.code === 1 && error.stdout === "" && /SyntaxError:/u.test(error.stderr),
    );
  const { stdout, stderr } = await execute(process.execPath, startupArgv(command), {
    env,
    timeout: 5000,
  });
  assert.equal(stderr, "");
  assert.deepEqual(parseRevisionProbe(stdout, BASELINE), {
    sourceSha: BASELINE.sha,
    health: "ok",
    readiness: "ready",
    platformIdentity: "matched",
  });
});

test("compact command preserves runtime rejection for a wrong platform identity or health build", async (t) => {
  const nodeOptions = await mockLoopback(t);
  for (const change of [
    { CONTAINER_APP_NAME: "wrong-app" },
    { KOVA_PROBE_TEST_FAILURE: "health" },
  ]) {
    await assert.rejects(
      execute(process.execPath, startupArgv(revisionProbeCommand(BASELINE, replica)), {
        env: executionEnvironment({ NODE_OPTIONS: nodeOptions, ...change }),
        timeout: 5000,
      }),
      (error) => {
        assert.equal(error.code, 1);
        assert.match(
          error.stdout,
          /"status":"blocked","failureCategory":"runtime_probe_rejected"/u,
        );
        assert.throws(
          () => parseRevisionProbe(error.stdout, BASELINE),
          /runtime_probe_identity_or_readiness_failed/u,
        );
        return true;
      },
    );
  }
});
